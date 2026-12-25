import { readdir, readFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";

const roots = ["out", "release"];
const SCANNABLE_EXTENSIONS = new Set([".js", ".mjs", ".cjs", ".json", ".html", ".css", ".map", ".txt", ".yml", ".yaml", ".xml", ".z", ".ts", ".tsx", ".md", ".asar"]);
const forbiddenName = (name) => {
  const value = name.toLowerCase();
  return value === "secrets.z"
    || (/^secrets\..+\.z$/.test(value))
    || value === ".env"
    || (value.startsWith(".env.") && value !== ".env.example")
    || value.endsWith(".jks")
    || value.endsWith(".keystore");
};

const signatures = [
  { name: "private-key header", pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: "GitHub token", pattern: /gh[pousr]_[A-Za-z0-9]{20,}/ },
  { name: "Google API key", pattern: /AIza[0-9A-Za-z_-]{30,}/ },
  { name: "Slack token", pattern: /xox[baprs]-[A-Za-z0-9-]{10,}/ },
  { name: "AWS access key", pattern: /AKIA[0-9A-Z]{16}/ },
  { name: "secret-key token", pattern: /sk-[A-Za-z0-9_-]{24,}/ },
  { name: "JWT-like token", pattern: /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
  {
    name: "credential assignment",
    pattern: /(?:client_secret|service_role|api_key|access_token|refresh_token)\s*[:=]\s*(?:(["'])[A-Za-z0-9._-]{16,}\1|(?![A-Za-z_$][A-Za-z0-9_$]*\s*(?:\.|\[))[A-Za-z0-9_-]{24,})/i
  }
];

async function walk(directory) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return [];
    throw error;
  }

  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(path));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

async function main() {
  const files = [];
  for (const root of roots) files.push(...await walk(root));
  const findings = [];
  let scannedFiles = 0;

  for (const path of files) {
    if (forbiddenName(basename(path))) {
      findings.push({ path, reason: "private environment or signing-key file included in build output" });
      continue;
    }

    if (!SCANNABLE_EXTENSIONS.has(extname(path).toLowerCase())) continue;
    scannedFiles += 1;

    const bytes = await readFile(path);
    const content = bytes.toString("latin1");
    for (const signature of signatures) {
      if (signature.pattern.test(content)) {
        findings.push({ path, reason: signature.name });
      }
    }
  }

  if (findings.length > 0) {
    for (const finding of findings) {
      process.stderr.write(`SECURITY ERROR: ${finding.reason} detected in ${finding.path}\n`);
    }
    process.exitCode = 1;
    return;
  }

  process.stdout.write(`Secret/artifact scan passed (${scannedFiles} text/archive files scanned; ${files.length} total files enumerated).\n`);
}

main().catch(error => {
  process.stderr.write(`Secret/artifact scan failed: ${error instanceof Error ? error.message : "unknown error"}\n`);
  process.exitCode = 1;
});

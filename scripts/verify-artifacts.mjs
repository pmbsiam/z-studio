import { readdir, readFile, stat } from "node:fs/promises";
import { extname, join } from "node:path";

const [platform, root = "release"] = process.argv.slice(2);
const requirements = {
  windows: [{ ext: ".exe", check: b => b.subarray(0, 2).toString("ascii") === "MZ", label: "Windows PE executable" }],
  linux: [
    { ext: ".AppImage", check: b => b.subarray(0, 4).toString("hex") === "7f454c46", label: "Linux ELF AppImage" },
    { ext: ".deb", check: b => b.subarray(0, 8).toString("ascii") === "!<arch>\n", label: "Debian ar package" }
  ],
  macos: [
    { ext: ".dmg", check: b => b.length >= 512 && b.subarray(b.length - 512, b.length - 508).toString("ascii") === "koly", label: "Apple UDIF disk image" },
    { ext: ".zip", check: b => b.subarray(0, 2).toString("hex") === "504b", label: "ZIP archive" }
  ],
  android: [{ ext: ".apk", check: b => b.subarray(0, 2).toString("hex") === "504b", label: "Android APK ZIP container" }]
};

if (!Object.hasOwn(requirements, platform)) {
  throw new Error("Usage: node scripts/verify-artifacts.mjs <windows|linux|macos|android> [artifact-directory]");
}

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await walk(path));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

const files = await walk(root);
const failures = [];
for (const requirement of requirements[platform]) {
  const matches = files.filter(path => extname(path).toLowerCase() === requirement.ext.toLowerCase());
  if (matches.length === 0) {
    failures.push(`Missing required ${requirement.ext} artifact in ${root}`);
    continue;
  }
  for (const path of matches) {
    const info = await stat(path);
    if (info.size < 1024) {
      failures.push(`Artifact is unexpectedly small: ${path} (${info.size} bytes)`);
      continue;
    }
    const handle = await readFile(path);
    if (!requirement.check(handle)) failures.push(`Invalid ${requirement.label} signature: ${path}`);
    else process.stdout.write(`Verified ${requirement.label}: ${path} (${info.size} bytes)\n`);
  }
}
if (failures.length) {
  for (const failure of failures) process.stderr.write(`ARTIFACT ERROR: ${failure}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`Artifact verification passed for ${platform}.\n`);
}

import { readdir, open, stat } from "node:fs/promises";
import { extname, join } from "node:path";

const [platform, root = "release"] = process.argv.slice(2);
const requirements = {
  windows: [{ ext: ".exe", offset: 0, bytes: 2, check: b => b.toString("ascii") === "MZ", label: "Windows PE executable" }],
  linux: [
    { ext: ".AppImage", offset: 0, bytes: 4, check: b => b.toString("hex") === "7f454c46", label: "Linux ELF AppImage" },
    { ext: ".deb", offset: 0, bytes: 8, check: b => b.toString("ascii") === "!<arch>\n", label: "Debian ar package" }
  ],
  macos: [
    { ext: ".dmg", tail: true, bytes: 512, check: b => b.subarray(0, 4).toString("ascii") === "koly", label: "Apple UDIF disk image" },
    { ext: ".zip", offset: 0, bytes: 2, check: b => b.toString("hex") === "504b", label: "ZIP archive" }
  ],
  android: [{ ext: ".apk", offset: 0, bytes: 2, check: b => b.toString("hex") === "504b", label: "Android APK ZIP container" }],
  "android-aab": [{ ext: ".aab", offset: 0, bytes: 4, check: b => b.toString("hex") === "504b0304", label: "Android App Bundle ZIP container" }],
  "ios-ipa": [{ ext: ".ipa", offset: 0, bytes: 2, check: b => b.toString("hex") === "504b", label: "iOS IPA ZIP container" }]
};

if (!Object.hasOwn(requirements, platform)) {
  throw new Error("Usage: node scripts/verify-artifacts.mjs <windows|linux|macos|android|android-aab|ios-ipa> [artifact-directory]");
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

async function readSignature(path, requirement, size) {
  const file = await open(path, "r");
  try {
    const length = requirement.bytes;
    const position = requirement.tail ? size - length : (requirement.offset ?? 0);
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await file.read(buffer, 0, length, position);
    return bytesRead === length && requirement.check(buffer);
  } finally {
    await file.close();
  }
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
    if (info.size < Math.max(1024, requirement.bytes)) {
      failures.push(`Artifact is unexpectedly small: ${path} (${info.size} bytes)`);
      continue;
    }
    if (!await readSignature(path, requirement, info.size)) failures.push(`Invalid ${requirement.label} signature: ${path}`);
    else process.stdout.write(`Verified ${requirement.label}: ${path} (${info.size} bytes)\n`);
  }
}
if (failures.length) {
  for (const failure of failures) process.stderr.write(`ARTIFACT ERROR: ${failure}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`Artifact verification passed for ${platform}.\n`);
}

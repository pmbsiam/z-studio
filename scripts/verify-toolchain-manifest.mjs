import { createHash } from "node:crypto";
import { readFile, lstat } from "node:fs/promises";
import { resolve, sep } from "node:path";

const manifestPath = resolve("resources/toolchains/manifest.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const requiredTargets = ["web", "android", "windows", "macos", "linux", "ios"];
const errors = [];
if (manifest.schemaVersion !== 1) errors.push("Unsupported toolchain manifest schema.");
for (const target of requiredTargets) {
  const entry = manifest.targets?.[target];
  if (!entry) { errors.push("Missing target: " + target); continue; }
  if (!Array.isArray(entry.artifact) || !entry.artifact.length) errors.push(target + ": no artifact formats declared.");
  if (!Array.isArray(entry.host) || !entry.host.length) errors.push(target + ": no build hosts declared.");
  for (const component of entry.components ?? []) {
    if (!component.id || typeof component.required !== "boolean" || !component.delivery) {
      errors.push(target + ": malformed component declaration.");
    }
    if (component.delivery === "bundled") {
      if (!component.path || !component.sha256 || !component.license) {
        errors.push(target + "/" + component.id + ": bundled component must declare path, SHA-256 and license.");
        continue;
      }
      const fullPath = resolve("resources/toolchains", component.path);
      if (!fullPath.startsWith(resolve("resources/toolchains") + sep)) {
        errors.push(target + "/" + component.id + ": component path escapes toolchain root.");
        continue;
      }
      try {
        const info = await lstat(fullPath);
        if (!info.isFile() || info.isSymbolicLink()) throw new Error("not a regular file");
        const digest = createHash("sha256").update(await readFile(fullPath)).digest("hex");
        if (digest.toLowerCase() !== component.sha256.toLowerCase()) errors.push(target + "/" + component.id + ": SHA-256 mismatch.");
      } catch (error) {
        errors.push(target + "/" + component.id + ": bundled file unavailable (" + error.message + ").");
      }
    }
  }
}
if (manifest.policy !== "uncapped-size") errors.push("Toolchain policy must be uncapped-size.");
if (errors.length) {
  console.error("Toolchain manifest validation failed:");
  for (const error of errors) console.error(" - " + error);
  process.exitCode = 1;
} else {
  console.log("Toolchain manifest valid: six target families declared; no undeclared bundled binaries.");
}

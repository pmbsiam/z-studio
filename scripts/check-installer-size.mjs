import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";

const directory = process.argv[2] ?? "release";
const limit = 1_000_000_000;
const files = (await readdir(directory)).filter(name => /(?:Setup|Portable)\.exe$|\.msix$|\.AppImage$|\.dmg$|\.deb$/i.test(name));
if (!files.length) throw new Error("No base installer artifacts were found for size verification.");
let failed = false;
for (const name of files) {
  const size = (await stat(join(directory, name))).size;
  process.stdout.write(name + ": " + size.toLocaleString("en-US") + " bytes\n");
  if (size >= limit) {
    failed = true;
    process.stderr.write("Installer exceeds the 1 GB V2 size budget: " + name + "\n");
  }
}
if (failed) process.exitCode = 1;

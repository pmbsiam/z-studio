const test = require("node:test");
const assert = require("node:assert/strict");
const { mkdtemp, writeFile, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { spawnSync } = require("node:child_process");

const verifier = join(__dirname, "..", "scripts", "verify-artifacts.mjs");

test("Android AAB and iOS IPA artifact verifiers accept ZIP signatures and reject invalid files", async () => {
  const root = await mkdtemp(join(tmpdir(), "z-artifact-verifier-"));
  try {
    const aab = join(root, "sample.aab");
    const ipa = join(root, "sample.ipa");
    await writeFile(aab, Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(2048)]));
    await writeFile(ipa, Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(2048)]));

    const goodAab = spawnSync(process.execPath, [verifier, "android-aab", root], { encoding: "utf8" });
    assert.equal(goodAab.status, 0, goodAab.stderr || goodAab.stdout);
    assert.match(goodAab.stdout, /Android App Bundle ZIP container/);

    const goodIpa = spawnSync(process.execPath, [verifier, "ios-ipa", root], { encoding: "utf8" });
    assert.equal(goodIpa.status, 0, goodIpa.stderr || goodIpa.stdout);
    assert.match(goodIpa.stdout, /iOS IPA ZIP container/);

    await writeFile(aab, Buffer.concat([Buffer.from("NOTZIP"), Buffer.alloc(2048)]));
    const badAab = spawnSync(process.execPath, [verifier, "android-aab", root], { encoding: "utf8" });
    assert.equal(badAab.status, 1);
    assert.match(badAab.stderr, /Invalid Android App Bundle ZIP container/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

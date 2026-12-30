const test = require("node:test");
const assert = require("node:assert/strict");
const { mkdtemp, rm, realpath } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { runZTerminalCommand } = require("../.test-dist/main/z-terminal.js");

test("integrated terminal executes a submitted host command in the opened project", async () => {
  const directory = await mkdtemp(join(tmpdir(), "z-terminal-test-"));
  try {
    const result = await runZTerminalCommand("node -e \"console.log('z-terminal-ok')\"", directory);
    assert.equal(result.exitCode, 0);
    assert.match(result.output, /z-terminal-ok/);
    assert.equal(result.cwd, await realpath(directory));
    assert.equal(result.timedOut, false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("integrated terminal rejects empty and oversized commands", async () => {
  await assert.rejects(runZTerminalCommand("   ", process.cwd()), /1–8192/);
  await assert.rejects(runZTerminalCommand("x".repeat(8193), process.cwd()), /1–8192/);
});

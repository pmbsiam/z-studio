const test = require("node:test");
const assert = require("node:assert/strict");
const { ZCapabilityBroker } = require("../.test-dist/runtime/capability-broker.js");
const { ZPlatformRegistry, ZPlatformSession } = require("../.test-dist/runtime/platform.js");

test("platform registry rejects duplicates and missing adapters", async () => {
  const broker = new ZCapabilityBroker({ request: async () => false });
  const calls = [];
  const adapter = {
    platform: "android",
    start: async () => calls.push("start"),
    stop: async () => calls.push("stop"),
    navigate: async (_project, page) => calls.push("page:" + page),
    hasNativeCapability: cap => cap === "media.camera"
  };
  const registry = new ZPlatformRegistry();
  registry.register(adapter);
  assert.equal(registry.supports("android", "media.camera"), true);
  assert.throws(() => registry.register(adapter), /already registered/i);
  assert.throws(() => registry.get("web"), /not installed/i);
  const session = new ZPlatformSession(adapter, "project1", broker);
  await assert.rejects(() => session.navigate("home"), /not running/i);
  await session.start();
  await session.navigate("home");
  await session.stop();
  assert.deepEqual(calls, ["start", "page:home", "stop"]);
});


test("platform session revokes project permissions before stopping the adapter", async () => {
  let revokeCalls = 0;
  let stateAtStop = "unknown";
  const broker = new ZCapabilityBroker({
    request: async () => true,
    revoke: async () => { revokeCalls++; }
  });
  broker.register("media.microphone", async () => true, { validateInput: input => input === null });
  assert.equal(await broker.request("project5", "media.microphone", "Start voice input"), "granted");
  const adapter = {
    platform: "windows",
    start: async () => {},
    stop: async () => { stateAtStop = broker.state("project5", "media.microphone"); },
    navigate: async () => {},
    hasNativeCapability: () => true
  };
  const session = new ZPlatformSession(adapter, "project5", broker);
  await session.start();
  await session.stop();
  assert.equal(stateAtStop, "revoked");
  assert.equal(revokeCalls, 1);
});

test("failed platform startup revokes any permissions granted during initialization", async () => {
  let revokeCalls = 0;
  const broker = new ZCapabilityBroker({
    request: async () => true,
    revoke: async () => { revokeCalls++; }
  });
  broker.register("media.camera", async () => true, { validateInput: input => input === null });
  const adapter = {
    platform: "android",
    start: async (_project, permissionBroker) => {
      await permissionBroker.request("project6", "media.camera", "Initialize camera preview");
      throw new Error("platform startup failed");
    },
    stop: async () => {},
    navigate: async () => {},
    hasNativeCapability: () => true
  };
  const session = new ZPlatformSession(adapter, "project6", broker);
  await assert.rejects(() => session.start(), /startup failed/i);
  assert.equal(broker.state("project6", "media.camera"), "revoked");
  assert.equal(revokeCalls, 1);
});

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

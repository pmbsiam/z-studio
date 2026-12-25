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
  const session = new ZPlatformSession(adapter, "project1", broker, ["home"]);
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
  const session = new ZPlatformSession(adapter, "project5", broker, ["home"]);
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
  const session = new ZPlatformSession(adapter, "project6", broker, ["home"]);
  await assert.rejects(() => session.start(), /startup failed/i);
  assert.equal(broker.state("project6", "media.camera"), "revoked");
  assert.equal(revokeCalls, 1);
});


test("platform session only navigates to exact resolved pages and supported capabilities", async () => {
  const broker = new ZCapabilityBroker({ request: async () => true });
  let invoked = 0;
  broker.register("media.camera", async input => { invoked++; return input.operation; }, {
    validateInput: input => input !== null && typeof input === "object" &&
      !Array.isArray(input) && input.operation === "capture"
  });
  const adapter = {
    platform: "android",
    start: async () => {},
    stop: async () => {},
    navigate: async () => {},
    hasNativeCapability: capability => capability === "media.camera"
  };
  const session = new ZPlatformSession(adapter, "project7", broker, ["index", "home"]);
  assert.equal(session.state, "idle");
  await assert.rejects(() => session.navigate("home"), /not running/i);
  await session.start();
  assert.equal(session.state, "running");
  await assert.rejects(() => session.navigate("Home"), /exact page/i);
  await assert.rejects(() => session.navigate("secrets"), /exact page/i);
  await session.navigate("home");
  assert.equal(await session.requestCapability("media.camera", "Capture a profile image"), "granted");
  assert.equal(await session.invokeCapability("media.camera", { operation: "capture" }), "capture");
  assert.equal(invoked, 1);
  await assert.rejects(() => session.requestCapability("media.location", "Read current location"), /not supported/i);
  await session.stop();
  assert.equal(session.state, "stopped");
  await assert.rejects(() => session.invokeCapability("media.camera", { operation: "capture" }), /not running/i);
});

test("platform session rejects malformed page lists at construction", () => {
  const broker = new ZCapabilityBroker({ request: async () => false });
  const adapter = {
    platform: "web",
    start: async () => {},
    stop: async () => {},
    navigate: async () => {},
    hasNativeCapability: () => false
  };
  assert.throws(() => new ZPlatformSession(adapter, "project8", broker, []), /resolved page list/i);
  assert.throws(() => new ZPlatformSession(adapter, "project8", broker, ["index", "index"]), /resolved page list/i);
  assert.throws(() => new ZPlatformSession(adapter, "project8", broker, ["secrets"]), /resolved page list/i);
});

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { loadZProject } = require("../.test-dist/compiler/project-resolver.js");
const { validateZExpression } = require("../.test-dist/compiler/expression-types.js");
const { exportZProjectWeb } = require("../.test-dist/compiler/backends/web.js");
const { generateZAndroidProject } = require("../.test-dist/compiler/backends/android.js");
const { ZCapabilityBroker } = require("../.test-dist/runtime/capability-broker.js");

const at = { file: "index.z", line: 1, column: 1, offset: 0 };

test("expression type checker rejects unknown symbols and mixed arithmetic", () => {
  const env = new Map([["count", "number"]]);
  const result = validateZExpression({
    kind: "binary", operator: "+",
    left: { kind: "reference", name: "count", location: at },
    right: { kind: "literal", value: "bad", location: at },
    location: at
  }, env);
  assert.equal(result.type, "unknown");
  assert.ok(result.diagnostics.some(d => d.code === "Z3205"));
  const unknown = validateZExpression({ kind: "reference", name: "Missing", location: at }, env);
  assert.ok(unknown.diagnostics.some(d => d.code === "Z3203"));
});

test("capability broker denies by default and enforces grant/revoke lifecycle", async () => {
  let permitted = false;
  let invoked = 0;
  const broker = new ZCapabilityBroker({
    request: async () => permitted,
    revoke: async () => { permitted = false; }
  });
  broker.register("database.read", async () => { invoked++; return ["ok"]; }, { validateInput: input => input !== null && typeof input === "object" && !Array.isArray(input) && Object.keys(input).length === 0 });
  await assert.rejects(() => broker.invoke("project1", "database.read", {}), /not been granted/i);
  assert.equal(await broker.request("project1", "database.read", "Read the signed-in user's records"), "denied");
  permitted = true;
  assert.equal(await broker.request("project1", "database.read", "Read the signed-in user's records"), "granted");
  assert.deepEqual(await broker.invoke("project1", "database.read", {}), ["ok"]);
  await broker.revoke("project1", "database.read");
  await assert.rejects(() => broker.invoke("project1", "database.read", {}), /not been granted/i);
  assert.equal(invoked, 1);
});

test("web and native Android backends refuse invalid projects and emit safe artifacts", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "z-backends-"));
  try {
    await fs.writeFile(path.join(root, "index.z"), 'text..\n  id: title.\n  text: "<script>alert(1)</script>".\ntext..');
    const project = await loadZProject(root);
    assert.equal(project.ok, true, JSON.stringify(project.diagnostics));
    const web = exportZProjectWeb(project);
    assert.ok(web.files.has("index.html"));
    const html = web.files.get("index.html");
    assert.ok(html.includes("&lt;script&gt;"));
    assert.ok(html.includes("script-src 'self'"));
    assert.ok(!html.includes("<script>alert(1)</script>"));
    const android = generateZAndroidProject(project);
    assert.ok(android.files.has("app/src/main/java/com/pmbsiam/zapp/MainActivity.kt"));
    assert.ok(android.files.has("app/build.gradle.kts"));
    assert.ok(android.files.get("app/src/main/java/com/pmbsiam/zapp/MainActivity.kt").includes("class MainActivity"));
    assert.ok(!android.files.get("app/src/main/java/com/pmbsiam/zapp/MainActivity.kt").includes("WebView"));
    assert.ok(!generateZAndroidProject(project, "bad package").files.size);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});


test("typed expression analysis covers logical, comparison, grouping and structural types", () => {
  const env = new Map([
    ["count", "number"],
    ["title", "string"],
    ["enabled", "boolean"],
    ["profile", { kind: "record", fields: { displayName: { kind: "primitive", name: "string" } } }],
    ["items", { kind: "list", element: { kind: "primitive", name: "number" } }],
    ["maybeCount", { kind: "nullable", value: { kind: "primitive", name: "number" } }]
  ]);
  const expression = (node) => validateZExpression(node, env);
  const numeric = expression({
    kind: "binary", operator: "add",
    left: { kind: "group", expression: { kind: "reference", name: "count", location: at }, location: at },
    right: { kind: "literal", value: 2, location: at }, location: at
  });
  assert.equal(numeric.type, "number");
  assert.equal(numeric.diagnostics.length, 0);

  const comparison = expression({
    kind: "binary", operator: "greaterThan",
    left: { kind: "reference", name: "count", location: at },
    right: { kind: "literal", value: 0, location: at }, location: at
  });
  assert.equal(comparison.type, "boolean");
  assert.equal(comparison.diagnostics.length, 0);

  const logical = expression({
    kind: "binary", operator: "and",
    left: { kind: "reference", name: "enabled", location: at },
    right: { kind: "literal", value: true, location: at }, location: at
  });
  assert.equal(logical.type, "boolean");
  assert.equal(logical.diagnostics.length, 0);

  const member = expression({
    kind: "member", target: { kind: "reference", name: "profile", location: at },
    name: "displayName", location: at
  });
  assert.equal(member.type, "string");
  assert.equal(member.diagnostics.length, 0);

  const index = expression({
    kind: "index", target: { kind: "reference", name: "items", location: at },
    index: { kind: "literal", value: 0, location: at }, location: at
  });
  assert.equal(index.type, "number");
  assert.equal(index.diagnostics.length, 0);

  const nullable = expression({
    kind: "binary", operator: "add",
    left: { kind: "reference", name: "maybeCount", location: at },
    right: { kind: "literal", value: 1, location: at }, location: at
  });
  assert.equal(nullable.type, "unknown");
  assert.ok(nullable.diagnostics.some(d => d.code === "Z3205"));
});

test("typed expression analysis rejects division by zero, malformed cycles and unsafe member access", () => {
  const env = new Map([["record", { kind: "record", fields: { name: { kind: "primitive", name: "string" } } }]]);
  const division = validateZExpression({
    kind: "binary", operator: "divide",
    left: { kind: "literal", value: 10, location: at },
    right: { kind: "literal", value: 0, location: at }, location: at
  }, env);
  assert.ok(division.diagnostics.some(d => d.code === "Z3214"));

  const cyclic = { kind: "group", location: at };
  cyclic.expression = cyclic;
  const cycle = validateZExpression(cyclic, env);
  assert.ok(cycle.diagnostics.some(d => d.code === "Z3211"));

  const missing = validateZExpression({
    kind: "member", target: { kind: "reference", name: "record", location: at },
    name: "missingField", location: at
  }, env);
  assert.ok(missing.diagnostics.some(d => d.code === "Z3221"));
});


test("typed expression analysis validates supplied type metadata", () => {
  const invalid = validateZExpression(
    { kind: "reference", name: "bad", location: at },
    new Map([["bad", { kind: "mystery", name: "anything" }]])
  );
  assert.equal(invalid.type, "unknown");
  assert.ok(invalid.diagnostics.some(d => d.code === "Z3212"));
});


test("capability broker validates input schemas, bounds concurrency and audits without payloads", async () => {
  const audit = [];
  let allow = true;
  let release;
  let started;
  const startedPromise = new Promise(resolve => { started = resolve; });
  const broker = new ZCapabilityBroker(
    { request: async () => allow },
    { onAudit: event => audit.push(event) }
  );
  broker.register("database.read", async (_input, signal) => {
    started();
    return await new Promise((resolve, reject) => {
      release = resolve;
      signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    });
  }, {
    maxConcurrent: 1,
    timeoutMs: 5000,
    validateInput: input => input !== null && typeof input === "object" &&
      !Array.isArray(input) && typeof input.recordId === "string" && input.recordId.length > 0
  });
  assert.equal(await broker.request("project2", "database.read", "Read one record"), "granted");
  await assert.rejects(() => broker.invoke("project2", "database.read", { recordId: 5 }), /input is invalid/i);
  const pending = broker.invoke("project2", "database.read", { recordId: "abc" });
  await startedPromise;
  await assert.rejects(() => broker.invoke("project2", "database.read", { recordId: "def" }), /concurrency limit/i);
  release("record");
  assert.equal(await pending, "record");
  assert.ok(audit.some(event => event.event === "invocation-completed"));
  assert.ok(audit.every(event => !Object.hasOwn(event, "input") && !Object.hasOwn(event, "reason")));
});

test("capability broker revocation cancels active calls and defeats stale permission responses", async () => {
  let resolvePermission;
  let revoked = 0;
  const broker = new ZCapabilityBroker({
    request: async () => await new Promise(resolve => { resolvePermission = resolve; }),
    revoke: async () => { revoked++; }
  });
  let signalStarted;
  const started = new Promise(resolve => { signalStarted = resolve; });
  broker.register("media.camera", async (_input, signal) => {
    signalStarted();
    return await new Promise((resolve, reject) => {
      if (signal.aborted) return reject(new Error("aborted"));
      signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    });
  }, { validateInput: input => input === null, timeoutMs: 5000 });

  const permission = broker.request("project3", "media.camera", "Use the camera for scanning");
  await broker.revoke("project3", "media.camera");
  resolvePermission(true);
  assert.equal(await permission, "revoked");
  assert.equal(broker.state("project3", "media.camera"), "revoked");
  assert.equal(revoked, 1);

  // A fresh grant is required before any invocation can begin.
  let allowed = true;
  const second = new ZCapabilityBroker({
    request: async () => allowed,
    revoke: async () => { revoked++; }
  });
  second.register("media.camera", async (_input, signal) => {
    signalStarted();
    return await new Promise((resolve, reject) => {
      if (signal.aborted) return reject(new Error("aborted"));
      signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    });
  }, { validateInput: input => input === null, timeoutMs: 5000 });
  assert.equal(await second.request("project3", "media.camera", "Use the camera for scanning"), "granted");
  const invocation = second.invoke("project3", "media.camera", null);
  await started;
  await second.revokeProject("project3");
  await assert.rejects(invocation, /cancelled|revoked/i);
  assert.equal(second.state("project3", "media.camera"), "revoked");
});

test("capability broker rejects unsafe JSON input and enforces invocation timeout", async () => {
  const broker = new ZCapabilityBroker({ request: async () => true });
  broker.register("storage.write", async () => new Promise(() => {}), {
    timeoutMs: 20,
    validateInput: input => input !== null && typeof input === "object"
  });
  assert.equal(await broker.request("project4", "storage.write", "Write a local preference"), "granted");
  const unsafe = Object.create({ inherited: true });
  unsafe.key = "value";
  await assert.rejects(() => broker.invoke("project4", "storage.write", unsafe), /input is invalid/i);
  await assert.rejects(() => broker.invoke("project4", "storage.write", { key: "value" }), /timed out/i);
});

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
  broker.register("database.read", async () => { invoked++; return ["ok"]; });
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
    assert.ok(html.includes("script-src 'none'"));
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

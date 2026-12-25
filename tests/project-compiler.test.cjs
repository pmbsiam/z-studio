const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { compileZProject } = require("../.test-dist/compiler/project-compiler.js");

test("compiles reachable pages and lowers behavior against the resolved page set", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "z-project-compile-"));
  try {
    await fs.writeFile(path.join(root, "index.z"), `button..
  id: loginButton.
button..
work: element:#loginButton task:#loginTask.
task: #loginTask action:#loginAction.
action: #loginAction navigate #home.
activity: element:#loginButton on click task:#loginTask.`);
    await fs.writeFile(path.join(root, "home.z"), "text: Welcome home.");
    const result = await compileZProject(root);
    assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
    assert.deepEqual([...result.project.files.keys()].sort(), ["home", "index"]);
    const program = result.behaviors.get("index");
    assert.ok(program);
    assert.deepEqual(program.pages, ["index", "home"]);
    assert.deepEqual(program.activities, [{ elementId: "loginButton", trigger: "click", task: "loginTask" }]);
    assert.deepEqual(program.actions, [{ name: "loginAction", steps: [{ kind: "navigate", page: "home" }] }]);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("does not report a successful compile when a referenced page is missing", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "z-project-compile-missing-"));
  try {
    await fs.writeFile(path.join(root, "index.z"), "file:#missing.");
    const result = await compileZProject(root);
    assert.equal(result.ok, false);
    assert.ok(result.diagnostics.some(d => d.code === "Z3013"));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

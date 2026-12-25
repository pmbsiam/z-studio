const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { compileZProject } = require("../.test-dist/compiler/project-compiler.js");
const { resolveZProjectSymbol } = require("../.test-dist/compiler/project-linker.js");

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
    assert.ok(result.diagnostics.some(d => d.code === "Z3302"));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("project linker resolves exact page symbols and keeps element IDs page-scoped", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "z-project-symbols-"));
  try {
    await fs.writeFile(path.join(root, "index.z"), `button..
  id: sharedButton.
button..
file:#home.
file:#Home.`);
    await fs.writeFile(path.join(root, "home.z"), `button..
  id: sharedButton.
button..`);
    const result = await compileZProject(root);
    assert.equal(result.ok, false);
    assert.deepEqual([...result.link.pages.keys()].sort(), ["home", "index"]);

    const page = resolveZProjectSymbol(result.link, { kind: "page", name: "home" });
    assert.equal(page.qualifiedName, "page:home");
    const indexElement = resolveZProjectSymbol(result.link, { kind: "element", page: "index", name: "sharedButton" });
    const homeElement = resolveZProjectSymbol(result.link, { kind: "element", page: "home", name: "sharedButton" });
    assert.equal(indexElement.qualifiedName, "element:index:sharedButton");
    assert.equal(homeElement.qualifiedName, "element:home:sharedButton");
    assert.notEqual(indexElement.qualifiedName, homeElement.qualifiedName);

    assert.equal(resolveZProjectSymbol(result.link, { kind: "page", name: "Home" }), undefined);
    assert.equal(resolveZProjectSymbol(result.link, { kind: "element", page: "HOME", name: "sharedButton" }), undefined);
    assert.equal(resolveZProjectSymbol(result.link, { kind: "element", page: "index", name: "SharedButton" }), undefined);
    assert.ok(result.diagnostics.some(d => d.code === "Z3302" && /case-sensitive/.test(d.message)));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

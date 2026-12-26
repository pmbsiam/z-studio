const test = require("node:test");
const assert = require("node:assert/strict");
const { parseZSource } = require("../.test-dist/compiler/parser.js");
const { analyzeZDocument } = require("../.test-dist/compiler/semantic.js");
const { loadZProject } = require("../.test-dist/compiler/project-resolver.js");
const { createZBehaviorRuntime, ZBehaviorConfigurationError } = require("../.test-dist/compiler/behavior-runtime.js");
const { lowerZBehavior } = require("../.test-dist/compiler/behavior-lowering.js");
const { ZPlatformRegistry } = require("../.test-dist/runtime/platform.js");
const { executeSupabaseQuery, validateSupabaseProjectUrl } = require("../.test-dist/main/supabase-rest.js");
const { executeSupabaseAuth, createSupabasePkcePair, createSupabaseOAuthUrl } = require("../.test-dist/main/supabase-auth.js");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

test("parses a valid nested Z element tree", () => {
  const result = parseZSource(`div...
  button..
    id: settingsButton.
    text: Login.
  button..
div...`);
  assert.equal(result.ok, true);
  assert.equal(result.ast.body.length, 1);
  assert.equal(result.ast.body[0].children.length, 1);
  assert.equal(result.ast.body[0].children[0].name, "button");
});

test("rejects a mismatched closing element", () => {
  const result = parseZSource("div...\nspan...\n");
  assert.equal(result.ok, false);
  assert.ok(result.diagnostics.some(item => item.code === "Z2001"));
});

test("rejects a property without its mandatory final period", () => {
  const result = parseZSource("color: red");
  assert.equal(result.ok, false);
  assert.ok(result.diagnostics.some(item => item.code === "Z1002"));
});

test("rejects duplicate IDs within one file", () => {
  const result = parseZSource(`div...
  button..
    id: settingsButton.
  button..
  button..
    id: settingsButton.
  button..
div...`);
  assert.equal(result.ok, false);
  assert.ok(result.diagnostics.some(item => item.code === "Z2004"));
});

test("treats ID names as case-sensitive", () => {
  const result = parseZSource(`div...
  button..
    id: SettingsButton.
  button..
  button..
    id: settingsButton.
  button..
div...`);
  assert.equal(result.ok, true);
});

test("rejects path traversal in file references", () => {
  const result = parseZSource("file:#../../secrets.");
  assert.equal(result.ok, false);
  assert.ok(result.diagnostics.some(item => item.code === "Z2005"));
});

test("rejects child elements with an equal or greater dot depth", () => {
  const result = parseZSource("div..\nspan...\n");
  assert.equal(result.ok, false);
  assert.ok(result.diagnostics.some(item => item.code === "Z2002"));
});

test("reports unclosed elements", () => {
  const result = parseZSource("div...\n");
  assert.equal(result.ok, false);
  assert.ok(result.diagnostics.some(item => item.code === "Z2006"));
});

test("blocks literal credentials without echoing the value", () => {
  const result = parseZSource("api key: example-secret-value.");
  assert.equal(result.ok, false);
  const issue = result.diagnostics.find(item => item.code === "Z2007");
  assert.ok(issue);
  assert.equal(issue.message.includes("example-secret-value"), false);
});

test("allows the documented secure credential placeholder", () => {
  const result = parseZSource("api key: SECURE_CREDENTIAL_REFERENCE.");
  assert.equal(result.ok, true);
});

test("resolves canonical element references after all IDs are collected", () => {
  const result = parseZSource(`div...
  button..
    click: element:#settingsButton.
  button..
  button..
    id: settingsButton.
  button..
div...`);
  assert.equal(result.ok, true);
});

test("rejects unresolved element references", () => {
  const result = parseZSource("click: element:#settingsButton.");
  assert.equal(result.ok, false);
  assert.ok(result.diagnostics.some(item => item.code === "Z2008"));
});

test("resolves element references with exact case only", () => {
  const result = parseZSource(`div...
  button..
    id: SettingsButton.
  button..
  button..
    click: element:#settingsButton.
  button..
div...`);
  assert.equal(result.ok, false);
  assert.ok(result.diagnostics.some(item => item.code === "Z2008"));
});

test("detects JWT-like hard-coded credential values", () => {
  const result = parseZSource("value: eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.");
  assert.equal(result.ok, false);
  assert.ok(result.diagnostics.some(item => item.code === "Z2007"));
});

test("does not accept @ as an element reference alias", () => {
  const result = parseZSource("click: @loginbutton.");
  assert.equal(result.ok, false);
  assert.ok(result.diagnostics.some(item => item.code === "Z2010"));
});

test("rejects malformed element reference identifiers", () => {
  const result = parseZSource("click: element:#bad-id.");
  assert.equal(result.ok, false);
  assert.ok(result.diagnostics.some(item => item.code === "Z2009"));
});

test("platform registry accepts an explicit native iOS adapter", () => {
  const registry = new ZPlatformRegistry();
  const adapter = { platform: "ios", start: async () => {}, stop: async () => {}, navigate: async () => {}, hasNativeCapability: () => false };
  registry.register(adapter);
  assert.equal(registry.get("ios"), adapter);
});

test("semantic analysis enforces case-sensitive canonical element and property names", () => {
  const parsed = parseZSource("Button..\n  Width: 40px.\nButton..");
  const semantic = analyzeZDocument(parsed.ast);
  assert.ok(semantic.diagnostics.some(item => item.code === "Z3016"));
  assert.ok(semantic.diagnostics.some(item => item.code === "Z3017"));
});

test("semantic analysis rejects conditional syntax without introducing conditional grammar", () => {
  for (const keyword of ["if", "else", "elseif", "switch", "case", "when"]) {
    const parsed = parseZSource(keyword + "..\n" + keyword + "..");
    const semantic = analyzeZDocument(parsed.ast);
    assert.ok(semantic.diagnostics.some(item => item.code === "Z3015"), keyword);
  }
  const property = analyzeZDocument(parseZSource("if: true.").ast);
  assert.ok(property.diagnostics.some(item => item.code === "Z3015"));
});

test("semantic analysis applies last-declaration-wins and collects page references", () => {
  const parsed = parseZSource(`div...
  button..
    id: saveButton.
    width: 40px.
    width: 60%.
    position: top left.
  button..
  file:#profile.
div...`, "index.z");
  const semantic = analyzeZDocument(parsed.ast);
  assert.equal(semantic.diagnostics.length, 0);
  assert.equal(semantic.symbols.has("saveButton"), true);
  assert.equal(semantic.effectiveProperties.get("saveButton").get("width").value, "60%");
  assert.deepEqual(semantic.pageReferences.map(item => item.name), ["profile"]);
});

test("validates author-defined receiving and sending data attributes", () => {
  const parsed = parseZSource(`receiving data...
  api service: Firebase.
  value: SECURE_CREDENTIAL_REFERENCE.
  format: .json.
receiving data...
sending data...
  api service: Firebase.
  value: SECURE_CREDENTIAL_REFERENCE.
  format: .mp4.
sending data...`);
  assert.equal(parsed.ok, true);
  const semantic = analyzeZDocument(parsed.ast);
  assert.equal(semantic.diagnostics.length, 0, semantic.diagnostics.map(x => x.message).join("; "));
});

test("rejects incomplete or malformed author-defined data blocks", () => {
  const parsed = parseZSource(`receiving data...
  api service: Firebase.
  format: json.
receiving data...`);
  const semantic = analyzeZDocument(parsed.ast);
  assert.ok(semantic.diagnostics.some(item => item.code === "Z3009"));
  assert.ok(semantic.diagnostics.some(item => item.code === "Z3014"));
});

test("semantic analysis reports invalid dimensions and unsupported positions", () => {
  const parsed = parseZSource(`div...
  button..
    width: wide.
    position: nowhere.
  button..
div...`);
  const semantic = analyzeZDocument(parsed.ast);
  assert.ok(semantic.diagnostics.some(item => item.code === "Z3003"));
  assert.ok(semantic.diagnostics.some(item => item.code === "Z3004"));
});

test("multi-file resolver loads reachable pages under the project root", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "z-project-"));
  try {
    await fs.writeFile(path.join(root, "index.z"), "file:#home.\ndiv...\n  text: Home.\ndiv...", "utf8");
    await fs.writeFile(path.join(root, "home.z"), "div...\n  text: Welcome.\ndiv...", "utf8");
    const project = await loadZProject(root);
    assert.equal(project.ok, true);
    assert.deepEqual([...project.files.keys()].sort(), ["home", "index"]);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("multi-file resolver reports missing pages instead of falling back to disk", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "z-project-missing-"));
  try {
    await fs.writeFile(path.join(root, "index.z"), "file:#missingPage.", "utf8");
    const project = await loadZProject(root);
    assert.equal(project.ok, false);
    assert.ok(project.diagnostics.some(item => item.code === "Z3013"));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("multi-file resolver refuses to import secrets.z", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "z-project-secrets-"));
  try {
    await fs.writeFile(path.join(root, "index.z"), "file:#secrets.", "utf8");
    await fs.writeFile(path.join(root, "secrets.z"), "div...\ndiv...", "utf8");
    const project = await loadZProject(root);
    assert.equal(project.ok, false);
    assert.ok(project.diagnostics.some(item => item.code === "Z3012"));
    assert.equal(project.files.has("secrets"), false);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("multi-file resolver rejects symbolic-link pages", async (t) => {
  if (process.platform === "win32") return t.skip("Symlink creation requires platform-specific Windows privileges.");
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "z-project-link-"));
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), "z-project-outside-"));
  try {
    await fs.writeFile(path.join(root, "index.z"), "file:#linked.", "utf8");
    await fs.writeFile(path.join(outside, "outside.z"), "div...\ndiv...", "utf8");
    await fs.symlink(path.join(outside, "outside.z"), path.join(root, "linked.z"));
    const project = await loadZProject(root);
    assert.equal(project.ok, false);
    assert.ok(project.diagnostics.some(item => item.code === "Z3013"));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
    await fs.rm(outside, { recursive: true, force: true });
  }
});

test("behavior runtime runs work-task-action sequentially for a click activity", async () => {
  const navigated = [];
  const runtime = createZBehaviorRuntime({
    actions: [{ name: "saveFlow", steps: [
      { kind: "set state", key: "saved", value: true },
      { kind: "navigate", page: "home" }
    ] }],
    tasks: [{ name: "saveTask", action: "saveFlow" }],
    elements: ["saveButton"], pages: ["home"],
    works: [{ elementId: "saveButton", task: "saveTask" }],
    activities: [{ elementId: "saveButton", trigger: "click", task: "saveTask" }]
  }, { navigate: page => { navigated.push(page); } });
  const result = await runtime.dispatch("saveButton", "click");
  assert.deepEqual(result, [{ status: "success", task: "saveTask" }]);
  assert.equal(runtime.getState().saved, true);
  assert.deepEqual(navigated, ["home"]);
});

test("behavior runtime requires explicit trusted capability adapters", async () => {
  const runtime = createZBehaviorRuntime({
    actions: [{ name: "cameraFlow", steps: [{ kind: "call capability", capability: "camera", input: null }] }],
    tasks: [{ name: "cameraTask", action: "cameraFlow" }],
    elements: ["cameraButton"],
    works: [{ elementId: "cameraButton", task: "cameraTask" }],
    activities: [{ elementId: "cameraButton", trigger: "pointer touch", task: "cameraTask" }]
  }, { navigate: () => undefined });
  const result = await runtime.dispatch("cameraButton", "pointer touch");
  assert.equal(result[0].status, "error");
  assert.equal(result[0].message, "Behavior execution failed. Inspect redacted developer diagnostics.");
});

test("behavior runtime rejects dangling task and action references at configuration time", () => {
  assert.throws(() => createZBehaviorRuntime({
    actions: [], tasks: [{ name: "brokenTask", action: "missingAction" }],
    works: [], activities: []
  }, { navigate: () => undefined }), ZBehaviorConfigurationError);
});

test("behavior runtime enforces a global concurrent task limit", async () => {
  const runtime = createZBehaviorRuntime({
    actions: [{ name: "slowFlow", steps: [{ kind: "wait", milliseconds: 35 }] }],
    tasks: [{ name: "slowTask", action: "slowFlow" }],
    elements: ["waitButton"],
    works: [{ elementId: "waitButton", task: "slowTask" }],
    activities: [{ elementId: "waitButton", trigger: "click", task: "slowTask" }]
  }, { navigate: () => undefined }, { maxConcurrentTasks: 1 });
  const first = runtime.dispatch("waitButton", "click");
  const second = await runtime.dispatch("waitButton", "click");
  assert.equal(second[0].code, "Z4001");
  assert.equal((await first)[0].status, "success");
});

test("behavior runtime supports cancellation through AbortSignal-aware capabilities", async () => {
  const runtime = createZBehaviorRuntime({
    actions: [{ name: "longFlow", steps: [{ kind: "call capability", capability: "longTask", input: null }] }],
    tasks: [{ name: "longTask", action: "longFlow" }],
    elements: ["runButton"],
    works: [{ elementId: "runButton", task: "longTask" }],
    activities: [{ elementId: "runButton", trigger: "click", task: "longTask" }]
  }, {
    navigate: () => undefined,
    capabilities: {
      longTask: (_input, signal) => new Promise((resolve, reject) => {
        if (signal.aborted) return reject(new Error("cancelled"));
        signal.addEventListener("abort", () => reject(new Error("cancelled")), { once: true });
      })
    }
  });
  const pending = runtime.dispatch("runButton", "click");
  runtime.cancelAll();
  assert.deepEqual(await pending, [{ status: "cancelled", task: "longTask" }]);
});

test("behavior runtime rejects unsupported event triggers", () => {
  assert.throws(() => createZBehaviorRuntime({
    actions: [], tasks: [], works: [],
    elements: ["buttonOne"],
    activities: [{ elementId: "buttonOne", trigger: "load", task: "missingTask" }]
  }, { navigate: () => undefined }), ZBehaviorConfigurationError);
});

test("behavior runtime redacts trusted adapter exception details", async () => {
  const runtime = createZBehaviorRuntime({
    actions: [{ name: "privateFlow", steps: [{ kind: "call capability", capability: "privateService", input: null }] }],
    tasks: [{ name: "privateTask", action: "privateFlow" }],
    elements: ["privateButton"],
    works: [{ elementId: "privateButton", task: "privateTask" }],
    activities: [{ elementId: "privateButton", trigger: "click", task: "privateTask" }]
  }, {
    navigate: () => undefined,
    capabilities: { privateService: () => { throw new Error("private-token-should-not-leak"); } }
  });
  const result = await runtime.dispatch("privateButton", "click");
  assert.equal(result[0].status, "error");
  assert.equal(result[0].message.includes("private-token-should-not-leak"), false);
});

test("act changer navigates only after the assigned act-as task succeeds", async () => {
  const navigated = [];
  const runtime = createZBehaviorRuntime({
    actions: [{ name: "collectFlow", steps: [{ kind: "set state", key: "collected", value: true }] }],
    tasks: [{ name: "collectTask", action: "collectFlow" }],
    elements: ["loginForm"], pages: ["home"],
    works: [{ elementId: "loginForm", task: "collectTask" }],
    activities: [{ elementId: "loginForm", trigger: "click", task: "collectTask" }],
    roles: [{ description: "input collector and database sender" }],
    transitions: [{ afterTask: "collectTask", page: "home" }]
  }, { navigate: page => { navigated.push(page); } });
  const result = await runtime.dispatch("loginForm", "click");
  assert.equal(result[0].status, "success");
  assert.equal(runtime.getState().collected, true);
  assert.deepEqual(navigated, ["home"]);
  assert.equal(runtime.getRoles()[0].description, "input collector and database sender");
});

test("act changer does not navigate after a failed task", async () => {
  const navigated = [];
  const runtime = createZBehaviorRuntime({
    actions: [{ name: "failFlow", steps: [{ kind: "call capability", capability: "missingService", input: null }] }],
    tasks: [{ name: "failTask", action: "failFlow" }],
    elements: ["submitButton"], pages: ["home"],
    works: [{ elementId: "submitButton", task: "failTask" }],
    activities: [{ elementId: "submitButton", trigger: "click", task: "failTask" }],
    transitions: [{ afterTask: "failTask", page: "home" }]
  }, { navigate: page => { navigated.push(page); } });
  const result = await runtime.dispatch("submitButton", "click");
  assert.equal(result[0].status, "error");
  assert.deepEqual(navigated, []);
});

test("behavior runtime rejects navigation to the private secrets page", () => {
  assert.throws(() => createZBehaviorRuntime({
    actions: [{ name: "badFlow", steps: [{ kind: "navigate", page: "secrets" }] }],
    tasks: [{ name: "badTask", action: "badFlow" }],
    works: [], activities: []
  }, { navigate: () => undefined }), ZBehaviorConfigurationError);
});

test("multi-file resolver loads cyclic page references once", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "z-project-cycle-"));
  try {
    await fs.writeFile(path.join(root, "index.z"), "file:#home.", "utf8");
    await fs.writeFile(path.join(root, "home.z"), "file:#index.", "utf8");
    const project = await loadZProject(root);
    assert.equal(project.ok, true);
    assert.equal(project.files.size, 2);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("multi-file resolver enforces exact case-sensitive page names", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "z-project-case-"));
  try {
    await fs.writeFile(path.join(root, "index.z"), "file:#Home.", "utf8");
    await fs.writeFile(path.join(root, "home.z"), "div...\ndiv...", "utf8");
    const project = await loadZProject(root);
    assert.equal(project.ok, false);
    assert.ok(project.diagnostics.some(item => item.code === "Z3013"));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("multi-file resolver enforces the per-file source size limit", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "z-project-size-"));
  try {
    await fs.writeFile(path.join(root, "index.z"), " ".repeat(2 * 1024 * 1024 + 1), "utf8");
    const project = await loadZProject(root);
    assert.equal(project.ok, false);
    assert.ok(project.diagnostics.some(item => item.code === "Z3013"));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("behavior runtime refuses undeclared navigation targets", () => {
  assert.throws(() => createZBehaviorRuntime({
    actions: [{ name: "goFlow", steps: [{ kind: "navigate", page: "unlistedPage" }] }],
    tasks: [{ name: "goTask", action: "goFlow" }],
    works: [], activities: [], pages: []
  }, { navigate: () => undefined }), ZBehaviorConfigurationError);
});

test("behavior runtime refuses work bindings to undeclared elements", () => {
  assert.throws(() => createZBehaviorRuntime({
    actions: [{ name: "noop", steps: [] }],
    tasks: [{ name: "noopTask", action: "noop" }],
    elements: [],
    works: [{ elementId: "missingElement", task: "noopTask" }],
    activities: []
  }, { navigate: () => undefined }), ZBehaviorConfigurationError);
});

test("behavior runtime requires act-as element roles to exist in the symbol table", () => {
  assert.throws(() => createZBehaviorRuntime({
    actions: [], tasks: [], elements: [], works: [], activities: [],
    roles: [{ targetId: "missingElement", description: "form collector" }]
  }, { navigate: () => undefined }), ZBehaviorConfigurationError);
});

test("semantic analysis compiles the approved act-as and act-changer declarations", () => {
  const parsed = parseZSource(`div...
  id: loginPage.
  act as: input collector and database sender.
  act changer: complete act as then load #home.z.
div...`, "login.z");
  const semantic = analyzeZDocument(parsed.ast);
  assert.equal(semantic.diagnostics.length, 0);
  assert.deepEqual(semantic.roles.map(item => item.description), ["input collector and database sender"]);
  assert.equal(semantic.roles[0].targetId, "loginPage");
  assert.deepEqual(semantic.pageTransitions.map(item => item.page), ["home"]);
  assert.deepEqual(semantic.pageReferences.map(item => item.name), ["home"]);
});

test("semantic analysis rejects an unsupported or unsafe act-changer target", () => {
  const parsed = parseZSource("act changer: complete act as then load #secrets.z.");
  const semantic = analyzeZDocument(parsed.ast);
  assert.ok(semantic.diagnostics.some(item => item.code === "Z3008"));
  assert.equal(semantic.pageTransitions.length, 0);
});

test("project resolver includes the act-changer destination page", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "z-project-transition-"));
  try {
    await fs.writeFile(path.join(root, "index.z"), "act changer: complete act as then load #home.z.", "utf8");
    await fs.writeFile(path.join(root, "home.z"), "div...\ndiv...", "utf8");
    const project = await loadZProject(root);
    assert.equal(project.ok, true);
    assert.equal(project.files.has("home"), true);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});


test("project resolver retains the exact source text for Explorer editing", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "z-project-source-"));
  try {
    const source = "div..." + String.fromCharCode(10) + "  text: Explorer source." + String.fromCharCode(10) + "div...";
    await fs.writeFile(path.join(root, "index.z"), source, "utf8");
    const project = await loadZProject(root);
    assert.equal(project.ok, true);
    assert.equal(project.files.get("index").source, source);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});


test("behavior compiler lowers approved work/task/action/activity declarations into runtime IR", () => {
  const source = `div...
  button..
    id: loginbtn.
    act as: input collector and database sender.
    act changer: complete act as then load #home.z.
  button..
div...
work: element:#loginbtn task:#loginTask.
task: #loginTask action:#loginAction.
action: #loginAction set state loggedIn true.
action: #loginAction wait 1.
activity: element:#loginbtn on click task:#loginTask.`;
  const parsed = parseZSource(source, "index.z");
  const semantic = analyzeZDocument(parsed.ast);
  const lowered = lowerZBehavior(parsed.ast, semantic, ["index", "home"]);
  assert.equal(parsed.ok, true);
  assert.equal(semantic.diagnostics.length, 0);
  assert.equal(lowered.ok, true, JSON.stringify(lowered.diagnostics));
  assert.deepEqual(lowered.program.works, [{ elementId: "loginbtn", task: "loginTask" }]);
  assert.deepEqual(lowered.program.tasks, [{ name: "loginTask", action: "loginAction" }]);
  assert.deepEqual(lowered.program.actions[0].steps, [
    { kind: "set state", key: "loggedIn", value: true },
    { kind: "wait", milliseconds: 1 }
  ]);
  assert.deepEqual(lowered.program.activities, [{ elementId: "loginbtn", trigger: "click", task: "loginTask" }]);
  assert.deepEqual(lowered.program.transitions, [{ afterTask: "loginTask", page: "home" }]);
  const navigated = [];
  const runtime = createZBehaviorRuntime(lowered.program, { navigate: page => navigated.push(page) });
  return runtime.dispatch("loginbtn", "click").then(result => {
    assert.equal(result[0].status, "success");
    assert.equal(runtime.getState().loggedIn, true);
    assert.deepEqual(navigated, ["home"]);
  });
});

test("behavior lowering rejects unbound activities and malformed action steps", () => {
  const parsed = parseZSource(`button..
  id: submitBtn.
button..
activity: element:#submitBtn on click task:#missingTask.
action: #badFlow execute javascript alert(1).`);
  const semantic = analyzeZDocument(parsed.ast);
  const lowered = lowerZBehavior(parsed.ast, semantic);
  assert.equal(lowered.ok, false);
  assert.ok(lowered.diagnostics.some(item => item.code === "Z5006"));
  assert.ok(lowered.diagnostics.some(item => item.code === "Z5009"));
});

test("behavior lowering rejects arbitrary API capability input that is not JSON", () => {
  const parsed = parseZSource("action: #saveFlow call capability saveRecord input not-json.");
  const lowered = lowerZBehavior(parsed.ast, analyzeZDocument(parsed.ast));
  assert.equal(lowered.ok, false);
  assert.ok(lowered.diagnostics.some(item => item.code === "Z5006"));
});


test("project resolver includes pages referenced by lowered action navigation steps", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "z-project-action-nav-"));
  try {
    await fs.writeFile(path.join(root, "index.z"), [
      "task: #goTask action:#goAction.",
      "action: #goAction navigate #home."
    ].join(String.fromCharCode(10)), "utf8");
    await fs.writeFile(path.join(root, "home.z"), "div..." + String.fromCharCode(10) + "div...", "utf8");
    const project = await loadZProject(root);
    assert.equal(project.ok, true);
    assert.equal(project.files.has("home"), true);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});


test("Supabase adapter accepts only HTTPS Supabase project origins", () => {
  assert.equal(validateSupabaseProjectUrl("https://example.supabase.co").hostname, "example.supabase.co");
  for (const url of [
    "http://example.supabase.co",
    "https://example.supabase.co.evil.test",
    "https://127.0.0.1",
    "https://user:pass@example.supabase.co",
    "https://example.supabase.co/private"
  ]) assert.throws(() => validateSupabaseProjectUrl(url));
});

test("Supabase adapter performs a bounded filtered select with publishable credentials", async () => {
  let captured;
  const result = await executeSupabaseQuery({
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test"
  }, {
    operation: "select", table: "profiles", columns: ["id", "display_name"],
    filters: { active: true, display_name: "Siam" }, limit: 10
  }, new AbortController().signal, async (url, init) => {
    captured = { url: String(url), init };
    return new Response(JSON.stringify([{ id: 1, display_name: "Siam" }]), { status: 200 });
  });
  assert.deepEqual(result, [{ id: 1, display_name: "Siam" }]);
  assert.equal(captured.init.method, "GET");
  assert.equal(captured.init.redirect, "error");
  assert.equal(captured.init.headers.apikey, "sb_publishable_test");
  assert.equal(captured.init.headers.Authorization, undefined);
  assert.equal(new URL(captured.url).searchParams.get("active"), "eq.true");
  assert.equal(new URL(captured.url).searchParams.get("display_name"), 'eq."Siam"');
});

test("Supabase adapter refuses privileged service-role credentials", async () => {
  const payload = Buffer.from(JSON.stringify({ role: "service_role" })).toString("base64url");
  const serviceRole = "eyJhbGciOiJub25lIn0." + payload + ".signature";
  await assert.rejects(() => executeSupabaseQuery({
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_ANON_KEY: serviceRole
  }, { operation: "select", table: "profiles" }, new AbortController().signal, async () => {
    throw new Error("must not make request");
  }), /service_role/);
});

test("Supabase adapter requires explicit filters for destructive mutations", async () => {
  await assert.rejects(() => executeSupabaseQuery({
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test"
  }, { operation: "delete", table: "profiles" }, new AbortController().signal), /at least one explicit filter/);
});

test("Supabase adapter rejects redirects and non-success HTTP responses", async () => {
  await assert.rejects(() => executeSupabaseQuery({
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test"
  }, { operation: "select", table: "profiles" }, new AbortController().signal, async () =>
    new Response("forbidden", { status: 403 })
  ), /HTTP 403/);
});


test("behavior lowering preserves a valid Supabase capability payload as typed JSON input", () => {
  const parsed = parseZSource('action: #dbFlow call capability supabaseQuery input {"operation":"select","table":"profiles","limit":10}.');
  const lowered = lowerZBehavior(parsed.ast, analyzeZDocument(parsed.ast));
  assert.equal(lowered.ok, true, JSON.stringify(lowered.diagnostics));
  assert.deepEqual(lowered.program.actions[0].steps[0], {
    kind: "call capability",
    capability: "supabaseQuery",
    input: { operation: "select", table: "profiles", limit: 10 }
  });
});


test("Supabase Auth signs in and returns only the minimal user summary with the refreshable session", async () => {
  let request;
  const session = { access_token: "access.jwt.token", refresh_token: "refresh-secret", expires_in: 3600, user: { id: "user-1", email: "siam@example.com" } };
  const result = await executeSupabaseAuth({
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test"
  }, "signIn", { email: "siam@example.com", password: "never-log-this" }, null, async (url, init) => {
    request = { url: String(url), init };
    return new Response(JSON.stringify(session), { status: 200 });
  });
  assert.equal(request.url, "https://example.supabase.co/auth/v1/token?grant_type=password");
  assert.equal(request.init.method, "POST");
  assert.equal(request.init.headers.apikey, "sb_publishable_test");
  assert.deepEqual(JSON.parse(request.init.body), { email: "siam@example.com", password: "never-log-this" });
  assert.equal(result.session.refresh_token, "refresh-secret");
  assert.deepEqual(result.user, { id: "user-1", email: "siam@example.com" });
  assert.equal(result.needsEmailConfirmation, false);
});

test("Supabase Auth signup supports email-confirmation-required projects without fabricating a session", async () => {
  const result = await executeSupabaseAuth({
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test"
  }, "signUp", { email: "new@example.com", password: "long-enough", codeChallenge: "A".repeat(43), redirectTo: "zstudio://auth/callback?flow=abcdefghijklmnopqrstuvwx" }, null, async (url, init) => {
    const target = new URL(String(url));
    assert.equal(target.searchParams.get("code_challenge"), null);
    assert.equal(target.searchParams.get("redirect_to"), "zstudio://auth/callback?flow=abcdefghijklmnopqrstuvwx");
    assert.deepEqual(JSON.parse(init.body), { email: "new@example.com", password: "long-enough", code_challenge: "A".repeat(43), code_challenge_method: "s256" });
    return new Response(JSON.stringify({ user: { id: "user-2", email: "new@example.com" }, session: null }), { status: 200 });
  });
  assert.equal(result.session, null);
  assert.deepEqual(result.user, { id: "user-2", email: "new@example.com" });
  assert.equal(result.needsEmailConfirmation, true);
});

test("Supabase Auth refresh exchanges the saved refresh token and signout is scoped to this device", async () => {
  let refreshRequest;
  const secrets = { SUPABASE_URL: "https://example.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test" };
  const current = { access_token: "old-access", refresh_token: "old-refresh", expires_at: 1 };
  const refreshed = await executeSupabaseAuth(secrets, "refresh", undefined, current, async (url, init) => {
    refreshRequest = { url: String(url), init };
    return new Response(JSON.stringify({ access_token: "new-access", refresh_token: "new-refresh", expires_in: 3600, user: { id: "user-1", email: "siam@example.com" } }), { status: 200 });
  });
  assert.equal(refreshRequest.url, "https://example.supabase.co/auth/v1/token?grant_type=refresh_token");
  assert.deepEqual(JSON.parse(refreshRequest.init.body), { refresh_token: "old-refresh" });
  assert.equal(refreshed.session.access_token, "new-access");
  let logoutRequest;
  const signedOut = await executeSupabaseAuth(secrets, "signOut", undefined, refreshed.session, async (url, init) => {
    logoutRequest = { url: String(url), init };
    return new Response(null, { status: 204 });
  });
  assert.equal(logoutRequest.url, "https://example.supabase.co/auth/v1/logout?scope=local");
  assert.equal(logoutRequest.init.headers.Authorization, "Bearer new-access");
  assert.equal(signedOut.session, null);
});

test("Supabase Auth rejects privileged API keys and malformed credentials before network access", async () => {
  let called = false;
  const payload = Buffer.from(JSON.stringify({ role: "service_role" })).toString("base64url");
  const serviceRole = "eyJhbGciOiJub25lIn0." + payload + ".signature";
  await assert.rejects(() => executeSupabaseAuth({
    SUPABASE_URL: "https://example.supabase.co", SUPABASE_ANON_KEY: serviceRole
  }, "signIn", { email: "siam@example.com", password: "password" }, null, async () => {
    called = true; return new Response("{}", { status: 200 });
  }), /privileged keys are prohibited/);
  await assert.rejects(() => executeSupabaseAuth({
    SUPABASE_URL: "https://example.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test"
  }, "signIn", { email: "not-an-email", password: "password" }, null, async () => {
    called = true; return new Response("{}", { status: 200 });
  }), /valid email address/);
  assert.equal(called, false);
});


test("Supabase PKCE verifier uses SHA-256 and OAuth URL pins provider, callback and S256", () => {
  const pair = createSupabasePkcePair();
  assert.match(pair.verifier, /^[A-Za-z0-9_-]{43}$/);
  assert.match(pair.challenge, /^[A-Za-z0-9_-]{43}$/);
  const url = new URL(createSupabaseOAuthUrl({
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test"
  }, "google", "zstudio://auth/callback?flow=abcdefghijklmnopqrstuvwx", pair.challenge));
  assert.equal(url.origin, "https://example.supabase.co");
  assert.equal(url.pathname, "/auth/v1/authorize");
  assert.equal(url.searchParams.get("provider"), "google");
  assert.equal(url.searchParams.get("code_challenge"), pair.challenge);
  assert.equal(url.searchParams.get("code_challenge_method"), "s256");
  assert.equal(url.searchParams.get("redirect_to"), "zstudio://auth/callback?flow=abcdefghijklmnopqrstuvwx");
});

test("Supabase PKCE callback exchange posts one-time code and verifier and rejects malformed inputs", async () => {
  let request;
  const result = await executeSupabaseAuth({
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test"
  }, "exchangeCode", { code: "one-time-auth-code", verifier: "v".repeat(43) }, null, async (url, init) => {
    request = { url: String(url), init };
    return new Response(JSON.stringify({ access_token: "pkce-access", refresh_token: "pkce-refresh", expires_in: 3600, user: { id: "pkce-user", email: "oauth@example.com" } }), { status: 200 });
  });
  assert.equal(request.url, "https://example.supabase.co/auth/v1/token?grant_type=pkce");
  assert.deepEqual(JSON.parse(request.init.body), { auth_code: "one-time-auth-code", code_verifier: "v".repeat(43) });
  assert.equal(result.user.id, "pkce-user");
  await assert.rejects(() => executeSupabaseAuth({
    SUPABASE_URL: "https://example.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test"
  }, "exchangeCode", { code: "short", verifier: "bad" }, null, async () => new Response("{}", { status: 200 })), /Invalid or missing PKCE/);
});

test("Supabase OAuth rejects unsupported providers and non-Z-Studio callback URLs", () => {
  const secrets = { SUPABASE_URL: "https://example.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test" };
  assert.throws(() => createSupabaseOAuthUrl(secrets, "unknown-provider", "zstudio://auth/callback", "A".repeat(43)), /Unsupported OAuth provider/);
  assert.throws(() => createSupabaseOAuthUrl(secrets, "google", "https://attacker.example/callback", "A".repeat(43)), /Invalid Z Studio OAuth callback/);
});

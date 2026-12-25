const test = require("node:test");
const assert = require("node:assert/strict");
const { parseZSource } = require("../.test-dist/parser.js");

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

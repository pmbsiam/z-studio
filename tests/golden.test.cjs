const test = require("node:test");
const assert = require("node:assert/strict");
const { parseZSource } = require("../.test-dist/compiler/parser.js");
const { analyzeZDocument } = require("../.test-dist/compiler/semantic.js");

function normalized(node) {
  if (node.kind === "property") return { kind: node.kind, name: node.name, value: node.value };
  return {
    kind: node.kind,
    name: node.name,
    dotDepth: node.dotDepth,
    properties: node.properties.map(normalized),
    children: node.children.map(normalized)
  };
}

test("Z structural golden: nested tags and Unicode values", () => {
  const source = `div...
  button..
    id: loginButton.
    text: স্বাগতম PMB SIAM.
  button..
div...`;
  const result = parseZSource(source, "golden-nested.z");
  assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
  assert.deepEqual(result.ast.body.map(normalized), [{
    kind: "element",
    name: "div",
    dotDepth: 3,
    properties: [],
    children: [{
      kind: "element",
      name: "button",
      dotDepth: 2,
      properties: [
        { kind: "property", name: "id", value: "loginButton" },
        { kind: "property", name: "text", value: "স্বাগতম PMB SIAM" }
      ],
      children: []
    }]
  }]);
});

test("Z structural golden: indentation does not affect nesting", () => {
  const indented = parseZSource("div...\n  button..\n    text: Login.\n  button..\ndiv...");
  const flat = parseZSource("div...\nbutton..\ntext: Login.\nbutton..\ndiv...");
  assert.equal(indented.ok, true);
  assert.equal(flat.ok, true);
  assert.deepEqual(flat.ast.body.map(normalized), indented.ast.body.map(normalized));
});

test("Z structural golden: mandatory terminator and exact closing pair", () => {
  const missingPeriod = parseZSource("div...\n  color: red\n  div...");
  const mismatchedClose = parseZSource("div...\n  button..\n  span..\ndiv...");
  assert.equal(missingPeriod.ok, false);
  assert.ok(missingPeriod.diagnostics.some(d => d.code === "Z1002"));
  assert.equal(mismatchedClose.ok, false);
  assert.ok(mismatchedClose.diagnostics.some(d => d.code === "Z2001"));
});

test("Z semantic golden: property order independence and last declaration wins", () => {
  const first = parseZSource(`button..
  width: 120px.
  color: blue.
  width: 140px.
  id: launchButton.
button..`);
  const second = parseZSource(`button..
  id: launchButton.
  color: blue.
  width: 140px.
button..`);
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  const a = analyzeZDocument(first.ast);
  const b = analyzeZDocument(second.ast);
  assert.equal(a.effectiveProperties.get("launchButton").get("width").value, "140px");
  assert.equal(a.effectiveProperties.get("launchButton").get("color").value, b.effectiveProperties.get("launchButton").get("color").value);
  assert.equal(a.effectiveProperties.get("launchButton").get("width").value, b.effectiveProperties.get("launchButton").get("width").value);
});

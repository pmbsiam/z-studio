const test = require("node:test");
const assert = require("node:assert/strict");
const { validateZExpression } = require("../.test-dist/compiler/expression-types.js");

const at = { file: "types.z", line: 1, column: 1, offset: 0 };
const literal = value => ({ kind: "literal", value, location: at });
const reference = name => ({ kind: "reference", name, location: at });
const binary = (operator, left, right) => ({ kind: "binary", operator, left, right, location: at });

test("Z expression checker infers numeric arithmetic and text concatenation", () => {
  const numeric = validateZExpression(binary("add", literal(20), literal(22)), new Map());
  assert.equal(numeric.type, "number");
  assert.deepEqual(numeric.diagnostics, []);

  const text = validateZExpression(binary("concatenate", literal("PMB "), literal("SIAM")), new Map());
  assert.equal(text.type, "string");
  assert.deepEqual(text.diagnostics, []);
});

test("Z expression checker rejects mixed arithmetic, implicit coercion and division by zero", () => {
  const mixed = validateZExpression(binary("+", literal(1), literal("2")), new Map());
  assert.ok(mixed.diagnostics.some(item => item.code === "Z3205"));

  const zero = validateZExpression(binary("/", literal(10), literal(0)), new Map());
  assert.ok(zero.diagnostics.some(item => item.code === "Z3214"));
});

test("Z expression checker resolves record members and typed list/map indexes", () => {
  const env = new Map([
    ["profile", { kind: "record", fields: { displayName: { kind: "primitive", name: "string" } } }],
    ["scores", { kind: "list", element: { kind: "primitive", name: "number" } }],
    ["settings", { kind: "map", key: "string", value: { kind: "primitive", name: "boolean" } }]
  ]);
  const member = validateZExpression({ kind: "member", target: reference("profile"), name: "displayName", location: at }, env);
  assert.equal(member.type, "string");
  const listIndex = validateZExpression({ kind: "index", target: reference("scores"), index: literal(0), location: at }, env);
  assert.equal(listIndex.type, "number");
  const mapIndex = validateZExpression({ kind: "index", target: reference("settings"), index: literal("darkMode"), location: at }, env);
  assert.equal(mapIndex.type, "boolean");
});

test("Z expression checker does not implicitly unwrap nullable values", () => {
  const env = new Map([["maybeCount", { kind: "nullable", value: { kind: "primitive", name: "number" } }]]);
  const result = validateZExpression(binary("+", reference("maybeCount"), literal(1)), env);
  assert.ok(result.diagnostics.some(item => item.code === "Z3205"));
  const equality = validateZExpression(binary("equal", literal(null), reference("maybeCount")), env);
  assert.equal(equality.type, "boolean");
  assert.deepEqual(equality.diagnostics, []);
});

test("Z expression checker reports unknown symbols and malformed type metadata", () => {
  const unknown = validateZExpression(reference("missingValue"), new Map());
  assert.ok(unknown.diagnostics.some(item => item.code === "Z3203"));
  const malformed = validateZExpression(reference("brokenValue"), new Map([
    ["brokenValue", { kind: "primitive", name: "not-a-type" }]
  ]));
  assert.ok(malformed.diagnostics.some(item => item.code === "Z3212"));
});

test("Z expression checker detects cyclic trees and cyclic type metadata", () => {
  const cyclicExpression = { kind: "group", location: at };
  cyclicExpression.expression = cyclicExpression;
  const expressionResult = validateZExpression(cyclicExpression, new Map());
  assert.ok(expressionResult.diagnostics.some(item => item.code === "Z3211"));

  const cyclicType = { kind: "nullable" };
  cyclicType.value = cyclicType;
  const typeResult = validateZExpression(reference("cyclicValue"), new Map([["cyclicValue", cyclicType]]));
  assert.ok(typeResult.diagnostics.some(item => item.code === "Z3212"));
});

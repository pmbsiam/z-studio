import type { ZDiagnostic, ZPosition } from "./types";

/**
 * Compiler-internal types. These names are deliberately not Z source-language
 * spellings: the author-approved source declarations and operator tokens are
 * still being specified.
 */
export type ZPrimitiveType =
  | "string" | "number" | "boolean" | "dateTime"
  | "binary" | "file" | "null" | "unknown";

export type ZType =
  | { kind: "primitive"; name: ZPrimitiveType }
  | { kind: "nullable"; value: ZType }
  | { kind: "list"; element: ZType }
  | { kind: "map"; key: "string"; value: ZType }
  | { kind: "record"; fields: Readonly<Record<string, ZType>> };

export type ZValueType = ZPrimitiveType | "object" | "collection" | "nullable";
export type ZExpression =
  | { kind: "literal"; value: string | number | boolean | null; location: ZPosition }
  | { kind: "reference"; name: string; location: ZPosition }
  | { kind: "group"; expression: ZExpression; location: ZPosition }
  | { kind: "unary"; operator: "+" | "-" | "not"; operand: ZExpression; location: ZPosition }
  | { kind: "binary"; operator:
      | "+" | "-" | "*" | "/" | "%"
      | "add" | "subtract" | "multiply" | "divide" | "remainder" | "concatenate"
      | "equal" | "notEqual" | "lessThan" | "lessThanOrEqual"
      | "greaterThan" | "greaterThanOrEqual" | "and" | "or";
      left: ZExpression; right: ZExpression; location: ZPosition }
  | { kind: "member"; target: ZExpression; name: string; location: ZPosition }
  | { kind: "index"; target: ZExpression; index: ZExpression; location: ZPosition };

export type ZExpressionResult = {
  /** Compatibility summary for existing callers. */
  type: ZValueType;
  /** Full inferred type for compiler passes that need collection/record detail. */
  inferredType: ZType;
  diagnostics: ZDiagnostic[];
};

type EnvironmentType = ZType | ZValueType;
const MAX_NODES = 4096;
const MAX_DEPTH = 128;
const IDENTIFIER = /^[A-Za-z][A-Za-z0-9]*$/;

function primitive(name: ZPrimitiveType): ZType {
  return { kind: "primitive", name };
}
function issue(code: string, message: string, at: ZPosition): ZDiagnostic {
  return {
    code, severity: "error", message, start: at,
    end: { ...at, column: at.column + 1, offset: at.offset + 1 }
  };
}
function normalizeType(type: EnvironmentType, depth = 0, active = new WeakSet<object>()): ZType {
  if (typeof type === "string") {
    if (type === "object") return { kind: "record", fields: {} };
    if (type === "collection") return { kind: "list", element: primitive("unknown") };
    if (type === "nullable") return { kind: "nullable", value: primitive("unknown") };
    if (["string", "number", "boolean", "dateTime", "binary", "file", "null", "unknown"].includes(type)) {
      return primitive(type as ZPrimitiveType);
    }
    throw new TypeError("Unknown primitive type metadata");
  }
  if (!type || typeof type !== "object" || depth > 32 || active.has(type)) {
    throw new TypeError("Malformed or cyclic type metadata");
  }
  active.add(type);
  try {
    switch (type.kind) {
      case "primitive":
        if (!["string", "number", "boolean", "dateTime", "binary", "file", "null", "unknown"].includes(type.name)) {
          throw new TypeError("Unknown primitive type metadata");
        }
        return primitive(type.name);
      case "nullable":
        return { kind: "nullable", value: normalizeType(type.value, depth + 1, active) };
      case "list":
        return { kind: "list", element: normalizeType(type.element, depth + 1, active) };
      case "map":
        if (type.key !== "string") throw new TypeError("Map keys must be text");
        return { kind: "map", key: "string", value: normalizeType(type.value, depth + 1, active) };
      case "record": {
        if (!type.fields || typeof type.fields !== "object" || Array.isArray(type.fields)) {
          throw new TypeError("Malformed record fields");
        }
        const fields: Record<string, ZType> = Object.create(null);
        for (const key of Object.keys(type.fields)) {
          if (!IDENTIFIER.test(key)) throw new TypeError("Invalid record field name");
          fields[key] = normalizeType(type.fields[key], depth + 1, active);
        }
        return { kind: "record", fields };
      }
      default:
        throw new TypeError("Unknown structural type metadata");
    }
  } finally {
    active.delete(type);
  }
}
function summary(type: ZType): ZValueType {
  if (type.kind === "primitive") return type.name;
  if (type.kind === "nullable") return "nullable";
  if (type.kind === "list" || type.kind === "map") return "collection";
  return "object";
}
function isUnknown(type: ZType): boolean {
  return type.kind === "primitive" && type.name === "unknown";
}
function unwrapNullable(type: ZType): ZType | undefined {
  return type.kind === "nullable" ? type.value : undefined;
}
function sameType(a: ZType, b: ZType): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "primitive" && b.kind === "primitive") return a.name === b.name;
  if (a.kind === "nullable" && b.kind === "nullable") return sameType(a.value, b.value);
  if (a.kind === "list" && b.kind === "list") return sameType(a.element, b.element);
  if (a.kind === "map" && b.kind === "map") return sameType(a.value, b.value);
  if (a.kind === "record" && b.kind === "record") {
    const ak = Object.keys(a.fields).sort();
    const bk = Object.keys(b.fields).sort();
    return ak.length === bk.length && ak.every((key, i) => key === bk[i] && sameType(a.fields[key], b.fields[key]));
  }
  return false;
}
function isNumeric(type: ZType): boolean {
  return type.kind === "primitive" && type.name === "number";
}
function isText(type: ZType): boolean {
  return type.kind === "primitive" && type.name === "string";
}
function isBoolean(type: ZType): boolean {
  return type.kind === "primitive" && type.name === "boolean";
}
function literalNumber(expression: ZExpression): number | undefined {
  if (expression.kind === "literal" && typeof expression.value === "number") return expression.value;
  if (expression.kind === "group") return literalNumber(expression.expression);
  if (expression.kind === "unary" && (expression.operator === "-" || expression.operator === "+")) {
    const value = literalNumber(expression.operand);
    return value === undefined ? undefined : expression.operator === "-" ? -value : value;
  }
  return undefined;
}

/**
 * Type-checks an internal expression tree. It does not parse source text and
 * therefore does not establish or imply any new author-facing Z grammar.
 * Unknown/nullability errors are intentionally conservative: no implicit
 * nullable unwrapping or lossy coercion is performed.
 */
export function validateZExpression(
  expression: ZExpression,
  environment: ReadonlyMap<string, EnvironmentType>
): ZExpressionResult {
  const diagnostics: ZDiagnostic[] = [];
  const active = new WeakSet<object>();
  let visited = 0;

  const fail = (code: string, message: string, at: ZPosition): ZType => {
    diagnostics.push(issue(code, message, at));
    return primitive("unknown");
  };

  const visit = (node: ZExpression, depth: number): ZType => {
    if (!node || typeof node !== "object") {
      return fail("Z3200", "Malformed expression node.", { file: "<expression>", line: 1, column: 1, offset: 0 });
    }
    if (depth > MAX_DEPTH || ++visited > MAX_NODES) {
      return fail("Z3210", "Expression exceeds the compiler complexity limit.", node.location ?? { file: "<expression>", line: 1, column: 1, offset: 0 });
    }
    if (active.has(node)) return fail("Z3211", "Cyclic expression trees are invalid.", node.location);
    if (!node.location || typeof node.location.file !== "string"
      || !Number.isInteger(node.location.line) || node.location.line < 1
      || !Number.isInteger(node.location.column) || node.location.column < 1
      || !Number.isInteger(node.location.offset) || node.location.offset < 0) {
      return fail("Z3200", "Expression has an invalid source location.", { file: "<expression>", line: 1, column: 1, offset: 0 });
    }

    active.add(node);
    try {
      switch (node.kind) {
        case "literal":
          if (node.value === null) return primitive("null");
          if (typeof node.value === "string" || typeof node.value === "boolean") return primitive(typeof node.value as "string" | "boolean");
          if (typeof node.value === "number" && Number.isFinite(node.value)) return primitive("number");
          return fail("Z3201", "Expression literal must be a finite, supported scalar.", node.location);

        case "reference": {
          if (typeof node.name !== "string" || !IDENTIFIER.test(node.name)) {
            return fail("Z3202", "Invalid case-sensitive expression symbol.", node.location);
          }
          const type = environment.get(node.name);
          if (type === undefined) return fail("Z3203", 'Unknown expression symbol "' + node.name + '".', node.location);
          try { return normalizeType(type); }
          catch { return fail("Z3212", 'Invalid type metadata for symbol "' + node.name + '".', node.location); }
        }

        case "group":
          return visit(node.expression, depth + 1);

        case "unary": {
          const operand = visit(node.operand, depth + 1);
          if (isUnknown(operand)) return operand;
          if (node.operator === "+" || node.operator === "-") {
            if (!isNumeric(operand)) return fail("Z3204", "Unary arithmetic requires a non-null numeric operand.", node.location);
            return primitive("number");
          }
          if (node.operator === "not") {
            if (!isBoolean(operand)) return fail("Z3213", "Logical negation requires a non-null boolean operand.", node.location);
            return primitive("boolean");
          }
          return fail("Z3206", "Unsupported unary operation.", node.location);
        }

        case "binary": {
          const left = visit(node.left, depth + 1);
          const right = visit(node.right, depth + 1);
          if (isUnknown(left) || isUnknown(right)) return primitive("unknown");
          const op = node.operator;
          const arithmetic = op === "+" || op === "add" || op === "-" || op === "subtract"
            || op === "*" || op === "multiply" || op === "/" || op === "divide"
            || op === "%" || op === "remainder";
          if (arithmetic) {
            if ((op === "+" || op === "add") && isText(left) && isText(right)) return primitive("string");
            if (!isNumeric(left) || !isNumeric(right)) {
              return fail("Z3205", "Arithmetic requires numeric operands; text addition requires two text operands.", node.location);
            }
            if ((op === "/" || op === "divide" || op === "%" || op === "remainder") && literalNumber(node.right) === 0) {
              return fail("Z3214", "Division or remainder by zero is not allowed.", node.right.location);
            }
            return primitive("number");
          }
          if (op === "concatenate") {
            if (isText(left) && isText(right)) return primitive("string");
            return fail("Z3215", "Text concatenation requires two text operands.", node.location);
          }
          if (op === "and" || op === "or") {
            if (isBoolean(left) && isBoolean(right)) return primitive("boolean");
            return fail("Z3216", "Logical operations require two non-null boolean operands.", node.location);
          }
          if (op === "equal" || op === "notEqual") {
            if (sameType(left, right) || (left.kind === "primitive" && left.name === "null" && !!unwrapNullable(right))
              || (right.kind === "primitive" && right.name === "null" && !!unwrapNullable(left))) return primitive("boolean");
            return fail("Z3217", "Equality operands must have compatible types; implicit conversions are not performed.", node.location);
          }
          if (["lessThan", "lessThanOrEqual", "greaterThan", "greaterThanOrEqual"].includes(op)) {
            const ordered = (isNumeric(left) && isNumeric(right)) || (isText(left) && isText(right))
              || (left.kind === "primitive" && left.name === "dateTime" && right.kind === "primitive" && right.name === "dateTime");
            if (ordered) return primitive("boolean");
            return fail("Z3218", "Ordering comparisons require two numbers, two text values, or two date/time values.", node.location);
          }
          return fail("Z3206", "Unsupported binary operation.", node.location);
        }

        case "member": {
          const target = visit(node.target, depth + 1);
          if (isUnknown(target)) return target;
          if (!IDENTIFIER.test(node.name)) return fail("Z3219", "Invalid case-sensitive record field name.", node.location);
          if (target.kind !== "record") return fail("Z3220", "Member access requires a non-null record value.", node.location);
          const field = target.fields[node.name];
          if (!field) return fail("Z3221", 'Record has no field "' + node.name + '".', node.location);
          return field;
        }

        case "index": {
          const target = visit(node.target, depth + 1);
          const index = visit(node.index, depth + 1);
          if (isUnknown(target) || isUnknown(index)) return primitive("unknown");
          if (target.kind === "list" && isNumeric(index)) return target.element;
          if (target.kind === "map" && isText(index)) return target.value;
          return fail("Z3222", "List indexing requires a numeric index; map indexing requires a text key.", node.location);
        }
      }
      return fail("Z3206", "Unsupported expression node.", expression.location);
    } catch {
      return fail("Z3200", "Malformed expression node.", node.location);
    } finally {
      active.delete(node);
    }
  };

  const inferredType = visit(expression, 0);
  return { type: summary(inferredType), inferredType, diagnostics };
}

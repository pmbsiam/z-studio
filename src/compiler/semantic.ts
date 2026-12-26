import type { ZDiagnostic, ZDocument, ZElement, ZPosition, ZProperty } from "./types";

export type ZPageReference = { name: string; location: ZPosition };
export type ZRoleDeclaration = { targetId?: string; description: string; location: ZPosition };
export type ZPageTransitionDeclaration = { page: string; location: ZPosition };
export type ZSemanticResult = {
  diagnostics: ZDiagnostic[];
  symbols: Map<string, ZElement>;
  effectiveProperties: Map<string, Map<string, ZProperty>>;
  pageReferences: ZPageReference[];
  roles: ZRoleDeclaration[];
  pageTransitions: ZPageTransitionDeclaration[];
};

const IDENTIFIER = /^[A-Za-z][A-Za-z0-9]*$/;
const POSITION_VALUES = new Set(["left", "right", "top", "bottom", "center", "top left", "top right", "bottom left", "bottom right"]);
const DIMENSION = /^(?:\d+(?:\.\d+)?)(?:px|cm|in|%)?$/;
const CONDITIONAL_KEYWORDS = new Set(["if", "else", "elseif", "switch", "case", "when"]);
const CANONICAL_ELEMENTS = new Set(["div", "container", "button", "text", "h1", "h2", "h3", "p", "label", "span", "input", "image", "video", "audio", "receiving data", "sending data"]);
const CANONICAL_PROPERTIES = new Set(["id", "text", "value", "placeholder", "width", "height", "position", "time", "background", "color", "font size", "padding", "margin top", "margin bottom", "border radius", "arrangement", "orientation", "file", "act as", "act changer", "work", "task", "action", "activity", "api service", "format", "error", "click", "target", "api key", "secret", "password", "access token", "refresh token", "client secret", "private key", "service role key", "credential"]);

function issue(code: string, message: string, location: ZPosition): ZDiagnostic {
  return { code, severity: "error", message, start: location,
    end: { ...location, column: location.column + 1, offset: location.offset + 1 } };
}

function valueOf(property: ZProperty): string {
  const value = property.value.trim();
  if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
    return value.slice(1, -1);
  }
  return value;
}

export function analyzeZDocument(document: ZDocument): ZSemanticResult {
  const diagnostics: ZDiagnostic[] = [];
  const symbols = new Map<string, ZElement>();
  const effectiveProperties = new Map<string, Map<string, ZProperty>>();
  const pageReferences: ZPageReference[] = [];
  const roles: ZRoleDeclaration[] = [];
  const pageTransitions: ZPageTransitionDeclaration[] = [];

  const inspect = (property: ZProperty, owner?: ZElement): void => {
    if (CONDITIONAL_KEYWORDS.has(property.name.toLowerCase())) {
      diagnostics.push(issue("Z3015", "Conditional-language properties are not part of the Z language specification.", property.location));
    }
    if (CANONICAL_PROPERTIES.has(property.name.toLowerCase()) && !CANONICAL_PROPERTIES.has(property.name)) {
      diagnostics.push(issue("Z3017", "Property names are case-sensitive; use the exact lowercase spelling.", property.location));
    }
    const value = valueOf(property);
    if (property.name === "id") {
      if (!owner) diagnostics.push(issue("Z3007", "An element ID must be declared inside an element.", property.location));
      else if (!IDENTIFIER.test(value)) diagnostics.push(issue("Z3001", "Invalid element ID. Use an English letter followed by English letters or numbers.", property.location));
      else if (symbols.has(value)) diagnostics.push(issue("Z3002", `Duplicate element ID "${value}" in this page.`, property.location));
      else symbols.set(value, owner);
    }
    if ((property.name === "width" || property.name === "height") && !DIMENSION.test(value)) {
      diagnostics.push(issue("Z3003", `Invalid ${property.name}. Use a number, px, cm, in or %.`, property.location));
    }
    if (property.name === "position" && !POSITION_VALUES.has(value)) {
      diagnostics.push(issue("Z3004", "Unsupported position value. Use a documented position such as left, center, top right or bottom left.", property.location));
    }
    if (property.name === "file") {
      const match = /^#([A-Za-z][A-Za-z0-9]*)$/.exec(value);
      if (!match) diagnostics.push(issue("Z3005", "Page references must use file:#identifier.", property.location));
      else pageReferences.push({ name: match[1], location: property.location });
    }
    if (property.name === "act as") {
      if (value.length === 0 || value.length > 500) diagnostics.push(issue("Z3006", "The act-as role must contain 1–500 characters.", property.location));
    }
    if (property.name === "action") {
      const navigation = /^#[A-Za-z][A-Za-z0-9]*\s+navigate\s+#([A-Za-z][A-Za-z0-9]*)$/.exec(value);
      if (navigation) pageReferences.push({ name: navigation[1], location: property.location });
    }
    if (property.name === "act changer") {
      const match = /^complete act as then load #([A-Za-z][A-Za-z0-9]*)\.z$/.exec(value);
      if (!match || match[1].toLowerCase() === "secrets") {
        diagnostics.push(issue("Z3008", "Use the supported act-changer form: complete act as then load #page.z.", property.location));
      } else {
        pageReferences.push({ name: match[1], location: property.location });
        pageTransitions.push({ page: match[1], location: property.location });
      }
    }
    if (property.name === "error" && value.length === 0) {
      diagnostics.push(issue("Z3006", "The error declaration cannot be empty.", property.location));
    }
  };

  const visit = (element: ZElement): void => {
    if (CONDITIONAL_KEYWORDS.has(element.name.toLowerCase())) {
      diagnostics.push(issue("Z3015", "Conditional-language elements are not part of the Z language specification.", element.location));
    }
    if (CANONICAL_ELEMENTS.has(element.name.toLowerCase()) && !CANONICAL_ELEMENTS.has(element.name)) {
      diagnostics.push(issue("Z3016", "Element names are case-sensitive; use the canonical lowercase spelling.", element.location));
    }
    const own = new Map<string, ZProperty>();
    for (const property of element.properties) {
      own.set(property.name, property);
      inspect(property, element);
    }
    if (element.name === "receiving data" || element.name === "sending data") {
      for (const required of ["api service", "value", "format"]) {
        const declaration = own.get(required);
        if (!declaration || valueOf(declaration).length === 0) {
          diagnostics.push(issue("Z3009", "The " + element.name + " block requires a non-empty " + required + " declaration.", element.location));
        }
      }
      const format = own.get("format");
      if (format && !/^\.[A-Za-z0-9]{1,12}$/.test(valueOf(format))) {
        diagnostics.push(issue("Z3014", "Data format must be a dot-prefixed format identifier such as .json, .mp4 or .png.", format.location));
      }
    }
    const idProperty = own.get("id");
    const id = idProperty ? valueOf(idProperty) : undefined;
    if (id && IDENTIFIER.test(id)) effectiveProperties.set(id, own);
    const roleProperty = own.get("act as");
    if (roleProperty && valueOf(roleProperty).length > 0 && valueOf(roleProperty).length <= 500) {
      roles.push({ targetId: id && IDENTIFIER.test(id) ? id : undefined, description: valueOf(roleProperty), location: roleProperty.location });
    }
    for (const child of element.children) visit(child);
  };

  for (const node of document.body) {
    if (node.kind === "element") visit(node);
    else {
      inspect(node);
      if (node.name === "act as" && valueOf(node).length > 0 && valueOf(node).length <= 500) {
        roles.push({ description: valueOf(node), location: node.location });
      }
    }
  }

  return { diagnostics, symbols, effectiveProperties, pageReferences, roles, pageTransitions };
}

import type { ZDiagnostic, ZDocument, ZElement, ZPosition, ZProperty } from "./types";

export type ZPageReference = { name: string; location: ZPosition };
export type ZSemanticResult = {
  diagnostics: ZDiagnostic[];
  symbols: Map<string, ZElement>;
  effectiveProperties: Map<string, Map<string, ZProperty>>;
  pageReferences: ZPageReference[];
};

const IDENTIFIER = /^[A-Za-z][A-Za-z0-9]*$/;
const POSITION_VALUES = new Set(["left", "right", "top", "bottom", "center", "top left", "top right", "bottom left", "bottom right"]);
const DIMENSION = /^(?:auto|(?:\d+(?:\.\d+)?)(?:px|cm|in|%)?)$/;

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

  const inspect = (property: ZProperty, owner?: ZElement): void => {
    const value = valueOf(property);
    if (property.name === "id") {
      if (!owner) diagnostics.push(issue("Z3007", "An element ID must be declared inside an element.", property.location));
      else if (!IDENTIFIER.test(value)) diagnostics.push(issue("Z3001", "Invalid element ID. Use an English letter followed by English letters or numbers.", property.location));
      else if (symbols.has(value)) diagnostics.push(issue("Z3002", `Duplicate element ID "${value}" in this page.`, property.location));
      else symbols.set(value, owner);
    }
    if ((property.name === "width" || property.name === "height") && !DIMENSION.test(value)) {
      diagnostics.push(issue("Z3003", `Invalid ${property.name}. Use a number, px, cm, in, %, or auto.`, property.location));
    }
    if (property.name === "position" && !POSITION_VALUES.has(value)) {
      diagnostics.push(issue("Z3004", "Unsupported position value. Use a documented position such as left, center, top right or bottom left.", property.location));
    }
    if (property.name === "file") {
      const match = /^#([A-Za-z][A-Za-z0-9]*)$/.exec(value);
      if (!match) diagnostics.push(issue("Z3005", "Page references must use file:#identifier.", property.location));
      else pageReferences.push({ name: match[1], location: property.location });
    }
    if ((property.name === "act as" || property.name === "act changer" || property.name === "error") && value.length === 0) {
      diagnostics.push(issue("Z3006", `The "${property.name}" declaration cannot be empty.`, property.location));
    }
  };

  const visit = (element: ZElement): void => {
    const own = new Map<string, ZProperty>();
    for (const property of element.properties) {
      own.set(property.name, property);
      inspect(property, element);
    }
    const idProperty = own.get("id");
    const id = idProperty ? valueOf(idProperty) : undefined;
    if (id && IDENTIFIER.test(id)) effectiveProperties.set(id, own);
    for (const child of element.children) visit(child);
  };

  for (const node of document.body) {
    if (node.kind === "element") visit(node);
    else inspect(node);
  }

  return { diagnostics, symbols, effectiveProperties, pageReferences };
}

import { lexZSource, type ZLineToken } from "./lexer";
import type { ZCompileResult, ZDiagnostic, ZDocument, ZElement, ZPosition, ZProperty } from "./types";

function diagnostic(code: string, message: string, position: ZPosition): ZDiagnostic {
  return {
    code,
    severity: "error",
    message,
    start: position,
    end: { ...position, column: position.column + 1, offset: position.offset + 1 }
  };
}

const SENSITIVE_PROPERTY = /^(api key|secret|password|access token|refresh token|client secret|private key|service role key|credential)$/i;
const SECRET_PATTERNS = [
  /sk-[A-Za-z0-9_-]{16,}/,
  /gh[pousr]_[A-Za-z0-9]{20,}/,
  /AIza[0-9A-Za-z_-]{30,}/,
  /xox[baprs]-[A-Za-z0-9-]{10,}/,
  /AKIA[0-9A-Z]{16}/,
  /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/
];

function isCredentialReference(value: string): boolean {
  return /^(?:SECURE_CREDENTIAL_REFERENCE|secrets:#?[A-Za-z][A-Za-z0-9]*|env:#?[A-Za-z][A-Za-z0-9]*)$/.test(value.trim());
}

function cleanValue(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if ((first === "\"" && last === "\"") || (first === "'" && last === "'")) {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed;
}

export function parseZSource(source: string, file = "main.z"): ZCompileResult {
  const lexed = lexZSource(source, file);
  const diagnostics = [...lexed.diagnostics];
  const ast: ZDocument = { kind: "document", file, body: [] };
  const stack: ZElement[] = [];
  const ids = new Map<string, ZPosition>();
  const references: Array<{ id: string; location: ZPosition }> = [];

  const appendElement = (element: ZElement): void => {
    const parent = stack[stack.length - 1];
    if (parent) parent.children.push(element);
    else ast.body.push(element);
  };

  for (const token of lexed.tokens) {
    if (token.kind === "invalid") continue;

    if (token.kind === "property") {
      const property: ZProperty = {
        kind: "property",
        name: token.name,
        value: token.value.trim(),
        location: token.location
      };
      const owner = stack[stack.length - 1];
      if (owner) owner.properties.push(property);
      else ast.body.push(property);

      if (property.name === "id") {
        const id = cleanValue(property.value);
        if (!/^[A-Za-z][A-Za-z0-9]*$/.test(id)) {
          diagnostics.push(diagnostic("Z2003", "Element IDs must use English letters and numbers, starting with a letter.", token.location));
        } else {
          const previous = ids.get(id);
          if (previous) {
            diagnostics.push(diagnostic("Z2004", `Duplicate element ID "${id}" in this file. IDs are case-sensitive.`, token.location));
          } else {
            ids.set(id, token.location);
          }
        }
      }

      const credentialValue = cleanValue(property.value);
      for (const match of credentialValue.matchAll(/element:#([^\s,;]+)/g)) {
        const id = match[1];
        if (!/^[A-Za-z][A-Za-z0-9]*$/.test(id)) {
          diagnostics.push(diagnostic("Z2009", "Element references must use element:#identifier with a valid case-sensitive identifier.", token.location));
        } else {
          references.push({ id, location: token.location });
        }
      }
      if (["click", "target"].includes(property.name) && /^@[A-Za-z][A-Za-z0-9]*$/.test(credentialValue)) {
        diagnostics.push(diagnostic("Z2010", "The @ form is not an element reference. Use element:#identifier with the exact ID spelling.", token.location));
      }
      const containsKnownSecret = SECRET_PATTERNS.some(pattern => pattern.test(credentialValue));
      if ((SENSITIVE_PROPERTY.test(property.name) && !isCredentialReference(credentialValue)) || containsKnownSecret) {
        diagnostics.push(diagnostic("Z2007", "Possible hard-coded credential detected. Move private credentials to the trusted secrets.z/backend flow; the value is intentionally not shown.", token.location));
      }

      if (property.name === "file") {
        const reference = cleanValue(property.value);
        if (!/^#[A-Za-z][A-Za-z0-9]*$/.test(reference)) {
          diagnostics.push(diagnostic("Z2005", "File references must use file:#name and cannot contain paths or traversal segments.", token.location));
        }
      }
      continue;
    }

    const current = stack[stack.length - 1];
    if (current && token.dotDepth === current.dotDepth) {
      if (token.name !== current.name) {
        diagnostics.push(diagnostic("Z2001", `Mismatched closing tag "${token.name}". Expected "${current.name}".`, token.location));
        continue;
      }
      stack.pop();
      continue;
    }

    if (current && token.dotDepth > current.dotDepth) {
      diagnostics.push(diagnostic("Z2002", "A child element must use fewer dots than its parent element.", token.location));
      continue;
    }

    const element: ZElement = {
      kind: "element",
      name: token.name,
      dotDepth: token.dotDepth,
      location: token.location,
      properties: [],
      children: []
    };
    appendElement(element);
    stack.push(element);
  }

  for (const reference of references) {
    if (!ids.has(reference.id)) {
      diagnostics.push(diagnostic("Z2008", `Unknown element reference "element:#${reference.id}". Check the exact ID spelling and case.`, reference.location));
    }
  }

  for (const unclosed of stack.reverse()) {
    diagnostics.push(diagnostic("Z2006", `Element "${unclosed.name}" is not closed with the same name and dot count.`, unclosed.location));
  }

  return { ast, diagnostics, ok: !diagnostics.some(item => item.severity === "error") };
}

export type { ZCompileResult, ZDiagnostic, ZDocument, ZElement, ZProperty, ZPosition, ZLineToken };

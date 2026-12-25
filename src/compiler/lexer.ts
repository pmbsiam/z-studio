import type { ZDiagnostic, ZPosition } from "./types";

export type ZLineToken =
  | { kind: "tag"; name: string; dotDepth: number; location: ZPosition; raw: string }
  | { kind: "property"; name: string; value: string; location: ZPosition; raw: string }
  | { kind: "invalid"; location: ZPosition; raw: string };

export type ZLexResult = {
  tokens: ZLineToken[];
  diagnostics: ZDiagnostic[];
};

const TAG_PATTERN = /^([A-Za-z][A-Za-z0-9]*|receiving data|sending data)(\.+)$/;
const PROPERTY_PATTERN = /^([A-Za-z][A-Za-z ]*):[ \t]*(.*)\.$/;

export function lexZSource(source: string, file = "main.z"): ZLexResult {
  const tokens: ZLineToken[] = [];
  const diagnostics: ZDiagnostic[] = [];
  let offset = 0;

  for (const [index, rawLine] of source.split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    const leading = rawLine.length - rawLine.trimStart().length;
    const location: ZPosition = {
      file,
      line: index + 1,
      column: leading + 1,
      offset: offset + leading
    };
    offset += rawLine.length + 1;

    if (!line || line.startsWith("//")) continue;

    const tag = TAG_PATTERN.exec(line);
    if (tag) {
      tokens.push({
        kind: "tag",
        name: tag[1],
        dotDepth: tag[2].length,
        location,
        raw: line
      });
      continue;
    }

    const property = PROPERTY_PATTERN.exec(line);
    if (property) {
      tokens.push({
        kind: "property",
        name: property[1].trim(),
        value: property[2],
        location,
        raw: line
      });
      continue;
    }

    tokens.push({ kind: "invalid", location, raw: line });
    diagnostics.push({
      code: line.includes(":") ? "Z1002" : "Z1001",
      severity: "error",
      message: line.includes(":")
        ? "Invalid property statement. Every property must end with a period."
        : "Invalid Z statement. Expected an element tag or property declaration.",
      start: location,
      end: { ...location, column: location.column + Math.max(1, line.length), offset: location.offset + line.length }
    });
  }

  return { tokens, diagnostics };
}

import { lstat, open, realpath } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { TextDecoder } from "node:util";
import { parseZSource } from "./parser";
import { analyzeZDocument, type ZSemanticResult } from "./semantic";
import type { ZCompileResult, ZDiagnostic, ZPosition } from "./types";

export const Z_PROJECT_LIMITS = Object.freeze({ maxSourceBytes: 2 * 1024 * 1024, maxFiles: 128, maxDepth: 32 });
const IDENTIFIER = /^[A-Za-z][A-Za-z0-9]*$/;
const decoder = new TextDecoder("utf-8", { fatal: true });

export type ZResolvedFile = {
  name: string;
  source: string;
  absolutePath: string;
  compilation: ZCompileResult;
  semantic: ZSemanticResult;
};
export type ZProjectResult = {
  root: string;
  entry: string;
  files: Map<string, ZResolvedFile>;
  diagnostics: ZDiagnostic[];
  ok: boolean;
};

function diagnostic(code: string, message: string, location: ZPosition): ZDiagnostic {
  return { code, severity: "error", message, start: location,
    end: { ...location, column: location.column + 1, offset: location.offset + 1 } };
}

function withinRoot(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel) && !rel.split(sep).includes(".."));
}

function entryLocation(file: string): ZPosition {
  return { file, line: 1, column: 1, offset: 0 };
}

async function readProjectFile(root: string, name: string): Promise<{ path: string; source: string }> {
  if (!IDENTIFIER.test(name)) throw new Error("Invalid page identifier.");
  if (name.toLowerCase() === "secrets") throw new Error("Private secrets files cannot be imported as pages.");
  const candidate = resolve(root, name + ".z");
  if (!withinRoot(root, candidate)) throw new Error("Page path escapes the selected project root.");

  const before = await lstat(candidate);
  if (!before.isFile() || before.isSymbolicLink()) throw new Error("Page must be a regular file; symbolic links are not allowed.");
  if (before.size > Z_PROJECT_LIMITS.maxSourceBytes) throw new Error("Page exceeds the 2 MiB source limit.");

  const canonical = await realpath(candidate);
  if (!withinRoot(root, canonical) || basename(canonical) !== name + ".z") {
    throw new Error("Resolved page is outside the project root or does not match the exact case-sensitive page name.");
  }

  const handle = await open(candidate, "r");
  try {
    const opened = await handle.stat();
    const canonicalAfterOpen = await realpath(candidate);
    if (canonicalAfterOpen !== canonical) throw new Error("Page path changed during open; refusing a possible symlink race.");
    if (!opened.isFile() || opened.dev !== before.dev || opened.ino !== before.ino) {
      throw new Error("Page changed while opening; refusing a possible symlink or replacement race.");
    }
    if (opened.size > Z_PROJECT_LIMITS.maxSourceBytes) throw new Error("Page exceeds the 2 MiB source limit.");
    const bytes = await handle.readFile();
    if (bytes.byteLength > Z_PROJECT_LIMITS.maxSourceBytes) throw new Error("Page exceeds the 2 MiB source limit.");
    let source: string;
    try { source = decoder.decode(bytes); }
    catch { throw new Error("Page is not valid UTF-8 text."); }
    return { path: canonical, source };
  } finally {
    await handle.close();
  }
}

/**
 * Loads the entry page and every statically declared file:#page dependency.
 * The resolver never accepts source-controlled filesystem paths.
 */
export async function loadZProject(projectDirectory: string, entry = "index"): Promise<ZProjectResult> {
  const diagnostics: ZDiagnostic[] = [];
  const files = new Map<string, ZResolvedFile>();
  const rootInput = resolve(projectDirectory);
  const rootInfo = await lstat(rootInput);
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) throw new Error("Project root must be a real directory, not a symbolic link.");
  const root = await realpath(rootInput);
  if (!IDENTIFIER.test(entry) || entry.toLowerCase() === "secrets") throw new Error("Invalid or prohibited project entry identifier.");

  const visit = async (name: string, depth: number, from?: ZPosition): Promise<void> => {
    if (files.has(name)) return;
    if (depth > Z_PROJECT_LIMITS.maxDepth) {
      diagnostics.push(diagnostic("Z3010", "Project import depth exceeds the safety limit.", from ?? entryLocation(name + ".z")));
      return;
    }
    if (files.size >= Z_PROJECT_LIMITS.maxFiles) {
      diagnostics.push(diagnostic("Z3011", "Project contains more than 128 reachable source files.", from ?? entryLocation(name + ".z")));
      return;
    }

    try {
      const loaded = await readProjectFile(root, name);
      const compilation = parseZSource(loaded.source, name + ".z");
      const semantic = analyzeZDocument(compilation.ast);
      files.set(name, { name, absolutePath: loaded.path, source: loaded.source, compilation, semantic });
      diagnostics.push(...compilation.diagnostics, ...semantic.diagnostics);

      for (const reference of semantic.pageReferences) {
        if (reference.name.toLowerCase() === "secrets") {
          diagnostics.push(diagnostic("Z3012", "The private secrets file cannot be referenced as a page.", reference.location));
          continue;
        }
        await visit(reference.name, depth + 1, reference.location);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown project file resolution error.";
      diagnostics.push(diagnostic("Z3013", `Cannot resolve page "${name}": ${message}`, from ?? entryLocation(name + ".z")));
    }
  };

  await visit(entry, 0);
  return { root, entry, files, diagnostics, ok: diagnostics.every(item => item.severity !== "error") };
}

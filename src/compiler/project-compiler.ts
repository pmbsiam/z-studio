import { loadZProject, type ZProjectResult } from "./project-resolver";
import { lowerZBehavior } from "./behavior-lowering";
import type { ZBehaviorProgram } from "./behavior-runtime";
import type { ZDiagnostic } from "./types";

export type ZCompiledProject = {
  project: ZProjectResult;
  behaviors: Map<string, ZBehaviorProgram>;
  diagnostics: ZDiagnostic[];
  ok: boolean;
};

/**
 * Compiles every reachable page through the same parse/semantic/resolution
 * result and lowers only pages without blocking syntax or semantic errors.
 * This function does not execute project code or grant host capabilities.
 */
export async function compileZProject(projectDirectory: string, entry = "index"): Promise<ZCompiledProject> {
  const project = await loadZProject(projectDirectory, entry);
  const diagnostics = [...project.diagnostics];
  const behaviors = new Map<string, ZBehaviorProgram>();
  const pageNames = [...project.files.keys()];

  for (const [name, file] of project.files) {
    const hasBlockingDiagnostics = [...file.compilation.diagnostics, ...file.semantic.diagnostics]
      .some(item => item.severity === "error");
    if (hasBlockingDiagnostics) continue;

    const lowered = lowerZBehavior(file.compilation.ast, file.semantic, pageNames);
    diagnostics.push(...lowered.diagnostics);
    if (lowered.ok) behaviors.set(name, lowered.program);
  }

  return {
    project,
    behaviors,
    diagnostics,
    ok: diagnostics.every(item => item.severity !== "error") && behaviors.size === project.files.size
  };
}

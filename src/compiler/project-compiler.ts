import { loadZProject,type ZProjectResult } from "./project-resolver";
import { lowerZBehavior } from "./behavior-lowering";
import { linkZProject, type ZProjectLinkResult } from "./project-linker";
import type { ZBehaviorProgram } from "./behavior-runtime";
import type { ZDiagnostic } from "./types";
export type ZCompiledProject={project:ZProjectResult;link:ZProjectLinkResult;behaviors:Map<string,ZBehaviorProgram>;diagnostics:ZDiagnostic[];ok:boolean};
/** Resolves, semantically links and lowers every reachable page without executing project code. */
export async function compileZProject(projectDirectory:string,entry="index"):Promise<ZCompiledProject>{
 const project=await loadZProject(projectDirectory,entry);const diagnostics=[...project.diagnostics];const behaviors=new Map<string,ZBehaviorProgram>();
 const linked=linkZProject(project);diagnostics.push(...linked.diagnostics);const pages=[...project.files.keys()];
 for(const [name,file] of project.files){
  if([...file.compilation.diagnostics,...file.semantic.diagnostics].some(x=>x.severity==="error"))continue;
  const lowered=lowerZBehavior(file.compilation.ast,file.semantic,pages);diagnostics.push(...lowered.diagnostics);if(lowered.ok)behaviors.set(name,lowered.program);
 }
 return {project,link:linked,behaviors,diagnostics,ok:diagnostics.every(x=>x.severity!=="error")&&behaviors.size===project.files.size&&linked.ok};
}

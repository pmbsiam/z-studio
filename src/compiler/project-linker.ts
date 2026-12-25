import type { ZDiagnostic,ZPosition } from "./types";
import type { ZProjectResult } from "./project-resolver";
export type ZProjectSymbol={kind:"page"|"element";name:string;page:string;location:ZPosition};
export type ZProjectLinkResult={symbols:Map<string,ZProjectSymbol>;diagnostics:ZDiagnostic[];ok:boolean};
function issue(code:string,message:string,at:ZPosition):ZDiagnostic{return {code,severity:"error",message,start:at,end:{...at,column:at.column+1,offset:at.offset+1}};}
/** Links every resolved page and element in a project-wide, case-sensitive symbol table. */
export function linkZProject(project:ZProjectResult):ZProjectLinkResult{
 const diagnostics:ZDiagnostic[]=[];const symbols=new Map<string,ZProjectSymbol>();
 for(const [page,file] of project.files){
  const at=file.compilation.ast.body[0]?.location??{file:page+".z",line:1,column:1,offset:0};
  symbols.set("page:"+page,{kind:"page",name:page,page,location:at});
  for(const [id,element] of file.semantic.symbols){const key="element:"+page+":"+id;if(symbols.has(key))diagnostics.push(issue("Z3301","Duplicate project symbol "+key+".",element.location));else symbols.set(key,{kind:"element",name:id,page,location:element.location});}
  for(const ref of file.semantic.pageReferences)if(!project.files.has(ref.name))diagnostics.push(issue("Z3302",'Page "'+ref.name+'" is not part of the resolved project.',ref.location));
 }
 return {symbols,diagnostics,ok:diagnostics.every(x=>x.severity!=="error")};
}

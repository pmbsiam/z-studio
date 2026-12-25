import type {ZElement,ZProperty} from "../types";
import type {ZProjectResult} from "../project-resolver";
import {linkZProject} from "../project-linker";
export type ZWebExport={files:Map<string,string>;diagnostics:string[]};
const esc=(s:string)=>s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]??c));
const val=(p?:ZProperty)=>{const s=p?.value.trim()??"";return s.length>1&&((s[0]==='"'&&s[s.length-1]==='"')||(s[0]==="'"&&s[s.length-1]==="'"))?s.slice(1,-1):s;};
const tags=new Set(["button","text","input","image","video","audio","container","div"]);
function render(e:ZElement,page:string):string{
 const tag=tags.has(e.name.toLowerCase())?e.name.toLowerCase():"div";const props=new Map(e.properties.map(p=>[p.name,p]));const id=val(props.get("id"));const content=val(props.get("text"))||val(props.get("value"));
 const attrs=(id?' data-z-id="'+esc(id)+'"':"")+' data-z-page="'+esc(page)+'"';
 if(tag==="input")return '<input'+attrs+' aria-label="'+esc(content||id||"Input")+'"/>';
 if(tag==="image")return '<div'+attrs+' role="img" aria-label="'+esc(content||"Image")+'" class="z-image-placeholder"></div>';
 if(tag==="video"||tag==="audio")return '<'+tag+attrs+' controls></'+tag+'>';
 const children=esc(content)+e.children.map(c=>render(c,page)).join("");
 return tag==="text"?'<span'+attrs+'>'+children+'</span>':'<'+tag+attrs+'>'+children+'</'+tag+'>';
}
/** Static HTML exporter; behavior IR and privileged capabilities are not emulated. */
export function exportZProjectWeb(project:ZProjectResult):ZWebExport{
 const linked=linkZProject(project);const diagnostics=linked.diagnostics.map(x=>x.message);
 if(!project.ok||!linked.ok)return {files:new Map(),diagnostics:diagnostics.concat("Export refused: project has blocking diagnostics.")};
 const files=new Map<string,string>();
 for(const [name,file] of project.files){
  const body=file.compilation.ast.body.map(n=>n.kind==="element"?render(n,name):n.name==="text"?esc(val(n)):"").join("\n");
  const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src https: data:; media-src https: blob:; script-src \'none\'; object-src \'none\'; base-uri \'none\'; form-action \'none\'"><title>'+esc(name)+'</title><style>body{margin:0;font-family:system-ui,sans-serif}.z-image-placeholder{min-width:80px;min-height:80px;background:#eee}</style></head><body>'+body+'</body></html>';
  files.set(name+".html",html);
 }
 return {files,diagnostics};
}

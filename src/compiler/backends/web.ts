import {lstat,mkdir,readFile,readdir,realpath,writeFile} from "node:fs/promises";
import {dirname,extname,isAbsolute,join,relative,resolve,sep} from "node:path";
import {deflateRawSync} from "node:zlib";
import type {ZElement,ZProperty} from "../types";
import type {ZProjectResult} from "../project-resolver";
import type {ZCompiledProject} from "../project-compiler";
import {compileZProject} from "../project-compiler";
import {linkZProject} from "../project-linker";
import {lowerZBehavior} from "../behavior-lowering";
import type {ZBehaviorProgram} from "../behavior-runtime";
export type ZWebAssetBinding={page:string;elementId:string;sourcePath:string;outputPath:string};
export type ZDiscoveredWebAsset={sourcePath:string;fileName:string;kind:"image"|"video"|"audio";size:number};
const MEDIA_KIND=new Map<string,ZDiscoveredWebAsset["kind"]>([
 [".png","image"],[".jpg","image"],[".jpeg","image"],[".gif","image"],[".webp","image"],[".avif","image"],
 [".mp4","video"],[".webm","video"],[".ogv","video"],
 [".mp3","audio"],[".wav","audio"],[".ogg","audio"],[".m4a","audio"],[".aac","audio"],[".flac","audio"]
]);
const DISCOVERY_SKIP=new Set([".git","node_modules","dist","out","release","coverage","vendor","build"]);
export type ZWebExportOptions={assets?:readonly ZWebAssetBinding[]};
export type ZWebExport={files:Map<string,string|Uint8Array>;diagnostics:string[];ok:boolean;entry:string};
export type ZWebZip={bytes:Uint8Array;fileName:string;entries:number};
const esc=(s:string)=>s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]??c));
const val=(p?:ZProperty)=>{const s=p?.value.trim()??"";return s.length>1&&((s[0]==='"'&&s.at(-1)==='"')||(s[0]==="'"&&s.at(-1)==="'"))?s.slice(1,-1):s;};
const ID=/^[A-Za-z][A-Za-z0-9]*$/,SAFE=/^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._/-]+$/,within=(r:string,p:string)=>{const x=relative(r,p);return x===""||(!x.startsWith("..")&&!isAbsolute(x)&&!x.split(sep).includes(".."));};
function render(e:ZElement,page:string,assets:Map<string,string>):string{const tag=new Set(["button","text","input","image","video","audio","container","div"]).has(e.name.toLowerCase())?e.name.toLowerCase():"div",p=new Map(e.properties.map(x=>[x.name,x])),id=val(p.get("id")),txt=val(p.get("text"))||val(p.get("value")),asset=id?assets.get(page+"#"+id):undefined,a=(id?' data-z-id="'+esc(id)+'"':"")+' data-z-page="'+esc(page)+'"';if(tag==="input")return '<input'+a+' type="text" aria-label="'+esc(txt||id||"Input")+'"/>';if(tag==="image")return '<img'+a+(asset?' data-z-asset="'+esc(asset)+'"':"")+' alt="'+esc(txt)+'"/>';if(tag==="video"||tag==="audio")return '<'+tag+a+(asset?' data-z-asset="'+esc(asset)+'"':"")+' controls></'+tag+'>';const body=esc(txt)+e.children.map(c=>render(c,page,assets)).join("");return tag==="text"?'<span'+a+'>'+body+'</span>':tag==="button"?'<button type="button"'+a+'>'+body+'</button>':'<div'+a+'>'+body+'</div>';}
function runtime(programs:Record<string,ZBehaviorProgram>){const json=JSON.stringify(programs).replace(/</g,"\\u003c").replace(/>/g,"\\u003e").replace(/&/g,"\\u0026");return "(function(){'use strict';const all="+json+",page=document.documentElement.dataset.zPage,p=all[page];if(!p)return;for(const el of document.querySelectorAll('[data-z-asset]'))el.setAttribute('src',el.dataset.zAsset);const acts=new Map(p.actions.map(x=>[x.name,x])),tasks=new Map(p.tasks.map(x=>[x.name,x])),works=new Map(p.works.map(x=>[x.elementId,x.task])),trans=new Map((p.transitions||[]).map(x=>[x.afterTask,x.page])),state=Object.create(null);let active=0;async function run(n){if(active>=8)throw Error('Concurrency limit');const t=tasks.get(n),a=t&&acts.get(t.action);if(!a)throw Error('Unknown task');active++;try{for(const s of a.steps){if(s.kind==='set state'){state[s.key]=s.value;document.dispatchEvent(new CustomEvent('z:statechange',{detail:{...state}}));}else if(s.kind==='wait')await new Promise(r=>setTimeout(r,s.milliseconds));else if(s.kind==='navigate'){if(!Object.hasOwn(all,s.page))throw Error('Unknown page');location.assign(s.page+'.html');return;}else throw Error('Capability unavailable in static web export');}const next=trans.get(n);if(next)location.assign(next+'.html');}finally{active--;}}for(const a of p.activities){const el=document.querySelector('[data-z-id=\"'+CSS.escape(a.elementId)+'\"]');if(!el)continue;const fire=()=>run(a.task).catch(e=>document.dispatchEvent(new CustomEvent('z:runtimeerror',{detail:String(e.message||e)})));if(a.trigger==='click')el.addEventListener('click',fire);else el.addEventListener('pointerup',e=>{if(e.pointerType==='touch')fire();});}window.ZWebRuntime=Object.freeze({getState:()=>Object.freeze({...state})});})();";}
function build(c:ZCompiledProject,bindings:readonly ZWebAssetBinding[]=[]):ZWebExport{const d=c.diagnostics.map(x=>x.code+": "+x.message);if(!c.ok)return{files:new Map(),diagnostics:[...d,"ZWEB0001: Project compilation failed."],ok:false,entry:c.project.entry};const assets=new Map<string,string>(),out=new Set<string>();for(const a of bindings){if(!ID.test(a.page)||!ID.test(a.elementId)||!c.project.files.get(a.page)?.semantic.symbols.has(a.elementId)){d.push("ZWEB1001: Unknown asset page/element.");continue;}if(!SAFE.test(a.outputPath)||a.outputPath.includes("\\")||a.outputPath.startsWith(".")||a.outputPath.split("/").some(x=>!x||x==="."||x==="..")){d.push("ZWEB1002: Unsafe asset output path.");continue;}const k=a.page+"#"+a.elementId;if(assets.has(k)||out.has(a.outputPath)){d.push("ZWEB1003: Duplicate asset binding/path.");continue;}assets.set(k,a.outputPath);out.add(a.outputPath);}if(d.some(x=>x.startsWith("ZWEB1")))return{files:new Map(),diagnostics:d,ok:false,entry:c.project.entry};const ps:Record<string,ZBehaviorProgram>={};for(const [n,p] of c.behaviors){for(const a of p.actions)for(const s of a.steps)if(s.kind==="call capability")d.push("ZWEB2001: "+n+" uses "+s.capability+"; static web export has no trusted capability broker.");ps[n]=p;}if(d.some(x=>x.startsWith("ZWEB2001")))return{files:new Map(),diagnostics:d,ok:false,entry:c.project.entry};const files=new Map<string,string|Uint8Array>();files.set("runtime.js",runtime(ps));files.set("styles.css","*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif}button,input{font:inherit}img,video{max-width:100%}");for(const [n,f] of c.project.files){const body=f.compilation.ast.body.map(x=>x.kind==="element"?render(x,n,assets):x.name==="text"?esc(val(x)):"").join("\n");files.set(n+".html",'<!doctype html><html lang="en" data-z-page="'+esc(n)+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; base-uri \'none\'; object-src \'none\'; frame-src \'none\'; connect-src \'none\'; form-action \'none\'; img-src \'self\' data:; media-src \'self\'; style-src \'self\'; script-src \'self\'"><title>'+esc(n)+'</title><link rel="stylesheet" href="styles.css"><script defer src="runtime.js"></script></head><body>'+body+'</body></html>');}return{files,diagnostics:d,ok:true,entry:c.project.entry};}
export async function discoverZProjectWebAssets(dir:string):Promise<ZDiscoveredWebAsset[]>{
 const root=await realpath(dir),found:ZDiscoveredWebAsset[]=[];
 let visited=0,totalBytes=0;
 const walk=async(current:string,depth:number):Promise<void>=>{
  if(depth>8||found.length>=200||visited>=5000)return;
  let entries;
  try{entries=await readdir(current,{withFileTypes:true});}catch{return;}
  entries.sort((a,b)=>a.name.localeCompare(b.name));
  for(const entry of entries){
   if(found.length>=200||visited>=5000)break;
   if(entry.name.startsWith(".")||DISCOVERY_SKIP.has(entry.name))continue;
   visited++;
   const target=join(current,entry.name);
   let info;
   try{info=await lstat(target);}catch{continue;}
   if(info.isSymbolicLink())continue;
   if(info.isDirectory()){await walk(target,depth+1);continue;}
   if(!info.isFile()||info.size<=0||info.size>16*1024*1024)continue;
   const kind=MEDIA_KIND.get(extname(entry.name).toLowerCase());
   if(!kind||totalBytes+info.size>64*1024*1024)continue;
   let canonical:string;
   try{canonical=await realpath(target);}catch{continue;}
   if(canonical!==target)continue;
   const rel=relative(root,target);
   if(!rel||rel.startsWith("..")||isAbsolute(rel)||rel.split(sep).includes(".."))continue;
   totalBytes+=info.size;
   found.push({sourcePath:rel.split(sep).join("/"),fileName:entry.name,kind,size:info.size});
  }
 };
 await walk(root,0);
 return found.sort((a,b)=>a.sourcePath.localeCompare(b.sourcePath));
}
export function exportZProjectWeb(p:ZProjectResult):ZWebExport{const link=linkZProject(p),d=[...p.diagnostics,...link.diagnostics],behaviors=new Map<string,ZBehaviorProgram>(),pages=[...p.files.keys()];for(const [n,f] of p.files){const x=lowerZBehavior(f.compilation.ast,f.semantic,pages);d.push(...x.diagnostics);if(x.ok)behaviors.set(n,x.program);}return build({project:p,link,behaviors,diagnostics:d,ok:p.ok&&link.ok&&d.every(x=>x.severity!=="error")&&behaviors.size===p.files.size});}
export async function exportZProjectWebFromDirectory(dir:string,options:ZWebExportOptions={},entry="index"):Promise<ZWebExport>{const c=await compileZProject(dir,entry),r=build(c,options.assets??[]);if(!r.ok)return r;const root=await realpath(dir);let total=0;for(const a of options.assets??[]){if(isAbsolute(a.sourcePath)||a.sourcePath.split(/[\\/]/).includes("..")||!within(root,resolve(root,a.sourcePath))){r.files.clear();r.ok=false;r.diagnostics.push("ZWEB1004: Asset path escapes project.");return r;}const source=resolve(root,a.sourcePath),st=await lstat(source);if(st.isSymbolicLink()||!st.isFile()||!within(root,await realpath(source))){r.files.clear();r.ok=false;r.diagnostics.push("ZWEB1005: Asset must be a regular file within project root.");return r;}if(st.size>16*1024*1024||(total+=st.size)>64*1024*1024){r.files.clear();r.ok=false;r.diagnostics.push("ZWEB1006: Asset size limit exceeded.");return r;}const b=await readFile(source);if(b.length!==st.size){r.files.clear();r.ok=false;r.diagnostics.push("ZWEB1007: Asset changed during read.");return r;}r.files.set(a.outputPath,b);}return r;}
export async function writeZWebExport(r:ZWebExport,dest:string){if(!r.ok)throw Error("Cannot write failed export.");const root=resolve(dest);await mkdir(root,{recursive:true});for(const [n,v] of [...r.files].sort(([a],[b])=>a.localeCompare(b))){if(!SAFE.test(n)||n.includes("\\")||n.split("/").some(x=>!x||x==="."||x===".."))throw Error("Unsafe output path.");const target=resolve(root,...n.split("/"));if(!within(root,target))throw Error("Output escapes destination.");await mkdir(dirname(target),{recursive:true});await writeFile(target,v);}}
const T=(()=>{const a=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;a[n]=c>>>0;}return a;})();function crc(b:Uint8Array){let c=0xffffffff;for(const x of b)c=T[(c^x)&255]^(c>>>8);return(c^0xffffffff)>>>0;}
export function createZWebZip(r:ZWebExport,fileName="z-web-export.zip"):ZWebZip{if(!r.ok)throw Error("Cannot ZIP failed export.");const entries=[...r.files].sort(([a],[b])=>a.localeCompare(b));if(entries.length>10000)throw Error("Too many ZIP entries.");const local:Buffer[]=[],central:Buffer[]=[];let offset=0,total=0;for(const [name,v] of entries){if(!SAFE.test(name)||name.includes("\\")||name.split("/").some(x=>!x||x==="."||x===".."))throw Error("Unsafe ZIP path.");const nb=Buffer.from(name),raw=typeof v==="string"?Buffer.from(v):Buffer.from(v);total+=raw.length;if(total>128*1024*1024)throw Error("ZIP size limit.");const z=deflateRawSync(raw,{level:9}),sum=crc(raw),l=Buffer.alloc(30+nb.length);l.writeUInt32LE(0x04034b50,0);l.writeUInt16LE(20,4);l.writeUInt16LE(0x0800,6);l.writeUInt16LE(8,8);l.writeUInt16LE(33,12);l.writeUInt32LE(sum,14);l.writeUInt32LE(z.length,18);l.writeUInt32LE(raw.length,22);l.writeUInt16LE(nb.length,26);nb.copy(l,30);local.push(l,z);const c=Buffer.alloc(46+nb.length);c.writeUInt32LE(0x02014b50,0);c.writeUInt16LE(0x0314,4);c.writeUInt16LE(20,6);c.writeUInt16LE(0x0800,8);c.writeUInt16LE(8,10);c.writeUInt16LE(33,14);c.writeUInt32LE(sum,16);c.writeUInt32LE(z.length,20);c.writeUInt32LE(raw.length,24);c.writeUInt16LE(nb.length,28);c.writeUInt32LE(offset,42);nb.copy(c,46);central.push(c);offset+=l.length+z.length;}const cd=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(cd.length,12);end.writeUInt32LE(offset,16);return{bytes:Buffer.concat([...local,cd,end]),fileName,entries:entries.length};}

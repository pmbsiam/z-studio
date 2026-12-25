import type { ZDocument, ZDiagnostic, ZPosition, ZProperty } from "./types";
import type { ZBehaviorProgram, ZBehaviorStep, ZTrigger } from "./behavior-runtime";
import type { ZSemanticResult } from "./semantic";

export type ZBehaviorLoweringResult = { program: ZBehaviorProgram; diagnostics: ZDiagnostic[]; ok: boolean };
const NAME = /^[A-Za-z][A-Za-z0-9]*$/;
function issue(code:string,message:string,location:ZPosition):ZDiagnostic{return{code,severity:"error",message,start:location,end:{...location,column:location.column+1,offset:location.offset+1}};}
function valueOf(p:ZProperty):string{const v=p.value.trim();return v.length>=2&&((v.startsWith('"')&&v.endsWith('"'))||(v.startsWith("'")&&v.endsWith("'")))?v.slice(1,-1):v;}
function scalar(v:string):string|number|boolean|null|undefined{const s=v.trim();if(s==="true")return true;if(s==="false")return false;if(s==="null")return null;if(/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s)){const n=Number(s);return Number.isFinite(n)?n:undefined;}if(s.startsWith('"')&&s.endsWith('"')){try{const x:unknown=JSON.parse(s);return typeof x==="string"?x:undefined;}catch{return undefined;}}return undefined;}
function parseStep(v:string):{action:string;step:ZBehaviorStep}|undefined{
 let m=/^#([A-Za-z][A-Za-z0-9]*) set state ([A-Za-z][A-Za-z0-9]*) (.+)$/.exec(v);
 if(m){const x=scalar(m[3]);return x===undefined?undefined:{action:m[1],step:{kind:"set state",key:m[2],value:x}};}
 m=/^#([A-Za-z][A-Za-z0-9]*) navigate #([A-Za-z][A-Za-z0-9]*)$/.exec(v);if(m)return{action:m[1],step:{kind:"navigate",page:m[2]}};
 m=/^#([A-Za-z][A-Za-z0-9]*) wait (\d+)$/.exec(v);if(m)return{action:m[1],step:{kind:"wait",milliseconds:Number(m[2])}};
 m=/^#([A-Za-z][A-Za-z0-9]*) call capability ([A-Za-z][A-Za-z0-9]*) input (.+)$/.exec(v);
 if(m){try{return{action:m[1],step:{kind:"call capability",capability:m[2],input:JSON.parse(m[3])}};}catch{return undefined;}}
 return undefined;
}

/** Lowers declarative behavior properties into typed IR; source is never evaluated. */
export function lowerZBehavior(document:ZDocument,semantic:ZSemanticResult,projectPages:string[]=[document.file.replace(/\.z$/i,"")]):ZBehaviorLoweringResult{
 const diagnostics:ZDiagnostic[]=[];
 const program:ZBehaviorProgram={works:[],tasks:[],actions:[],activities:[],elements:[...semantic.symbols.keys()],pages:[...new Set(projectPages)],roles:semantic.roles.map(r=>({targetId:r.targetId,description:r.description})),transitions:[]};
 const declarations=document.body.filter((x):x is ZProperty=>x.kind==="property");
 const props=(n:string)=>declarations.filter(p=>p.name===n);
 const workMap=new Map<string,string>(),taskSet=new Set<string>(),taskActions=new Map<string,string>(),actionSteps=new Map<string,ZBehaviorStep[]>();
 for(const p of props("work")){const m=/^element:#([A-Za-z][A-Za-z0-9]*) task:#([A-Za-z][A-Za-z0-9]*)$/.exec(valueOf(p));if(!m){diagnostics.push(issue("Z5001","Use: work: element:#elementId task:#taskName.",p.location));continue;}if(!semantic.symbols.has(m[1])){diagnostics.push(issue("Z5002",`Unknown work element "${m[1]}".`,p.location));continue;}if(workMap.has(m[1])){diagnostics.push(issue("Z5003",`Duplicate work binding for "${m[1]}".`,p.location));continue;}workMap.set(m[1],m[2]);program.works.push({elementId:m[1],task:m[2]});}
 for(const p of props("task")){const m=/^#([A-Za-z][A-Za-z0-9]*) action:#([A-Za-z][A-Za-z0-9]*)$/.exec(valueOf(p));if(!m){diagnostics.push(issue("Z5004","Use: task: #taskName action:#actionName.",p.location));continue;}if(taskSet.has(m[1])){diagnostics.push(issue("Z5005",`Duplicate task "${m[1]}".`,p.location));continue;}taskSet.add(m[1]);taskActions.set(m[1],m[2]);}
 for(const p of props("action")){const parsed=parseStep(valueOf(p));if(!parsed){diagnostics.push(issue("Z5006","Invalid action step. Use set state, navigate, wait, or call capability with JSON input.",p.location));continue;}const list=actionSteps.get(parsed.action)??[];list.push(parsed.step);actionSteps.set(parsed.action,list);}
 for(const [name,steps] of actionSteps){if(steps.length>100)diagnostics.push(issue("Z5015",`Action "${name}" exceeds the 100-step compiler limit.`,props("action").find(p=>valueOf(p).startsWith("#"+name+" "))?.location??{file:document.file,line:1,column:1,offset:0}));for(const step of steps)if(step.kind==="wait"&&step.milliseconds>30000)diagnostics.push(issue("Z5016",`Action "${name}" wait exceeds 30000 milliseconds.`,props("action").find(p=>valueOf(p).startsWith("#"+name+" wait "))?.location??{file:document.file,line:1,column:1,offset:0}));program.actions.push({name,steps});}
 for(const [element,task] of workMap){if(!taskSet.has(task))diagnostics.push(issue("Z5013",`Work binding for "${element}" references unknown task "${task}".`,props("work").find(p=>valueOf(p).includes("element:#"+element))?.location??{file:document.file,line:1,column:1,offset:0}));}
 for(const [task,action] of taskActions){if(!actionSteps.has(action))diagnostics.push(issue("Z5008",`Task "${task}" references action "${action}" with no steps.`,props("task").find(p=>valueOf(p).startsWith("#"+task+" "))?.location??{file:document.file,line:1,column:1,offset:0}));else program.tasks.push({name:task,action});}
 const activityKeys=new Set<string>();\n for(const p of props("activity")){const m=/^element:#([A-Za-z][A-Za-z0-9]*) on (click|pointer touch) task:#([A-Za-z][A-Za-z0-9]*)$/.exec(valueOf(p));if(!m){diagnostics.push(issue("Z5007","Use: activity: element:#elementId on click|pointer touch task:#taskName.",p.location));continue;}const activityKey=m[1]+":"+m[2];if(activityKeys.has(activityKey)){diagnostics.push(issue("Z5017","Duplicate activity trigger for an element.",p.location));continue;}activityKeys.add(activityKey);if(workMap.get(m[1])!==m[3]){diagnostics.push(issue("Z5009","Activity must trigger the task assigned to that element by work.",p.location));continue;}if(!taskSet.has(m[3])){diagnostics.push(issue("Z5010",`Unknown activity task "${m[3]}".`,p.location));continue;}program.activities.push({elementId:m[1],trigger:m[2] as ZTrigger,task:m[3]});}
 const roleScopes=new Set<string>();for(const role of program.roles??[]){const scope=role.targetId??"__page";if(roleScopes.has(scope))diagnostics.push(issue("Z5018","Only one act-as role is allowed for each page or element scope.",semantic.roles.find(r=>(r.targetId??"__page")===scope)?.location??{file:document.file,line:1,column:1,offset:0}));roleScopes.add(scope);}\n const transitionTasks=new Set<string>();
 for(const element of semantic.symbols.values()){const idProp=element.properties.find(p=>p.name==="id");const id=idProp?valueOf(idProp):undefined;const transition=element.properties.find(p=>p.name==="act changer");if(!id||!transition)continue;const m=/^complete act as then load #([A-Za-z][A-Za-z0-9]*)\.z$/.exec(valueOf(transition));const task=workMap.get(id);if(!m||!task||!taskSet.has(task)){diagnostics.push(issue("Z5011","An element-scoped act changer requires a declared work-bound task on the same element.",transition.location));continue;}if(transitionTasks.has(task)){diagnostics.push(issue("Z5014","A task may have only one act-changer destination.",transition.location));continue;}transitionTasks.add(task);program.transitions?.push({afterTask:task,page:m[1]});}
 for(const p of props("act changer"))diagnostics.push(issue("Z5012","Place act changer inside the element whose work-bound task should trigger navigation.",p.location));
 return{program,diagnostics,ok:diagnostics.every(d=>d.severity!=="error")};
}

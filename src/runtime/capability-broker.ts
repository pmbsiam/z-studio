export type ZCapabilityName="database.read"|"database.write"|"network.request"|"media.camera"|"media.microphone"|"media.location"|"storage.read"|"storage.write"|"notifications.send";
export type ZPermissionState="unknown"|"requesting"|"granted"|"denied"|"revoked";
export type ZPermissionAdapter={request(input:{projectId:string;capability:ZCapabilityName;reason:string}):Promise<boolean>;revoke?(projectId:string,capability:ZCapabilityName):Promise<void>};
export type ZCapabilityHandler<I=unknown,O=unknown>=(input:I,signal:AbortSignal)=>Promise<O>|O;
const KNOWN:ZCapabilityName[]=["database.read","database.write","network.request","media.camera","media.microphone","media.location","storage.read","storage.write","notifications.send"];
const validId=(x:string)=>/^[A-Za-z0-9_-]{1,128}$/.test(x);
/** Deny-by-default broker. Grants are volatile and scoped to one project and capability. */
export class ZCapabilityBroker{
 private handlers=new Map<ZCapabilityName,ZCapabilityHandler>();private states=new Map<string,ZPermissionState>();private active=new Map<AbortController,string>();private generations=new Map<string,number>();
 constructor(private adapter:ZPermissionAdapter){if(!adapter||typeof adapter.request!=="function")throw new TypeError("Trusted permission adapter required.");}
 private key(projectId:string,cap:ZCapabilityName){if(!validId(projectId)||!KNOWN.includes(cap))throw new TypeError("Invalid project or capability.");return projectId+":"+cap;}
 register<I,O>(cap:ZCapabilityName,handler:ZCapabilityHandler<I,O>){if(!KNOWN.includes(cap)||typeof handler!=="function"||this.handlers.has(cap))throw new Error("Invalid or duplicate capability registration.");this.handlers.set(cap,handler as ZCapabilityHandler);}
 state(projectId:string,cap:ZCapabilityName):ZPermissionState{return this.states.get(this.key(projectId,cap))??"unknown";}
 async request(projectId:string,cap:ZCapabilityName,reason:string):Promise<ZPermissionState>{
  const key=this.key(projectId,cap);if(!this.handlers.has(cap))throw new Error("Capability is not registered by the host.");
  if(typeof reason!=="string"||reason.trim().length<3||reason.length>300)throw new TypeError("Permission reason must be 3–300 characters.");
  if(this.states.get(key)==="granted")return "granted";
  const generation=(this.generations.get(key)??0)+1;this.generations.set(key,generation);this.states.set(key,"requesting");
  try{const allowed=await this.adapter.request({projectId,capability:cap,reason:reason.trim()});if(this.generations.get(key)!==generation)return this.state(projectId,cap);const next=allowed===true?"granted":"denied";this.states.set(key,next);return next;}
  catch{if(this.generations.get(key)===generation)this.states.set(key,"denied");return this.state(projectId,cap);}
 }
 async invoke<I,O>(projectId:string,cap:ZCapabilityName,input:I,signal?:AbortSignal):Promise<O>{
  const key=this.key(projectId,cap);if(this.states.get(key)!=="granted")throw new Error("Permission has not been granted.");
  const handler=this.handlers.get(cap);if(!handler)throw new Error("Capability handler unavailable.");if(signal?.aborted)throw new Error("Invocation cancelled.");
  const controller=new AbortController();const abort=()=>controller.abort();signal?.addEventListener("abort",abort,{once:true});this.active.set(controller,key);
  try{return await handler(input,controller.signal) as O;}finally{signal?.removeEventListener("abort",abort);this.active.delete(controller);}
 }
 async revoke(projectId:string,cap:ZCapabilityName):Promise<void>{const key=this.key(projectId,cap);this.generations.set(key,(this.generations.get(key)??0)+1);for(const [controller,scope] of this.active)if(scope===key)controller.abort();try{await this.adapter.revoke?.(projectId,cap);}finally{this.states.set(key,"revoked");}}
 revokeProject(projectId:string):void{if(!validId(projectId))throw new TypeError("Invalid project ID.");for(const [controller,scope] of this.active)if(scope.startsWith(projectId+":"))controller.abort();for(const cap of KNOWN){const key=projectId+":"+cap;this.generations.set(key,(this.generations.get(key)??0)+1);this.states.set(key,"revoked");}}
}

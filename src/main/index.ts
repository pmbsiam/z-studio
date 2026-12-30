import { app, BrowserWindow, clipboard, dialog, ipcMain, safeStorage, session, shell } from "electron";
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFile, lstat, mkdir, mkdtemp, open, readFile, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, relative, resolve, sep, isAbsolute } from "node:path";
import { homedir } from "node:os";
import { createZWebZip, discoverZProjectWebAssets, exportZProjectWebFromDirectory, generateZAndroidProject, generateZDesktopProject, generateZIOSProject, compileZProject, loadZProject, writeZWebExport, type ZDesktopTarget, type ZDiscoveredWebAsset, type ZWebAssetBinding } from "../compiler/node";
import { fileURLToPath, pathToFileURL } from "node:url";
import { executeSupabaseQuery } from "./supabase-rest";
import { executeZApiRequest, type ZApiRequest } from "./z-api";
import { runZTerminalCommand } from "./z-terminal";
import { createSupabasePkcePair, createSupabaseOAuthUrl, executeSupabaseAuth, type SupabaseAuthSession, type SupabaseAuthUser } from "./supabase-auth";

const here = dirname(fileURLToPath(import.meta.url));
const MAX_SOURCE_BYTES = 2 * 1024 * 1024;
const openDocuments = new Map<number, string>();
const projectDocuments = new Map<number, { root: string; entry: string; files: Map<string, string> }>();
const supabaseRefreshLocks = new Map<string, Promise<{ session: SupabaseAuthSession | null; user: SupabaseAuthUser | null }>>();
let win: BrowserWindow | null = null;
const webPreviewWindows = new Map<number,{window:BrowserWindow;directory:string}>();
const WEB_MEDIA_EXTENSIONS=["png","jpg","jpeg","gif","webp","avif","mp4","webm","ogv","mp3","wav","ogg","m4a","aac","flac"];
const WEB_MEDIA_EXTENSION_SET=new Set(WEB_MEDIA_EXTENSIONS.map(x=>"."+x));
const WEB_MEDIA_MAX_FILE=16*1024*1024,WEB_MEDIA_MAX_TOTAL=64*1024*1024,WEB_MEDIA_MAX_FILES=20;
function isWithinDirectory(root:string,target:string):boolean{
  const rel=relative(root,target);
  return rel===""||(!rel.startsWith("..")&&!isAbsolute(rel)&&!rel.split(sep).includes(".."));
}

function trustedFrame(event: Electron.IpcMainInvokeEvent): void {
  const contents = event.sender;
  if (contents.isDestroyed() || event.senderFrame !== contents.mainFrame) throw new Error("Untrusted IPC sender.");
  const senderUrl = contents.getURL();
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (app.isPackaged) {
    const expected = pathToFileURL(join(here, "../renderer/index.html")).href;
    if (senderUrl !== expected) throw new Error("IPC is allowed only from the application renderer.");
  } else if (devUrl) {
    let allowedOrigin: string;
    try { allowedOrigin = new URL(devUrl).origin; } catch { throw new Error("Invalid development renderer URL."); }
    if (new URL(senderUrl).origin !== allowedOrigin) throw new Error("IPC is allowed only from the trusted development renderer.");
  } else throw new Error("No trusted renderer is configured.");
}

function senderWindow(event: Electron.IpcMainInvokeEvent): BrowserWindow {
  const parent = BrowserWindow.fromWebContents(event.sender);
  if (!parent || parent.isDestroyed()) throw new Error("Application window is unavailable.");
  return parent;
}
const MAX_SECRET_VALUE_BYTES = 8192;
const MAX_SECRET_PLAINTEXT_BYTES = 64 * 1024;
const MAX_SECRET_FILE_BYTES = 96 * 1024;
const MAX_SECRET_VAULT_BYTES = MAX_SECRET_FILE_BYTES;
const INTERNAL_AUTH_SESSION = "Z_INTERNAL_SUPABASE_AUTH_SESSION";
const INTERNAL_AUTH_USER = "Z_INTERNAL_SUPABASE_AUTH_USER";
const INTERNAL_AUTH_PENDING = "Z_INTERNAL_SUPABASE_AUTH_PENDING";
const AUTH_CALLBACK_SCHEME = "zstudio";
let queuedAuthCallback: string | null = null;
const visibleSecretNames = (secrets: ProjectSecrets) => Object.keys(secrets).filter(name => name !== INTERNAL_AUTH_SESSION && name !== INTERNAL_AUTH_USER && name !== INTERNAL_AUTH_PENDING).sort();
type ProjectSecrets = Record<string, string>;

async function assertSecureSecretStorage(): Promise<void> {
  if (!await safeStorage.isAsyncEncryptionAvailable()) throw new Error("OS-backed secret encryption is unavailable; secrets.z will not be written in plaintext.");
  if (process.platform === "linux") {
    const backend = safeStorage.getSelectedStorageBackend();
    if (backend === "basic_text" || backend === "unknown") throw new Error("The operating-system credential backend is not secure enough for secrets.z.");
  }
}

function assertSecretName(name: unknown): asserts name is string {
  if (typeof name !== "string" || !/^[A-Z][A-Z0-9_]{0,63}$/.test(name)) {
    throw new Error("Secret names must use uppercase letters, digits and underscores.");
  }
  if (name === "SUPABASE_SERVICE_ROLE_KEY" || name === "SUPABASE_SECRET_KEY") {
    throw new Error("Privileged Supabase keys cannot be stored in this desktop project vault.");
  }
}

async function getProjectForSecrets(event: Electron.IpcMainInvokeEvent) {
  const project = projectDocuments.get(event.sender.id);
  if (!project) throw new Error("Open a Z project before managing secrets.");
  const root = await realpath(project.root);
  if (root !== project.root) throw new Error("Project root changed; reopen it before accessing secrets.");
  return { project, root, path: join(root, "secrets.z") };
}

async function readProjectSecrets(project: { root: string }): Promise<ProjectSecrets> {
  await assertSecureSecretStorage();
  const root = await realpath(project.root);
  if (root !== project.root) throw new Error("Project root changed; refusing to read secrets.");
  const path = join(root, "secrets.z");
  let info: Awaited<ReturnType<typeof lstat>>;
  try { info = await lstat(path); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return Object.create(null) as ProjectSecrets; throw error; }
  if (!info.isFile() || info.isSymbolicLink() || info.size > MAX_SECRET_FILE_BYTES || await realpath(path) !== path) {
    throw new Error("secrets.z must be a regular encrypted vault file inside the project root.");
  }
  let envelope: { format?: unknown; ciphertext?: unknown };
  const handle = await open(path, "r");
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || opened.dev !== info.dev || opened.ino !== info.ino || opened.size > MAX_SECRET_VAULT_BYTES) {
      throw new Error("secrets.z changed while it was being opened.");
    }
    const buffer = Buffer.alloc(MAX_SECRET_FILE_BYTES + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead > MAX_SECRET_FILE_BYTES) throw new Error("secrets.z exceeds the encrypted vault size limit.");
    envelope = JSON.parse(buffer.subarray(0, bytesRead).toString("utf8")) as { format?: unknown; ciphertext?: unknown };
  } finally { await handle.close(); }
  if (envelope.format !== "z-secret-v1" || typeof envelope.ciphertext !== "string" || envelope.ciphertext.length > MAX_SECRET_FILE_BYTES) {
    throw new Error("secrets.z has an unsupported or invalid encrypted vault format.");
  }
  let decoded: unknown;
  let shouldReEncrypt = false;
  try {
    const decrypted = await safeStorage.decryptStringAsync(Buffer.from(envelope.ciphertext, "base64"));
    decoded = JSON.parse(decrypted.result);
    shouldReEncrypt = decrypted.shouldReEncrypt;
  } catch { throw new Error("secrets.z could not be decrypted on this operating-system account."); }
  if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) throw new Error("Decrypted secrets vault has an invalid structure.");
  const secrets: ProjectSecrets = Object.create(null) as ProjectSecrets;
  for (const [name, value] of Object.entries(decoded)) {
    assertSecretName(name);
    if (typeof value !== "string" || Buffer.byteLength(value, "utf8") > (name === INTERNAL_AUTH_SESSION ? 24 * 1024 : MAX_SECRET_VALUE_BYTES)) throw new Error("Encrypted vault contains an invalid secret entry.");
    secrets[name] = value;
  }
  if (shouldReEncrypt) await writeProjectSecrets(root, secrets);
  return secrets;
}

async function writeProjectSecrets(root: string, secrets: ProjectSecrets): Promise<void> {
  await assertSecureSecretStorage();
  if (await realpath(root) !== root) throw new Error("Project root changed; refusing to write secrets.");
  const path = join(root, "secrets.z");
  try {
    const existing = await lstat(path);
    if (!existing.isFile() || existing.isSymbolicLink() || await realpath(path) !== path) throw new Error("Refusing to replace a non-regular secrets.z file.");
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  const plaintext = JSON.stringify(secrets);
  if (Buffer.byteLength(plaintext, "utf8") > MAX_SECRET_PLAINTEXT_BYTES) throw new Error("Secret vault exceeds the 64 KiB limit.");
  const ciphertext = (await safeStorage.encryptStringAsync(plaintext)).toString("base64");
  const envelope = JSON.stringify({ format: "z-secret-v1", ciphertext });
  const temporary = join(root, `.secrets.z.${process.pid}.${Date.now()}.tmp`);
  try {
    await writeFile(temporary, envelope, { encoding: "utf8", flag: "wx", mode: 0o600 });
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}

function assertZFile(path: string): void {
  if (extname(path).toLowerCase() !== ".z") throw new Error("Only .z source files are allowed.");
  const name = basename(path).toLowerCase();
  if (name === "secrets.z" || (name.startsWith("secrets.") && name.endsWith(".z"))) {
    throw new Error("Environment secret files cannot be opened or edited in the source editor.");
  }
}
function assertSourceContent(content: unknown): asserts content is string {
  if (typeof content !== "string") throw new Error("Invalid source content.");
  if (Buffer.byteLength(content, "utf8") > MAX_SOURCE_BYTES) throw new Error("Z source exceeds the 2 MiB safety limit.");
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 980, minHeight: 640,
    backgroundColor: "#101116", title: "Z Studio",
    webPreferences: {
      preload: join(here, "../preload/index.js"),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      webSecurity: true, allowRunningInsecureContent: false, webviewTag: false,
      devTools: !app.isPackaged
    }
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event, url) => {
    if (!win || url !== win.webContents.getURL()) event.preventDefault();
  });
  win.webContents.on("will-attach-webview", event => event.preventDefault());
  win.on("closed", () => { win = null; });
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void win.loadFile(join(here, "../renderer/index.html"));
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) app.quit();
else {
  app.on("second-instance", (_event, commandLine) => {
    const deepLink = commandLine.find(argument => argument.startsWith(AUTH_CALLBACK_SCHEME + "://"));
    if (deepLink) void receiveSupabaseDeepLink(deepLink);
    if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.on("open-url", (event, url) => {
    event.preventDefault();
    void receiveSupabaseDeepLink(url);
  });
}
app.whenReady().then(() => {
  if (!hasSingleInstanceLock) return;
  if (process.env.ELECTRON_RENDERER_URL && process.platform === "win32") {
    app.setAsDefaultProtocolClient(AUTH_CALLBACK_SCHEME, process.execPath, [resolve(process.argv[1] ?? ".")]);
  } else app.setAsDefaultProtocolClient(AUTH_CALLBACK_SCHEME);
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const connectSources = app.isPackaged
      ? "'self'"
      : "'self' http://localhost:* ws://localhost:*";
    callback({ responseHeaders: {
      ...details.responseHeaders,
      "Content-Security-Policy": [
        `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src ${connectSources}; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`
      ]
    }});
  });
  createWindow();
  const initialAuthLink = process.argv.find(argument => argument.startsWith(AUTH_CALLBACK_SCHEME + "://"));
  if (initialAuthLink) void receiveSupabaseDeepLink(initialAuthLink);
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("web-contents-created", (_event, contents) => contents.on("destroyed", () => {
  openDocuments.delete(contents.id);projectDocuments.delete(contents.id);
  const preview=webPreviewWindows.get(contents.id);
  if(preview&&!preview.window.isDestroyed())preview.window.close();
}));
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });

ipcMain.handle("z:new", event => {
  trustedFrame(event);
  openDocuments.delete(event.sender.id);
  projectDocuments.delete(event.sender.id);
  return true;
});
ipcMain.handle("z:open", async event => {
  trustedFrame(event);
  projectDocuments.delete(event.sender.id);
  const picked = await dialog.showOpenDialog(senderWindow(event), {
    properties: ["openFile"], filters: [{ name: "Z source", extensions: ["z"] }]
  });
  if (picked.canceled || !picked.filePaths[0]) return null;
  const path = picked.filePaths[0];
  assertZFile(path);
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink() || info.size > MAX_SOURCE_BYTES) {
    throw new Error("Selected file must be a regular, non-symlink Z source file within 2 MiB.");
  }
  const handle = await open(path, "r");
  try {
    const openedInfo = await handle.stat();
    if (!openedInfo.isFile() || openedInfo.dev !== info.dev || openedInfo.ino !== info.ino) {
      throw new Error("Selected file changed during open; please select it again.");
    }
    const buffer = Buffer.alloc(MAX_SOURCE_BYTES + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead > MAX_SOURCE_BYTES) throw new Error("Z source exceeds the 2 MiB safety limit.");
    openDocuments.set(event.sender.id, path);
    return { name: basename(path), content: buffer.subarray(0, bytesRead).toString("utf8") };
  } finally { await handle.close(); }
});
ipcMain.handle("z:open-project", async event => {
  trustedFrame(event);
  const picked = await dialog.showOpenDialog(senderWindow(event), { properties: ["openDirectory"] });
  if (picked.canceled || !picked.filePaths[0]) return null;
  const project = await loadZProject(picked.filePaths[0], "index");
  const filePaths = new Map<string, string>();
  const files = [...project.files.values()].map(file => { filePaths.set(file.name, file.absolutePath); return { name: file.name, content: file.source }; });
  projectDocuments.set(event.sender.id, { root: project.root, entry: project.entry, files: filePaths });
  openDocuments.delete(event.sender.id);
  return { entry: project.entry, files, diagnostics: project.diagnostics, ok: project.ok };
});


function parseWebAssetBindings(value: unknown): ZWebAssetBinding[] {
  if (!Array.isArray(value) || value.length > 200) throw new Error("Asset bindings must be an array with at most 200 entries.");
  return value.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Invalid asset binding at index " + index + ".");
    const x = item as Record<string, unknown>;
    for (const key of ["page", "elementId", "sourcePath", "outputPath"]) {
      if (typeof x[key] !== "string" || !(x[key] as string).trim() || (x[key] as string).length > 512) throw new Error("Invalid " + key + " in asset binding " + index + ".");
    }
    return { page: x.page as string, elementId: x.elementId as string, sourcePath: x.sourcePath as string, outputPath: x.outputPath as string };
  });
}
async function createWebExportForSender(event: Electron.IpcMainInvokeEvent, payload: unknown) {
  trustedFrame(event);
  const project = projectDocuments.get(event.sender.id);
  if (!project) throw new Error("Open a Z project before exporting for web.");
  const raw = payload && typeof payload === "object" && "assets" in payload ? (payload as {assets: unknown}).assets : [];
  const assets = parseWebAssetBindings(raw);
  return { project, assets, result: await exportZProjectWebFromDirectory(project.root, { assets }, project.entry) };
}
type ZBuildTarget="web"|"android"|"androidAab"|"windows"|"windowsMsix"|"linux"|"linuxDeb"|"macos"|"ios";
type ZBuildMode="source"|"build";
type ZBuildEnvironment={platform:string;arch:string;node:boolean;npm:boolean;java:boolean;xcode:boolean;xcodegen:boolean;androidSdk:boolean;androidPlatform35:boolean;androidBuildTools35:boolean;androidReady:boolean;hostDesktopTarget:ZDesktopTarget|null;desktopReady:boolean};
async function pathIsDirectory(path:string){try{const x=await lstat(path);return x.isDirectory()&&!x.isSymbolicLink();}catch{return false;}}
function commandAvailable(command:string,args:string[]):boolean{
 try{return spawnSync(command,args,{encoding:"utf8",timeout:5000,windowsHide:true,shell:process.platform==="win32"}).status===0;}catch{return false;}
}
async function findAndroidSdk():Promise<string|null>{
 const local=process.env.LOCALAPPDATA??join(homedir(),"AppData","Local");
 const roots=[process.env.ANDROID_HOME,process.env.ANDROID_SDK_ROOT,
  process.platform==="win32"?join(local,"Android","Sdk"):null,
  process.platform==="darwin"?join(homedir(),"Library","Android","sdk"):null,
  process.platform==="linux"?join(homedir(),"Android","Sdk"):null].filter((x):x is string=>!!x);
 for(const root of roots)if(await pathIsDirectory(root))return realpath(root);
 return null;
}
async function getBuildEnvironment():Promise<ZBuildEnvironment>{
 const sdk=await findAndroidSdk();let platform35=false,buildTools35=false;
 if(sdk){platform35=await pathIsDirectory(join(sdk,"platforms","android-35"));try{buildTools35=(await readdir(join(sdk,"build-tools"))).some(x=>/^35\./.test(x));}catch{}}
 const java=commandAvailable("java",["-version"]),node=commandAvailable("node",["--version"]),npm=commandAvailable("npm",["--version"]),xcode=commandAvailable("xcodebuild",["-version"]),xcodegen=commandAvailable("xcodegen",["--version"]);
 const host:ZDesktopTarget|null=process.platform==="win32"?"windows":process.platform==="linux"?"linux":process.platform==="darwin"?"macos":null;
 return{platform:process.platform,arch:process.arch,node,npm,java,xcode,xcodegen,androidSdk:!!sdk,androidPlatform35:platform35,androidBuildTools35:buildTools35,androidReady:!!(java&&sdk&&platform35&&buildTools35),hostDesktopTarget:host,desktopReady:!!(node&&npm&&host)};
}
function runBuildCommand(command:string,args:string[],cwd:string,timeoutMs:number,env:NodeJS.ProcessEnv):Promise<string>{
 return new Promise((resolveBuild,reject)=>{
  const child=spawn(command,args,{cwd,env:{...env,CI:"true"},windowsHide:true});
  let output="",expired=false,settled=false;
  const append=(chunk:Buffer|string)=>{output+=typeof chunk==="string"?chunk:chunk.toString("utf8");if(output.length>180000)output=output.slice(-180000);};
  child.stdout?.on("data",append);child.stderr?.on("data",append);
  const timer=setTimeout(()=>{expired=true;child.kill();},timeoutMs);
  const finish=(error?:Error)=>{if(settled)return;settled=true;clearTimeout(timer);if(error)reject(error);else resolveBuild(output);};
  child.once("error",e=>finish(new Error("Could not start "+command+": "+e.message)));
  child.once("close",code=>{if(expired)return finish(new Error(command+" timed out.\n"+output.slice(-7000)));if(code!==0)return finish(new Error(command+" exited with code "+code+".\n"+output.slice(-7000)));finish();});
 });
}
function validateBuildRequest(value:unknown):{target:ZBuildTarget;mode:ZBuildMode;assets:ZWebAssetBinding[]}{
 if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Invalid build request.");
 const v=value as Record<string,unknown>;
 if(!["web","android","androidAab","windows","windowsMsix","linux","linuxDeb","macos","ios"].includes(String(v.target)))throw new Error("Unknown build target.");
 if(v.mode!=="source"&&v.mode!=="build")throw new Error("Build mode must be source or build.");
 return{target:v.target as ZBuildTarget,mode:v.mode,assets:parseWebAssetBindings(v.assets??[])};
}
async function saveBuildZip(parent:BrowserWindow,bytes:Uint8Array,name:string){
 const pick=await dialog.showSaveDialog(parent,{defaultPath:name,filters:[{name:"ZIP archive",extensions:["zip"]}]});
 if(pick.canceled||!pick.filePath)return{saved:false,canceled:true as const};
 const target=extname(pick.filePath).toLowerCase()===".zip"?pick.filePath:pick.filePath+".zip";
 const tmp=join(dirname(target),"."+basename(target)+"."+randomBytes(8).toString("hex")+".tmp");
 try{await writeFile(tmp,Buffer.from(bytes),{flag:"wx",mode:0o600});await rename(tmp,target);}catch(e){await rm(tmp,{force:true}).catch(()=>undefined);throw e;}
 return{saved:true,canceled:false as const,fileName:basename(target)};
}
async function writeGeneratedFiles(root:string,files:Map<string,string|Uint8Array>){
 for(const [name,value] of [...files].sort(([a],[b])=>a.localeCompare(b))){
  if(!name||name.startsWith("/")||name.includes("\\")||name.split("/").some(x=>!x||x==="."||x===".."))throw new Error("Generated project contained an unsafe output path.");
  const target=resolve(root,...name.split("/"));if(!isWithinDirectory(root,target))throw new Error("Generated project output escaped its temporary folder.");
  await mkdir(dirname(target),{recursive:true,mode:0o700});await writeFile(target,typeof value==="string"?value:Buffer.from(value),{flag:"wx",mode:name==="gradlew"?0o700:0o600});
 }
}
async function getGradleWrapperBytes():Promise<Buffer>{
 for(const path of [join(process.resourcesPath,"gradle-wrapper.jar"),join(app.getAppPath(),"resources","gradle-wrapper.jar")]){
  try{const info=await lstat(path);if(info.isFile()&&!info.isSymbolicLink()&&info.size>1000&&info.size<2*1024*1024)return readFile(path);}catch{}
 }
 throw new Error("Gradle Wrapper is missing from this Z Studio installation. Reinstall the latest build.");
}
async function buildIOSProject(event:Electron.IpcMainInvokeEvent,root:string,entry:string,mode:ZBuildMode){
 const compiled=await compileZProject(root,entry),generated=generateZIOSProject(compiled);
 if(!generated.ok||!generated.files.size)return{ok:false,target:"ios",diagnostics:generated.diagnostics};
 if(mode==="source"){
  const zip=createZWebZip({files:generated.files,diagnostics:generated.diagnostics,ok:true,entry:"README.md"}),saved=await saveBuildZip(senderWindow(event),zip.bytes,"Z-iOS-SwiftUI-Project.zip");
  return{ok:saved.saved,target:"ios",sourceProject:true,canceled:saved.canceled,fileName:saved.saved?saved.fileName:undefined,diagnostics:generated.diagnostics};
 }
 if(process.platform!=="darwin")return{ok:false,target:"ios",diagnostics:["iOS device and Simulator builds require macOS with Xcode. Configure a Remote Mac build worker to build from this host; this installation cannot create an IPA locally."]};
 if(!commandAvailable("xcodebuild",["-version"]))return{ok:false,target:"ios",diagnostics:["Xcode command-line tools are unavailable. Install/activate Xcode on this Mac before building iOS."]};
 if(!commandAvailable("xcodegen",["--version"]))return{ok:false,target:"ios",diagnostics:["XcodeGen is required to generate the native Xcode project. Install it through the managed toolchain setup, then retry."]};
 const dir=await mkdtemp(join(app.getPath("temp"),"zstudio-ios-build-"));
 try{
  await writeGeneratedFiles(dir,generated.files);
  await mkdir(join(dir,"Resources"),{recursive:true,mode:0o700});
  const projectLog=await runBuildCommand("xcodegen",["generate","-s","project.yml"],dir,5*60*1000,process.env);
  const buildLog=await runBuildCommand("xcodebuild",["-project","ZGeneratedApp.xcodeproj","-scheme","ZGeneratedApp","-sdk","iphonesimulator","-destination","generic/platform=iOS Simulator","-derivedDataPath",join(dir,"DerivedData"),"CODE_SIGNING_ALLOWED=NO","build"],dir,35*60*1000,process.env);
  const appPath=join(dir,"DerivedData","Build","Products","Debug-iphonesimulator","ZGeneratedApp.app"),info=await lstat(appPath);
  if(!info.isDirectory()||info.isSymbolicLink())throw new Error("Xcode completed but no valid iOS Simulator .app bundle was produced.");
  const archive=join(dir,"Z-iOS-Simulator-App.zip");
  await runBuildCommand("ditto",["-c","-k","--sequesterRsrc","--keepParent",appPath,archive],dir,5*60*1000,process.env);
  const pick=await dialog.showSaveDialog(senderWindow(event),{defaultPath:"Z-iOS-Simulator-App.zip",filters:[{name:"iOS Simulator app bundle",extensions:["zip"]}]});
  if(pick.canceled||!pick.filePath)return{ok:false,target:"ios",canceled:true,diagnostics:generated.diagnostics,log:(projectLog+"\n"+buildLog).slice(-6000)};
  const target=extname(pick.filePath).toLowerCase()===".zip"?pick.filePath:pick.filePath+".zip",tmp=join(dirname(target),"."+basename(target)+"."+randomBytes(8).toString("hex")+".tmp");
  try{await copyFile(archive,tmp);await rename(tmp,target);}catch(e){await rm(tmp,{force:true}).catch(()=>undefined);throw e;}
  return{ok:true,target,built:true,fileName:basename(target),diagnostics:[...generated.diagnostics,"Built an unsigned iOS Simulator .app bundle. This is not a device IPA; device distribution requires Apple signing credentials."],log:(projectLog+"\n"+buildLog).slice(-6000)};
 }finally{await rm(dir,{recursive:true,force:true});}
}
async function buildAndroidProject(event:Electron.IpcMainInvokeEvent,root:string,entry:string,mode:ZBuildMode,artifact:"apk"|"aab"="apk"){
 const project=await loadZProject(root,entry),generated=generateZAndroidProject(project);
 if(!generated.files.size)return{ok:false,target:"android",diagnostics:generated.diagnostics};
 const files=new Map<string,string|Uint8Array>(generated.files);files.set("gradle/wrapper/gradle-wrapper.jar",await getGradleWrapperBytes());
 if(mode==="source"){
  const zip=createZWebZip({files,diagnostics:generated.diagnostics,ok:true,entry:"README.md"}),saved=await saveBuildZip(senderWindow(event),zip.bytes,"Z-Android-Project.zip");
  return{ok:saved.saved,target:"android",sourceProject:true,canceled:saved.canceled,fileName:saved.saved?saved.fileName:undefined,diagnostics:generated.diagnostics};
 }
 const env=await getBuildEnvironment();
 if(!env.androidReady)return{ok:false,target:artifact==="aab"?"androidAab":"android",diagnostics:["Android build requires JDK 17, SDK Platform 35 and Android Build Tools 35.x. Set ANDROID_HOME or ANDROID_SDK_ROOT, then restart Z Studio."],environment:env};
 const dir=await mkdtemp(join(app.getPath("temp"),"zstudio-android-build-"));
 try{
  await writeGeneratedFiles(dir,files);const sdk=await findAndroidSdk();if(!sdk)throw new Error("Android SDK could not be resolved.");
  const gradleTask=artifact==="aab"?"bundleDebug":"assembleDebug";
  const command=process.platform==="win32"?"cmd.exe":"./gradlew",args=process.platform==="win32"?["/d","/s","/c","gradlew.bat "+gradleTask]:[gradleTask];
  const log=await runBuildCommand(command,args,dir,20*60*1000,{...process.env,ANDROID_HOME:sdk,ANDROID_SDK_ROOT:sdk});
  const output=artifact==="aab"?join(dir,"app","build","outputs","bundle","debug","app-debug.aab"):join(dir,"app","build","outputs","apk","debug","app-debug.apk"),info=await lstat(output);
  if(!info.isFile()||info.isSymbolicLink()||!info.size)throw new Error("Gradle completed but no valid debug "+artifact.toUpperCase()+" was found.\\n"+log.slice(-5000));
  const extension=artifact==="aab"?"aab":"apk",label=artifact==="aab"?"Android App Bundle":"Android APK";
  const pick=await dialog.showSaveDialog(senderWindow(event),{defaultPath:"Z-App-debug."+extension,filters:[{name:label,extensions:[extension]}]});
  if(pick.canceled||!pick.filePath)return{ok:false,target:artifact==="aab"?"androidAab":"android",canceled:true,diagnostics:generated.diagnostics,log:log.slice(-5000)};
  const target=extname(pick.filePath).toLowerCase()==="."+extension?pick.filePath:pick.filePath+"."+extension,tmp=join(dirname(target),"."+basename(target)+"."+randomBytes(8).toString("hex")+".tmp");
  try{await copyFile(output,tmp);await rename(tmp,target);}catch(e){await rm(tmp,{force:true}).catch(()=>undefined);throw e;}
  return{ok:true,target:artifact==="aab"?"androidAab":"android",built:true,fileName:basename(target),diagnostics:generated.diagnostics,log:log.slice(-5000)};
 }finally{await rm(dir,{recursive:true,force:true});}
}
async function buildDesktopProject(event:Electron.IpcMainInvokeEvent,root:string,entry:string,target:ZDesktopTarget,assets:ZWebAssetBinding[],mode:ZBuildMode,outputFormat:"native"|"msix"|"deb"="native"){
 const web=await exportZProjectWebFromDirectory(root,{assets},entry);if(!web.ok)return{ok:false,target,diagnostics:web.diagnostics};
 const generated=generateZDesktopProject(web,target);if(!generated.files.size)return{ok:false,target,diagnostics:generated.diagnostics};
 if(mode==="source"){
  const zip=createZWebZip({files:generated.files,diagnostics:generated.diagnostics,ok:true,entry:"README.md"}),saved=await saveBuildZip(senderWindow(event),zip.bytes,"Z-"+target.toUpperCase()+"-Project.zip");
  return{ok:saved.saved,target,sourceProject:true,canceled:saved.canceled,fileName:saved.saved?saved.fileName:undefined,diagnostics:generated.diagnostics};
 }
 const env=await getBuildEnvironment();
 if(env.hostDesktopTarget!==target)return{ok:false,target,diagnostics:["Native "+target+" packages must be built on a "+target+" computer. Export the build project ZIP to continue on this host."],environment:env};
 if(!env.desktopReady)return{ok:false,target,diagnostics:["Node.js and npm are required for native desktop packaging. Install Node.js 22 and reopen Z Studio."],environment:env};
 const dir=await mkdtemp(join(app.getPath("temp"),"zstudio-desktop-build-"));
 try{
  await writeGeneratedFiles(dir,generated.files);
  const installCommand=process.platform==="win32"?"cmd.exe":"npm";
  const installArgs=process.platform==="win32"?["/d","/s","/c","npm install --no-audit --no-fund"]:["install","--no-audit","--no-fund"];
  const installLog=await runBuildCommand(installCommand,installArgs,dir,15*60*1000,process.env);
  const script=target==="windows"?"package:windows":target==="linux"?"package:linux":"package:macos";
  const buildCommand=process.platform==="win32"?"cmd.exe":"npm";
  const buildArgs=process.platform==="win32"?["/d","/s","/c","npm run "+script]:["run",script];
  let buildLog=await runBuildCommand(buildCommand,buildArgs,dir,25*60*1000,process.env);
  const dist=join(dir,"dist");
  if(outputFormat==="msix"){
   if(target!=="windows"||process.platform!=="win32")throw new Error("MSIX packaging requires a Windows host.");
   const script=app.isPackaged?join(process.resourcesPath,"create-msix.ps1"):join(app.getAppPath(),"scripts","create-msix.ps1");
   const msixLog=await runBuildCommand("powershell.exe",["-NoProfile","-ExecutionPolicy","Bypass","-File",script,"-SourceDirectory",join(dist,"win-unpacked"),"-OutputPath",join(dist,"Z-App.msix"),"-Version","1.0.0.0","-PackageName","PMBSIAM.ZApp","-Publisher","CN=PMB SIAM","-DisplayName","Z App","-ExecutableName","Z App.exe"],dir,5*60*1000,process.env);
   buildLog+="\\n"+msixLog;
  }
  const names=await readdir(dist),suffix=outputFormat==="msix"?".msix":outputFormat==="deb"?".deb":target==="windows"?".exe":target==="linux"?".appimage":".dmg",choices:string[]=[];
  for(const name of names){if(extname(name).toLowerCase()!==suffix)continue;const full=join(dist,name),info=await lstat(full);if(info.isFile()&&!info.isSymbolicLink()&&info.size){if(info.size>=1_000_000_000)throw new Error("Generated installer exceeds the 1 GB V2 size budget.");choices.push(full);}}
  if(!choices.length)throw new Error("Packaging completed but no "+suffix+" artifact was found.\n"+buildLog.slice(-5000));
  choices.sort((a,b)=>Number(basename(b).toLowerCase().includes("setup"))-Number(basename(a).toLowerCase().includes("setup"))||a.localeCompare(b));
  const pick=await dialog.showSaveDialog(senderWindow(event),{defaultPath:basename(choices[0]),filters:[{name:outputFormat==="msix"?"Windows MSIX":target+" app package",extensions:[suffix.slice(1)]}]});
  if(pick.canceled||!pick.filePath)return{ok:false,target,canceled:true,diagnostics:generated.diagnostics};
  const targetPath=extname(pick.filePath).toLowerCase()===suffix?pick.filePath:pick.filePath+suffix,tmp=join(dirname(targetPath),"."+basename(targetPath)+"."+randomBytes(8).toString("hex")+".tmp");
  try{await copyFile(choices[0],tmp);await rename(tmp,targetPath);}catch(e){await rm(tmp,{force:true}).catch(()=>undefined);throw e;}
  return{ok:true,target,built:true,fileName:basename(targetPath),diagnostics:generated.diagnostics,log:(installLog+"\n"+buildLog).slice(-6000)};
 }finally{await rm(dir,{recursive:true,force:true});}
}
ipcMain.handle("z:build-environment",async event=>{trustedFrame(event);if(!projectDocuments.has(event.sender.id))throw new Error("Open a Z project before checking build tools.");return getBuildEnvironment();});
ipcMain.handle("z:build-platform",async(event,payload:unknown)=>{
 trustedFrame(event);const project=projectDocuments.get(event.sender.id);if(!project)throw new Error("Open a Z project before building an app.");
 const request=validateBuildRequest(payload);
 if(request.target==="web"){
  const web=await exportZProjectWebFromDirectory(project.root,{assets:request.assets},project.entry);if(!web.ok)return{ok:false,target:"web",diagnostics:web.diagnostics};
  const archive=createZWebZip(web),saved=await saveBuildZip(senderWindow(event),archive.bytes,"Z-Web-App.zip");
  return{ok:saved.saved,target:"web",built:saved.saved,canceled:saved.canceled,fileName:saved.saved?saved.fileName:undefined,diagnostics:web.diagnostics};
 }
 if(request.target==="android"||request.target==="androidAab")return buildAndroidProject(event,project.root,project.entry,request.mode,request.target==="androidAab"?"aab":"apk");
 if(request.target==="ios")return buildIOSProject(event,project.root,project.entry,request.mode);
 if(request.target==="windowsMsix")return buildDesktopProject(event,project.root,project.entry,"windows",request.assets,request.mode,"msix");
 if(request.target==="linuxDeb")return buildDesktopProject(event,project.root,project.entry,"linux",request.assets,request.mode,"deb");
 return buildDesktopProject(event,project.root,project.entry,request.target,request.assets,request.mode);
});
ipcMain.handle("z:web-export-pick-assets", async event => {
  trustedFrame(event);
  const project=projectDocuments.get(event.sender.id);
  if(!project)throw new Error("Open a Z project before importing media.");
  const picked=await dialog.showOpenDialog(senderWindow(event),{
    properties:["openFile","multiSelections"],
    filters:[
      {name:"Supported media",extensions:WEB_MEDIA_EXTENSIONS},
      {name:"Images",extensions:["png","jpg","jpeg","gif","webp","avif"]},
      {name:"Video",extensions:["mp4","webm","ogv"]},
      {name:"Audio",extensions:["mp3","wav","ogg","m4a","aac","flac"]}
    ]
  });
  if(picked.canceled||picked.filePaths.length===0)return {canceled:true,imported:[] as Array<{name:string;sourcePath:string;size:number}>,diagnostics:[] as string[]};
  if(picked.filePaths.length>WEB_MEDIA_MAX_FILES)throw new Error("Select no more than "+WEB_MEDIA_MAX_FILES+" media files at once.");
  const root=await realpath(project.root);
  if(root!==project.root)throw new Error("Project root changed; reopen it before importing media.");
  const assetsDir=join(root,"assets");
  try{await mkdir(assetsDir,{mode:0o700});}catch(error){if((error as NodeJS.ErrnoException).code!=="EEXIST")throw error;}
  const directoryInfo=await lstat(assetsDir);
  if(!directoryInfo.isDirectory()||directoryInfo.isSymbolicLink()||await realpath(assetsDir)!==assetsDir)throw new Error("Project assets directory must be a regular directory inside the project.");
  const imported:Array<{name:string;sourcePath:string;size:number}>=[];
  const diagnostics:string[]=[];
  let total=0;
  for(const source of picked.filePaths){
    const extension=extname(source).toLowerCase();
    if(!WEB_MEDIA_EXTENSION_SET.has(extension)){diagnostics.push("Skipped unsupported media file: "+basename(source));continue;}
    const info=await lstat(source);
    if(!info.isFile()||info.isSymbolicLink()||info.size<=0||info.size>WEB_MEDIA_MAX_FILE){diagnostics.push("Skipped non-regular or oversized media file: "+basename(source));continue;}
    if(total+info.size>WEB_MEDIA_MAX_TOTAL){diagnostics.push("Skipped remaining files because the 64 MiB import limit was reached.");break;}
    const handle=await open(source,"r");
    let bytes:Buffer;
    try{
      const opened=await handle.stat();
      if(!opened.isFile()||opened.dev!==info.dev||opened.ino!==info.ino||opened.size!==info.size||opened.mtimeMs!==info.mtimeMs)throw new Error("Selected media changed during import.");
      bytes=Buffer.alloc(info.size);
      const read=await handle.read(bytes,0,bytes.length,0);
      const latest=await handle.stat();
      if(read.bytesRead!==info.size||latest.dev!==opened.dev||latest.ino!==opened.ino||latest.size!==opened.size||latest.mtimeMs!==opened.mtimeMs)throw new Error("Selected media changed while being copied.");
    }finally{await handle.close();}
    const stem=basename(source,extension).normalize("NFKC").replace(/[^A-Za-z0-9_-]/g,"_").replace(/^_+|_+$/g,"").slice(0,80)||"media";
    let fileName=stem+extension,target=join(assetsDir,fileName);
    try{await writeFile(target,bytes,{flag:"wx",mode:0o600});}
    catch(error){
      if((error as NodeJS.ErrnoException).code!=="EEXIST")throw error;
      fileName=stem+"-"+randomBytes(4).toString("hex")+extension;
      target=join(assetsDir,fileName);
      await writeFile(target,bytes,{flag:"wx",mode:0o600});
    }
    total+=bytes.length;
    imported.push({name:fileName,sourcePath:"assets/"+fileName,size:bytes.length});
  }
  return {canceled:false,imported,diagnostics};
});
ipcMain.handle("z:web-export-discover-assets", async event => {
  trustedFrame(event);
  const project=projectDocuments.get(event.sender.id);
  if(!project)throw new Error("Open a Z project before scanning assets.");
  if(await realpath(project.root)!==project.root)throw new Error("Project root changed; reopen it before scanning assets.");
  const assets:ZDiscoveredWebAsset[]=await discoverZProjectWebAssets(project.root);
  return assets;
});
ipcMain.handle("z:web-export-live-preview", async (event,payload:unknown) => {
  const {result}=await createWebExportForSender(event,payload);
  if(!result.ok)return {opened:false,entry:result.entry,diagnostics:result.diagnostics};
  const previous=webPreviewWindows.get(event.sender.id);
  if(previous&&!previous.window.isDestroyed())previous.window.close();
  const directory=await mkdtemp(join(app.getPath("temp"),"zstudio-web-preview-"));
  let preview:BrowserWindow|null=null;
  try{
    await writeZWebExport(result,directory);
    preview=new BrowserWindow({
      parent:senderWindow(event),width:1280,height:860,minWidth:800,minHeight:600,
      title:"Z Studio · Web Preview · "+result.entry,autoHideMenuBar:true,show:false,backgroundColor:"#ffffff",
      webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true,allowRunningInsecureContent:false,webviewTag:false,devTools:!app.isPackaged}
    });
    const guard=(navigation:Electron.Event,url:string)=>{
      try{
        const parsed=new URL(url);
        if(parsed.protocol!=="file:"){navigation.preventDefault();return;}
        const target=resolve(fileURLToPath(url));
        if(!isWithinDirectory(directory,target))navigation.preventDefault();
      }catch{navigation.preventDefault();}
    };
    preview.webContents.setWindowOpenHandler(()=>({action:"deny"}));
    preview.webContents.on("will-navigate",guard);
    preview.webContents.on("will-redirect",guard);
    preview.webContents.on("will-attach-webview",navigation=>navigation.preventDefault());
    const ownedWindow=preview;
    preview.on("closed",()=>{
      const current=webPreviewWindows.get(event.sender.id);
      if(current?.window===ownedWindow)webPreviewWindows.delete(event.sender.id);
      void rm(directory,{recursive:true,force:true});
    });
    await preview.loadFile(join(directory,result.entry+".html"));
    webPreviewWindows.set(event.sender.id,{window:preview,directory});
    preview.show();
    return {opened:true,entry:result.entry,diagnostics:result.diagnostics};
  }catch(error){
    if(preview&&!preview.isDestroyed())preview.close();
    await rm(directory,{recursive:true,force:true});
    throw error;
  }
});
ipcMain.handle("z:web-export-preview", async (event, payload: unknown) => {
  const { project, assets, result } = await createWebExportForSender(event, payload);
  return { ok: result.ok, entry: result.entry, diagnostics: result.diagnostics, files: [...result.files.keys()].sort(), assetCount: assets.length };
});
ipcMain.handle("z:web-export-zip", async (event, payload: unknown) => {
  const { result } = await createWebExportForSender(event, payload);
  if (!result.ok) return { saved: false, canceled: false, ok: false, diagnostics: result.diagnostics };
  const archive = createZWebZip(result);
  const picked = await dialog.showSaveDialog(senderWindow(event), {
    defaultPath: archive.fileName,
    filters: [{ name: "ZIP archive", extensions: ["zip"] }]
  });
  if (picked.canceled || !picked.filePath) return { saved: false, canceled: true, ok: true, diagnostics: result.diagnostics };
  const target = extname(picked.filePath).toLowerCase() === ".zip" ? picked.filePath : picked.filePath + ".zip";
  const temporary = join(dirname(target), "." + basename(target) + "." + randomBytes(8).toString("hex") + ".tmp");
  try {
    await writeFile(temporary, Buffer.from(archive.bytes), { flag: "wx", mode: 0o600 });
    await rename(temporary, target);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
  return { saved: true, canceled: false, ok: true, fileName: basename(target), entries: archive.entries, diagnostics: result.diagnostics };
});

ipcMain.handle("z:save-project-file", async (event, payload: unknown) => {
  trustedFrame(event);
  if (!payload || typeof payload !== "object" || !("name" in payload) || !("content" in payload)) throw new Error("Invalid project save request.");
  const { name, content } = payload as { name: unknown; content: unknown };
  if (typeof name !== "string" || !/^[A-Za-z][A-Za-z0-9]*$/.test(name) || name.toLowerCase() === "secrets") throw new Error("Invalid or prohibited project page name.");
  assertSourceContent(content);
  const project = projectDocuments.get(event.sender.id);
  const targetPath = project?.files.get(name);
  if (!project || !targetPath) throw new Error("The requested page is not part of the currently loaded project.");
  const root = resolve(project.root);
  const target = resolve(targetPath);
  const rel = relative(root, target);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel) || rel.split(sep).includes("..")) throw new Error("Project page escaped the selected project root.");
  const info = await lstat(target);
  if (!info.isFile() || info.isSymbolicLink() || await realpath(target) !== target) throw new Error("Project page changed or became a symbolic link; refusing to save.");
  const temporaryPath = join(dirname(target), `.${basename(target)}.${process.pid}.${Date.now()}.tmp`);
  try {
    await writeFile(temporaryPath, content, { encoding: "utf8", flag: "wx", mode: 0o600 });
    const latest = await lstat(target);
    if (!latest.isFile() || latest.isSymbolicLink() || latest.dev !== info.dev || latest.ino !== info.ino) throw new Error("Project page changed during save; refusing replacement.");
    await rename(temporaryPath, target);
  } catch (error) { await rm(temporaryPath, { force: true }).catch(() => undefined); throw error; }
  return { name: basename(target) };
});
ipcMain.handle("z:create-project-file", async (event, payload: unknown) => {
  trustedFrame(event);
  if (!payload || typeof payload !== "object" || !("name" in payload)) throw new Error("Invalid create-file request.");
  const name = (payload as { name: unknown }).name;
  if (typeof name !== "string" || !/^[A-Za-z][A-Za-z0-9]*$/.test(name) || name.toLowerCase() === "secrets" || name.toLowerCase() === "index") {
    throw new Error("Choose a new page name; index and secrets are reserved.");
  }
  const project = projectDocuments.get(event.sender.id);
  if (!project) throw new Error("Open a project before creating a page.");
  const root = await realpath(project.root);
  if (root !== project.root) throw new Error("Project root changed; reopen the project.");
  const target = join(root, name + ".z");
  try { await writeFile(target, "", { encoding: "utf8", flag: "wx", mode: 0o600 }); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new Error("A page with that name already exists."); throw error; }
  project.files.set(name, target);
  return { name: name + ".z", content: "" };
});

ipcMain.handle("z:rename-project-file", async (event, payload: unknown) => {
  trustedFrame(event);
  if (!payload || typeof payload !== "object" || !("from" in payload) || !("to" in payload)) throw new Error("Invalid rename request.");
  const { from, to } = payload as { from: unknown; to: unknown };
  const valid = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z][A-Za-z0-9]*$/.test(value) && value.toLowerCase() !== "secrets" && value.toLowerCase() !== "index";
  if (!valid(from) || !valid(to) || from === to) throw new Error("Invalid source or destination page name.");
  const project = projectDocuments.get(event.sender.id);
  const source = project?.files.get(from);
  if (!project || !source) throw new Error("The source page is not in the loaded project.");
  const root = await realpath(project.root);
  if (root !== project.root || await realpath(dirname(source)) !== root) throw new Error("Project page is no longer inside the selected root.");
  const info = await lstat(source);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error("Only regular project files can be renamed.");
  const destination = join(root, to + ".z");
  try { await lstat(destination); throw new Error("A page with that name already exists."); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  await rename(source, destination);
  project.files.delete(from);
  project.files.set(to, destination);
  return { from: from + ".z", name: to + ".z" };
});

ipcMain.handle("z:delete-project-file", async (event, payload: unknown) => {
  trustedFrame(event);
  if (!payload || typeof payload !== "object" || !("name" in payload)) throw new Error("Invalid delete request.");
  const name = (payload as { name: unknown }).name;
  if (typeof name !== "string" || !/^[A-Za-z][A-Za-z0-9]*$/.test(name) || name.toLowerCase() === "secrets" || name.toLowerCase() === "index") {
    throw new Error("The entry page and secrets file cannot be deleted here.");
  }
  const project = projectDocuments.get(event.sender.id);
  const target = project?.files.get(name);
  if (!project || !target) throw new Error("The page is not in the loaded project.");
  const root = await realpath(project.root);
  if (root !== project.root || await realpath(dirname(target)) !== root) throw new Error("Project page is no longer inside the selected root.");
  const info = await lstat(target);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error("Only regular project files can be deleted.");
  await rm(target);
  project.files.delete(name);
  return { name: name + ".z" };
});

type PendingAuthFlow = { flowId: string; verifier: string; kind: "oauth" | "signup"; createdAt: number };
function makeAuthCallbackUrl(flowId: string): string {
  const callback = new URL("zstudio://auth/callback");
  callback.searchParams.set("flow", flowId);
  return callback.toString();
}
function currentProjectRoot(): string | null {
  if (!win || win.isDestroyed()) return null;
  return projectDocuments.get(win.webContents.id)?.root ?? null;
}
function notifyAuthCallback(result: { ok: boolean; message: string }): void {
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
    win.webContents.send("z:supabase-auth-callback", result);
  }
}
async function completeSupabaseAuthCallback(root: string, callbackValue: string): Promise<{ ok: boolean; message: string }> {
  if (callbackValue.length > 8192) throw new Error("Supabase callback URL exceeds its safety limit.");
  const callback = new URL(callbackValue);
  if (callback.protocol !== AUTH_CALLBACK_SCHEME + ":" || callback.hostname !== "auth" || callback.pathname !== "/callback" ||
      callback.username || callback.password || callback.port || callback.hash) throw new Error("Unrecognized Z Studio authentication callback.");
  const flowValues = callback.searchParams.getAll("flow");
  if (flowValues.length !== 1 || !/^[A-Za-z0-9_-]{20,40}$/.test(flowValues[0])) throw new Error("Authentication callback is missing its flow identifier.");
  const secrets = await readProjectSecrets({ root });
  let pending: PendingAuthFlow;
  try {
    const value: unknown = JSON.parse(secrets[INTERNAL_AUTH_PENDING] ?? "null");
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    const item = value as Record<string, unknown>;
    if (typeof item.flowId !== "string" || typeof item.verifier !== "string" ||
        (item.kind !== "oauth" && item.kind !== "signup") || typeof item.createdAt !== "number" ||
        !/^[A-Za-z0-9_-]{20,40}$/.test(item.flowId) || !/^[A-Za-z0-9_-]{43,128}$/.test(item.verifier)) throw new Error();
    pending = { flowId: item.flowId, verifier: item.verifier, kind: item.kind, createdAt: item.createdAt };
  } catch { throw new Error("No valid encrypted PKCE flow is waiting for this callback. Start sign-in again."); }
  if (pending.flowId !== flowValues[0]) throw new Error("This authentication callback does not match the pending sign-in request.");
  const maxAge = pending.kind === "signup" ? 48 * 60 * 60 * 1000 : 10 * 60 * 1000;
  if (Date.now() - pending.createdAt > maxAge || pending.createdAt > Date.now() + 60_000) {
    delete secrets[INTERNAL_AUTH_PENDING];
    await writeProjectSecrets(root, secrets);
    throw new Error("This authentication request expired. Start sign-in again.");
  }
  const errors = callback.searchParams.getAll("error");
  const descriptions = callback.searchParams.getAll("error_description");
  if (errors.length > 1 || descriptions.length > 1) throw new Error("Invalid authentication callback parameters.");
  if (errors.length) {
    delete secrets[INTERNAL_AUTH_PENDING];
    await writeProjectSecrets(root, secrets);
    const reason = descriptions[0] ? descriptions[0].replace(/[\\u0000-\\u001f\\u007f]/g, "").slice(0, 180) : errors[0].slice(0, 80);
    return { ok: false, message: "Authentication was not completed: " + reason };
  }
  const codes = callback.searchParams.getAll("code");
  if (codes.length !== 1 || codes[0].length < 8 || codes[0].length > 2048) throw new Error("Authentication callback has no valid one-time authorization code.");
  const result = await executeSupabaseAuth(secrets, "exchangeCode", { code: codes[0], verifier: pending.verifier });
  if (!result.session || !result.user) throw new Error("Supabase did not return a complete authenticated session.");
  secrets[INTERNAL_AUTH_SESSION] = JSON.stringify(result.session);
  secrets[INTERNAL_AUTH_USER] = JSON.stringify(result.user);
  delete secrets[INTERNAL_AUTH_PENDING];
  await writeProjectSecrets(root, secrets);
  return { ok: true, message: "Authentication completed. Your encrypted session is ready in Z Studio." };
}
async function receiveSupabaseDeepLink(value: string): Promise<void> {
  if (!value.startsWith(AUTH_CALLBACK_SCHEME + "://")) return;
  const root = currentProjectRoot();
  if (!root) { queuedAuthCallback = value; if (win && !win.isDestroyed()) win.focus(); return; }
  try {
    const result = await completeSupabaseAuthCallback(root, value);
    notifyAuthCallback(result);
  } catch (error) {
    queuedAuthCallback = value;
    notifyAuthCallback({ ok: false, message: error instanceof Error ? error.message : "Supabase callback failed." });
  }
}
async function startSupabaseOAuth(root: string, secrets: ProjectSecrets, provider: string): Promise<void> {
  queuedAuthCallback = null;
  const pair = createSupabasePkcePair();
  const flowId = randomBytes(18).toString("base64url");
  const callback = makeAuthCallbackUrl(flowId);
  const authUrl = createSupabaseOAuthUrl(secrets, provider, callback, pair.challenge);
  secrets[INTERNAL_AUTH_PENDING] = JSON.stringify({ flowId, verifier: pair.verifier, kind: "oauth", createdAt: Date.now() } satisfies PendingAuthFlow);
  await writeProjectSecrets(root, secrets);
  try { await shell.openExternal(authUrl); }
  catch (error) {
    delete secrets[INTERNAL_AUTH_PENDING];
    await writeProjectSecrets(root, secrets);
    throw error;
  }
}

async function loadSavedSupabaseSession(root: string, secrets: ProjectSecrets): Promise<{ session: SupabaseAuthSession | null; user: SupabaseAuthUser | null }> {
  let session: SupabaseAuthSession | null = null;
  let user: SupabaseAuthUser | null = null;
  try {
    const value: unknown = JSON.parse(secrets[INTERNAL_AUTH_SESSION] ?? "null");
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const item = value as Record<string, unknown>;
      if (typeof item.access_token === "string" && typeof item.refresh_token === "string" && typeof item.expires_at === "number" && item.access_token.length <= 8192 && item.refresh_token.length <= 8192) session = { access_token: item.access_token, refresh_token: item.refresh_token, expires_at: item.expires_at };
    }
    const profile: unknown = JSON.parse(secrets[INTERNAL_AUTH_USER] ?? "null");
    if (profile && typeof profile === "object" && !Array.isArray(profile)) {
      const item = profile as Record<string, unknown>;
      if (typeof item.id === "string") user = { id: item.id, email: typeof item.email === "string" ? item.email : null };
    }
  } catch { throw new Error("Saved Supabase Auth data is corrupt; sign in again."); }
  if (session && session.expires_at <= Math.floor(Date.now() / 1000) + 60) {
    const pending = supabaseRefreshLocks.get(root);
    if (pending) return pending;
    const refreshing = (async () => {
      const refreshed = await executeSupabaseAuth(secrets, "refresh", undefined, session);
      const nextSession = refreshed.session;
      const nextUser = refreshed.user ?? user;
      if (nextSession) {
        secrets[INTERNAL_AUTH_SESSION] = JSON.stringify(nextSession);
        if (nextUser) secrets[INTERNAL_AUTH_USER] = JSON.stringify(nextUser);
        await writeProjectSecrets(root, secrets);
      }
      return { session: nextSession, user: nextUser };
    })();
    supabaseRefreshLocks.set(root, refreshing);
    try { const latest = await refreshing; session = latest.session; user = latest.user; }
    finally { if (supabaseRefreshLocks.get(root) === refreshing) supabaseRefreshLocks.delete(root); }
  }
  return { session, user };
}
function publicAuthState(result: { session: SupabaseAuthSession | null; user: SupabaseAuthUser | null }) {
  return { authenticated: !!result.session, user: result.user, expiresAt: result.session?.expires_at ?? null };
}
ipcMain.handle("z:secrets-list", async event => {
  trustedFrame(event);
  const { project } = await getProjectForSecrets(event);
  return visibleSecretNames(await readProjectSecrets(project));
});
ipcMain.handle("z:secrets-set", async (event, payload: unknown) => {
  trustedFrame(event);
  if (!payload || typeof payload !== "object" || !("name" in payload) || !("value" in payload)) throw new Error("Invalid secret update request.");
  const { name, value } = payload as { name: unknown; value: unknown };
  assertSecretName(name);
  if (name === INTERNAL_AUTH_SESSION || name === INTERNAL_AUTH_USER || name === INTERNAL_AUTH_PENDING) throw new Error("This name is reserved for the protected Auth session manager.");
  if (typeof value !== "string" || value.length === 0 || Buffer.byteLength(value, "utf8") > MAX_SECRET_VALUE_BYTES) throw new Error("Secret values must be non-empty and no larger than 8 KiB.");
  const { project, root } = await getProjectForSecrets(event);
  const secrets = await readProjectSecrets(project); secrets[name] = value; await writeProjectSecrets(root, secrets);
  return { saved: true, names: visibleSecretNames(secrets) };
});
ipcMain.handle("z:secrets-delete", async (event, payload: unknown) => {
  trustedFrame(event);
  if (!payload || typeof payload !== "object" || !("name" in payload)) throw new Error("Invalid secret deletion request.");
  const name = (payload as { name: unknown }).name; assertSecretName(name);
  if (name === INTERNAL_AUTH_SESSION || name === INTERNAL_AUTH_USER || name === INTERNAL_AUTH_PENDING) throw new Error("Protected Auth session entries cannot be deleted through the Secrets editor.");
  const { project, root } = await getProjectForSecrets(event);
  const secrets = await readProjectSecrets(project);
  if (!Object.hasOwn(secrets, name)) return { deleted: false, names: visibleSecretNames(secrets) };
  delete secrets[name]; await writeProjectSecrets(root, secrets);
  return { deleted: true, names: visibleSecretNames(secrets) };
});
ipcMain.handle("z:supabase-auth-oauth", async (event, payload: unknown) => {
  trustedFrame(event);
  if (!payload || typeof payload !== "object" || !("provider" in payload) || typeof (payload as {provider:unknown}).provider !== "string") throw new Error("Invalid OAuth provider request.");
  const { project, root } = await getProjectForSecrets(event);
  const secrets = await readProjectSecrets(project);
  await startSupabaseOAuth(root, secrets, (payload as {provider:string}).provider);
  return { opened: true };
});
ipcMain.handle("z:supabase-auth-state", async event => {
  trustedFrame(event);
  const { project, root } = await getProjectForSecrets(event);
  if (queuedAuthCallback) { const queued = queuedAuthCallback; try { const result = await completeSupabaseAuthCallback(root, queued); queuedAuthCallback = null; notifyAuthCallback(result); } catch (error) { notifyAuthCallback({ ok: false, message: error instanceof Error ? error.message : "Supabase callback failed." }); } }
  return publicAuthState(await loadSavedSupabaseSession(root, await readProjectSecrets(project)));
});
ipcMain.handle("z:supabase-auth-sign-in", async (event, payload: unknown) => {
  trustedFrame(event);
  const { project, root } = await getProjectForSecrets(event);
  const secrets = await readProjectSecrets(project);
  const result = await executeSupabaseAuth(secrets, "signIn", payload);
  if (!result.session || !result.user) throw new Error("Supabase did not return a signed-in session.");
  secrets[INTERNAL_AUTH_SESSION] = JSON.stringify(result.session); secrets[INTERNAL_AUTH_USER] = JSON.stringify(result.user);
  await writeProjectSecrets(root, secrets);
  return publicAuthState(result);
});
ipcMain.handle("z:supabase-auth-sign-up", async (event, payload: unknown) => {
  trustedFrame(event);
  const { project, root } = await getProjectForSecrets(event);
  const secrets = await readProjectSecrets(project);
  if (!payload || typeof payload !== "object" || !("email" in payload) || !("password" in payload)) throw new Error("Invalid Supabase signup request.");
  const credentials = payload as { email: unknown; password: unknown };
  queuedAuthCallback = null;
  const pair = createSupabasePkcePair();
  const flowId = randomBytes(18).toString("base64url");
  const redirectTo = makeAuthCallbackUrl(flowId);
  secrets[INTERNAL_AUTH_PENDING] = JSON.stringify({ flowId, verifier: pair.verifier, kind: "signup", createdAt: Date.now() } satisfies PendingAuthFlow);
  await writeProjectSecrets(root, secrets);
  let result;
  try {
    result = await executeSupabaseAuth(secrets, "signUp", { email: credentials.email, password: credentials.password, codeChallenge: pair.challenge, redirectTo });
  } catch (error) {
    delete secrets[INTERNAL_AUTH_PENDING];
    await writeProjectSecrets(root, secrets);
    throw error;
  }
  if (result.session && result.user) {
    secrets[INTERNAL_AUTH_SESSION] = JSON.stringify(result.session); secrets[INTERNAL_AUTH_USER] = JSON.stringify(result.user);
    delete secrets[INTERNAL_AUTH_PENDING];
  }
  await writeProjectSecrets(root, secrets);
  return { ...publicAuthState(result), needsEmailConfirmation: result.needsEmailConfirmation };
});
ipcMain.handle("z:supabase-auth-sign-out", async event => {
  trustedFrame(event);
  const { project, root } = await getProjectForSecrets(event);
  const secrets = await readProjectSecrets(project);
  const saved = await loadSavedSupabaseSession(root, secrets);
  if (saved.session) await executeSupabaseAuth(secrets, "signOut", undefined, saved.session);
  delete secrets[INTERNAL_AUTH_SESSION]; delete secrets[INTERNAL_AUTH_USER];
  await writeProjectSecrets(root, secrets);
  return { authenticated: false, user: null, expiresAt: null };
});
ipcMain.handle("z:supabase-query", async (event, payload: unknown) => {
  trustedFrame(event);
  const { project, root } = await getProjectForSecrets(event);
  const secrets = await readProjectSecrets(project);
  const saved = await loadSavedSupabaseSession(root, secrets);
  const effectiveSecrets = saved.session ? { ...secrets, SUPABASE_ACCESS_TOKEN: saved.session.access_token } : secrets;
  return executeSupabaseQuery(effectiveSecrets, payload, new AbortController().signal);
});

ipcMain.handle("z:api-request", async (event, payload: unknown) => {
  trustedFrame(event);
  const { project } = await getProjectForSecrets(event);
  const secrets = await readProjectSecrets(project);
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("Invalid Z API request.");
  return executeZApiRequest(payload as ZApiRequest, secrets);
});

ipcMain.handle("z:terminal-run", async (event, payload: unknown) => {
  trustedFrame(event);
  const project = projectDocuments.get(event.sender.id);
  if (!project) throw new Error("Open a Z project before using the integrated terminal.");
  if (!payload || typeof payload !== "object" || !("command" in payload) || typeof (payload as {command:unknown}).command !== "string") throw new Error("Invalid terminal command request.");
  return runZTerminalCommand((payload as {command:string}).command, project.root);
});

ipcMain.handle("z:clipboard-write", (event, payload: unknown) => {
  trustedFrame(event);
  if (!payload || typeof payload !== "object" || !("text" in payload)) throw new Error("Invalid clipboard request.");
  const value = (payload as { text: unknown }).text;
  if (typeof value !== "string" || Buffer.byteLength(value, "utf8") > 100_000) throw new Error("Clipboard text must be a string no larger than 100 KiB.");
  clipboard.writeText(value);
  return { written: true };
});

ipcMain.handle("z:save", async (event, payload: unknown) => {
  trustedFrame(event);
  if (!payload || typeof payload !== "object" || !("content" in payload)) throw new Error("Invalid save request.");
  const content = (payload as { content: unknown }).content;
  assertSourceContent(content);
  let path = openDocuments.get(event.sender.id);
  if (!path) {
    const picked = await dialog.showSaveDialog(senderWindow(event), {
      defaultPath: "untitled.z", filters: [{ name: "Z source", extensions: ["z"] }]
    });
    if (picked.canceled || !picked.filePath) return null;
    path = picked.filePath;
    if (!extname(path)) path += ".z";
  }
  assertZFile(path);
  const temporaryPath = join(dirname(path), `.${basename(path)}.${process.pid}.${Date.now()}.tmp`);
  try {
    await writeFile(temporaryPath, content, { encoding: "utf8", flag: "wx", mode: 0o600 });
    await rename(temporaryPath, path);
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => undefined);
    throw error;
  }
  openDocuments.set(event.sender.id, path);
  return { name: basename(path) };
});

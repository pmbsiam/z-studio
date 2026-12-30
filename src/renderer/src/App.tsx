import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Editor, { loader, type OnMount } from "@monaco-editor/react";
import * as monaco from "monaco-editor";

// Use the Monaco package bundled with the installer. Never fetch editor assets from a CDN.
loader.config({ monaco });
import type * as Monaco from "monaco-editor";
import { Activity, Braces, ChevronDown, Code2, FileCode2, FilePlus, FolderOpen, Pencil, Plus, Save, Search, Settings2, Smartphone, Terminal, Trash2, KeyRound, UserRound, LogOut, Globe, Package, X, Link2, FileUp, FileSearch, Eye, Sparkles } from "lucide-react";
import { registerZLanguage } from "./zLanguage";
import { parseZSource } from "../../compiler/parser";
import { analyzeZDocument } from "../../compiler/semantic";
import { lowerZBehavior } from "../../compiler/behavior-lowering";
import { createZBehaviorRuntime } from "../../compiler/behavior-runtime";
import { ZPreview } from "./ZPreview";

declare global {
  interface Window { zStudio?: {
    buildEnvironment: () => Promise<BuildEnvironment>;
    buildPlatform: (target:BuildTarget,mode:"source"|"build",assets:WebAssetBinding[]) => Promise<BuildResult>;
    newFile: () => Promise<boolean>;
    openFile: () => Promise<{name:string;content:string}|null>;
    openProject: () => Promise<{entry:string;files:Array<{name:string;content:string}>;diagnostics:Array<{code:string;severity:"error"|"warning";message:string;start:{file:string;line:number;column:number;offset:number};end:{file:string;line:number;column:number;offset:number}}>;ok:boolean}|null>;
    saveProjectFile: (name:string,content:string) => Promise<{name:string}|null>;
    webExportPreview: (assets:WebAssetBinding[]) => Promise<WebExportReport>;
    webExportZip: (assets:WebAssetBinding[]) => Promise<{saved:boolean;canceled:boolean;ok:boolean;path?:string;entries?:number;diagnostics:string[]}>;
    webExportPickAssets: () => Promise<{canceled:boolean;imported:Array<{name:string;sourcePath:string;size:number}>;diagnostics:string[]}>;
    webExportDiscoverAssets: () => Promise<WebDiscoveredAsset[]>;
    webExportLivePreview: (assets:WebAssetBinding[]) => Promise<WebLivePreviewResult>;
    createProjectFile: (name:string) => Promise<{name:string;content:string}>;
    renameProjectFile: (from:string,to:string) => Promise<{from:string;name:string}>;
    deleteProjectFile: (name:string) => Promise<{name:string}>;
    clipboardWriteText: (text:string) => Promise<{written:boolean}>;
    listSecretNames: () => Promise<string[]>;
    setSecret: (name:string,value:string) => Promise<{saved:boolean;names:string[]}>;
    deleteSecret: (name:string) => Promise<{deleted:boolean;names:string[]}>;
    supabaseQuery: (input:unknown) => Promise<unknown>;
    apiRequest: (input:unknown) => Promise<unknown>;
    terminalRun: (command:string) => Promise<{command:string;cwd:string;exitCode:number|null;signal:string|null;output:string;durationMs:number;timedOut:boolean;truncated:boolean}>;
    supabaseAuthState: () => Promise<{authenticated:boolean;user:{id:string;email:string|null}|null;expiresAt:number|null}>;
    supabaseOAuth: (provider:string) => Promise<{opened:boolean}>;
    onSupabaseAuthCallback: (callback:(result:{ok:boolean;message:string})=>void) => (()=>void);
    supabaseSignIn: (email:string,password:string) => Promise<{authenticated:boolean;user:{id:string;email:string|null}|null;expiresAt:number|null}>;
    supabaseSignUp: (email:string,password:string) => Promise<{authenticated:boolean;user:{id:string;email:string|null}|null;expiresAt:number|null;needsEmailConfirmation:boolean}>;
    supabaseSignOut: () => Promise<{authenticated:boolean;user:null;expiresAt:null}>;
    saveFile: (content:string) => Promise<{name:string}|null>;
  } }
}
const starter = `div...
  background: #171923.
  padding: 20px.
  border radius: 18px.

  h1..
    text: Welcome to Z.
    color: white.
    font size: 24px.
  h1..

  button..
    id: startbtn.
    text: Get started.
    background: #7558ff.
    color: white.
  button..
div...
`;
type FileTab = {name:string;path?:string;content:string};
type WebAssetBinding={page:string;elementId:string;sourcePath:string;outputPath:string};
type WebExportReport={ok:boolean;entry:string;diagnostics:string[];files:string[];assetCount:number};
type WebDiscoveredAsset={sourcePath:string;fileName:string;kind:"image"|"video"|"audio";size:number};
type WebLivePreviewResult={opened:boolean;entry:string;diagnostics:string[]};
type BuildTarget="web"|"android"|"androidAab"|"windows"|"windowsMsix"|"linux"|"linuxDeb"|"macos"|"ios";
type BuildEnvironment={platform:string;arch:string;node:boolean;npm:boolean;java:boolean;xcode:boolean;xcodegen:boolean;androidSdk:boolean;androidPlatform35:boolean;androidBuildTools35:boolean;androidReady:boolean;hostDesktopTarget:"windows"|"linux"|"macos"|null;desktopReady:boolean};
type BuildResult={ok:boolean;target:string;built?:boolean;sourceProject?:boolean;canceled?:boolean;fileName?:string;diagnostics:string[];log?:string;environment?:unknown};
export default function App() {
  const [tab,setTab]=useState<FileTab>({name:"main.z",content:starter});
  const [dirty,setDirty]=useState(false);
  const [projectFiles,setProjectFiles]=useState<Record<string,string>>({});
  const [projectDiagnostics,setProjectDiagnostics]=useState<Array<{code:string;severity:"error"|"warning";message:string;start:{file:string;line:number;column:number;offset:number};end:{file:string;line:number;column:number;offset:number}}>>([]);
  const [projectOpen,setProjectOpen]=useState(false);
  const [webExportOpen,setWebExportOpen]=useState(false);
  const [buildOpen,setBuildOpen]=useState(false);
  const [buildTarget,setBuildTarget]=useState<BuildTarget>("windows");
  const [buildEnvironment,setBuildEnvironment]=useState<BuildEnvironment|null>(null);
  const [buildBusy,setBuildBusy]=useState(false);
  const [buildResult,setBuildResult]=useState<BuildResult|null>(null);
  const [webExportBusy,setWebExportBusy]=useState(false);
  const [webExportReport,setWebExportReport]=useState<WebExportReport|null>(null);
  const [webAssetBindings,setWebAssetBindings]=useState<WebAssetBinding[]>([]);
  const [discoveredWebAssets,setDiscoveredWebAssets]=useState<WebDiscoveredAsset[]>([]);
  const [selectedDiscoveredAsset,setSelectedDiscoveredAsset]=useState("");
  const [assetPage,setAssetPage]=useState("index");
  const [assetElement,setAssetElement]=useState("");
  const [assetSource,setAssetSource]=useState("");
  const [secretsOpen,setSecretsOpen]=useState(false);
  const [authOpen,setAuthOpen]=useState(false);
  const [authMode,setAuthMode]=useState<"signIn"|"signUp">("signIn");
  const [authEmail,setAuthEmail]=useState("");
  const [authPassword,setAuthPassword]=useState("");
  const [authBusy,setAuthBusy]=useState(false);
  const [authMessage,setAuthMessage]=useState("");
  const [authState,setAuthState]=useState<{authenticated:boolean;user:{id:string;email:string|null}|null;expiresAt:number|null}>({authenticated:false,user:null,expiresAt:null});
  useEffect(()=>{
    const unsubscribe=window.zStudio?.onSupabaseAuthCallback(result=>{
      setAuthOpen(true);setAuthMessage(result.message);
      if(result.ok) void window.zStudio?.supabaseAuthState().then(setAuthState).catch(error=>setAuthMessage(error instanceof Error?error.message:"Could not refresh the signed-in account state."));
    });
    return ()=>unsubscribe?.();
  },[]);
  const [secretNames,setSecretNames]=useState<string[]>([]);
  const [secretName,setSecretName]=useState("SUPABASE_URL");
  const [secretValue,setSecretValue]=useState("");
  const [status,setStatus]=useState("Ready");
  const [consoleOpen,setConsoleOpen]=useState(true);
  const [previewDevice,setPreviewDevice]=useState<"phone"|"tablet"|"desktop">("phone");
  const [activeTool,setActiveTool]=useState<"explorer"|"search"|"structure"|"build">("explorer");
  const [searchText,setSearchText]=useState("");
  const [terminalOpen,setTerminalOpen]=useState(false);
  const [terminalCommand,setTerminalCommand]=useState("");
  const [terminalOutput,setTerminalOutput]=useState("Z Studio Terminal · Commands run in the opened project directory.\\n");
  const [terminalBusy,setTerminalBusy]=useState(false);
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<typeof Monaco | null>(null);
  const lines=useMemo(()=>tab.content.split("\n").length,[tab.content]);
  const projectElementIds=useMemo(()=>{
    const found:Record<string,string[]>={};
    for(const [page,source] of Object.entries(projectFiles)){
      const parsed=parseZSource(source,page+".z"),ids:string[]=[];
      const visit=(items:typeof parsed.ast.body)=>{for(const item of items)if(item.kind==="element"){const id=item.properties.find(p=>p.name==="id")?.value.trim().replace(/^["']|["']$/g,"");if(id&&/^[A-Za-z][A-Za-z0-9]*$/.test(id))ids.push(id);visit(item.children);}};
      visit(parsed.ast.body);found[page]=[...new Set(ids)].sort();
    }
    return found;
  },[projectFiles]);
  const selectedAssetIds=projectElementIds[assetPage]??[];

  const compilation = useMemo(() => {
    const parsed = parseZSource(tab.content, tab.name);
    const semantic = analyzeZDocument(parsed.ast);
    const diagnostics = [...parsed.diagnostics, ...semantic.diagnostics];
    return { ...parsed, semantic, diagnostics, ok: parsed.ok && semantic.diagnostics.every(item => item.severity !== "error") };
  }, [tab.content, tab.name]);
  const lowering = useMemo(() => lowerZBehavior(compilation.ast, compilation.semantic, projectOpen ? Object.keys(projectFiles) : [tab.name.replace(/\.z$/i, "")]), [compilation, projectOpen, projectFiles, tab.name]);
  const behaviorRuntime = useMemo(() => {
    if (!compilation.ok || !lowering.ok) return null;
    try {
      return createZBehaviorRuntime(lowering.program, {
        navigate: page => {
          if (dirty) throw new Error("Save current changes before navigating.");
          const content = projectFiles[page];
          if (content === undefined) throw new Error("Page is not loaded in the current project.");
          setTab({ name: page + ".z", content });
          setDirty(false);
          setStatus("Navigated to " + page + ".z");
        },
        capabilities: {
          clipboardWriteText: async input => {
            if (!input || typeof input !== "object" || !("text" in input) || typeof (input as {text:unknown}).text !== "string") throw new Error("clipboardWriteText requires { text: string }.");
            const result = await window.zStudio?.clipboardWriteText((input as {text:string}).text);
            if (!result?.written) throw new Error("Clipboard operation was not confirmed by the host.");
            return result;
          },
          supabaseQuery: async input => {
            if (!window.zStudio) throw new Error("Desktop Supabase capability is unavailable.");
            return window.zStudio.supabaseQuery(input);
          },
          apiRequest: async input => {
            if (!window.zStudio) throw new Error("Trusted desktop API capability is unavailable.");
            return window.zStudio.apiRequest(input);
          }
        },
        onStateChange: state => setStatus("Behavior state updated · " + Object.keys(state).length + " value(s)")
      });
    } catch { return null; }
  }, [compilation.ok, lowering, projectFiles, dirty]);
  const handleEditorMount: OnMount = (editor, monaco: typeof Monaco) => {
    registerZLanguage(monaco);
    editorRef.current = editor;
    monacoRef.current = monaco;
  };
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    const model = editor?.getModel();
    if (!editor || !model || !monaco) return;
    monaco.editor.setModelMarkers(model, "z-compiler", [...compilation.diagnostics, ...lowering.diagnostics].map(item => ({
      startLineNumber: item.start.line,
      startColumn: item.start.column,
      endLineNumber: item.end.line,
      endColumn: item.end.column,
      message: item.message,
      severity: monaco.MarkerSeverity.Error,
      source: "Z compiler",
      code: item.code
    })));
  }, [compilation, lowering]);
  async function runTerminalCommand(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const command=terminalCommand.trim();
    if(!command||terminalBusy)return;
    if(!projectOpen)return setStatus("Open a Z project before using the integrated terminal.");
    setTerminalBusy(true);setTerminalCommand("");
    setTerminalOutput(current=>current+"\\n$ "+command+"\\n");
    try{
      const result=await window.zStudio?.terminalRun(command);
      if(!result)throw new Error("Terminal host did not return a result.");
      setTerminalOutput(current=>current+(result.output||"")+"\\n[exit "+String(result.exitCode??result.signal??"unknown")+" · "+result.durationMs+" ms]\\n");
      setStatus("Terminal command completed · exit "+String(result.exitCode??"unknown"));
    }catch(error){
      const message=error instanceof Error?error.message:"Unknown terminal error";
      setTerminalOutput(current=>current+"[error] "+message+"\\n");
      setStatus("Terminal failed: "+message);
    }finally{setTerminalBusy(false);}
  }
  async function openFile(){
    try { const f=await window.zStudio?.openFile(); if(f){setTab(f);setProjectFiles({});setProjectDiagnostics([]);setProjectOpen(false);setDirty(false);setStatus("Opened "+f.name);} }
    catch (error) { setStatus("Open failed: "+(error instanceof Error ? error.message : "Unknown error")); }
  }
  async function saveFile(){
    try { const f=projectOpen ? await window.zStudio?.saveProjectFile(tab.name.replace(/\.z$/i,""),tab.content) : await window.zStudio?.saveFile(tab.content); if(f){setTab({...tab,...f});if(projectOpen)setProjectFiles(current=>({...current,[tab.name.replace(/\.z$/i,"")]:tab.content}));setDirty(false);setStatus("Saved "+f.name);} }
    catch (error) { setStatus("Save failed: "+(error instanceof Error ? error.message : "Unknown error")); }
  }
  async function newFile(){
    try { await window.zStudio?.newFile(); setProjectFiles({});setProjectDiagnostics([]);setProjectOpen(false);setTab({name:"untitled.z",content:""});setDirty(false);setStatus("New Z file"); }
    catch (error) { setStatus("New file failed: "+(error instanceof Error ? error.message : "Unknown error")); }
  }
  async function openProject(){
    try {
      const project=await window.zStudio?.openProject();
      if(!project)return;
      const contents=Object.fromEntries(project.files.map(file=>[file.name,file.content]));
      setProjectFiles(contents);setProjectDiagnostics(project.diagnostics);setProjectOpen(true);setWebAssetBindings([]);setWebExportReport(null);
      const entry=contents[project.entry]!==undefined?project.entry:Object.keys(contents)[0];
      if(entry)setTab({name:entry+".z",content:contents[entry]});
      setDirty(false);setStatus(project.ok?"Loaded project · "+project.files.length+" page(s)":"Project loaded with "+project.diagnostics.length+" diagnostic(s)");
    } catch(error){setStatus("Project open failed: "+(error instanceof Error?error.message:"Unknown error"));}
  }
  function selectProjectFile(name:string){
    if(dirty && !window.confirm("Discard unsaved changes in the current file?"))return;
    const content=projectFiles[name];if(content===undefined)return;
    setTab({name:name+".z",content});setDirty(false);setStatus("Opened "+name+".z");
  }

  function openWebExport(){
    if(!projectOpen)return setStatus("Open a project before using Web Export.");
    if(dirty)return setStatus("Save the current page before generating a web export preview.");
    setWebExportOpen(true);setWebExportReport(null);setDiscoveredWebAssets([]);setSelectedDiscoveredAsset("");
    setAssetPage(Object.keys(projectFiles).includes("index")?"index":Object.keys(projectFiles)[0]??"index");
    setAssetElement("");setAssetSource("");
  }
  function addWebAssetBinding(){
    if(!assetPage||!assetElement||!assetSource.trim())return setStatus("Choose a page and element, then enter a project-relative asset path.");
    if(assetSource.trim().startsWith("/")||assetSource.trim().includes("\\")||assetSource.trim().split("/").some(x=>x===".."||x==="."))return setStatus("Asset source must be a safe project-relative path.");
    const ext=assetSource.trim().match(/\.[A-Za-z0-9]{1,8}$/)?.[0]??".bin";
    const binding={page:assetPage,elementId:assetElement,sourcePath:assetSource.trim(),outputPath:"assets/"+assetPage+"-"+assetElement+ext};
    if(webAssetBindings.some(x=>x.page===binding.page&&x.elementId===binding.elementId))return setStatus("This element already has an asset binding.");
    if(webAssetBindings.some(x=>x.outputPath===binding.outputPath))return setStatus("That output path is already used.");
    setWebAssetBindings(items=>[...items,binding]);setAssetSource("");setWebExportReport(null);
  }
  async function scanWebAssets(){
    if(!window.zStudio)return setStatus("Asset discovery is unavailable in this desktop session.");
    try{
      const assets=await window.zStudio.webExportDiscoverAssets();
      setDiscoveredWebAssets(assets);
      setSelectedDiscoveredAsset(current=>assets.some(x=>x.sourcePath===current)?current:(assets[0]?.sourcePath??""));
      setStatus("Asset scan complete · "+assets.length+" supported media file(s) found.");
    }catch(error){setStatus("Asset discovery failed: "+(error instanceof Error?error.message:"Unknown error"));}
  }
  async function importWebAssets(){
    if(!window.zStudio)return setStatus("Native media picker is unavailable in this desktop session.");
    try{
      const result=await window.zStudio.webExportPickAssets();
      if(result.canceled)return setStatus("Media import canceled.");
      if(result.imported.length){
        setAssetSource(result.imported[0].sourcePath);
        await scanWebAssets();
      }
      setStatus("Media import complete · "+result.imported.length+" file(s) copied into project/assets"+(result.diagnostics.length?" · "+result.diagnostics.length+" skipped":"")+".");
    }catch(error){setStatus("Media import failed: "+(error instanceof Error?error.message:"Unknown error"));}
  }
  function useDiscoveredAsset(){
    const selected=discoveredWebAssets.find(asset=>asset.sourcePath===selectedDiscoveredAsset);
    if(!selected)return setStatus("Select a discovered media file first.");
    setAssetSource(selected.sourcePath);
    setWebExportReport(null);
    setStatus("Selected project asset · "+selected.sourcePath);
  }
  function autoBindDiscoveredAssets(){
    const candidates:Array<WebAssetBinding>=[];
    const used=new Set(webAssetBindings.map(x=>x.page+"#"+x.elementId));
    for(const asset of discoveredWebAssets){
      const stem=asset.fileName.replace(/\.[^.]+$/,"");
      const matches=Object.entries(projectElementIds).flatMap(([page,ids])=>ids.filter(id=>id===stem).map(elementId=>({page,elementId})));
      if(matches.length!==1)continue;
      const match=matches[0],key=match.page+"#"+match.elementId;
      if(used.has(key))continue;
      const extension=asset.sourcePath.match(/\.[A-Za-z0-9]{1,8}$/)?.[0]??".bin";
      const binding={page:match.page,elementId:match.elementId,sourcePath:asset.sourcePath,outputPath:"assets/"+match.page+"-"+match.elementId+extension};
      if(candidates.some(x=>x.outputPath===binding.outputPath)||webAssetBindings.some(x=>x.outputPath===binding.outputPath))continue;
      candidates.push(binding);used.add(key);
    }
    if(!candidates.length)return setStatus("No unique exact filename-to-element ID matches were found.");
    setWebAssetBindings(items=>[...items,...candidates]);setWebExportReport(null);
    setStatus("Auto-bound "+candidates.length+" uniquely matched asset(s). Review the bindings before export.");
  }
  async function openLiveWebPreview(){
    if(dirty)return setStatus("Save current changes before opening the live HTML preview.");
    if(!window.zStudio)return setStatus("Live HTML preview is unavailable in this desktop session.");
    setWebExportBusy(true);
    try{
      const result=await window.zStudio.webExportLivePreview(webAssetBindings);
      if(result.opened)setStatus("Live HTML preview opened · "+result.entry+".html");
      else{
        setWebExportReport(current=>current?{...current,ok:false,diagnostics:result.diagnostics}:current);
        setStatus("Live preview blocked · "+result.diagnostics.length+" diagnostic(s).");
      }
    }catch(error){setStatus("Live HTML preview failed: "+(error instanceof Error?error.message:"Unknown error"));}
    finally{setWebExportBusy(false);}
  }
  async function runProjectApp(){
    if(!projectOpen)return setStatus("Open a Z project before running the app.");
    if(dirty)return setStatus("Save the current page before running the app.");
    if(!window.zStudio)return setStatus("The desktop runtime bridge is unavailable.");
    setWebExportBusy(true);
    try{
      const report=await window.zStudio.webExportPreview(webAssetBindings);
      setWebExportReport(report);
      if(!report.ok)return setStatus("Run blocked · "+report.diagnostics.length+" compiler/export diagnostic(s).");
      const opened=await window.zStudio.webExportLivePreview(webAssetBindings);
      setStatus(opened.opened?"App is running in the Z Studio preview window · "+opened.entry+".html":"Run blocked · "+opened.diagnostics.join(" · "));
    }catch(error){setStatus("Run failed: "+(error instanceof Error?error.message:"Unknown error"));}
    finally{setWebExportBusy(false);}
  }
  async function openBuildCenter(){
    if(!projectOpen)return setStatus("Open a Z project before building an app.");
    setBuildOpen(true);setBuildResult(null);setBuildEnvironment(null);
    try{const env=await window.zStudio?.buildEnvironment();if(env)setBuildEnvironment(env);}
    catch(error){setBuildResult({ok:false,target:buildTarget,diagnostics:[error instanceof Error?error.message:"Could not detect build tools."]});}
  }
  const buildIsAvailable=buildTarget==="web"||
    ((buildTarget==="android"||buildTarget==="androidAab")?!!buildEnvironment?.androidReady:buildTarget==="ios"?!!buildEnvironment?.xcode&&!!buildEnvironment?.xcodegen&&buildEnvironment?.platform==="darwin":!!buildEnvironment?.desktopReady&&buildEnvironment?.hostDesktopTarget===(buildTarget==="windowsMsix"?"windows":buildTarget==="linuxDeb"?"linux":buildTarget));
  const buildArtifactLabel=buildTarget==="web"?"Web ZIP":buildTarget==="android"?"Android APK":buildTarget==="androidAab"?"Android AAB":buildTarget==="windowsMsix"?"Windows MSIX":buildTarget==="windows"?"Windows EXE":buildTarget==="linuxDeb"?"Linux DEB":buildTarget==="linux"?"Linux AppImage":buildTarget==="macos"?"macOS DMG":"iOS Simulator App";
  async function executeBuild(mode:"source"|"build"){
    if(dirty)return setStatus("Save the current page before building the app.");
    if(!window.zStudio)return setStatus("The build host bridge is unavailable.");
    setBuildBusy(true);setBuildResult(null);
    try{
      const result=await window.zStudio.buildPlatform(buildTarget,mode,webAssetBindings);
      setBuildResult(result);
      if(result.ok)setStatus(result.sourceProject?"Build project ZIP saved · "+result.fileName:result.built?"Native app package saved · "+result.fileName:"App package exported · "+(result.fileName||""));
      else if(result.canceled)setStatus("Build output selection canceled.");
      else setStatus("Build blocked · "+result.diagnostics.join(" · "));
    }catch(error){
      const message=error instanceof Error?error.message:"Unknown build error";
      setBuildResult({ok:false,target:buildTarget,diagnostics:[message]});setStatus("Build failed: "+message);
    }finally{setBuildBusy(false);}
  }
  async function previewWebExport(){
    if(dirty)return setStatus("Save current changes before previewing the web export.");
    setWebExportBusy(true);
    try{const report=await window.zStudio?.webExportPreview(webAssetBindings);if(!report)throw new Error("Web Export host did not return a preview.");setWebExportReport(report);setStatus(report.ok?"Web export validated · "+report.files.length+" output files":"Web export blocked · "+report.diagnostics.length+" diagnostic(s)");}
    catch(error){setStatus("Web export preview failed: "+(error instanceof Error?error.message:"Unknown error"));}
    finally{setWebExportBusy(false);}
  }
  async function downloadWebExport(){
    if(dirty)return setStatus("Save current changes before exporting the ZIP.");
    setWebExportBusy(true);
    try{const result=await window.zStudio?.webExportZip(webAssetBindings);if(!result)throw new Error("Web Export host did not return a result.");setWebExportReport(current=>current?{...current,ok:result.ok,diagnostics:result.diagnostics}:current);if(result.saved)setStatus("Web ZIP saved · "+result.entries+" entries");else if(result.canceled)setStatus("Web ZIP save canceled.");else setStatus("ZIP export blocked by compiler diagnostics.");}
    catch(error){setStatus("Web ZIP export failed: "+(error instanceof Error?error.message:"Unknown error"));}
    finally{setWebExportBusy(false);}
  }

  async function openAuth(){
    if(!projectOpen)return setStatus("Open a project before connecting Supabase Auth.");
    setAuthOpen(true);setAuthMessage("");
    try{const state=await window.zStudio?.supabaseAuthState();if(state)setAuthState(state);}
    catch(error){setAuthMessage(error instanceof Error?error.message:"Could not read Supabase Auth state.");}
  }
  async function submitAuth(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(authBusy)return;
    setAuthBusy(true);setAuthMessage("");
    try{
      if(!window.zStudio)throw new Error("Desktop Auth bridge is unavailable.");
      if(authMode==="signIn"){
        const state=await window.zStudio.supabaseSignIn(authEmail,authPassword);setAuthState(state);setAuthPassword("");setAuthMessage("Signed in successfully. Session is encrypted in secrets.z.");
      }else{
        const result=await window.zStudio.supabaseSignUp(authEmail,authPassword);setAuthState(result);
        setAuthPassword("");
        setAuthMessage(result.needsEmailConfirmation?"Account created. Open the confirmation link from your email on this device; it will return to Z Studio to finish sign-in.":"Account created and signed in.");
      }
    }catch(error){setAuthMessage(error instanceof Error?error.message:"Supabase Auth request failed.");}
    finally{setAuthBusy(false);}
  }
  async function launchOAuth(provider:string){
    if(authBusy)return;setAuthBusy(true);setAuthMessage("");
    try{
      const result=await window.zStudio?.supabaseOAuth(provider);
      if(!result?.opened)throw new Error("The external sign-in browser could not be opened.");
      setAuthMessage("Opening "+provider+" sign-in in your browser. Z Studio will reopen after authorization.");
    }catch(error){setAuthMessage(error instanceof Error?error.message:"Could not start OAuth sign-in.");}
    finally{setAuthBusy(false);}
  }
  async function signOutSupabase(){
    if(authBusy)return;setAuthBusy(true);setAuthMessage("");
    try{const state=await window.zStudio?.supabaseSignOut();if(state)setAuthState(state);setAuthMessage("Signed out from this device.");}
    catch(error){setAuthMessage(error instanceof Error?error.message:"Supabase sign-out failed.");}
    finally{setAuthBusy(false);}
  }
  async function openSecrets(){
    if(!projectOpen)return setStatus("Open a project before managing secrets.z.");
    try{
      const names=await window.zStudio?.listSecretNames();
      if(!names)return;
      setSecretNames(names);setSecretsOpen(true);setStatus("Encrypted project vault opened · values are never read back to the renderer.");
    }catch(error){setStatus("Secrets vault unavailable: "+(error instanceof Error?error.message:"Unknown error"));}
  }
  async function saveSecret(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!/^[A-Z][A-Z0-9_]{0,63}$/.test(secretName)||!secretValue){setStatus("Enter a valid uppercase secret name and a non-empty value.");return;}
    try{
      const result=await window.zStudio?.setSecret(secretName,secretValue);
      if(!result?.saved)throw new Error("The host did not confirm the encrypted vault write.");
      setSecretNames(result.names);setSecretValue("");setStatus("Encrypted secret saved: "+secretName);
    }catch(error){setStatus("Secret save failed: "+(error instanceof Error?error.message:"Unknown error"));}
  }
  async function removeSecret(name:string){
    if(!window.confirm("Delete "+name+" from this project's encrypted vault?"))return;
    try{
      const result=await window.zStudio?.deleteSecret(name);
      if(!result)throw new Error("The host did not confirm the vault update.");
      setSecretNames(result.names);setStatus(result.deleted?"Deleted secret "+name:"Secret was not present.");
    }catch(error){setStatus("Secret deletion failed: "+(error instanceof Error?error.message:"Unknown error"));}
  }
  async function createProjectFile(){
    if(!projectOpen)return;
    const name=window.prompt("New page name (letters and numbers; no .z):");
    if(!name)return;
    try{
      const file=await window.zStudio?.createProjectFile(name.trim());
      if(!file)return;
      const key=file.name.replace(/\.z$/i,"");
      setProjectFiles(current=>({...current,[key]:file.content}));
      setTab({name:file.name,content:file.content});setDirty(false);setStatus("Created "+file.name);
    }catch(error){setStatus("Create failed: "+(error instanceof Error?error.message:"Unknown error"));}
  }
  async function renameProjectFile(){
    if(!projectOpen)return;
    if(dirty)return setStatus("Save the current page before renaming it.");
    const current=tab.name.replace(/\.z$/i,"");
    if(current.toLowerCase()==="index")return setStatus("The index.z entry page cannot be renamed here.");
    const next=window.prompt("Rename page (letters and numbers; no .z):",current);
    if(!next||next.trim()===current)return;
    try{
      const result=await window.zStudio?.renameProjectFile(current,next.trim());
      if(!result)return;
      setProjectFiles(files=>{const copy={...files};const content=copy[current];delete copy[current];copy[next.trim()]=content;return copy;});
      setTab({name:result.name,content:tab.content});setDirty(false);setStatus("Renamed "+result.from+" to "+result.name+" · recheck references");
    }catch(error){setStatus("Rename failed: "+(error instanceof Error?error.message:"Unknown error"));}
  }
  async function deleteProjectFile(){
    if(!projectOpen)return;
    const current=tab.name.replace(/\.z$/i,"");
    if(current.toLowerCase()==="index")return setStatus("The index.z entry page cannot be deleted here.");
    if(!window.confirm("Permanently delete "+current+".z? References to this page may need updating."))return;
    try{
      const result=await window.zStudio?.deleteProjectFile(current);
      if(!result)return;
      const nextFiles={...projectFiles};delete nextFiles[current];setProjectFiles(nextFiles);
      const fallback=nextFiles.index!==undefined?"index":Object.keys(nextFiles)[0];
      if(fallback)setTab({name:fallback+".z",content:nextFiles[fallback]});
      setDirty(false);setStatus("Deleted "+result.name+" · reopen project to refresh dependency diagnostics");
    }catch(error){setStatus("Delete failed: "+(error instanceof Error?error.message:"Unknown error"));}
  }
  return <div className="app-shell">
    <header className="topbar"><div className="brand"><div className="brand-mark">Z</div><div><b>Z Studio</b><small>LANGUAGE WORKSPACE</small></div></div>
      <div className="top-actions"><button onClick={newFile}><Plus size={15}/> New</button><button onClick={openFile}><FolderOpen size={15}/> Open</button><button onClick={openProject}><FolderOpen size={15}/> Open Project</button><button onClick={runProjectApp} disabled={!projectOpen||webExportBusy}><Eye size={15}/> Run App</button><button onClick={openBuildCenter} disabled={!projectOpen}><Package size={15}/> Build App</button><button onClick={openWebExport} disabled={!projectOpen}><Globe size={15}/> Web Export</button><button className="primary" onClick={saveFile}><Save size={15}/> Save</button><button onClick={openSecrets} disabled={!projectOpen}><KeyRound size={15}/> Secrets</button><button onClick={openAuth} disabled={!projectOpen}><UserRound size={15}/> Supabase Auth</button><span className="version">V2 · 0.2.0</span></div>
    </header>
    <div className="menubar"><span>File</span><span>Edit</span><span>Selection</span><span>View</span><span>Run</span><span>Help</span><div className="spacer"/><span className="workspace-label">Z LANGUAGE PROJECT <ChevronDown size={13}/></span></div>
    <main className="workbench">
      <aside className="activitybar">
        <button title="Project Explorer" className={activeTool==="explorer"?"active":""} onClick={()=>setActiveTool("explorer")}><FileCode2/></button>
        <button title="Search in project" className={activeTool==="search"?"active":""} onClick={()=>setActiveTool("search")}><Search/></button>
        <button title="Structure" className={activeTool==="structure"?"active":""} onClick={()=>setActiveTool("structure")}><Braces/></button>
        <button title="Build tools" className={activeTool==="build"?"active":""} onClick={()=>{setActiveTool("build");void openBuildCenter();}}><Activity/></button>
        <button title="Settings" className="bottom" onClick={()=>setStatus("Settings are available from the File and Build menus.")}><Settings2/></button>
      </aside>
      <aside className="sidebar">
        <div className="side-heading">{activeTool==="explorer"?"PROJECT":activeTool==="search"?"SEARCH":activeTool==="structure"?"STRUCTURE":"BUILD"} <ChevronDown size={13}/></div>
        {activeTool==="explorer" ? <>
          <div className="project-name"><ChevronDown size={13}/> {projectOpen?"PROJECT · index.z":"Z PROJECT"}</div>
          {projectOpen&&<div className="explorer-actions"><button title="New page" onClick={createProjectFile}><FilePlus size={13}/></button><button title="Rename selected page" onClick={renameProjectFile} disabled={!projectOpen||tab.name.toLowerCase()==="index.z"}><Pencil size={13}/></button><button title="Delete selected page" onClick={deleteProjectFile} disabled={!projectOpen||tab.name.toLowerCase()==="index.z"}><Trash2 size={13}/></button></div>}
          {projectOpen ? Object.keys(projectFiles).sort((a,b)=>a==="index"?-1:b==="index"?1:a.localeCompare(b)).map(name=><div key={name} className={"file-row "+(tab.name===name+".z"?"selected":"")} onClick={()=>selectProjectFile(name)}><FileCode2 size={15}/>{name}.z{tab.name===name+".z"&&dirty&&<i>●</i>}</div>) : <div className="file-row selected"><FileCode2 size={15}/>{tab.name}{dirty&&<i>●</i>}</div>}
          <div className="side-note">{projectOpen?Object.keys(projectFiles).length+" resolved project page(s).":"Open a project folder containing index.z to load linked pages."}</div>
        </> : activeTool==="search" ? <>
          <div className="tool-search"><input value={searchText} onChange={event=>setSearchText(event.target.value)} placeholder="Find project file…" autoComplete="off"/></div>
          {Object.keys(projectFiles).filter(name=>(name+".z").toLowerCase().includes(searchText.toLowerCase())).sort().map(name=><div key={name} className="file-row" onClick={()=>selectProjectFile(name)}><Search size={14}/>{name}.z</div>)}
          {!projectOpen&&<div className="side-note">Open a project to search its files.</div>}
        </> : activeTool==="structure" ? <>
          <div className="project-name">{tab.name}</div>
          {[...compilation.semantic.symbols.keys()].map(id=><div key={id} className="file-row"><Braces size={14}/>{id}</div>)}
          {!compilation.semantic.symbols.size&&<div className="side-note">Element IDs appear here as you write Z UI declarations.</div>}
        </> : <>
          <div className="side-note">Build, export and validate the current Z project.</div>
          <button className="sidebar-action" onClick={openBuildCenter} disabled={!projectOpen}><Package size={14}/> Open Build Center</button>
          <button className="sidebar-action" onClick={openWebExport} disabled={!projectOpen}><Globe size={14}/> Web / PWA Export</button>
        </>}
      </aside>
      <section className="editor-area"><div className="tabbar"><div className="tab active"><FileCode2 size={14}/>{tab.name}{dirty&&<i>●</i>}<span className="close">×</span></div><div className="editor-tools"><span>UTF-8</span><span> Z</span></div></div>
        <div className="editor-wrap"><Editor height="100%" loading={<div className="editor-loading" role="status">Starting local Z editor…</div>} language="z-language" theme="z-studio-dark" beforeMount={registerZLanguage} onMount={handleEditorMount} value={tab.content} onChange={v=>{setTab({...tab,content:v??""});setDirty(true);}} options={{fontSize:14,fontFamily:"JetBrains Mono, Consolas, monospace",minimap:{enabled:true},padding:{top:18},lineNumbers:"on",scrollBeyondLastLine:false,wordWrap:"on",automaticLayout:true,tabSize:2,renderLineHighlight:"all"}} /></div>
        <div className="console" style={{height:consoleOpen?terminalOpen?230:170:32}}><div className="console-head"><div><span onClick={()=>setTerminalOpen(false)} className={!terminalOpen?"console-tab active":"console-tab"}><Terminal size={14}/> OUTPUT</span><span onClick={()=>setTerminalOpen(true)} className={terminalOpen?"console-tab active":"console-tab"}>TERMINAL</span><span className="muted">PROBLEMS&nbsp;&nbsp; DEBUG CONSOLE</span></div><button onClick={()=>setConsoleOpen(!consoleOpen)}>{consoleOpen?"−":"+"}</button></div>{consoleOpen&&(terminalOpen?<div className="terminal-panel"><pre>{terminalOutput}</pre><form onSubmit={runTerminalCommand}><span>›</span><input value={terminalCommand} onChange={event=>setTerminalCommand(event.target.value)} placeholder={projectOpen?"Enter a host shell command…":"Open a project to activate terminal"} disabled={!projectOpen||terminalBusy} autoComplete="off" spellCheck={false}/><button type="submit" disabled={!projectOpen||terminalBusy||!terminalCommand.trim()}>{terminalBusy?"Running…":"Run"}</button></form></div>:<div className="console-body"><p><span className="prompt">Z Studio</span> — {status}</p><p className="muted">Compiler: {compilation.ok ? "No blocking diagnostics" : compilation.diagnostics.length + " diagnostic(s)"}</p>
          {compilation.diagnostics.map((item, index) => <p key={item.code + "-" + item.start.line + "-" + index} className="muted">{item.code} · {item.start.line}:{item.start.column} · {item.message}</p>)}
          {projectDiagnostics.map((item,index)=><p key={"project-"+index} className="muted">{item.code} · {item.start.file}:{item.start.line}:{item.start.column} · {item.message}</p>)}{lowering.diagnostics.map((item,index)=><p key={"lower-"+index} className="muted">{item.code} · {item.start.line}:{item.start.column} · {item.message}</p>)}<p className="muted">Behavior compiler: {lowering.ok ? "typed IR generated" : "IR blocked by behavior diagnostics"} · Preview runtime: {behaviorRuntime ? "ready" : "not active"}. Registered desktop capabilities: clipboardWriteText, Supabase PostgREST and secure multi-format HTTPS apiRequest (project secrets required for private APIs).</p></div>)}</div>
      </section>
      <aside className="preview"><div className="preview-head"><span><Smartphone size={14}/> LIVE PREVIEW</span><select className="preview-device-select" value={previewDevice} onChange={event=>setPreviewDevice(event.target.value as "phone"|"tablet"|"desktop")}><option value="phone">Phone · 9:16</option><option value="tablet">Tablet · 3:4</option><option value="desktop">Desktop · 16:9</option></select></div><div className={"phone-frame "+previewDevice}><div className="phone-screen">{compilation.ok ? <ZPreview document={compilation.ast} onActivity={(elementId,trigger)=>{if(behaviorRuntime)void behaviorRuntime.dispatch(elementId,trigger);}} /> : <div className="preview-placeholder"><div className="preview-icon"><Code2 size={25}/></div><b>Preview paused</b><p>Fix the Z syntax diagnostics to refresh the preview.</p></div>}</div></div><div className="preview-foot">{previewDevice==="phone"?"PHONE CANVAS · 9:16":previewDevice==="tablet"?"TABLET CANVAS · 3:4":"DESKTOP CANVAS · 16:9"}</div></aside>
    </main>
    <footer className="statusbar"><span><Braces size={13}/> Z</span><span>{lines} lines</span><span>{tab.content.length} characters</span><div className="spacer"/><span>{status}</span><span>Windows · Desktop</span></footer>

    {buildOpen&&<div className="secrets-overlay"><section className="secrets-dialog build-dialog" role="dialog" aria-modal="true" aria-labelledby="build-title">
      <header><Package size={17}/><b id="build-title">Z APP BUILD CENTER</b><button type="button" onClick={()=>setBuildOpen(false)} aria-label="Close Build Center"><X size={16}/></button></header>
      <p className="web-export-intro">Build the saved Z project for a target platform. Run App uses the sandboxed preview; native builds require the matching local toolchain.</p>
      <div className="build-target-grid">
        <label>Target platform<select value={buildTarget} onChange={e=>{setBuildTarget(e.target.value as BuildTarget);setBuildResult(null);}}>
          <option value="windows">Windows · EXE</option><option value="windowsMsix">Windows · MSIX</option><option value="android">Android · APK</option><option value="androidAab">Android · AAB</option><option value="web">Web · ZIP</option><option value="linux">Linux · AppImage</option><option value="linuxDeb">Linux · DEB</option><option value="macos">macOS · DMG</option><option value="ios">iOS · Simulator App</option>
        </select></label>
        <div className="build-target-summary"><span>OUTPUT</span><b>{buildArtifactLabel}</b><span>HOST</span><b>{buildEnvironment?.platform??"Detecting…"} · {buildEnvironment?.arch??""}</b></div>
      </div>
      <div className="build-toolchain">
        <b>LOCAL BUILD TOOLCHAIN</b>
        {buildEnvironment ? <>
          <div className="build-tool-grid">
            <span>Node.js <b className={buildEnvironment.node?"web-ok":"web-failed"}>{buildEnvironment.node?"Available":"Missing"}</b></span>
            <span>npm <b className={buildEnvironment.npm?"web-ok":"web-failed"}>{buildEnvironment.npm?"Available":"Missing"}</b></span>
            <span>Java <b className={buildEnvironment.java?"web-ok":"web-failed"}>{buildEnvironment.java?"Available":"Missing"}</b></span>
            <span>Android SDK <b className={buildEnvironment.androidSdk?"web-ok":"web-failed"}>{buildEnvironment.androidSdk?"Found":"Missing"}</b></span>
            <span>Android Platform 35 <b className={buildEnvironment.androidPlatform35?"web-ok":"web-failed"}>{buildEnvironment.androidPlatform35?"Found":"Missing"}</b></span>
            <span>Android Build Tools 35 <b className={buildEnvironment.androidBuildTools35?"web-ok":"web-failed"}>{buildEnvironment.androidBuildTools35?"Found":"Missing"}</b></span>{buildTarget==="ios"&&<><span>Xcode <b className={buildEnvironment.xcode?"web-ok":"web-failed"}>{buildEnvironment.xcode?"Found":"Missing"}</b></span><span>XcodeGen <b className={buildEnvironment.xcodegen?"web-ok":"web-failed"}>{buildEnvironment.xcodegen?"Found":"Missing"}</b></span></>}
          </div>
          <small className="build-explanation">{buildTarget==="web"?"Web ZIP can be exported from any supported host.":(buildTarget==="android"||buildTarget==="androidAab")?(buildEnvironment.androidReady?(buildTarget==="androidAab"?"Debug AAB build is available; Play Store publishing requires your own upload signing configuration.":"Debug APK build is available on this computer."):"Android build needs JDK 17 and Android SDK Platform 35 with Build Tools 35.x."):buildTarget==="ios"?(buildEnvironment.platform!=="darwin"?"iOS builds require macOS/Xcode; export the SwiftUI project ZIP or configure a Remote Mac worker.":!buildEnvironment.xcode?"Xcode is missing on this Mac.":!buildEnvironment.xcodegen?"XcodeGen is missing; install it before building.":"This Mac can build an unsigned iOS Simulator app. Device IPA export needs Apple signing credentials."):(buildEnvironment.hostDesktopTarget===(buildTarget==="windowsMsix"?"windows":buildTarget)&&buildEnvironment.desktopReady?"This computer can build the selected native desktop package.":(buildTarget==="windowsMsix"?"Windows MSIX requires a Windows host with Windows SDK MakeAppx. The package is unsigned unless you configure a trusted certificate.":buildTarget==="linuxDeb"?"Linux DEB output requires a Linux host.":"Native EXE/AppImage/DMG output requires a matching Windows/Linux/macOS host. Export the project ZIP to build on the matching host."))}</small>
        </> : <small className="build-explanation">Checking host tools…</small>}
      </div>
      <div className="build-actions">
        <button type="button" className="primary" onClick={()=>executeBuild("build")} disabled={buildBusy||dirty||!buildEnvironment||!buildIsAvailable}>{buildBusy?"Building…":"Build "+buildArtifactLabel}</button>
        <button type="button" onClick={()=>executeBuild("source")} disabled={buildBusy||dirty}>{buildBusy?"Working…":"Export build project ZIP"}</button>
      </div>
      {dirty&&<p className="web-warning">Save the active editor file before starting a build.</p>}
      {buildResult&&<div className="web-report"><div className="web-report-heading"><b>BUILD REPORT</b><span className={buildResult.ok?"web-ok":buildResult.canceled?"":"web-failed"}>{buildResult.ok?"SUCCESS":buildResult.canceled?"CANCELED":"BLOCKED"}</span></div>
        {buildResult.fileName&&<div className="build-artifact">Output: <code>{buildResult.fileName}</code></div>}
        {buildResult.diagnostics.map((message,index)=><div className="web-diagnostic" key={index}><span>BUILD</span>{message}</div>)}
        {buildResult.log&&<details className="build-log"><summary>Build log</summary><pre>{buildResult.log}</pre></details>}
      </div>}
      <small className="web-export-footnote">Android generates native Kotlin Views for supported controls; unsupported media/capabilities are diagnosed. APK is a debug build, not a signed Play Store release. iOS output is a native SwiftUI Simulator app bundle, not a device IPA; signed IPA requires Apple credentials. macOS DMG is unsigned unless configured on macOS.</small>
    </section></div>}
    {webExportOpen&&<div className="secrets-overlay"><section className="secrets-dialog web-export-dialog" role="dialog" aria-modal="true" aria-labelledby="web-export-title">
      <header><Globe size={17}/><b id="web-export-title">WEB EXPORT</b><button type="button" onClick={()=>setWebExportOpen(false)} aria-label="Close Web Export"><X size={16}/></button></header>
      <p className="web-export-intro">Compile the currently open project, bind local assets to Z elements, inspect diagnostics, then create a ZIP for browser hosting.</p>
      <div className="web-project-summary"><span>PROJECT</span><b>{projectOpen?"Loaded · "+Object.keys(projectFiles).length+" page(s)":"No project"}</b><span>ENTRY</span><b>index.z</b></div>
      <div className="web-asset-section"><div className="web-section-title"><Link2 size={14}/> ASSET BINDINGS</div>
        <div className="web-asset-tools">
          <button type="button" onClick={importWebAssets}><FileUp size={14}/> Browse & Import Media</button>
          <button type="button" onClick={scanWebAssets}><FileSearch size={14}/> Scan Project Assets</button>
          <button type="button" onClick={autoBindDiscoveredAssets} disabled={!discoveredWebAssets.length}><Sparkles size={14}/> Auto-bind exact matches</button>
        </div>
        <div className="web-asset-form"><label>Page<select value={assetPage} onChange={e=>{setAssetPage(e.target.value);setAssetElement("");setWebExportReport(null);}}>{Object.keys(projectFiles).sort().map(page=><option key={page} value={page}>{page}.z</option>)}</select></label>
          <label>Element ID<select value={assetElement} onChange={e=>setAssetElement(e.target.value)}><option value="">Select element</option>{selectedAssetIds.map(id=><option key={id} value={id}>#{id}</option>)}</select></label>
          <label className="web-source-field">Project-relative asset path<input value={assetSource} onChange={e=>setAssetSource(e.target.value)} placeholder="assets/logo.png" spellCheck={false}/></label>
          <label className="web-source-field">Discovered media · {discoveredWebAssets.length} found<select value={selectedDiscoveredAsset} onChange={e=>setSelectedDiscoveredAsset(e.target.value)}><option value="">Choose discovered media</option>{discoveredWebAssets.map(asset=><option key={asset.sourcePath} value={asset.sourcePath}>{asset.kind.toUpperCase()} · {asset.sourcePath} · {Math.ceil(asset.size/1024)} KB</option>)}</select></label>
          <button type="button" className="web-use-discovered" onClick={useDiscoveredAsset} disabled={!selectedDiscoveredAsset}><Link2 size={14}/> Use selected path</button>
          <button type="button" onClick={addWebAssetBinding} disabled={!assetElement||!assetSource.trim()}><Plus size={14}/> Add binding</button>
        </div>
        <div className="web-binding-list">{webAssetBindings.length?webAssetBindings.map((binding,index)=><div className="web-binding-row" key={binding.page+"#"+binding.elementId}><div><b>{binding.page}.z · #{binding.elementId}</b><small>{binding.sourcePath} → {binding.outputPath}</small></div><button type="button" onClick={()=>{setWebAssetBindings(items=>items.filter((_,i)=>i!==index));setWebExportReport(null);}} aria-label="Remove asset binding"><Trash2 size={14}/></button></div>):<small className="web-empty">No assets bound. Add a local file path relative to the selected project folder.</small>}</div>
      </div>
      <div className="web-export-actions"><button type="button" onClick={previewWebExport} disabled={webExportBusy||dirty}><Search size={14}/>{webExportBusy?"Working…":"Validate Export"}</button><button type="button" onClick={openLiveWebPreview} disabled={webExportBusy||dirty||!webExportReport?.ok}><Eye size={14}/> Live HTML Preview</button><button type="button" className="primary" onClick={downloadWebExport} disabled={webExportBusy||dirty||!webExportReport?.ok}><Package size={14}/> Export ZIP</button></div>
      {dirty&&<p className="web-warning">Save the active editor file before compiling the export.</p>}
      {webExportReport&&<div className="web-report"><div className="web-report-heading"><b>EXPORT DIAGNOSTICS</b><span className={webExportReport.ok?"web-ok":"web-failed"}>{webExportReport.ok?"READY":"BLOCKED"}</span></div>
        {webExportReport.diagnostics.length?webExportReport.diagnostics.map((message,index)=><div className="web-diagnostic" key={index}><span>{message.startsWith("ZWEB")?"EXPORT": "COMPILER"}</span>{message}</div>):<p className="web-empty">No blocking diagnostics. Project compilation and export checks passed.</p>}
        <div className="web-output-list"><b>OUTPUT FILES · {webExportReport.files.length}</b>{webExportReport.files.map(file=><code key={file}>{file}</code>)}</div>
      </div>}
      <small className="web-export-footnote">Assets must be regular files inside the project folder. Symlinks, traversal paths and oversized files are rejected. Capability-dependent behavior is blocked until a trusted browser host bridge exists.</small>
    </section></div>}
    {authOpen&&<div className="secrets-overlay"><section className="secrets-dialog auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-title"><header><UserRound size={17}/><b id="auth-title">SUPABASE AUTH</b><button type="button" onClick={()=>{setAuthOpen(false);setAuthPassword("");}}>×</button></header>
      {authState.authenticated&&authState.user?<><div className="auth-account"><b>Signed in</b><span>{authState.user.email||authState.user.id}</span><small>Session refresh is managed by Z Studio and stored encrypted in secrets.z.</small></div><button className="auth-signout" type="button" onClick={signOutSupabase} disabled={authBusy}><LogOut size={14}/> Sign out from this device</button></>:<>
      <div className="auth-tabs"><button type="button" className={authMode==="signIn"?"active":""} onClick={()=>{setAuthMode("signIn");setAuthMessage("");}}>Sign in</button><button type="button" className={authMode==="signUp"?"active":""} onClick={()=>{setAuthMode("signUp");setAuthMessage("");}}>Create account</button></div>
      <form onSubmit={submitAuth}><label>Email<input type="email" value={authEmail} onChange={e=>setAuthEmail(e.target.value)} autoComplete="email" required maxLength={320}/></label><label>Password<input type="password" value={authPassword} onChange={e=>setAuthPassword(e.target.value)} autoComplete={authMode==="signIn"?"current-password":"new-password"} required maxLength={1024}/></label><button className="primary" type="submit" disabled={authBusy}>{authBusy?"Please wait…":authMode==="signIn"?"Sign in securely":"Create Supabase account"}</button></form>
      <div className="auth-divider"><span>OR CONTINUE WITH</span></div>
      <div className="oauth-grid"><button type="button" onClick={()=>launchOAuth("google")} disabled={authBusy}>Google</button><button type="button" onClick={()=>launchOAuth("github")} disabled={authBusy}>GitHub</button><button type="button" onClick={()=>launchOAuth("discord")} disabled={authBusy}>Discord</button><button type="button" onClick={()=>launchOAuth("facebook")} disabled={authBusy}>Facebook</button></div>
      </>}
      {authMessage&&<p className="auth-message" role="status">{authMessage}</p>}
      <small className="auth-footnote">Configure SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in Secrets first. Passwords are sent only to Supabase Auth and are never saved. OAuth and email confirmation return through the zstudio://auth/callback deep link.</small>
    </section></div>}
    {secretsOpen&&<div className="secrets-overlay"><section className="secrets-dialog" role="dialog" aria-modal="true" aria-labelledby="secrets-title"><header><KeyRound size={17}/><b id="secrets-title">PROJECT SECRETS</b><button type="button" onClick={()=>{setSecretsOpen(false);setSecretValue("");}}>×</button></header><p>Values are encrypted by the operating system in secrets.z. The editor and renderer cannot read existing values.</p><form onSubmit={saveSecret}><label>Secret name<input value={secretName} onChange={e=>setSecretName(e.target.value.toUpperCase())} maxLength={64} autoComplete="off" spellCheck={false}/></label><label>Secret value<input type="password" value={secretValue} onChange={e=>setSecretValue(e.target.value)} maxLength={8192} autoComplete="new-password" spellCheck={false} placeholder="Enter or replace secret value"/></label><button className="primary" type="submit">Encrypt and save</button></form><div className="secret-list"><b>Stored names (values hidden)</b>{secretNames.length?secretNames.map(name=><div key={name}><code>{name}</code><button type="button" onClick={()=>removeSecret(name)}>Delete</button></div>):<small>No secrets stored yet.</small>}</div></section></div>}
  </div>;
}
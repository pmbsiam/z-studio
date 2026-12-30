import { contextBridge, ipcRenderer } from "electron";
type OpenedZFile = { name: string; content: string };
type SavedZFile = { name: string };
type ProjectFile = { name: string; content: string };
type OpenedProject = { entry: string; files: ProjectFile[]; diagnostics: Array<{ code: string; severity: "error" | "warning"; message: string; start: { file: string; line: number; column: number; offset: number }; end: { file: string; line: number; column: number; offset: number } }>; ok: boolean };
contextBridge.exposeInMainWorld("zStudio", Object.freeze({
  newFile: (): Promise<boolean> => ipcRenderer.invoke("z:new"),
  openFile: (): Promise<OpenedZFile | null> => ipcRenderer.invoke("z:open"),
  openProject: (): Promise<OpenedProject | null> => ipcRenderer.invoke("z:open-project"),
  saveProjectFile: (name: string, content: string): Promise<SavedZFile | null> => ipcRenderer.invoke("z:save-project-file", { name, content }),
  buildEnvironment: () => ipcRenderer.invoke("z:build-environment") as Promise<{platform:string;arch:string;node:boolean;npm:boolean;java:boolean;xcode:boolean;xcodegen:boolean;androidSdk:boolean;androidPlatform35:boolean;androidBuildTools35:boolean;androidReady:boolean;hostDesktopTarget:"windows"|"linux"|"macos"|null;desktopReady:boolean}>,
  buildPlatform: (target:"web"|"android"|"androidAab"|"windows"|"windowsMsix"|"linux"|"linuxDeb"|"macos"|"ios",mode:"source"|"build",assets:Array<{page:string;elementId:string;sourcePath:string;outputPath:string}>) => ipcRenderer.invoke("z:build-platform",{target,mode,assets}) as Promise<{ok:boolean;target:string;built?:boolean;sourceProject?:boolean;canceled?:boolean;fileName?:string;diagnostics:string[];log?:string;environment?:unknown}>,
  webExportPreview: (assets: Array<{page:string;elementId:string;sourcePath:string;outputPath:string}>) => ipcRenderer.invoke("z:web-export-preview", { assets }),
  webExportPickAssets: (): Promise<{canceled:boolean;imported:Array<{name:string;sourcePath:string;size:number}>;diagnostics:string[]}> => ipcRenderer.invoke("z:web-export-pick-assets"),
  webExportDiscoverAssets: (): Promise<Array<{sourcePath:string;fileName:string;kind:"image"|"video"|"audio";size:number}>> => ipcRenderer.invoke("z:web-export-discover-assets"),
  webExportLivePreview: (assets: Array<{page:string;elementId:string;sourcePath:string;outputPath:string}>) => ipcRenderer.invoke("z:web-export-live-preview", { assets }),
  webExportZip: (assets: Array<{page:string;elementId:string;sourcePath:string;outputPath:string}>) => ipcRenderer.invoke("z:web-export-zip", { assets }),
  createProjectFile: (name: string): Promise<OpenedZFile> => ipcRenderer.invoke("z:create-project-file", { name }),
  renameProjectFile: (from: string, to: string): Promise<{ from: string; name: string }> => ipcRenderer.invoke("z:rename-project-file", { from, to }),
  deleteProjectFile: (name: string): Promise<SavedZFile> => ipcRenderer.invoke("z:delete-project-file", { name }),
  clipboardWriteText: (text: string): Promise<{ written: boolean }> => ipcRenderer.invoke("z:clipboard-write", { text }),
  listSecretNames: (): Promise<string[]> => ipcRenderer.invoke("z:secrets-list"),
  setSecret: (name: string, value: string): Promise<{ saved: boolean; names: string[] }> => ipcRenderer.invoke("z:secrets-set", { name, value }),
  deleteSecret: (name: string): Promise<{ deleted: boolean; names: string[] }> => ipcRenderer.invoke("z:secrets-delete", { name }),
  supabaseQuery: (input: unknown): Promise<unknown> => ipcRenderer.invoke("z:supabase-query", input),
  apiRequest: (input: unknown): Promise<unknown> => ipcRenderer.invoke("z:api-request", input),
  terminalRun: (command: string) => ipcRenderer.invoke("z:terminal-run", { command }) as Promise<{command:string;cwd:string;exitCode:number|null;signal:NodeJS.Signals|null;output:string;durationMs:number;timedOut:boolean;truncated:boolean}>,
  supabaseAuthState: (): Promise<{authenticated:boolean;user:{id:string;email:string|null}|null;expiresAt:number|null}> => ipcRenderer.invoke("z:supabase-auth-state"),
  supabaseOAuth: (provider:string): Promise<{opened:boolean}> => ipcRenderer.invoke("z:supabase-auth-oauth",{provider}),
  onSupabaseAuthCallback: (callback:(result:{ok:boolean;message:string})=>void): (()=>void) => {
    const listener = (_event: Electron.IpcRendererEvent, result:{ok:boolean;message:string}) => callback(result);
    ipcRenderer.on("z:supabase-auth-callback", listener);
    return () => ipcRenderer.removeListener("z:supabase-auth-callback", listener);
  },
  supabaseSignIn: (email:string,password:string): Promise<{authenticated:boolean;user:{id:string;email:string|null}|null;expiresAt:number|null}> => ipcRenderer.invoke("z:supabase-auth-sign-in",{email,password}),
  supabaseSignUp: (email:string,password:string): Promise<{authenticated:boolean;user:{id:string;email:string|null}|null;expiresAt:number|null;needsEmailConfirmation:boolean}> => ipcRenderer.invoke("z:supabase-auth-sign-up",{email,password}),
  supabaseSignOut: (): Promise<{authenticated:boolean;user:null;expiresAt:null}> => ipcRenderer.invoke("z:supabase-auth-sign-out"),
  saveFile: (content: string): Promise<SavedZFile | null> => ipcRenderer.invoke("z:save", { content })
}));

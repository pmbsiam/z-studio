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
  saveFile: (content: string): Promise<SavedZFile | null> => ipcRenderer.invoke("z:save", { content })
}));

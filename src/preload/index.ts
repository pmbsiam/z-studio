import { contextBridge, ipcRenderer } from "electron";
type OpenedZFile = { path: string; name: string; content: string };
type SavedZFile = { path: string; name: string };
contextBridge.exposeInMainWorld("zStudio", Object.freeze({
  newFile: (): Promise<boolean> => ipcRenderer.invoke("z:new"),
  openFile: (): Promise<OpenedZFile | null> => ipcRenderer.invoke("z:open"),
  saveFile: (content: string): Promise<SavedZFile | null> => ipcRenderer.invoke("z:save", { content })
}));

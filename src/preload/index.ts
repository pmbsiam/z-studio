import { contextBridge, ipcRenderer } from "electron";
type OpenedZFile = { name: string; content: string };
type SavedZFile = { name: string };
contextBridge.exposeInMainWorld("zStudio", Object.freeze({
  newFile: (): Promise<boolean> => ipcRenderer.invoke("z:new"),
  openFile: (): Promise<OpenedZFile | null> => ipcRenderer.invoke("z:open"),
  saveFile: (content: string): Promise<SavedZFile | null> => ipcRenderer.invoke("z:save", { content })
}));

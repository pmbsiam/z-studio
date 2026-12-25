import { contextBridge, ipcRenderer } from "electron";
contextBridge.exposeInMainWorld("zStudio", {
  openFile: () => ipcRenderer.invoke("z:open"),
  saveFile: (payload: { path?: string; content: string }) => ipcRenderer.invoke("z:save", payload)
});
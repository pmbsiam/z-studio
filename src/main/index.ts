import { app, BrowserWindow, dialog, ipcMain } from "electron";
import { readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
let win: BrowserWindow | null = null;
function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 980, minHeight: 640,
    backgroundColor: "#101116",
    title: "Z Studio",
    webPreferences: { preload: join(here, "../preload/index.js"), contextIsolation: true, nodeIntegration: false }
  });
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void win.loadFile(join(here, "../renderer/index.html"));
}
app.whenReady().then(() => { createWindow(); app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); }); });
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });

ipcMain.handle("z:open", async () => {
  const picked = await dialog.showOpenDialog({ properties: ["openFile"], filters: [{ name: "Z source", extensions: ["z"] }, { name: "All files", extensions: ["*"] }] });
  if (picked.canceled || !picked.filePaths[0]) return null;
  const path = picked.filePaths[0];
  return { path, name: basename(path), content: await readFile(path, "utf8") };
});
ipcMain.handle("z:save", async (_event, payload: { path?: string; content: string }) => {
  let path = payload.path;
  if (!path) {
    const picked = await dialog.showSaveDialog({ defaultPath: "untitled.z", filters: [{ name: "Z source", extensions: ["z"] }] });
    if (picked.canceled || !picked.filePath) return null;
    path = picked.filePath;
  }
  await writeFile(path, payload.content, "utf8");
  return { path, name: basename(path) };
});
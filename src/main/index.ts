import { app, BrowserWindow, dialog, ipcMain, session } from "electron";
import { lstat, open, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const MAX_SOURCE_BYTES = 2 * 1024 * 1024;
const openDocuments = new Map<number, string>();
let win: BrowserWindow | null = null;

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

app.whenReady().then(() => {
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
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("web-contents-created", (_event, contents) => contents.on("destroyed", () => openDocuments.delete(contents.id)));
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });

ipcMain.handle("z:new", event => {
  trustedFrame(event);
  openDocuments.delete(event.sender.id);
  return true;
});
ipcMain.handle("z:open", async event => {
  trustedFrame(event);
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

import type { ZWebExport } from "./web";
export type ZDesktopTarget = "windows" | "linux" | "macos";
export type ZDesktopProject = { files: Map<string,string|Uint8Array>; diagnostics: string[]; target: ZDesktopTarget };
/** Creates a sandboxed Electron desktop shell around compiled Z web output. */
export function generateZDesktopProject(web: ZWebExport, target: ZDesktopTarget): ZDesktopProject {
  const diagnostics=[...web.diagnostics];
  if(!web.ok)return{files:new Map(),diagnostics:[...diagnostics,"Desktop generation refused because web compilation failed."],target};
  const files=new Map<string,string|Uint8Array>();
  const main=[
    '"use strict";',
    'const { app, BrowserWindow, session } = require("electron");',
    'const path = require("node:path");',
    'const { fileURLToPath } = require("node:url");',
    'let windowRef;',
    'const webRoot = path.resolve(__dirname, "web");',
    'function inside(root,file){const rel=path.relative(root,file);return rel===""||(!rel.startsWith("..")&&!path.isAbsolute(rel)&&!rel.split(path.sep).includes(".."));}',
    'function createWindow(){',
    ' windowRef=new BrowserWindow({width:1200,height:800,minWidth:360,minHeight:560,autoHideMenuBar:true,show:false,backgroundColor:"#ffffff",webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true,allowRunningInsecureContent:false,webviewTag:false}});',
    ' windowRef.webContents.setWindowOpenHandler(()=>({action:"deny"}));',
    ' const guard=(event,value)=>{try{const url=new URL(value);if(url.protocol!=="file:"){event.preventDefault();return;}const target=path.resolve(fileURLToPath(value));if(!inside(webRoot,target))event.preventDefault();}catch{event.preventDefault();}};',
    ' windowRef.webContents.on("will-navigate",guard);windowRef.webContents.on("will-redirect",guard);windowRef.webContents.on("will-attach-webview",event=>event.preventDefault());',
    ' windowRef.once("ready-to-show",()=>windowRef&&windowRef.show());windowRef.on("closed",()=>{windowRef=undefined;});',
    ' void windowRef.loadFile(path.join(webRoot,'+JSON.stringify(web.entry+".html")+'));',
    '}',
    'app.whenReady().then(()=>{session.defaultSession.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));session.defaultSession.setPermissionCheckHandler(()=>false);createWindow();app.on("activate",()=>{if(BrowserWindow.getAllWindows().length===0)createWindow();});});',
    'app.on("window-all-closed",()=>{if(process.platform!=="darwin")app.quit();});',
    ''
  ].join("\n");
  files.set("main.cjs",main);
  for(const [name,content] of web.files)files.set("web/"+name,typeof content==="string"?content:new Uint8Array(content));
  const manifest={
    name:"z-built-app",version:"1.0.0",private:true,description:"Native desktop application generated from a Z project.",main:"main.cjs",
    scripts:{package:"electron-builder","package:windows":"electron-builder --win nsis portable --publish never","package:linux":"electron-builder --linux AppImage deb --publish never","package:macos":"electron-builder --mac dmg zip --publish never"},
    devDependencies:{electron:"42.11.16","electron-builder":"26.18.0"},
    build:{
      appId:"com.pmbsiam.zbuiltapp",productName:"Z App",directories:{output:"dist"},files:["main.cjs","web/**/*","package.json"],
      win:{target:["nsis","portable"],artifactName:"Z-App-${version}-${arch}-${ext}"},
      nsis:{oneClick:false,allowToChangeInstallationDirectory:true},
      portable:{artifactName:"Z-App-${version}-${arch}-Portable.${ext}"},
      linux:{target:["AppImage","deb"],category:"Utility"},
      mac:{target:["dmg","zip"],category:"public.app-category.utilities"}
    }
  };
  files.set("package.json",JSON.stringify(manifest,null,2)+"\n");
  files.set("README.md",[
    "# Z Desktop App","",
    "Sandboxed Electron shell around compiled Z output. The target application does not use an HTML WebView embed.","",
    "Build on the matching operating system with Node.js 22:",
    "- Windows: npm install && npm run package:windows (NSIS installer + portable EXE).",
    "- Linux: npm install && npm run package:linux (AppImage + DEB).",
    "- macOS: npm install && npm run package:macos (DMG + ZIP).","",
    "macOS signing/notarization is not configured. Native capability-dependent behavior is rejected by the web compiler until a trusted native adapter is available."
  ].join("\n"));
  return{files,diagnostics,target};
}

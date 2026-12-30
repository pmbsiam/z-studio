const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const os=require("node:os");
const path=require("node:path");
const {loadZProject}=require("../.test-dist/compiler/project-resolver.js");
const {generateZAndroidProject}=require("../.test-dist/compiler/backends/android.js");
const {exportZProjectWebFromDirectory}=require("../.test-dist/compiler/backends/web.js");
const {generateZDesktopProject}=require("../.test-dist/compiler/backends/desktop.js");

test("Android backend emits native Kotlin UI, Gradle wrapper and click workflow",async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"z-android-project-"));
 try{
  await fs.writeFile(path.join(root,"index.z"),`file:#home.
div...
  h1..
    text: "Welcome to Z".
  h1..
  button..
    id: openHome.
    text: "Open home".
  button..
div...
work: element:#openHome task:#goHome.
task: #goHome action:#goHomeFlow.
action: #goHomeFlow set state opened true.
action: #goHomeFlow navigate #home.
activity: element:#openHome on click task:#goHome.
`);
  await fs.writeFile(path.join(root,"home.z"),`div...
  h1..
    text: "Home page".
  h1..
div...
`);
  const project=await loadZProject(root);
  assert.equal(project.ok,true,project.diagnostics.map(x=>x.message).join("\\n"));
  const result=generateZAndroidProject(project,"com.example.zsample");
  assert.ok(result.files.size>0,result.diagnostics.join("\\n"));
  const kotlin=result.files.get("app/src/main/java/com/example/zsample/MainActivity.kt");
  assert.match(kotlin,/class MainActivity : Activity\(\)/);
  assert.match(kotlin,/TextView\(this\)/);
  assert.match(kotlin,/Button\(this\)/);
  assert.match(kotlin,/setOnClickListener/);
  assert.match(kotlin,/runZTask_index/);
  assert.match(kotlin,/showPage\("home"\)/);
  assert.ok(result.files.has("gradlew"));
  assert.ok(result.files.has("gradlew.bat"));
  assert.ok(result.files.has("gradle/wrapper/gradle-wrapper.properties"));
  assert.doesNotMatch(kotlin,/WebView/);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});

test("Android backend lowers Z apiRequest to a real HTTPS native runtime",async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"z-android-api-"));
 try{
  await fs.writeFile(path.join(root,"index.z"),`button..
  id: loadData.
button..
work: element:#loadData task:#loadTask.
task: #loadTask action:#loadFlow.
action: #loadFlow call capability apiRequest input {"url":"https://api.example.com/v1/items","method":"GET","responseFormat":"json"}.
activity: element:#loadData on click task:#loadTask.
`);
  const project=await loadZProject(root),result=generateZAndroidProject(project);
  assert.ok(result.files.size>0,result.diagnostics.join("\\n"));
  const kotlin=result.files.get("app/src/main/java/com/pmbsiam/zapp/MainActivity.kt");
  assert.match(kotlin,/HttpsURLConnection/);
  assert.match(kotlin,/runZApiRequest/);
  assert.match(kotlin,/JSONTokener/);
  assert.match(kotlin,/zState_index\["apiResponse"\]/);
  assert.match(result.files.get("app/src/main/AndroidManifest.xml"),/android.permission.INTERNET/);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});

test("Android backend refuses native capability calls without an adapter",async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"z-android-capability-"));
 try{
  await fs.writeFile(path.join(root,"index.z"),`button..
  id: loadData.
button..
work: element:#loadData task:#loadTask.
task: #loadTask action:#loadFlow.
action: #loadFlow call capability databaseRead input {"id":"1"}.
activity: element:#loadData on click task:#loadTask.
`);
  const project=await loadZProject(root),result=generateZAndroidProject(project);
  assert.equal(result.files.size,0);
  assert.ok(result.diagnostics.some(x=>x.includes("has no native Android adapter")));
 }finally{await fs.rm(root,{recursive:true,force:true});}
});

test("desktop backend creates Windows, Linux and macOS app packaging projects",async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"z-desktop-project-"));
 try{
  await fs.writeFile(path.join(root,"index.z"),`div...
  h1..
    text: "Desktop Z app".
  h1..
div...
`);
  const web=await exportZProjectWebFromDirectory(root);
  assert.equal(web.ok,true,web.diagnostics.join("\\n"));
  for(const target of ["windows","linux","macos"]){
   const result=generateZDesktopProject(web,target);
   assert.equal(result.target,target);assert.equal(result.diagnostics.length,0);
   assert.ok(result.files.has("main.cjs"));assert.ok(result.files.has("preload.cjs"));assert.ok(result.files.has("web/index.html"));
   assert.match(result.files.get("main.cjs"),/z:permission:request/);assert.match(result.files.get("main.cjs"),/grants.clear/);assert.match(result.files.get("main.cjs"),/trustedSender/);
   assert.match(result.files.get("preload.cjs"),/contextBridge.exposeInMainWorld/);assert.match(result.files.get("preload.cjs"),/revokeAll/);
   assert.ok(result.files.get("preload.cjs").includes("\n"));assert.equal(result.files.get("preload.cjs").includes("\\n"),false);
   const manifest=JSON.parse(result.files.get("package.json"));
   assert.ok(manifest.scripts["package:"+target]);
   assert.match(result.files.get("main.cjs"),/sandbox:true/);
   assert.match(result.files.get("main.cjs"),/setWindowOpenHandler/);
  }
 }finally{await fs.rm(root,{recursive:true,force:true});}
});

test("Android backend bundles validated native image, video and audio assets",async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"z-android-real-media-"));
 try{
  await fs.writeFile(path.join(root,"index.z"),`image..
  id: logo.
image..
video..
  id: clip.
video..
audio..
  id: theme.
audio..
`);
  const project=await loadZProject(root);
  const png=Uint8Array.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0,0,0,0]);
  const mp4=Uint8Array.from([0,0,0,24,0x66,0x74,0x79,0x70,0x69,0x73,0x6f,0x6d]);
  const mp3=Uint8Array.from([0x49,0x44,0x33,4,0,0]);
  const result=generateZAndroidProject(project,"com.example.media",[
   {page:"index",elementId:"logo",resourceName:"brand.png",bytes:png},
   {page:"index",elementId:"clip",resourceName:"clip.mp4",bytes:mp4},
   {page:"index",elementId:"theme",resourceName:"theme.mp3",bytes:mp3}
  ]);
  assert.ok(result.files.size>0,result.diagnostics.join("\\n"));
  const kotlin=result.files.get("app/src/main/java/com/example/media/MainActivity.kt");
  assert.match(kotlin,/BitmapFactory.decodeStream/);
  assert.match(kotlin,/VideoView/);
  assert.match(kotlin,/MediaPlayer.create/);
  assert.deepEqual([...result.files.get("app/src/main/assets/zmedia/brand.png")],[...png]);
  assert.deepEqual([...result.files.get("app/src/main/assets/zmedia/clip.mp4")],[...mp4]);
  assert.deepEqual([...result.files.get("app/src/main/assets/zmedia/theme.mp3")],[...mp3]);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});

test("Android backend refuses image, video and audio placeholders",async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"z-android-media-"));
 try{
  for(const [name,source] of [
   ["image",`image..
  id: hero.
image..`],
   ["video",`video..
  id: clip.
video..`],
   ["audio",`audio..
  id: soundtrack.
audio..`]
  ]){
   await fs.writeFile(path.join(root,"index.z"),source+"\n");
   const project=await loadZProject(root),result=generateZAndroidProject(project);
   assert.equal(result.files.size,0,name+" must not produce a placeholder APK project");
   assert.ok(result.diagnostics.some(x=>x.startsWith("Native Android build blocked:")),name+" must report a blocking native adapter diagnostic");
  }
 }finally{await fs.rm(root,{recursive:true,force:true});}
});

const {compileZProject}=require("../.test-dist/compiler/project-compiler.js");
const {generateZIOSProject}=require("../.test-dist/compiler/backends/ios.js");

test("iOS backend emits a native SwiftUI project and real bundled media adapters",async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"z-ios-project-"));
 try{
  await fs.writeFile(path.join(root,"index.z"),`image..
  id: logo.
image..
video..
  id: trailer.
video..
audio..
  id: theme.
audio..
button..
  id: start.
  text: "Start".
button..
work: element:#start task:#startTask.
task: #startTask action:#startFlow.
action: #startFlow set state started true.
activity: element:#start on click task:#startTask.
`);
  const compiled=await compileZProject(root);
  assert.equal(compiled.ok,true,compiled.diagnostics.map(x=>x.message).join("\\n"));
  const blocked=generateZIOSProject(compiled);
  assert.equal(blocked.ok,false,"media must not silently produce placeholders");
  assert.ok(blocked.diagnostics.some(x=>x.startsWith("ZIOS1001:")));
  const png=Uint8Array.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0,0,0,0]);
  const mp4=Uint8Array.from([0,0,0,24,0x66,0x74,0x79,0x70,0x69,0x73,0x6f,0x6d]);
  const mp3=Uint8Array.from([0x49,0x44,0x33,4,0,0]);
  const built=generateZIOSProject(compiled,[
   {page:"index",elementId:"logo",resourceName:"brand.png",bytes:png},
   {page:"index",elementId:"trailer",resourceName:"trailer.mp4",bytes:mp4},
   {page:"index",elementId:"theme",resourceName:"theme.mp3",bytes:mp3}
  ]);
  assert.equal(built.ok,true,built.diagnostics.join("\\n"));
  assert.ok(built.files.has("project.yml"));
  assert.ok(built.files.has("Sources/ZApp.swift"));
  assert.deepEqual([...built.files.get("Resources/brand.png")], [...png]);
  const swift=built.files.get("Sources/ZApp.swift");
  assert.match(swift,/import SwiftUI/);
  assert.match(swift,/VideoPlayer/);
  assert.match(swift,/ZAudioPlayer/);
  assert.match(swift,/Image\(uiImage:/);
  assert.match(swift,/runZTask/);
  assert.doesNotMatch(swift,/WKWebView|WebView/);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});

test("iOS media binding API rejects malformed runtime values without throwing",async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"z-ios-invalid-binding-"));
 try{
  await fs.writeFile(path.join(root,"index.z"),`image..
  id: hero.
image..
`);
  const compiled=await compileZProject(root);
  for(const bindings of [
   [null],
   [{page:"index",elementId:"hero",resourceName:42,bytes:new Uint8Array([1])}],
   [{page:"index",elementId:"hero",resourceName:"hero.png",bytes:[137,80,78,71]}],
   null
  ]){
   const result=generateZIOSProject(compiled,bindings);
   assert.equal(result.ok,false,"invalid input must never produce an iOS project");
   assert.equal(result.files.size,0);
   assert.ok(result.diagnostics.some(x=>x.startsWith("ZIOS1000:")));
  }
 }finally{await fs.rm(root,{recursive:true,force:true});}
});

test("iOS backend rejects media extension/signature mismatch and native capability gaps",async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"z-ios-invalid-"));
 try{
  await fs.writeFile(path.join(root,"index.z"),`image..
  id: logo.
image..
button..
  id: load.
button..
work: element:#load task:#loadTask.
task: #loadTask action:#loadFlow.
action: #loadFlow call capability databaseRead input {"id":"1"}.
activity: element:#load on click task:#loadTask.
`);
  const compiled=await compileZProject(root);
  const invalid=generateZIOSProject(compiled,[{page:"index",elementId:"logo",resourceName:"logo.png",bytes:Uint8Array.from([1,2,3,4,5,6,7,8])}]);
  assert.equal(invalid.ok,false);
  assert.ok(invalid.diagnostics.some(x=>x.startsWith("ZIOS1007:")));
  const noMedia=generateZIOSProject(compiled,[{page:"index",elementId:"logo",resourceName:"logo.png",bytes:Uint8Array.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])}]);
  assert.equal(noMedia.ok,false);
  assert.ok(noMedia.diagnostics.some(x=>x.startsWith("ZIOS2001:")));
 }finally{await fs.rm(root,{recursive:true,force:true});}
});


test("Android media binding API rejects malformed runtime values without throwing",async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"z-android-invalid-binding-"));
 try{
  await fs.writeFile(path.join(root,"index.z"),`image..
  id: hero.
image..
`);
  const project=await loadZProject(root);
  for(const bindings of [
   [null],
   [{page:"index",elementId:"hero",resourceName:42,bytes:new Uint8Array([1])}],
   [{page:"index",elementId:"hero",resourceName:"hero.png",bytes:[137,80,78,71]}],
   null
  ]){
   const result=generateZAndroidProject(project,"com.example.invalid",bindings);
   assert.equal(result.files.size,0,"invalid input must never produce a project");
   assert.ok(result.diagnostics.some(x=>x.startsWith("ZAND1000:")));
  }
 }finally{await fs.rm(root,{recursive:true,force:true});}
});

test("Android media bindings reject extension/signature mismatches and unsafe resource paths",async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"z-android-invalid-media-"));
 try{
  await fs.writeFile(path.join(root,"index.z"),`image..
  id: hero.
image..
`);
  const project=await loadZProject(root);
  const cases=[
   [{page:"index",elementId:"hero",resourceName:"hero.png",bytes:Uint8Array.from([1,2,3,4,5,6,7,8])},"ZAND1006:"],
   [{page:"index",elementId:"hero",resourceName:"../hero.png",bytes:Uint8Array.from([137,80,78,71,13,10,26,10])},"ZAND1003:"],
   [{page:"index",elementId:"hero",resourceName:"hero.png",bytes:Uint8Array.from([137,80,78,71,13,10,26,10])},{page:"index",elementId:"hero",resourceName:"other.png",bytes:Uint8Array.from([137,80,78,71,13,10,26,10])}].flat()
  ];
  for(const [binding,expected] of cases.slice(0,2)){
   const result=generateZAndroidProject(project,"com.example.invalid",[binding]);
   assert.equal(result.files.size,0);
   assert.ok(result.diagnostics.some(x=>x.startsWith(expected)));
  }
  const duplicate=generateZAndroidProject(project,"com.example.invalid",cases[2]);
  assert.equal(duplicate.files.size,0);
  assert.ok(duplicate.diagnostics.some(x=>x.startsWith("ZAND1004:")));
 }finally{await fs.rm(root,{recursive:true,force:true});}
});

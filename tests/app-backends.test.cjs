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
   assert.ok(result.files.has("main.cjs"));assert.ok(result.files.has("web/index.html"));
   const manifest=JSON.parse(result.files.get("package.json"));
   assert.ok(manifest.scripts["package:"+target]);
   assert.match(result.files.get("main.cjs"),/sandbox:true/);
   assert.match(result.files.get("main.cjs"),/setWindowOpenHandler/);
  }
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
   await fs.writeFile(path.join(root,"index.z"),"file:#home.\n"+source+"\n");
   const project=await loadZProject(root),result=generateZAndroidProject(project);
   assert.equal(result.files.size,0,name+" must not produce a placeholder APK project");
   assert.ok(result.diagnostics.some(x=>x.startsWith("Native Android build blocked:")),name+" must report a blocking native adapter diagnostic");
  }
 }finally{await fs.rm(root,{recursive:true,force:true});}
});

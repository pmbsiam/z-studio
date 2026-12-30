const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const os=require("node:os");
const path=require("node:path");
const {exportZProjectWebFromDirectory,createZWebZip,writeZWebExport,discoverZProjectWebAssets}=require("../.test-dist/compiler/backends/web.js");
const index=`file: #home.
button..
  id: goHome.
  text: "Open home".
button..
image..
  id: logo.
image..
work: element:#goHome task:#openHome.
task: #openHome action:#openHomeAction.
action: #openHomeAction navigate #home.
activity: element:#goHome on click task:#openHome.
`;
const home=`text..
  id: welcome.
  text: "Browser navigation passed".
text..
`;
test("project export emits all pages, runtime, bundled assets and deterministic ZIP",async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"z-web-export-"));
 try{await fs.writeFile(path.join(root,"index.z"),index);await fs.writeFile(path.join(root,"home.z"),home);await fs.mkdir(path.join(root,"media"));const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/S3sAAAAASUVORK5CYII=","base64");await fs.writeFile(path.join(root,"media","pixel.png"),png);
 const result=await exportZProjectWebFromDirectory(root,{assets:[{page:"index",elementId:"logo",sourcePath:"media/pixel.png",outputPath:"assets/pixel.png"}]});assert.equal(result.ok,true,result.diagnostics.join("\n"));assert.ok(result.files.has("index.html"));assert.ok(result.files.has("home.html"));assert.ok(result.files.has("runtime.js"));assert.ok(result.files.has("manifest.webmanifest"));assert.ok(result.files.has("service-worker.js"));assert.ok(result.files.has("pwa-register.js"));assert.ok(result.files.has("pwa-icon.svg"));const manifest=JSON.parse(result.files.get("manifest.webmanifest"));assert.equal(manifest.start_url,"index.html");assert.equal(manifest.display,"standalone");assert.match(result.files.get("service-worker.js"),/caches/);assert.match(result.files.get("index.html"),/rel="manifest"/);assert.deepEqual(Buffer.from(result.files.get("assets/pixel.png")),png);assert.match(result.files.get("index.html"),/script-src 'self'/);assert.doesNotMatch(result.files.get("index.html"),/unsafe-inline/);const a=createZWebZip(result),b=createZWebZip(result);assert.deepEqual(Buffer.from(a.bytes),Buffer.from(b.bytes));assert.equal(a.bytes[0],0x50);assert.equal(a.bytes[1],0x4b);await writeZWebExport(result,path.join(root,"out"));assert.match(await fs.readFile(path.join(root,"out","home.html"),"utf8"),/Browser navigation passed/);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test("asset traversal and symlink escapes are rejected",async()=>{const root=await fs.mkdtemp(path.join(os.tmpdir(),"z-web-root-")),outside=await fs.mkdtemp(path.join(os.tmpdir(),"z-web-out-"));try{await fs.writeFile(path.join(root,"index.z"),index);await fs.writeFile(path.join(root,"home.z"),home);await fs.writeFile(path.join(outside,"secret.bin"),"secret");const traversal=await exportZProjectWebFromDirectory(root,{assets:[{page:"index",elementId:"logo",sourcePath:"../secret.bin",outputPath:"assets/x.bin"}]});assert.equal(traversal.ok,false);assert.ok(traversal.diagnostics.some(x=>x.includes("ZWEB1004")));await fs.symlink(path.join(outside,"secret.bin"),path.join(root,"escape.bin"));const symlink=await exportZProjectWebFromDirectory(root,{assets:[{page:"index",elementId:"logo",sourcePath:"escape.bin",outputPath:"assets/x.bin"}]});assert.equal(symlink.ok,false);}finally{await fs.rm(root,{recursive:true,force:true});await fs.rm(outside,{recursive:true,force:true});}});
test("capability-dependent behavior is refused instead of faked",async()=>{const root=await fs.mkdtemp(path.join(os.tmpdir(),"z-web-cap-"));try{await fs.writeFile(path.join(root,"index.z"),`button..
  id: read.
button..
work: element:#read task:#load.
task: #load action:#loadAction.
action: #loadAction call capability databaseRead input {"id":"1"}.
activity: element:#read on click task:#load.
`);const result=await exportZProjectWebFromDirectory(root);assert.equal(result.ok,false);assert.ok(result.diagnostics.some(x=>x.includes("ZWEB2001")));}finally{await fs.rm(root,{recursive:true,force:true});}});

test("asset auto-discovery finds supported project media and excludes hidden folders and symlinks",async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"z-web-discovery-")),outside=await fs.mkdtemp(path.join(os.tmpdir(),"z-web-discovery-out-"));
 try{
  await fs.writeFile(path.join(root,"index.z"),index);
  await fs.mkdir(path.join(root,"assets","images"),{recursive:true});
  await fs.mkdir(path.join(root,".private"),{recursive:true});
  await fs.mkdir(path.join(root,"node_modules","package"),{recursive:true});
  await fs.writeFile(path.join(root,"assets","images","logo.png"),Buffer.from([1,2,3]));
  await fs.writeFile(path.join(root,"assets","clip.mp4"),Buffer.from([4,5,6]));
  await fs.writeFile(path.join(root,".private","hidden.png"),Buffer.from([7]));
  await fs.writeFile(path.join(root,"node_modules","package","ignored.mp3"),Buffer.from([8]));
  await fs.writeFile(path.join(outside,"outside.jpg"),Buffer.from([9]));
  await fs.symlink(path.join(outside,"outside.jpg"),path.join(root,"assets","escape.jpg"));
  await fs.writeFile(path.join(root,"assets","notes.txt"),"not media");
  const found=await discoverZProjectWebAssets(root);
  assert.deepEqual(found.map(x=>[x.sourcePath,x.kind]),[["assets/clip.mp4","video"],["assets/images/logo.png","image"]]);
 }finally{await fs.rm(root,{recursive:true,force:true});await fs.rm(outside,{recursive:true,force:true});}
});

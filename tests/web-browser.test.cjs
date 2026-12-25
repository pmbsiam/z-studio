const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const os=require("node:os");
const path=require("node:path");
const http=require("node:http");
const {chromium}=require("playwright");
const {exportZProjectWebFromDirectory,writeZWebExport}=require("../.test-dist/compiler/backends/web.js");
const index=`file: #home.
button..
  id: goHome.
  text: "Open home".
button..
work: element:#goHome task:#openHome.
task: #openHome action:#openHomeAction.
action: #openHomeAction #goHome navigate #home.
activity: element:#goHome on click task:#openHome.
`;
const home=`text..
  id: welcome.
  text: "Browser navigation passed".
text..
`;
test("Chromium executes exported Z activity and navigates to a compiled page",async()=>{const root=await fs.mkdtemp(path.join(os.tmpdir(),"z-web-browser-")),site=path.join(root,"site");let server,browser;try{await fs.mkdir(site);await fs.writeFile(path.join(root,"index.z"),index);await fs.writeFile(path.join(root,"home.z"),home);const out=await exportZProjectWebFromDirectory(root);assert.equal(out.ok,true,out.diagnostics.join("\n"));await writeZWebExport(out,site);server=http.createServer(async(req,res)=>{const name=new URL(req.url,"http://127.0.0.1").pathname==="/"?"index.html":decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname.slice(1));if(name.split("/").includes("..")){res.writeHead(400).end();return;}try{const body=await fs.readFile(path.join(site,name));res.writeHead(200,{"content-type":name.endsWith(".js")?"text/javascript":name.endsWith(".css")?"text/css":"text/html"}).end(body);}catch{res.writeHead(404).end();}});await new Promise(r=>server.listen(0,"127.0.0.1",r));const port=server.address().port;browser=await chromium.launch({headless:true});const page=await browser.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));await page.goto("http://127.0.0.1:"+port+"/",{waitUntil:"networkidle"});assert.equal(await page.title(),"index");await page.locator('[data-z-id="goHome"]').click();await page.waitForURL(/\/home\.html$/);await page.locator('[data-z-id="welcome"]').waitFor();assert.match(await page.locator("body").innerText(),/Browser navigation passed/);assert.deepEqual(errors,[]);}finally{if(browser)await browser.close();if(server)await new Promise(r=>server.close(r));await fs.rm(root,{recursive:true,force:true});}});

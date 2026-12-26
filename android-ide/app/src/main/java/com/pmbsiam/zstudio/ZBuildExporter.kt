package com.pmbsiam.zstudio

import java.nio.charset.StandardCharsets

object ZBuildExporter {
    private fun quote(s:String)= "\"" + s.replace("\\","\\\\").replace("\"","\\\"").replace("$","\\$").replace("\r","\\r").replace("\n","\\n") + "\""
    private fun js(s:String)= "\"" + s.replace("\\","\\\\").replace("\"","\\\"").replace("<","\\u003c").replace(">","\\u003e").replace("&","\\u0026").replace("\r","\\r").replace("\n","\\n") + "\""
    private fun esc(s:String)=s.replace("&","&amp;").replace("<","&lt;").replace(">","&gt;").replace("\"","&quot;").replace("'","&#39;")
    private fun color(s:String?):String? {
        if(s==null)return null
        val v=cleanValue(s)
        return if(v.matches(Regex("^#[0-9A-Fa-f]{3,8}$"))||v.lowercase() in setOf("black","white","red","green","blue","yellow","purple","gray","grey","orange","navy","teal","transparent"))v else null
    }
    private fun dimension(s:String?):String? {
        if(s==null)return null
        val v=cleanValue(s)
        return if(v.matches(Regex("^\\d+(?:\\.\\d+)?(?:px|cm|in|%)?$")))v else null
    }
    private fun elementHtml(e:ZMobileElement):String {
        val tag=e.name.lowercase()
        val out=if(tag in setOf("button","text","input","image","video","audio","container","div","h1","h2","h3","p","label","span"))tag else "div"
        val attrs=StringBuilder()
        e.property("id")?.let { attrs.append(" id=\"").append(esc(it)).append("\" data-z-id=\"").append(esc(it)).append("\"") }
        val style=mutableListOf<String>()
        color(e.property("background"))?.let { style.add("background-color:"+it) }
        color(e.property("color"))?.let { style.add("color:"+it) }
        dimension(e.property("width"))?.let { style.add("width:"+it) }
        dimension(e.property("height"))?.let { style.add("height:"+it) }
        dimension(e.property("padding"))?.let { style.add("padding:"+it) }
        dimension(e.property("border radius"))?.let { style.add("border-radius:"+it) }
        dimension(e.property("font size"))?.let { style.add("font-size:"+it) }
        if(style.isNotEmpty())attrs.append(" style=\"").append(esc(style.joinToString(";"))).append("\"")
        val text=e.property("text")?:e.property("value")?:""
        val children=e.children.joinToString(""){elementHtml(it)}
        return when(tag){
            "input"->"<input type=\"text\" placeholder=\""+esc(e.property("placeholder")?:text)+"\""+attrs.toString()+"/>"
            "image","video","audio"->"<div class=\"z-media\""+attrs.toString()+">"+tag.uppercase()+" RESOURCE REQUIRED</div>"
            "button"->"<button type=\"button\""+attrs.toString()+">"+esc(text.ifBlank{"Button"})+children+"</button>"
            "text","h1","h2","h3","p","label","span"->"<"+out+attrs.toString()+">"+esc(text)+children+"</"+out+">"
            else->"<"+out+attrs.toString()+">"+esc(text)+children+"</"+out+">"
        }
    }
    private fun jsonScalar(raw:String):String {
        val value=raw.trim()
        return if(value=="true"||value=="false"||value=="null"||Regex("""-?(?:0|[1-9]\d*)(?:\.\d+)?""").matches(value)) value
        else js(cleanValue(value))
    }
    private fun behaviorJson(p:ZMobileBehaviorProgram):String {
        val activities=p.activities.joinToString(","){ "{\"elementId\":"+js(it.elementId)+",\"trigger\":"+js(it.trigger)+",\"task\":"+js(it.task)+"}" }
        val tasks=p.tasks.joinToString(","){ "{\"name\":"+js(it.name)+",\"action\":"+js(it.action)+"}" }
        val actions=p.actions.entries.joinToString(","){(name,steps)->
            js(name)+":["+steps.joinToString(","){s->
                when(s.kind){
                    "set state"->"{\"kind\":\"set state\",\"key\":"+js(s.key)+",\"value\":" +jsonScalar(s.value)+"}"
                    "navigate"->"{\"kind\":\"navigate\",\"page\":"+js(s.page)+"}"
                    "wait"->"{\"kind\":\"wait\",\"milliseconds\":"+s.milliseconds+"}"
                    else->"{\"kind\":\"capability\",\"capability\":"+js(s.capability)+"}"
                }
            }+"]"
        }
        val transitions=p.transitions.joinToString(","){ "{\"afterTask\":"+js(it.afterTask)+",\"page\":"+js(it.page)+"}" }
        return "{\"activities\":[$activities],\"tasks\":[$tasks],\"actions\":{$actions},\"transitions\":[$transitions]}"
    }
    private fun script(p:ZMobileBehaviorProgram):String {
        return "const zProgram =\n" + behaviorJson(p) + ";\n" + """
const zState = {};
async function zRun(id, trigger) {
 const activity=zProgram.activities.find(x=>x.elementId===id&&x.trigger===trigger);
 if(!activity)return;
 const task=zProgram.tasks.find(x=>x.name===activity.task); if(!task)throw new Error("Unknown task");
 for(const step of (zProgram.actions[task.action]||[])) {
  if(step.kind==="set state")zState[step.key]=step.value;
  else if(step.kind==="wait")await new Promise(resolve=>setTimeout(resolve,Math.min(step.milliseconds,30000)));
  else if(step.kind==="navigate"){location.href=step.page+".html";return;}
  else if(step.kind==="capability")throw new Error("No trusted capability provider registered");
 }
 const transition=zProgram.transitions.find(x=>x.afterTask===task.name);
 if(transition)location.href=transition.page+".html";
}
document.addEventListener("click",event=>{const el=event.target.closest("[data-z-id]");if(el)zRun(el.dataset.zId,"click").catch(error=>console.error("Z runtime",error.message));});
document.addEventListener("pointerup",event=>{const el=event.target.closest("[data-z-id]");if(el)zRun(el.dataset.zId,"pointer touch").catch(error=>console.error("Z runtime",error.message));});
""".trimIndent()
    }
    private fun pageHtml(page:ZMobilePageResult):String {
        val title=esc(page.name); val body=page.elements.joinToString(""){elementHtml(it)}; val runtime=script(page.behavior)
        return """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>$title — Z App</title>
<style>*{box-sizing:border-box}body{margin:0;padding:16px;font-family:system-ui,sans-serif;background:#0d111b;color:#f2f4fa}button,input{font:inherit;padding:10px 14px;border-radius:9px;border:1px solid #46506a;margin:5px}.z-media{padding:18px;background:#222b3c;color:#aab5ca;border-radius:12px;margin:6px}</style>
</head><body><main>$body</main><script>$runtime</script></body></html>"""
    }
    fun export(project:ZMobileProjectResult,target:String):Map<String,ByteArray> {
        require(project.ok){"Build blocked: fix compiler errors first."}
        fun mediaElements(elements:List<ZMobileElement>):List<Pair<String,ZMobileElement>> =
            elements.flatMap { element ->
                listOf(element).filter { it.name.lowercase() in setOf("image","video","audio") }
                    .map { element.property("id")?.let { id -> id to element } ?: (element.name to element) } +
                    mediaElements(element.children)
            }
        val unsupportedMedia=project.pages.values.flatMap { page ->
            mediaElements(page.elements).map { (id,element) -> page.name+":"+id+" ("+element.name+")" }
        }
        require(unsupportedMedia.isEmpty()) {
            "Build blocked: media resources have no verified asset binding/native adapter yet: " +
                unsupportedMedia.joinToString(", ") + ". No placeholder output is generated."
        }
        require(target in setOf("web","android","windows","linux","macos")){"Unknown target."}
        val out=linkedMapOf<String,ByteArray>()
        fun put(path:String,content:String){out[path]=content.toByteArray(StandardCharsets.UTF_8)}
        when(target){
            "web"->{
                project.pages.values.forEach{put(it.name+".html",pageHtml(it))}
                put("BUILD.txt","Z Studio Web bundle. Open "+project.entry+".html in a modern browser. Media without explicit resource bindings are placeholders.\n")
            }
            "windows","linux","macos"->{
                project.pages.values.forEach{put("web/"+it.name+".html",pageHtml(it))}
                put("package.json","""{"name":"z-exported-app","version":"1.0.0","private":true,"main":"main.cjs","scripts":{"start":"electron .","package:windows":"electron-builder --win nsis portable --publish never","package:linux":"electron-builder --linux AppImage deb --publish never","package:macos":"electron-builder --mac dmg zip --publish never"},"devDependencies":{"electron":"^42.11.16","electron-builder":"^26.18.0"},"build":{"appId":"com.pmbsiam.zgenerated","productName":"Z App","directories":{"output":"release"},"files":["main.cjs","web/**/*","package.json"],"win":{"target":["nsis","portable"]},"linux":{"target":["AppImage","deb"]},"mac":{"target":["dmg","zip"]}}}""")
                put("main.cjs","const {app,BrowserWindow,session}=require('electron');const path=require('node:path');let win;function create(){win=new BrowserWindow({width:1200,height:800,webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true}});win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.loadFile(path.join(__dirname,'web',"+js(project.entry+".html")+"));}app.whenReady().then(()=>{session.defaultSession.setPermissionRequestHandler((_c,_p,cb)=>cb(false));create();});app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit();});")
                val help=when(target){
                    "windows"->"On Windows: npm install && npm run package:windows. Produces NSIS installer and portable EXE."
                    "linux"->"On Linux: npm install && npm run package:linux. Produces AppImage and DEB."
                    else->"On macOS: npm install && npm run package:macos. Produces DMG and ZIP. Configure signing/notarization separately."
                }
                put("BUILD.txt","Z Studio desktop source bundle\n"+help+"\nThis ZIP is source, not a prebuilt binary. Build on the matching host OS.\n")
            }
            "android"->{
                put("settings.gradle.kts","pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }\ndependencyResolutionManagement { repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS); repositories { google(); mavenCentral() } }\nrootProject.name = \"ZGeneratedApp\"\ninclude(\":app\")\n")
                put("build.gradle.kts","plugins { id(\"com.android.application\") version \"8.7.3\" apply false; id(\"org.jetbrains.kotlin.android\") version \"2.0.21\" apply false }\n")
                put("gradle.properties","android.useAndroidX=true\norg.gradle.jvmargs=-Xmx2g -Dfile.encoding=UTF-8\n")
                put("app/build.gradle.kts","plugins { id(\"com.android.application\"); id(\"org.jetbrains.kotlin.android\") }\nandroid { namespace=\"com.pmbsiam.zgenerated\"; compileSdk=35; defaultConfig { applicationId=\"com.pmbsiam.zgenerated\"; minSdk=24; targetSdk=35; versionCode=1; versionName=\"1.0.0\" }; compileOptions { sourceCompatibility=JavaVersion.VERSION_17; targetCompatibility=JavaVersion.VERSION_17 }; kotlinOptions { jvmTarget=\"17\" } }\n")
                put("app/src/main/AndroidManifest.xml","<manifest xmlns:android=\"http://schemas.android.com/apk/res/android\"><application android:label=\"Z App\" android:theme=\"@android:style/Theme.Material.Light.NoActionBar\"><activity android:name=\".MainActivity\" android:exported=\"true\"><intent-filter><action android:name=\"android.intent.action.MAIN\"/><category android:name=\"android.intent.category.LAUNCHER\"/></intent-filter></activity></application></manifest>\n")
                put("app/src/main/java/com/pmbsiam/zgenerated/MainActivity.kt",androidActivity(project))
                project.pages.values.forEach{put("app/src/main/assets/"+it.file,pageSource(it))}
                put("build-local.sh","#!/usr/bin/env bash\\nset -euo pipefail\\nROOT=\"\$(cd \"\$(dirname \"\$0\")\" && pwd)\"\\ncd \"\$ROOT\"\\ncommand -v java >/dev/null 2>&1 || { echo \"JDK 17 is required.\" >&2; exit 2; }\\ncommand -v gradle >/dev/null 2>&1 || { echo \"Gradle 8.9+ is required.\" >&2; exit 2; }\\nSDK=\"\${ANDROID_SDK_ROOT:-\${ANDROID_HOME:-}}\"\\n[ -n \"\$SDK\" ] && [ -d \"\$SDK/platforms/android-35\" ] || { echo \"Android SDK platform 35 is missing; set ANDROID_SDK_ROOT.\" >&2; exit 2; }\\njava -version 2>&1 | grep -Eq \"\\b17\\.\" || { echo \"JDK 17 is required.\" >&2; exit 2; }\\ngradle --version | grep -Eq \"Gradle (8\\.(9|[1-9][0-9])|9\\.)\" || { echo \"Gradle 8.9 or newer is required.\" >&2; exit 2; }\\ngradle --no-daemon --stacktrace :app:assembleDebug\\nAPK=app/build/outputs/apk/debug/app-debug.apk\\ntest -s \"\$APK\" || { echo \"Gradle finished without a non-empty APK.\" >&2; exit 3; }\\nmkdir -p release\\ncp \"\$APK\" release/Z-App-debug.apk\\nprintf \"APK ready: %s\\n\" \"\$ROOT/release/Z-App-debug.apk\"\\n")
                put("BUILD.txt","Native Kotlin/Android source project.\n\nLocal build (Linux/Termux): install JDK 17, Gradle 8.9+, Android SDK platform 35 and matching build-tools; set ANDROID_SDK_ROOT (or ANDROID_HOME), then run: bash build-local.sh\n\nOutput: release/Z-App-debug.apk. This script fails closed when a required toolchain component is missing; it does not claim that source ZIP export is an APK. A signed release APK/AAB needs a separately configured signing key.\n")
            }
        }
        return out
    }
    private fun pageSource(page:ZMobilePageResult):String {
        val out=StringBuilder()
        val nl='\n'
        page.properties.forEach { out.append(it.name).append(": ").append(it.value).append('.').append(nl) }
        fun render(element:ZMobileElement) {
            val dots=".".repeat(element.dotDepth)
            out.append(element.name).append(dots).append(nl)
            element.properties.forEach { out.append("  ").append(it.name).append(": ").append(it.value).append('.').append(nl) }
            element.children.forEach { render(it) }
            out.append(element.name).append(dots).append(nl)
        }
        page.elements.forEach { render(it) }
        return out.toString()
    }
    private fun androidActivity(project:ZMobileProjectResult):String {
        val out=StringBuilder()
        out.append("package com.pmbsiam.zgenerated\nimport android.app.Activity\nimport android.os.Bundle\nimport android.os.Handler\nimport android.os.Looper\nimport android.graphics.Color\nimport android.view.View\nimport android.widget.*\nclass MainActivity:Activity(){\n private lateinit var pageRoot:LinearLayout\n private val zState=mutableMapOf<String,String>()\n override fun onCreate(savedInstanceState:Bundle?){super.onCreate(savedInstanceState);openPage("+quote(project.entry)+")}\n private fun openPage(name:String){pageRoot=LinearLayout(this).apply{orientation=LinearLayout.VERTICAL;setPadding(16,16,16,16)};when(name){\n")
        project.pages.values.forEach{out.append(quote(it.name)).append("->{render").append(it.name).append("(pageRoot)}\n")}
        out.append("else->{pageRoot.addView(TextView(this).apply{text=\"Page not found\"})}};setContentView(ScrollView(this).apply{addView(pageRoot)})}\n")
        var counter=0
        fun render(e:ZMobileElement,parent:String,page:ZMobilePageResult){
            val variable="zView"+(++counter); val tag=e.name.lowercase(); val text=e.property("text")?:e.property("value")?:""
            val type=when(tag){"button"->"Button";"input"->"EditText";"text","h1","h2","h3","p","label","span"->"TextView";"image","video","audio"->"TextView";else->"LinearLayout"}
            out.append("val ").append(variable).append("=").append(type).append("(this).apply{")
            when(type){"LinearLayout"->out.append("orientation=LinearLayout.VERTICAL;");"Button","TextView"->out.append("text=").append(quote(text.ifBlank{if(tag=="button")"Button" else tag})).append(";");"EditText"->out.append("hint=").append(quote(e.property("placeholder")?:text)).append(";")}
            color(e.property("color"))?.let{out.append("setTextColor(Color.parseColor(").append(quote(it)).append("));")}
            color(e.property("background"))?.let{out.append("setBackgroundColor(Color.parseColor(").append(quote(it)).append("));")}
            out.append("}\n")
            out.append(parent).append(".addView(").append(variable).append(",LinearLayout.LayoutParams(").append(layout(e.property("width"),true)).append(",").append(layout(e.property("height"),false)).append("))\n")
            if(type=="Button"){
                val activity=page.behavior.activities.firstOrNull{it.elementId==e.property("id")&&it.trigger=="click"}
                if(activity!=null)out.append(variable).append(".setOnClickListener{runTask").append(page.name).append("(").append(quote(activity.task)).append(")}\n")
            }
            if(type=="LinearLayout")e.children.forEach{render(it,variable,page)}
        }
        project.pages.values.forEach{page->
            counter=0;out.append("private fun render").append(page.name).append("(parent:LinearLayout){\n")
            page.elements.forEach{render(it,"parent",page)}
            out.append("}\n")
        }
        project.pages.values.forEach { page ->
            val suffix=page.name
            out.append("private fun runTask").append(suffix).append("(task:String){val action=when(task){\n")
            page.behavior.tasks.forEach { task -> out.append(quote(task.name)).append("->").append(quote(task.action)).append("\n") }
            out.append("else->return};runAction").append(suffix).append("(task,action,0)}\n")
            out.append("private fun runAction").append(suffix).append("(task:String,action:String,index:Int){when(action){\n")
            page.behavior.actions.forEach { (action,steps) ->
                out.append(quote(action)).append("->when(index){\n")
                steps.forEachIndexed { stepIndex,step ->
                    out.append(stepIndex).append("->{")
                    when(step.kind) {
                        "set state" -> out.append("zState[").append(quote(step.key)).append("]=").append(quote(cleanValue(step.value))).append(";runAction").append(suffix).append("(task,action,index+1)")
                        "wait" -> out.append("Handler(Looper.getMainLooper()).postDelayed({runAction").append(suffix).append("(task,action,index+1)},").append(step.milliseconds).append("L)")
                        "navigate" -> out.append("openPage(").append(quote(step.page)).append(")")
                        else -> out.append("return")
                    }
                    out.append("}\n")
                }
                out.append("else->finishTask").append(suffix).append("(task)}\n")
            }
            out.append("else->Unit}}\n")
            out.append("private fun finishTask").append(suffix).append("(task:String){when(task){\n")
            page.behavior.transitions.forEach { tr -> out.append(quote(tr.afterTask)).append("->openPage(").append(quote(tr.page)).append(")\n") }
            out.append("else->Unit}}\n")
        }
        out.append("}\n")
        return out.toString()
    }
    private fun layout(raw:String?,width:Boolean):String {
        val v=dimension(raw)?:return if(width)"-1" else "-2"
        if(v.endsWith("%"))return if(width)"-1" else "-2"
        val n=v.removeSuffix("px").removeSuffix("cm").removeSuffix("in").toDoubleOrNull()?:0.0
        return "("+n.toInt()+"*resources.displayMetrics.density).toInt()"
    }
}

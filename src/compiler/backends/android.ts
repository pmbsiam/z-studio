import type {ZProjectResult,ZResolvedFile} from "../project-resolver";
import type {ZElement,ZProperty} from "../types";
import {linkZProject} from "../project-linker";
import {lowerZBehavior} from "../behavior-lowering";
export type ZAndroidProject={files:Map<string,string|Uint8Array>;diagnostics:string[]};
export type ZAndroidAssetBinding={page:string;elementId:string;resourceName:string;bytes:Uint8Array};
type AndroidMedia={resourceName:string;extension:string};
const MEDIA_EXT=/\.(png|jpe?g|webp|mp4|mov|m4v|mp3|m4a|wav|aac)$/i;
const MAX_MEDIA_FILE=32*1024*1024,MAX_MEDIA_TOTAL=128*1024*1024;
function validMedia(ext:string,bytes:Uint8Array):boolean{const a=(s:number,n:number)=>String.fromCharCode(...bytes.slice(s,s+n));switch(ext){case "png":return bytes.length>=8&&bytes[0]===137&&a(1,3)==="PNG"&&bytes[4]===13&&bytes[5]===10&&bytes[6]===26&&bytes[7]===10;case "jpg":case "jpeg":return bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255;case "webp":return bytes.length>=12&&a(0,4)==="RIFF"&&a(8,4)==="WEBP";case "mp4":case "mov":case "m4v":case "m4a":return bytes.length>=12&&a(4,4)==="ftyp";case "mp3":return bytes.length>=3&&(a(0,3)==="ID3"||(bytes[0]===255&&(bytes[1]&224)===224));case "wav":return bytes.length>=12&&a(0,4)==="RIFF"&&a(8,4)==="WAVE";case "aac":return bytes.length>=2&&bytes[0]===255&&(bytes[1]&246)===240;default:return false;}}
const q=(s:string)=>'"'+s.replace(/\\/g,"\\\\").replace(/"/g,'\\"').replace(/\$/g,"\\$").replace(/\r/g,"\\r").replace(/\n/g,"\\n")+'"';
const value=(p?:ZProperty)=>{const s=p?.value.trim()??"";return s.length>1&&((s[0]==='"'&&s.at(-1)==='"')||(s[0]==="'"&&s.at(-1)==="'"))?s.slice(1,-1):s;};
const dim=(s:string|undefined,fallback:string)=>{if(!s)return fallback;const m=/^(\d+(?:\.\d+)?)(?:px|dp|sp)?$/.exec(s.trim());return m?"dp("+Number(m[1])+"f)":s.trim()==="100%"?"ViewGroup.LayoutParams.MATCH_PARENT":fallback;};
const validColor=(s:string)=>/^#[0-9A-Fa-f]{3,8}$/.test(s)||new Set(["black","darkgray","gray","lightgray","white","red","green","blue","yellow","cyan","magenta","aqua","fuchsia","darkgrey","grey","lightgrey","maroon","navy","olive","purple","silver","teal"]).has(s.toLowerCase());
function props(element:ZElement){return new Map(element.properties.map(p=>[p.name,p]));}
type Builder={lines:string[];next:number;diagnostics:string[]};
function renderElement(element:ZElement,page:string,parent:string,b:Builder,depth:number,media:Map<string,AndroidMedia>):void{
 const p=props(element),id=value(p.get("id")),name=element.name.toLowerCase(),label=value(p.get("text"))||value(p.get("value"));
 const n="view"+(b.next++),pad=" ".repeat(depth*2);
 let type="LinearLayout";
 if(name==="button")type="Button";
 else if(name==="input")type="EditText";
 else if(["text","h1","h2","h3","p","label","span"].includes(name))type="TextView";
 else if(name==="image")type="ImageView";
 else if(name==="video")type="VideoView";
 else if(name==="audio")type="Button";
 b.lines.push(pad+"val "+n+" = "+type+"(this).apply {");
 if(type==="LinearLayout"){
  const orientation=(value(p.get("arrangement"))||value(p.get("orientation"))).toLowerCase();
  b.lines.push(pad+'  orientation = if ('+q(orientation)+' == "horizontal") LinearLayout.HORIZONTAL else LinearLayout.VERTICAL');
 }
 if(type==="Button"||type==="TextView")b.lines.push(pad+"  text = "+q(label||(name==="audio"?"Play audio":"")));
 if(type==="VideoView"||name==="image"||name==="audio"){const asset=media.get(page+"#"+id);if(!asset)b.diagnostics.push("Native Android build blocked: "+name+" asset binding missing for "+page+"#"+(id||element.name)+".");else if(name==="image")b.lines.push(pad+"  setImageBitmap(assets.open("+q("zmedia/"+asset.resourceName)+").use { android.graphics.BitmapFactory.decodeStream(it) })",pad+"  scaleType = ImageView.ScaleType.FIT_CENTER");else if(name==="video")b.lines.push(pad+"  setVideoPath(mediaFile("+q("zmedia/"+asset.resourceName)+").absolutePath)",pad+"  setMediaController(android.widget.MediaController(this@MainActivity))");else b.lines.push(pad+"  setOnClickListener { android.media.MediaPlayer.create(this@MainActivity, android.net.Uri.fromFile(mediaFile("+q("zmedia/"+asset.resourceName)+")))?.also { player -> zPlayers.add(player); player.setOnCompletionListener { done -> done.release(); zPlayers.remove(done) }; player.start() } }");}
 if(type==="EditText"){b.lines.push(pad+"  hint = "+q(value(p.get("placeholder"))||label));b.lines.push(pad+"  inputType = android.text.InputType.TYPE_CLASS_TEXT");}
 if(type==="ImageView")b.lines.push(pad+"  contentDescription = "+q(label));
 const color=value(p.get("color"));if(color&&validColor(color))b.lines.push(pad+"  if (this is TextView) setTextColor(Color.parseColor("+q(color)+"))");else if(color)b.diagnostics.push("Unsupported Android text color: "+color);
 const bg=value(p.get("background"));if(bg&&validColor(bg))b.lines.push(pad+"  setBackgroundColor(Color.parseColor("+q(bg)+"))");else if(bg)b.diagnostics.push("Unsupported Android background: "+bg);
 const font=value(p.get("font size"));if(font&&/^\d+(?:\.\d+)?(?:px|sp)?$/.test(font))b.lines.push(pad+"  if (this is TextView) textSize = "+Number.parseFloat(font)+"f");
 const padding=value(p.get("padding"));if(padding){const d=dim(padding,"0"),inset=d.startsWith("dp(")?d:"0";b.lines.push(pad+"  val inset = "+inset);b.lines.push(pad+"  setPadding(inset,inset,inset,inset)");}
 if(id)b.lines.push(pad+"  tag = "+q(id));
 b.lines.push(pad+"}");
 const width=dim(value(p.get("width")),"ViewGroup.LayoutParams.MATCH_PARENT"),height=dim(value(p.get("height")),"ViewGroup.LayoutParams.WRAP_CONTENT");
 const marginTop=dim(value(p.get("margin top")),"0"),marginBottom=dim(value(p.get("margin bottom")),"0");
 b.lines.push(pad+parent+".addView("+n+", LinearLayout.LayoutParams("+width+", "+height+").apply { topMargin = "+marginTop+"; bottomMargin = "+marginBottom+" })");
 if(type==="LinearLayout")for(const child of element.children)renderElement(child,page,n,b,depth+1,media);
}
function behaviorCode(file:ZResolvedFile,pages:string[],diagnostics:string[],scope:string):{declarations:string;bindings:string[]}{
 const lowered=lowerZBehavior(file.compilation.ast,file.semantic,pages);
 diagnostics.push(...lowered.diagnostics.map(x=>x.code+": "+x.message));
 if(!lowered.ok)return{declarations:"",bindings:[]};
 const program=lowered.program,taskLines:string[]=[];
 for(const task of program.tasks){
  const action=program.actions.find(x=>x.name===task.action);if(!action)continue;
  const transition=program.transitions?.find(x=>x.afterTask===task.name);
  taskLines.push("      "+q(task.name)+" -> when(index) {");
  action.steps.forEach((step,index)=>{
   if(step.kind==="set state"){
    const v=typeof step.value==="string"?q(step.value):step.value===null?"null":String(step.value);
    taskLines.push("        "+index+" -> { zState["+q(step.key)+"] = "+v+"; runZStep(task, "+(index+1)+") }");
   }else if(step.kind==="navigate")taskLines.push("        "+index+" -> { showPage("+q(step.page)+"); return }");
   else if(step.kind==="wait")taskLines.push("        "+index+" -> { Handler(Looper.getMainLooper()).postDelayed({ runZStep(task, "+(index+1)+") }, "+step.milliseconds+"L); return }");
   else if(step.kind==="call capability"&&step.capability==="apiRequest"){
    if(!step.input||typeof step.input!=="object"||Array.isArray(step.input)){diagnostics.push("Native Android build blocked: apiRequest requires a JSON object input.");return@forEach;}
    const input=step.input as Record<string,unknown>;
    const resultKey=typeof input.resultKey==="string"&&/^[A-Za-z][A-Za-z0-9]{0,63}$/.test(input.resultKey)?input.resultKey:"apiResponse";
    taskLines.push("        "+index+" -> { runZApiRequest("+q(JSON.stringify(step.input)??"{}")+") { response -> zState_"+scope+"["+q(resultKey)+"] = response; runZStep_"+scope+"(task, "+(index+1)+") }; return }");
   }else diagnostics.push("Native Android build blocked: capability '"+step.capability+"' has no native Android adapter yet.");
  });
  taskLines.push("        else -> { "+(transition?"showPage("+q(transition.page)+")":"Unit")+" }","      }");
 }
 const declarations=[
  "private val zState_"+scope+" = mutableMapOf<String, Any?>()",
  "private fun runZTask_"+scope+"(task: String) { runZStep_"+scope+"(task, 0) }",
  "private fun runZStep_"+scope+"(task: String, index: Int) {","  when (task) {",
  taskLines.join("\n").replaceAll("zState[","zState_"+scope+"[").replaceAll("runZStep(task,","runZStep_"+scope+"(task,"),
  "  }","}"
 ].join("\n");
 const bindings=program.activities.map(a=>a.trigger==="click"
  ?"root.findViewWithTag<View>("+q(a.elementId)+")?.setOnClickListener { runZTask_"+scope+"("+q(a.task)+") }"
  :"root.findViewWithTag<View>("+q(a.elementId)+")?.setOnTouchListener { _, event -> if (event.action == MotionEvent.ACTION_UP) runZTask_"+scope+"("+q(a.task)+"); true }");
 return{declarations,bindings};
}
/** Generates a native Kotlin/Android Views project. It does not use WebView. */
export function generateZAndroidProject(project:ZProjectResult,applicationId="com.pmbsiam.zapp",bindings:readonly ZAndroidAssetBinding[]=[]):ZAndroidProject{
 const linked=linkZProject(project),diagnostics=linked.diagnostics.map(x=>x.message);
 if(!project.ok||!linked.ok)return{files:new Map(),diagnostics:diagnostics.concat("Generation refused: project has blocking diagnostics.")};
 if(!/^[A-Za-z][A-Za-z0-9_.]{2,180}$/.test(applicationId)||applicationId.split(".").some(x=>!/^[A-Za-z][A-Za-z0-9]*$/.test(x)))return{files:new Map(),diagnostics:["Invalid Android applicationId."]};
 const pkg=applicationId.toLowerCase(),pages=[...project.files.keys()],methods:string[]=[],behavior:string[]=[];
 const media=new Map<string,AndroidMedia>(),outputs=new Set<string>();let totalMedia=0;
 if(!Array.isArray(bindings))return{files:new Map(),diagnostics:["ZAND1000: Android media bindings must be an array."]};
 for(const candidate of bindings as readonly unknown[]){if(!candidate||typeof candidate!=="object"){diagnostics.push("ZAND1000: Invalid Android media binding record.");continue;}const binding=candidate as ZAndroidAssetBinding;if(typeof binding.page!=="string"||typeof binding.elementId!=="string"||typeof binding.resourceName!=="string"||!(binding.bytes instanceof Uint8Array)){diagnostics.push("ZAND1000: Android media binding requires string page/element/resource names and Uint8Array bytes.");continue;}const file=project.files.get(binding.page),element=file?.semantic.symbols.get(binding.elementId);if(!file||!element){diagnostics.push("ZAND1001: Asset binding references an unknown page or element.");continue;}const tag=element.name.toLowerCase();if(!["image","video","audio"].includes(tag)){diagnostics.push("ZAND1002: Asset binding target must be image, video or audio.");continue;}const match=MEDIA_EXT.exec(binding.resourceName),extension=match?.[1]?.toLowerCase(),stem=binding.resourceName.replace(/\.[^.]+$/,"");if(!extension||binding.resourceName.length>128||!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(stem)){diagnostics.push("ZAND1003: Unsafe or unsupported media resource name.");continue;}if(media.has(binding.page+"#"+binding.elementId)||outputs.has(binding.resourceName)){diagnostics.push("ZAND1004: Duplicate Android media binding or resource path.");continue;}if(binding.bytes.length===0||binding.bytes.length>MAX_MEDIA_FILE||totalMedia+binding.bytes.length>MAX_MEDIA_TOTAL){diagnostics.push("ZAND1005: Media asset exceeds 32 MiB per-file / 128 MiB total limit.");continue;}if(!validMedia(extension,binding.bytes)){diagnostics.push("ZAND1006: Media bytes do not match declared extension: "+binding.resourceName);continue;}totalMedia+=binding.bytes.length;media.set(binding.page+"#"+binding.elementId,{resourceName:binding.resourceName,extension});outputs.add(binding.resourceName);}
 for(const [page,file] of project.files){const visit=(element:ZElement)=>{const tag=element.name.toLowerCase();if(["image","video","audio"].includes(tag)){const id=value(props(element).get("id"));if(!media.has(page+"#"+id))diagnostics.push("Native Android build blocked: "+tag+" asset binding missing for "+page+"#"+(id||element.name)+".");}element.children.forEach(visit);};file.compilation.ast.body.filter((node):node is ZElement=>node.kind==="element").forEach(visit);}
 if(diagnostics.some(x=>x.startsWith("ZAND")))return{files:new Map(),diagnostics};
 for(const [page,file] of project.files){
  const builder:Builder={lines:[],next:0,diagnostics},code=behaviorCode(file,pages,diagnostics,page);
  builder.lines.push("  val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(20f),dp(20f),dp(20f),dp(20f)); layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT) }");
  for(const node of file.compilation.ast.body)if(node.kind==="element")renderElement(node,page,"root",builder,1,media);
  if(code.bindings.length)builder.lines.push(...code.bindings.map(x=>"  "+x));
  methods.push(" private fun buildPage_"+page+"(): View {\n"+builder.lines.join("\n")+"\n  return root\n }");
  if(code.declarations)behavior.push(code.declarations);
 }
 const functions=pages.map(p=>"   "+q(p)+" -> buildPage_"+p+"()").join("\n");
 const kotlin=[
  "package "+pkg,"import android.app.Activity","import android.os.Bundle","import android.graphics.Color",
  "import android.os.Handler","import android.os.Looper","import android.view.View","import android.view.ViewGroup","import android.view.MotionEvent",
  "import android.widget.Button","import android.widget.EditText","import android.widget.ImageView","import android.widget.LinearLayout","import android.widget.TextView","import android.widget.VideoView","import java.io.File","import java.io.FileOutputStream","import java.io.ByteArrayOutputStream","import java.net.URL","import java.net.InetAddress","import javax.net.ssl.HttpsURLConnection","import android.util.Base64","import org.json.JSONObject","import org.json.JSONTokener","import android.media.MediaPlayer","import android.net.Uri",
  "","class MainActivity : Activity() {",
  " override fun onCreate(savedInstanceState: Bundle?) { super.onCreate(savedInstanceState); showPage("+q(project.entry)+") }",
  " private val zPlayers = mutableListOf<MediaPlayer>()",
  " private fun mediaFile(name:String): File { val target=File(cacheDir,name); target.parentFile?.mkdirs(); if(!target.exists()) assets.open(name).use { input -> FileOutputStream(target).use { output -> input.copyTo(output) } }; return target }",
  " override fun onDestroy(){ zPlayers.toList().forEach { try { it.release() } catch (_:Exception) {} }; zPlayers.clear(); super.onDestroy() }",
  " private fun dp(value: Float): Int = (value * resources.displayMetrics.density).toInt()",
  " private fun runZApiRequest(config:String, done:(String)->Unit) {",
  "  Thread {",
  "   val result = try {",
  "    val request = JSONObject(config)",
  "    if (request.has(\"secretName\")) throw IllegalArgumentException(\"Project desktop secrets are not bundled into mobile apps; use a user token or trusted backend proxy.\")",
  "    val url = URL(request.getString(\"url\"))",
  "    if (url.protocol != \"https\") throw IllegalArgumentException(\"Z API requests require HTTPS.\")",
  "    if (InetAddress.getAllByName(url.host).any { it.isAnyLocalAddress || it.isLoopbackAddress || it.isLinkLocalAddress || it.isSiteLocalAddress || it.isMulticastAddress }) throw IllegalArgumentException(\"Private API destinations are blocked.\")",
  "    val method = request.optString(\"method\", \"GET\").uppercase()",
  "    if (method !in setOf(\"GET\",\"POST\",\"PUT\",\"PATCH\",\"DELETE\",\"HEAD\")) throw IllegalArgumentException(\"Unsupported API method.\")",
  "    val connection = url.openConnection() as HttpsURLConnection",
  "    connection.instanceFollowRedirects = false",
  "    val timeout = request.optInt(\"timeoutMs\", 20000).coerceIn(1000, 60000)",
  "    connection.connectTimeout = timeout; connection.readTimeout = timeout; connection.requestMethod = method",
  "    val headers = request.optJSONObject(\"headers\")",
  "    if (headers != null) { val keys = headers.keys(); while (keys.hasNext()) { val key = keys.next(); if (key.lowercase() in setOf(\"host\",\"content-length\",\"cookie\",\"authorization\",\"x-api-key\",\"api-key\")) throw IllegalArgumentException(\"Sensitive API headers must not be hardcoded into a mobile app.\"); connection.setRequestProperty(key, headers.getString(key)) } }",
  "    if (request.has(\"body\")) { if (method == \"GET\" || method == \"HEAD\") throw IllegalArgumentException(\"GET and HEAD requests cannot contain a body.\"); val body = if (request.optString(\"bodyFormat\") == \"text\") request.optString(\"body\") else request.get(\"body\").toString(); val bytes = body.toByteArray(Charsets.UTF_8); if (bytes.size > 1048576) throw IllegalArgumentException(\"API request body exceeds 1 MiB.\"); if (!connection.requestProperties.keys.any { it.equals(\"Content-Type\", true) }) connection.setRequestProperty(\"Content-Type\", if (request.optString(\"bodyFormat\") == \"text\") \"text/plain; charset=utf-8\" else \"application/json\"); connection.doOutput = true; connection.outputStream.use { it.write(bytes) } }",
  "    val status = connection.responseCode",
  "    if (status in 300..399) throw IllegalArgumentException(\"API redirects are blocked.\")",
  "    val stream = if (status >= 400) connection.errorStream else connection.inputStream",
  "    val output = ByteArrayOutputStream()",
  "    if (stream != null) stream.use { input -> val buffer = ByteArray(8192); while (true) { val count = input.read(buffer); if (count < 0) break; if (output.size() + count > 5242880) throw IllegalArgumentException(\"API response exceeds 5 MiB.\"); output.write(buffer, 0, count) } }",
  "    val bytes = output.toByteArray(); val text = String(bytes, Charsets.UTF_8); val contentType = (connection.contentType ?: \"\").lowercase()",
  "    val format = request.optString(\"responseFormat\", \"auto\").let { if (it != \"auto\") it else when { contentType.contains(\"json\") -> \"json\"; contentType.contains(\"xml\") -> \"xml\"; contentType.startsWith(\"text/\") -> \"text\"; else -> \"binary\" } }",
  "    val data: Any = when (format) { \"json\" -> JSONTokener(text).nextValue(); \"xml\", \"text\" -> text; \"binary\" -> Base64.encodeToString(bytes, Base64.NO_WRAP); else -> throw IllegalArgumentException(\"Unknown API response format.\") }",
  "    JSONObject().put(\"ok\", status in 200..299).put(\"status\", status).put(\"format\", format).put(\"data\", data).toString()",
  "   } catch (error: Exception) { JSONObject().put(\"error\", error.message ?: \"API request failed\").toString() }",
  "   runOnUiThread { done(result) }",
  "  }.start()",
  " }",
  " private fun showPage(page: String) {","  val view: View = when (page) {",functions,
  "   else -> buildPage_"+project.entry+"()","  }","  setContentView(view)"," }",
  methods.join("\n"),behavior.join("\n"),"}"
 ].join("\n");
 const files=new Map<string,string|Uint8Array>();
 files.set("settings.gradle.kts",'pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }\ndependencyResolutionManagement { repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS); repositories { google(); mavenCentral() } }\nrootProject.name = "ZNativeApp"\ninclude(":app")\n');
 files.set("build.gradle.kts",'plugins { id("com.android.application") version "8.7.3" apply false; id("org.jetbrains.kotlin.android") version "2.0.21" apply false }\n');
 files.set("gradle.properties","org.gradle.jvmargs=-Xmx2g -Dfile.encoding=UTF-8\nandroid.useAndroidX=true\nkotlin.code.style=official\n");
 files.set("gradle/wrapper/gradle-wrapper.properties","distributionBase=GRADLE_USER_HOME\ndistributionPath=wrapper/dists\nzipStoreBase=GRADLE_USER_HOME\nzipStorePath=wrapper/dists\ndistributionUrl=https\\://services.gradle.org/distributions/gradle-8.9-bin.zip\n");
 files.set("gradlew",'#!/bin/sh\nAPP_HOME=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)\nexec java -classpath "$APP_HOME/gradle/wrapper/gradle-wrapper.jar" org.gradle.wrapper.GradleWrapperMain "$@"\n');
 files.set("gradlew.bat",'@echo off\r\nset APP_HOME=%~dp0\r\njava -classpath "%APP_HOME%gradle\\wrapper\\gradle-wrapper.jar" org.gradle.wrapper.GradleWrapperMain %*\r\n');
 files.set("app/build.gradle.kts",'plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }\nandroid { namespace = "'+pkg+'"; compileSdk = 35; defaultConfig { applicationId = "'+pkg+'"; minSdk = 23; targetSdk = 35; versionCode = 1; versionName = "1.0" }; compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 } }\nkotlin { jvmToolchain(17) }\n');
 files.set("app/src/main/AndroidManifest.xml",'<?xml version="1.0" encoding="utf-8"?>\n<manifest xmlns:android="http://schemas.android.com/apk/res/android"><uses-permission android:name="android.permission.INTERNET"/><application android:theme="@android:style/Theme.Material.Light.NoActionBar" android:label="Z App"><activity android:name=".MainActivity" android:exported="true"><intent-filter><action android:name="android.intent.action.MAIN"/><category android:name="android.intent.category.LAUNCHER"/></intent-filter></activity></application></manifest>\n');
 files.set("app/src/main/java/"+pkg.replace(/\./g,"/")+"/MainActivity.kt",kotlin);
 for(const binding of bindings)files.set("app/src/main/assets/zmedia/"+binding.resourceName,binding.bytes);
 files.set("README.md","# Z Native Android project\n\nNative Kotlin Android Views project. No WebView is used.\n\nRequires JDK 17 and Android SDK Platform 35 / Build Tools 35.0.0. The included Gradle 8.9 wrapper downloads its distribution on first build. Run gradlew.bat assembleDebug on Windows or ./gradlew assembleDebug on Linux/macOS for a debug APK at app/build/outputs/apk/debug/app-debug.apk. Run gradlew.bat bundleDebug or ./gradlew bundleDebug for a debug-signed Android App Bundle at app/build/outputs/bundle/debug/app-debug.aab.\n\nThe debug AAB is for testing; configure your own upload keystore and release signing before publishing to Google Play. Unsupported native media and capability behavior is reported rather than silently simulated.\n");
 if(diagnostics.some(x=>x.startsWith("Native Android build blocked:")||x.startsWith("ZAND")))return{files:new Map(),diagnostics};
 return{files,diagnostics};
}

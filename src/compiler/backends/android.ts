import type {ZProjectResult,ZResolvedFile} from "../project-resolver";
import type {ZElement,ZProperty} from "../types";
import {linkZProject} from "../project-linker";
import {lowerZBehavior} from "../behavior-lowering";
export type ZAndroidProject={files:Map<string,string>;diagnostics:string[]};
const q=(s:string)=>'"'+s.replace(/\\/g,"\\\\").replace(/"/g,'\\"').replace(/\$/g,"\\$").replace(/\r/g,"\\r").replace(/\n/g,"\\n")+'"';
const value=(p?:ZProperty)=>{const s=p?.value.trim()??"";return s.length>1&&((s[0]==='"'&&s.at(-1)==='"')||(s[0]==="'"&&s.at(-1)==="'"))?s.slice(1,-1):s;};
const dim=(s:string|undefined,fallback:string)=>{if(!s)return fallback;const m=/^(\d+(?:\.\d+)?)(?:px|dp|sp)?$/.exec(s.trim());return m?"dp("+Number(m[1])+"f)":s.trim()==="100%"?"ViewGroup.LayoutParams.MATCH_PARENT":fallback;};
const validColor=(s:string)=>/^#[0-9A-Fa-f]{3,8}$/.test(s)||new Set(["black","darkgray","gray","lightgray","white","red","green","blue","yellow","cyan","magenta","aqua","fuchsia","darkgrey","grey","lightgrey","maroon","navy","olive","purple","silver","teal"]).has(s.toLowerCase());
function props(element:ZElement){return new Map(element.properties.map(p=>[p.name,p]));}
type Builder={lines:string[];next:number;diagnostics:string[]};
function renderElement(element:ZElement,parent:string,b:Builder,depth:number):void{
 const p=props(element),id=value(p.get("id")),name=element.name.toLowerCase(),label=value(p.get("text"))||value(p.get("value"));
 const n="view"+(b.next++),pad=" ".repeat(depth*2);
 let type="LinearLayout";
 if(name==="button")type="Button";
 else if(name==="input")type="EditText";
 else if(["text","h1","h2","h3","p","label","span"].includes(name))type="TextView";
 else if(name==="image")type="ImageView";
 else if(name==="video"||name==="audio"){type="TextView";b.diagnostics.push("Native Android build blocked: "+name+" element requires a real native media adapter; placeholder output is forbidden.");}
 b.lines.push(pad+"val "+n+" = "+type+"(this).apply {");
 if(type==="LinearLayout"){
  const orientation=(value(p.get("arrangement"))||value(p.get("orientation"))).toLowerCase();
  b.lines.push(pad+'  orientation = if ('+q(orientation)+' == "horizontal") LinearLayout.HORIZONTAL else LinearLayout.VERTICAL');
 }
 if(type==="Button"||type==="TextView")b.lines.push(pad+"  text = "+q(label||(name==="video"?"Video unavailable":name==="audio"?"Audio unavailable":"")));
 if(type==="EditText"){b.lines.push(pad+"  hint = "+q(value(p.get("placeholder"))||label));b.lines.push(pad+"  inputType = android.text.InputType.TYPE_CLASS_TEXT");}
 if(type==="ImageView"){b.lines.push(pad+"  contentDescription = "+q(label));b.diagnostics.push("Native Android build blocked: image resource for "+(id||element.name)+" is not implemented; placeholder output is forbidden.");}
 const color=value(p.get("color"));if(color&&validColor(color))b.lines.push(pad+"  if (this is TextView) setTextColor(Color.parseColor("+q(color)+"))");else if(color)b.diagnostics.push("Unsupported Android text color: "+color);
 const bg=value(p.get("background"));if(bg&&validColor(bg))b.lines.push(pad+"  setBackgroundColor(Color.parseColor("+q(bg)+"))");else if(bg)b.diagnostics.push("Unsupported Android background: "+bg);
 const font=value(p.get("font size"));if(font&&/^\d+(?:\.\d+)?(?:px|sp)?$/.test(font))b.lines.push(pad+"  if (this is TextView) textSize = "+Number.parseFloat(font)+"f");
 const padding=value(p.get("padding"));if(padding){const d=dim(padding,"0"),inset=d.startsWith("dp(")?d:"0";b.lines.push(pad+"  val inset = "+inset);b.lines.push(pad+"  setPadding(inset,inset,inset,inset)");}
 if(id)b.lines.push(pad+"  tag = "+q(id));
 b.lines.push(pad+"}");
 const width=dim(value(p.get("width")),"ViewGroup.LayoutParams.MATCH_PARENT"),height=dim(value(p.get("height")),"ViewGroup.LayoutParams.WRAP_CONTENT");
 const marginTop=dim(value(p.get("margin top")),"0"),marginBottom=dim(value(p.get("margin bottom")),"0");
 b.lines.push(pad+parent+".addView("+n+", LinearLayout.LayoutParams("+width+", "+height+").apply { topMargin = "+marginTop+"; bottomMargin = "+marginBottom+" })");
 if(type==="LinearLayout")for(const child of element.children)renderElement(child,n,b,depth+1);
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
   else diagnostics.push("Native Android build blocked: capability '"+step.capability+"' has no native Android adapter yet.");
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
export function generateZAndroidProject(project:ZProjectResult,applicationId="com.pmbsiam.zapp"):ZAndroidProject{
 const linked=linkZProject(project),diagnostics=linked.diagnostics.map(x=>x.message);
 if(!project.ok||!linked.ok)return{files:new Map(),diagnostics:diagnostics.concat("Generation refused: project has blocking diagnostics.")};
 if(!/^[A-Za-z][A-Za-z0-9_.]{2,180}$/.test(applicationId)||applicationId.split(".").some(x=>!/^[A-Za-z][A-Za-z0-9]*$/.test(x)))return{files:new Map(),diagnostics:["Invalid Android applicationId."]};
 const pkg=applicationId.toLowerCase(),pages=[...project.files.keys()],methods:string[]=[],behavior:string[]=[];
 for(const [page,file] of project.files){
  const builder:Builder={lines:[],next:0,diagnostics},code=behaviorCode(file,pages,diagnostics,page);
  builder.lines.push("  val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(20f),dp(20f),dp(20f),dp(20f)); layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT) }");
  for(const node of file.compilation.ast.body)if(node.kind==="element")renderElement(node,"root",builder,1);
  if(code.bindings.length)builder.lines.push(...code.bindings.map(x=>"  "+x));
  methods.push(" private fun buildPage_"+page+"(): View {\n"+builder.lines.join("\n")+"\n  return root\n }");
  if(code.declarations)behavior.push(code.declarations);
 }
 const functions=pages.map(p=>"   "+q(p)+" -> buildPage_"+p+"()").join("\n");
 const kotlin=[
  "package "+pkg,"import android.app.Activity","import android.os.Bundle","import android.graphics.Color",
  "import android.os.Handler","import android.os.Looper","import android.view.View","import android.view.ViewGroup","import android.view.MotionEvent",
  "import android.widget.Button","import android.widget.EditText","import android.widget.ImageView","import android.widget.LinearLayout","import android.widget.TextView",
  "","class MainActivity : Activity() {",
  " override fun onCreate(savedInstanceState: Bundle?) { super.onCreate(savedInstanceState); showPage("+q(project.entry)+") }",
  " private fun dp(value: Float): Int = (value * resources.displayMetrics.density).toInt()",
  " private fun showPage(page: String) {","  val view: View = when (page) {",functions,
  "   else -> buildPage_"+project.entry+"()","  }","  setContentView(view)"," }",
  methods.join("\n"),behavior.join("\n"),"}"
 ].join("\n");
 const files=new Map<string,string>();
 files.set("settings.gradle.kts",'pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }\ndependencyResolutionManagement { repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS); repositories { google(); mavenCentral() } }\nrootProject.name = "ZNativeApp"\ninclude(":app")\n');
 files.set("build.gradle.kts",'plugins { id("com.android.application") version "8.7.3" apply false; id("org.jetbrains.kotlin.android") version "2.0.21" apply false }\n');
 files.set("gradle.properties","org.gradle.jvmargs=-Xmx2g -Dfile.encoding=UTF-8\nandroid.useAndroidX=true\nkotlin.code.style=official\n");
 files.set("gradle/wrapper/gradle-wrapper.properties","distributionBase=GRADLE_USER_HOME\ndistributionPath=wrapper/dists\nzipStoreBase=GRADLE_USER_HOME\nzipStorePath=wrapper/dists\ndistributionUrl=https\\://services.gradle.org/distributions/gradle-8.9-bin.zip\n");
 files.set("gradlew",'#!/bin/sh\nAPP_HOME=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)\nexec java -classpath "$APP_HOME/gradle/wrapper/gradle-wrapper.jar" org.gradle.wrapper.GradleWrapperMain "$@"\n');
 files.set("gradlew.bat",'@echo off\r\nset APP_HOME=%~dp0\r\njava -classpath "%APP_HOME%gradle\\wrapper\\gradle-wrapper.jar" org.gradle.wrapper.GradleWrapperMain %*\r\n');
 files.set("app/build.gradle.kts",'plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }\nandroid { namespace = "'+pkg+'"; compileSdk = 35; defaultConfig { applicationId = "'+pkg+'"; minSdk = 23; targetSdk = 35; versionCode = 1; versionName = "1.0" }; compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 } }\nkotlin { jvmToolchain(17) }\n');
 files.set("app/src/main/AndroidManifest.xml",'<?xml version="1.0" encoding="utf-8"?>\n<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application android:theme="@android:style/Theme.Material.Light.NoActionBar" android:label="Z App"><activity android:name=".MainActivity" android:exported="true"><intent-filter><action android:name="android.intent.action.MAIN"/><category android:name="android.intent.category.LAUNCHER"/></intent-filter></activity></application></manifest>\n');
 files.set("app/src/main/java/"+pkg.replace(/\./g,"/")+"/MainActivity.kt",kotlin);
 files.set("README.md","# Z Native Android project\n\nNative Kotlin Android Views project. No WebView is used.\n\nRequires JDK 17 and Android SDK Platform 35 / Build Tools 35.0.0. The included Gradle 8.9 wrapper downloads its distribution on first build. Run gradlew.bat assembleDebug on Windows or ./gradlew assembleDebug on Linux/macOS. The debug APK is written to app/build/outputs/apk/debug/app-debug.apk.\n\nSigning and Play Store AAB release configuration are separate. Unsupported native media and capability behavior is reported rather than silently simulated.\n");
 if(diagnostics.some(x=>x.startsWith("Native Android build blocked:")))return{files:new Map(),diagnostics};
 return{files,diagnostics};
}

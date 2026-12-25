import type {ZProjectResult} from "../project-resolver";
import {linkZProject} from "../project-linker";
export type ZAndroidProject={files:Map<string,string>;diagnostics:string[]};
const q=(s:string)=>'"'+s.replace(/\\/g,"\\\\").replace(/"/g,'\\"').replace(/\$/g,"\\$").replace(/\r/g,"\\r").replace(/\n/g,"\\n")+'"';
/** Generates a native Kotlin/Android Views Gradle project. It does not use WebView. */
export function generateZAndroidProject(project:ZProjectResult,applicationId="com.pmbsiam.zapp"):ZAndroidProject{
 const linked=linkZProject(project);const diagnostics=linked.diagnostics.map(x=>x.message);
 if(!project.ok||!linked.ok)return {files:new Map(),diagnostics:diagnostics.concat("Generation refused: project has blocking diagnostics.")};
 if(!/^[A-Za-z][A-Za-z0-9_.]{2,180}$/.test(applicationId)||applicationId.split(".").some(x=>!/^[A-Za-z][A-Za-z0-9]*$/.test(x)))return {files:new Map(),diagnostics:["Invalid Android applicationId."]};
 const pkg=applicationId.toLowerCase();const pages=[...project.files.keys()].map(q).join(",\n");
 const kotlin='package '+pkg+'\n\nimport android.app.Activity\nimport android.os.Bundle\nimport android.view.Gravity\nimport android.view.ViewGroup\nimport android.widget.Button\nimport android.widget.LinearLayout\nimport android.widget.TextView\n\nclass MainActivity : Activity() {\n private val pages = listOf('+pages+')\n override fun onCreate(savedInstanceState: Bundle?) { super.onCreate(savedInstanceState); showPage(pages.first()) }\n private fun showPage(page: String) {\n  val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; setPadding(24,24,24,24) }\n  root.addView(TextView(this).apply { text = page; textSize = 22f })\n  pages.filter { it != page }.forEach { target -> root.addView(Button(this).apply { text = target; setOnClickListener { showPage(target) } }, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT) }\n  setContentView(root)\n }\n}\n';
 const files=new Map<string,string>();
 files.set("settings.gradle.kts",'pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }\ndependencyResolutionManagement { repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS); repositories { google(); mavenCentral() } }\nrootProject.name = "ZNativeApp"\ninclude(":app")\n');
 files.set("build.gradle.kts",'plugins { id("com.android.application") version "8.7.3" apply false; id("org.jetbrains.kotlin.android") version "2.0.21" apply false }\n');
 files.set("gradle.properties","org.gradle.jvmargs=-Xmx2g -Dfile.encoding=UTF-8\nandroid.useAndroidX=true\nkotlin.code.style=official\n");
 files.set("app/build.gradle.kts",'plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }\nandroid { namespace = "'+pkg+'"; compileSdk = 35; defaultConfig { applicationId = "'+pkg+'"; minSdk = 23; targetSdk = 35; versionCode = 1; versionName = "1.0" } }\n');
 files.set("app/src/main/AndroidManifest.xml",'<?xml version="1.0" encoding="utf-8"?>\n<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application android:theme="@android:style/Theme.Material.Light.NoActionBar" android:label="Z Native App"><activity android:name=".MainActivity" android:exported="true"><intent-filter><action android:name="android.intent.action.MAIN"/><category android:name="android.intent.category.LAUNCHER"/></intent-filter></activity></application></manifest>\n');
 files.set("app/src/main/java/"+pkg.replace(/\./g,"/")+"/MainActivity.kt",kotlin);
 files.set("README.md","# Z Native Android project\n\nNative Kotlin/Android Views project. No WebView is used.\n\nRequires JDK 17, Android SDK 35 and Gradle 8.9-compatible tooling. Run Gradle assembleDebug from this directory. Configure signing separately.\n\nThis first backend emits a native page navigator for resolved Z pages. Full control/media/behavior/capability translation remains gated on approved contracts.\n");
 return {files,diagnostics};
}

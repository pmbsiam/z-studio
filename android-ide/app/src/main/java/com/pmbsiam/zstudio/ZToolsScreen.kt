package com.pmbsiam.zstudio

import android.content.Context
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Divider
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
fun ZToolsScreen(
    context: Context,
    project: ZMobileProjectResult,
    onExportTarget: (String) -> Unit,
    onInstallPackages: (List<String>) -> Unit,
    onOpenKali: () -> Unit,
    onCheckNetHunter: () -> Unit,
    onImportPlugin: () -> Unit
) {
    var tab by remember { mutableStateOf("Build") }
    var apiName by remember { mutableStateOf("MyApi") }
    var apiUrl by remember { mutableStateOf("https://api.example.com/health") }
    var apiToken by remember { mutableStateOf("") }
    var apiMessage by remember { mutableStateOf("No API request yet.") }
    var refresh by remember { mutableStateOf(0) }
    val scope = rememberCoroutineScope()
    val profiles = remember(refresh) { ZIntegrationStore.apiProfiles(context) }
    val plugins = remember(refresh) { ZIntegrationStore.plugins(context) }
    val termuxInstalled = remember {
        runCatching { context.packageManager.getPackageInfo("com.termux", 0); true }.getOrDefault(false)
    }

    Column(Modifier.fillMaxSize().padding(14.dp)) {
        Text("Developer Tools", color = Color(0xFFF1F2FA), fontSize = 19.sp, fontWeight = FontWeight.Bold)
        Text("Build exports • SDK setup • plugin manifests • API profiles", color = Color(0xFF929AAF), fontSize = 11.sp)
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(vertical = 9.dp)) {
            listOf("Build", "SDK", "Plugins", "APIs").forEach { item ->
                TextButton(onClick = { tab = item }) {
                    Text(item, color = if (tab == item) Color(0xFF8B75FF) else Color(0xFF929AAF),
                        fontWeight = if (tab == item) FontWeight.Bold else FontWeight.Normal)
                }
            }
        }
        Divider(color = Color(0xFF293044))
        when (tab) {
            "Build" -> Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = 10.dp)) {
                Surface(color = if (project.ok) Color(0xFF123126) else Color(0xFF321C27),
                    shape = RoundedCornerShape(11.dp), modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(12.dp)) {
                        Text(if (project.ok) "Project compiler: ready" else "Project compiler: errors found",
                            color = if (project.ok) Color(0xFF62D6A5) else Color(0xFFFF7888), fontWeight = FontWeight.SemiBold)
                        Text(project.pages.size.toString() + " page(s) • " + project.diagnostics.size + " diagnostic(s)",
                            color = Color(0xFF929AAF), fontSize = 10.sp)
                    }
                }
                Spacer(Modifier.height(12.dp))
                Text("Build APK on this Android device", color = Color(0xFFF1F2FA), fontWeight = FontWeight.SemiBold)
                Text("Export the native Android project to shared Download, then run its Gradle build through Termux. JDK 17, Gradle 8.9+ and Android SDK platform 35 must be installed/configured in Termux; the IDE will not fake an APK if the toolchain is missing.",
                    color = Color(0xFF929AAF), fontSize = 10.sp)
                Button(onClick = { onExportTarget("android") }, enabled = project.ok, modifier = Modifier.fillMaxWidth()) {
                    Text("Export & build APK locally")
                }
                Spacer(Modifier.height(10.dp))
                Text("Export build source bundles", color = Color(0xFFF1F2FA), fontWeight = FontWeight.SemiBold)
                listOf(
                    Triple("web", "Web ZIP", "Runnable HTML + CSS + behavior script"),
                    Triple("android", "Android Kotlin Project", "Native Views + Gradle source project"),
                    Triple("windows", "Windows EXE source", "Electron shell + NSIS/portable build scripts"),
                    Triple("linux", "Linux AppImage/DEB source", "Electron shell + Linux package scripts"),
                    Triple("macos", "macOS DMG source", "Electron shell + DMG/ZIP build scripts")
                ).forEach { target ->
                    Surface(color = Color(0xFF141824), shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                        Row(Modifier.padding(10.dp), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(target.second, color = Color(0xFFF1F2FA), fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                Text(target.third, color = Color(0xFF929AAF), fontSize = 10.sp)
                            }
                            OutlinedButton(onClick = { onExportTarget(target.first) }, enabled = project.ok,
                                contentPadding = PaddingValues(horizontal = 9.dp, vertical = 5.dp)) {
                                Text("Export", fontSize = 10.sp)
                            }
                        }
                    }
                }
                Text("These are source bundles, not prebuilt binaries. Windows/Linux/macOS packages require the matching host OS. Android APK build requires JDK, Android SDK and Gradle.",
                    color = Color(0xFF929AAF), fontSize = 10.sp, modifier = Modifier.padding(top = 8.dp))
            }
            "SDK" -> Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = 10.dp)) {
                Text(if (termuxInstalled) "Termux detected" else "Termux not installed",
                    color = if (termuxInstalled) Color(0xFF62D6A5) else Color(0xFFFF7888), fontWeight = FontWeight.SemiBold)
                Text("Install tool groups into Termux. Each action opens a real Termux package command; installation is not reported as complete before Termux runs it.",
                    color = Color(0xFF929AAF), fontSize = 11.sp)
                Spacer(Modifier.height(10.dp))
                val groups = listOf(
                    Triple("Core developer tools", listOf("git","nodejs-lts","python","clang","make","cmake","ninja"), "Git, Node.js, Python and native build tools."),
                    Triple("Java and Gradle", listOf("openjdk-17","gradle"), "JDK 17 and Gradle for JVM projects."),
                    Triple("Android platform tools", listOf("android-tools"), "ADB and Fastboot utilities; this is not the full Android SDK or emulator.")
                )
                groups.forEach { group ->
                    Surface(color = Color(0xFF141824), shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                        Column(Modifier.padding(11.dp)) {
                            Text(group.first, color = Color(0xFFF1F2FA), fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                            Text(group.third, color = Color(0xFF929AAF), fontSize = 10.sp)
                            Text(group.second.joinToString(" • "), color = Color(0xFFB7C0D4), fontSize = 10.sp)
                            Button(onClick = { onInstallPackages(group.second) }, enabled = termuxInstalled,
                                modifier = Modifier.fillMaxWidth()) { Text("Install package group") }
                        }
                    }
                }
                OutlinedButton(onClick = onOpenKali, enabled = termuxInstalled, modifier = Modifier.fillMaxWidth()) {
                    Text("Open Kali NetHunter terminal")
                }
                OutlinedButton(onClick = onCheckNetHunter, enabled = termuxInstalled, modifier = Modifier.fillMaxWidth()) {
                    Text("Check device root & NetHunter kernel support")
                }
                Text("This diagnostic runs in Termux and reports the active kernel, root availability and NetHunter rootfs status. It does not root the device or flash a kernel.", color = Color(0xFF929AAF), fontSize = 10.sp)
                Text("The full Android SDK/build-tools and emulator are not bundled or installed by this mobile package manager. Windows EXE, Linux AppImage/DEB and macOS DMG builds must run on their respective host environments.",
                    color = Color(0xFF929AAF), fontSize = 10.sp)
            }
            "Plugins" -> Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = 10.dp)) {
                Text("Plugin manifest registry", color = Color(0xFFF1F2FA), fontWeight = FontWeight.SemiBold)
                Text("Install a ZIP containing only root plugin.json with name, version and capabilities. Plugin code is not executed. The current trusted providers are apiGet and apiRequest; other capability names are declarations only until a native provider is implemented.",
                    color = Color(0xFF929AAF), fontSize = 10.sp)
                Spacer(Modifier.height(8.dp))
                Button(onClick = onImportPlugin, modifier = Modifier.fillMaxWidth()) { Text("Install plugin ZIP") }
                plugins.forEach { plugin ->
                    Surface(color = Color(0xFF141824), shape = RoundedCornerShape(9.dp),
                        modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                        Row(Modifier.padding(10.dp), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(plugin.name + "  v" + plugin.version, color = Color(0xFFF1F2FA), fontSize = 12.sp)
                                Text(if (plugin.capabilities.isEmpty()) "No declared capabilities" else plugin.capabilities.joinToString(),
                                    color = Color(0xFF929AAF), fontSize = 10.sp)
                            }
                            TextButton(onClick = { ZIntegrationStore.removePlugin(context, plugin.name); refresh++ }) {
                                Text("Remove", color = Color(0xFFFF7888))
                            }
                        }
                    }
                }
                if (plugins.isEmpty()) Text("No plugins installed.", color = Color(0xFF929AAF), fontSize = 11.sp)
            }
            else -> Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(top = 10.dp)) {
                Text("HTTPS API profiles", color = Color(0xFFF1F2FA), fontWeight = FontWeight.SemiBold)
                Text("API tokens are encrypted with Android Keystore. HTTPS requests are limited to public DNS hosts and same-origin paths. Leaving the token field blank when saving a profile removes its stored token.",
                    color = Color(0xFF929AAF), fontSize = 10.sp)
                OutlinedTextField(value = apiName, onValueChange = { apiName = it }, singleLine = true,
                    label = { Text("Profile name") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = apiUrl, onValueChange = { apiUrl = it }, singleLine = true,
                    label = { Text("HTTPS endpoint") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = apiToken, onValueChange = { apiToken = it }, singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    label = { Text("Bearer token (optional)") }, modifier = Modifier.fillMaxWidth())
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Button(onClick = {
                        runCatching {
                            ZIntegrationStore.saveApi(context, apiName, apiUrl, apiToken)
                            apiToken = ""
                            apiMessage = "API profile saved securely."
                            refresh++
                        }.onFailure { apiMessage = it.message ?: "Unable to save API profile." }
                    }) { Text("Save profile") }
                    Spacer(Modifier.width(8.dp))
                    Text(apiMessage, color = Color(0xFF929AAF), fontSize = 10.sp)
                }
                profiles.forEach { profile ->
                    Surface(color = Color(0xFF141824), shape = RoundedCornerShape(9.dp),
                        modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                        Column(Modifier.padding(10.dp)) {
                            Text(profile.name, color = Color(0xFFF1F2FA), fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                            Text(profile.baseUrl, color = Color(0xFF929AAF), fontSize = 10.sp)
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(if (profile.hasToken) "Encrypted token stored" else "No token",
                                    color = Color(0xFF62D6A5), fontSize = 10.sp, modifier = Modifier.weight(1f))
                                TextButton(onClick = {
                                    scope.launch {
                                        apiMessage = "Testing..."
                                        apiMessage = withContext(Dispatchers.IO) {
                                            runCatching { ZIntegrationStore.testApi(context, profile.name) }
                                                .getOrElse { it.message ?: "API test failed." }
                                        }
                                    }
                                }) { Text("Test") }
                                TextButton(onClick = { ZIntegrationStore.removeApi(context, profile.name); refresh++ }) {
                                    Text("Delete", color = Color(0xFFFF7888))
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

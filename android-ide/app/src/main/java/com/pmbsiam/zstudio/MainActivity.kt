package com.pmbsiam.zstudio

import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.BugReport
import androidx.compose.material.icons.filled.Code
import androidx.compose.material.icons.filled.CreateNewFolder
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Folder
import androidx.compose.material.icons.filled.FolderOpen
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Save
import androidx.compose.material.icons.filled.Terminal
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Divider
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.util.concurrent.TimeUnit
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

private val Bg = Color(0xFF0B0D14)
private val Panel = Color(0xFF141824)
private val Panel2 = Color(0xFF1B2130)
private val Accent = Color(0xFF8B75FF)
private val TextMain = Color(0xFFF1F2FA)
private val TextMuted = Color(0xFF929AAF)
private val Green = Color(0xFF62D6A5)
private val Red = Color(0xFFFF7888)
private val Blue = Color(0xFF73B7FF)
private const val STARTER = """div...
  background: #171923.
  padding: 20px.

  h1..
    text: Welcome to Z Studio.
    color: white.
    font size: 24px.
  h1..

  button..
    id: startbtn.
    text: Get started.
    background: #7558ff.
    color: white.
  button..
div...
"""
private data class ZIssue(val line: Int, val message: String, val severity: String = "error")
private data class ZNode(
    val name: String,
    val depth: Int,
    val props: MutableMap<String, String> = linkedMapOf(),
    val children: MutableList<ZNode> = mutableListOf()
)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = android.graphics.Color.rgb(11, 13, 20)
        window.navigationBarColor = android.graphics.Color.rgb(11, 13, 20)
        setContent {
            MaterialTheme(colorScheme = darkColorScheme(
                primary = Accent, background = Bg, surface = Panel,
                onBackground = TextMain, onSurface = TextMain
            )) { ZStudioApp() }
        }
    }
}

private fun sendTermuxCommand(context: android.content.Context, command: String, interactive: Boolean = true): Boolean {
    val launch = context.packageManager.getLaunchIntentForPackage("com.termux")
    if (launch == null) {
        Toast.makeText(context, "Install Termux from the official NetHunter store first.", Toast.LENGTH_LONG).show()
        return false
    }
    return try {
        val intent = Intent("com.termux.RUN_COMMAND").apply {
            setClassName("com.termux", "com.termux.app.RunCommandService")
            putExtra("com.termux.RUN_COMMAND_PATH", "/data/data/com.termux/files/usr/bin/bash")
            putExtra("com.termux.RUN_COMMAND_ARGUMENTS", arrayOf("-lc", command))
            putExtra("com.termux.RUN_COMMAND_WORKDIR", "/data/data/com.termux/files/home")
            putExtra("com.termux.RUN_COMMAND_BACKGROUND", !interactive)
            putExtra("com.termux.RUN_COMMAND_SESSION_ACTION", "0")
        }
        context.startService(intent)
        true
    } catch (error: Exception) {
        context.startActivity(launch)
        Toast.makeText(context, "Termux opened. Enable RUN_COMMAND permission and allow-external-apps, then retry.", Toast.LENGTH_LONG).show()
        false
    }
}

private fun safeChild(base: File, relative: String): File {
    val root = base.canonicalFile
    val child = File(root, relative).canonicalFile
    require(child.path.startsWith(root.path + File.separator) || child == root) {
        "Path escapes the selected project."
    }
    return child
}

private fun validRelativePath(value: String, folder: Boolean = false): Boolean {
    val clean = value.trim().replace('\\', '/')
    if (clean.isBlank() || clean.startsWith("/") || clean.contains("../") || clean == "..") return false
    val parts = clean.split("/")
    if (parts.any { it.isBlank() || it == "." || it == ".." || !it.matches(Regex("[A-Za-z0-9_.-]+")) }) return false
    return folder || clean.substringAfterLast('/').endsWith(".z", ignoreCase = true)
}

private fun listProjectNames(root: File): List<String> {
    root.mkdirs()
    return root.listFiles()?.filter { it.isDirectory && it.name.matches(Regex("[A-Za-z0-9_-]{1,48}")) }
        ?.map { it.name }?.sorted().orEmpty()
}

private fun highlightZ(source: String): AnnotatedString {
    val builder = AnnotatedString.Builder(source)
    val styles = listOf(
        Regex("(?m)^\\s*[A-Za-z][A-Za-z0-9]*\\.+\\s*$") to SpanStyle(color = Color(0xFFC6A7FF), fontWeight = FontWeight.Bold),
        Regex("(?m)^\\s*[A-Za-z][A-Za-z ]*(?=:)") to SpanStyle(color = Blue, fontWeight = FontWeight.SemiBold),
        Regex("element:#?[A-Za-z][A-Za-z0-9]*|file:#?[A-Za-z][A-Za-z0-9]*|@[A-Za-z][A-Za-z0-9]*") to SpanStyle(color = Color(0xFFFFC078)),
        Regex("#[0-9A-Fa-f]{3,8}\\b") to SpanStyle(color = Green),
        Regex("\"[^\"]*\"|'[^']*'") to SpanStyle(color = Color(0xFFB7D99B)),
        Regex("(?m)^\\s*//.*$") to SpanStyle(color = TextMuted)
    )
    styles.forEach { (pattern, style) ->
        pattern.findAll(source).forEach { match ->
            builder.addStyle(style, match.range.first, match.range.last + 1)
        }
    }
    return builder.toAnnotatedString()
}

private fun completionsFor(text: String, cursor: Int): List<String> {
    val before = text.substring(0, cursor.coerceIn(0, text.length))
    val current = before.substringAfterLast('\n')
    val candidates = listOf(
        "div...", "container...", "button..", "text..", "h1..", "h2..", "input..", "image..", "video..", "audio..",
        "background: ", "color: ", "width: ", "height: ", "position: ", "time: ",
        "act as: ", "act changer: ", "work: ", "task: ", "action: ", "activity: ",
        "receiving data: ", "sending data: ", "element:#", "file:#"
    )
    val prefix = current.trimStart()
    if (prefix.isEmpty()) return candidates.take(8)
    return candidates.filter { it.startsWith(prefix, ignoreCase = true) }.take(5)
}

@Composable
private fun ZStudioApp() {
    val context = androidx.compose.ui.platform.LocalContext.current
    val scope = rememberCoroutineScope()
    val projectsRoot = remember { File(context.filesDir, "zstudio/projects").apply { mkdirs() } }
    var projectNames by remember { mutableStateOf(listProjectNames(projectsRoot)) }
    var currentProject by remember { mutableStateOf(projectNames.firstOrNull() ?: "MyProject") }
    val projectDir = remember(currentProject) { File(projectsRoot, currentProject) }
    val files = remember { mutableStateMapOf<String, String>() }
    val folders = remember { mutableStateListOf<String>() }
    var projectLoaded by remember { mutableStateOf(false) }
    var loadedProject by remember { mutableStateOf("") }
    var selectedFile by remember { mutableStateOf("index.z") }
    var editorValue by remember { mutableStateOf(TextFieldValue(AnnotatedString(STARTER))) }
    val editorText = editorValue.text
    var screen by remember { mutableStateOf("Editor") }
    var status by remember { mutableStateOf("Ready") }
    var issues by remember { mutableStateOf<List<ZIssue>>(emptyList()) }
    var checkedFile by remember { mutableStateOf("") }
    var runtimeEvents by remember { mutableStateOf<List<ZRuntimeEvent>>(emptyList()) }
    var runtimeState by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var runtimeMessage by remember { mutableStateOf("No debug session yet.") }
    var pendingBuildFiles by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var pendingBuildTarget by remember { mutableStateOf("web") }
    var showProjectMenu by remember { mutableStateOf(false) }
    var showProjectDialog by remember { mutableStateOf(false) }
    var projectDialogMode by remember { mutableStateOf("manage") }
    var showNewFileDialog by remember { mutableStateOf(false) }
    var showNewFolderDialog by remember { mutableStateOf(false) }
    var showRenameDialog by remember { mutableStateOf(false) }
    var dialogValue by remember { mutableStateOf("") }
    var renameTarget by remember { mutableStateOf("") }

    LaunchedEffect(currentProject) {
        projectLoaded = false
        loadedProject = ""
        val snapshot = withContext(Dispatchers.IO) {
            projectDir.mkdirs()
            val loadedFiles = linkedMapOf<String, String>()
            val loadedFolders = mutableListOf<String>()
            var secretWarning = ""
            var migratedLegacySecret = false
            projectDir.walkTopDown().forEach { item ->
                if (item == projectDir) return@forEach
                val relative = item.relativeTo(projectDir).invariantSeparatorsPath
                if (item.isDirectory) loadedFolders.add(relative)
                else if (item.isFile && item.extension.equals("z", true) && !item.name.startsWith(".")) {
                    if (item.name.equals("secrets.z", true)) {
                        if (item.length() > 512 * 1024) {
                            secretWarning = "Legacy secrets.z exceeds 512 KiB; it was not loaded into memory or exported."
                        } else {
                            val body = runCatching { item.readText() }.getOrDefault("")
                            if (migratedLegacySecret) {
                                loadedFiles[relative] = body
                                secretWarning = "Multiple secrets.z files found; extra nested file must be removed or moved manually."
                            } else {
                                migratedLegacySecret = true
                                val migrated = runCatching { ZIntegrationStore.saveProjectSecrets(context, currentProject, body) }
                                if (migrated.isSuccess) {
                                    item.delete()
                                    loadedFiles["secrets.z"] = body
                                    if (relative != "secrets.z") secretWarning = "Nested secrets.z was moved into the encrypted root vault."
                                } else {
                                    loadedFiles["secrets.z"] = body
                                    secretWarning = "Could not encrypt legacy secrets.z; plaintext file was retained. Check device Keystore."
                                }
                            }
                        }
                    } else loadedFiles[relative] = runCatching { item.readText() }.getOrDefault("")
                }
            }
            val secureSecrets = runCatching { ZIntegrationStore.loadProjectSecrets(context, currentProject) }
                .onFailure { secretWarning = "Secure secrets.z could not be decrypted: " + (it.message ?: "Keystore error") }
                .getOrNull()
            if (secureSecrets != null) loadedFiles["secrets.z"] = secureSecrets
            if (loadedFiles.keys.none { !it.equals("secrets.z", true) && it.endsWith(".z", true) }) loadedFiles["index.z"] = STARTER
            Triple(loadedFiles, loadedFolders, secretWarning)
        }
        projectNames = listProjectNames(projectsRoot)
        files.clear()
        files.putAll(snapshot.first)
        folders.clear()
        folders.addAll(snapshot.second)
        selectedFile = if (files.containsKey("index.z")) "index.z" else files.keys.firstOrNull { !it.equals("secrets.z", true) } ?: "index.z"
        editorValue = TextFieldValue(highlightZ(files[selectedFile].orEmpty()))
        issues = emptyList()
        checkedFile = ""
        loadedProject = currentProject
        projectLoaded = true
        status = if (snapshot.third.isNotBlank()) snapshot.third else "Opened project " + currentProject
    }

    LaunchedEffect(loadedProject, files.toMap(), folders.toList()) {
        if (!projectLoaded || loadedProject != currentProject || loadedProject.isBlank()) return@LaunchedEffect
        delay(350)
        val saveDirectory = File(projectsRoot, loadedProject)
        val fileSnapshot = files.toMap()
        val folderSnapshot = folders.toList()
        val saveError = withContext(Dispatchers.IO) {
            var firstError = ""
            saveDirectory.mkdirs()
            folderSnapshot.forEach { path -> runCatching { safeChild(saveDirectory, path).mkdirs() } }
            fileSnapshot.forEach { (path, body) ->
                runCatching {
                    if (path.substringAfterLast('/').equals("secrets.z", true)) {
                        require(path == "secrets.z") { "Only root secrets.z can use the secure vault." }
                        ZIntegrationStore.saveProjectSecrets(context, loadedProject, body)
                    } else {
                        val file = safeChild(saveDirectory, path)
                        file.parentFile?.mkdirs()
                        file.writeText(body)
                    }
                }.onFailure { if (firstError.isBlank()) firstError = it.message ?: "Project save failed." }
            }
            firstError
        }
        if (saveError.isNotBlank()) status = "Save failed: " + saveError.take(160)
    }

    fun saveCurrent() {
        files[selectedFile] = editorText
        val saveProject = currentProject
        val saveDirectory = projectDir
        val savePath = selectedFile
        val saveText = editorText
        scope.launch {
            val result = withContext(Dispatchers.IO) {
                runCatching {
                    if (savePath.substringAfterLast('/').equals("secrets.z", true)) {
                        require(savePath == "secrets.z") { "Only root secrets.z can use the secure vault." }
                        ZIntegrationStore.saveProjectSecrets(context, saveProject, saveText)
                    } else {
                        val target = safeChild(saveDirectory, savePath)
                        target.parentFile?.mkdirs()
                        target.writeText(saveText)
                    }
                }
            }
            status = result.fold({ "Saved " + savePath }, { "Save failed: " + (it.message ?: "storage error").take(140) })
        }
    }

    fun openProject(name: String) {
        if (!name.matches(Regex("[A-Za-z0-9_-]{1,48}"))) return
        saveCurrent()
        currentProject = name
        screen = "Editor"
    }

    fun openFile(name: String) {
        if (!files.containsKey(name)) return
        selectedFile = name
        editorValue = TextFieldValue(highlightZ(files[name].orEmpty()))
        screen = "Editor"
        status = "Opened " + name
    }

    fun addFile(pathValue: String) {
        val requestedPath = pathValue.trim().replace('\\', '/')
        val path = if (requestedPath.equals("secrets.z", true)) "secrets.z" else requestedPath
        if (path.substringAfterLast('/').equals("secrets.z", true) && path != "secrets.z") {
            status = "secrets.z is reserved at the project root for encrypted storage."
            return
        }
        if (!validRelativePath(path) || files.containsKey(path)) {
            status = "Invalid or existing .z file path"
            return
        }
        val parent = path.substringBeforeLast('/', "")
        if (parent.isNotBlank()) {
            var cursor = ""
            parent.split("/").forEach { part ->
                cursor = if (cursor.isBlank()) part else cursor + "/" + part
                if (!folders.contains(cursor)) folders.add(cursor)
            }
        }
        files[path] = ""
        openFile(path)
        status = "Created " + path
    }

    fun addFolder(pathValue: String) {
        val path = pathValue.trim().replace('\\', '/')
        if (!validRelativePath(path, true) || folders.contains(path)) {
            status = "Invalid or existing folder path"
            return
        }
        folders.add(path)
        status = "Created folder " + path
    }

    fun deletePath(path: String, isFolder: Boolean) {
        if (isFolder) {
            files.keys.filter { it.startsWith(path + "/") }.forEach { files.remove(it) }
            folders.removeAll { it == path || it.startsWith(path + "/") }
            runCatching { safeChild(projectDir, path).deleteRecursively() }
            if (!files.containsKey(selectedFile)) openFile(files.keys.sorted().firstOrNull() ?: "index.z")
        } else {
            files.remove(path)
            if (path == "secrets.z") runCatching { ZIntegrationStore.removeProjectSecrets(context, currentProject) }
            runCatching { safeChild(projectDir, path).delete() }
            if (selectedFile == path) {
                val next = files.keys.sorted().firstOrNull()
                if (next != null) openFile(next)
                else {
                    files["index.z"] = STARTER
                    openFile("index.z")
                }
            }
        }
        status = "Deleted " + path
    }

    fun renameFile(oldPath: String, newValue: String) {
        val requestedPath = newValue.trim().replace('\\', '/')
        val newPath = if (requestedPath.equals("secrets.z", true)) "secrets.z" else requestedPath
        if (oldPath.substringAfterLast('/').equals("secrets.z", true) ||
            (newPath.substringAfterLast('/').equals("secrets.z", true) && newPath != "secrets.z")) {
            status = "secrets.z is a reserved root secure-vault file and cannot be renamed or nested."
            return
        }
        if (!validRelativePath(newPath) || files.containsKey(newPath)) {
            status = "Invalid or existing destination file"
            return
        }
        val body = files.remove(oldPath) ?: return
        files[newPath] = body
        runCatching {
            val from = safeChild(projectDir, oldPath)
            val to = safeChild(projectDir, newPath)
            to.parentFile?.mkdirs()
            from.renameTo(to)
        }
        if (selectedFile == oldPath) openFile(newPath)
        status = "Renamed to " + newPath
    }

    fun deleteProject(name: String) {
        if (projectNames.size <= 1) {
            status = "Keep at least one project"
            return
        }
        runCatching { File(projectsRoot, name).deleteRecursively() }
        runCatching { ZIntegrationStore.removeProjectSecrets(context, name) }
        projectNames = listProjectNames(projectsRoot)
        if (currentProject == name) currentProject = projectNames.first()
        status = "Deleted project " + name
    }

    val importFile = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri != null) runCatching {
            val name = (uri.lastPathSegment ?: "imported.z").substringAfterLast('/').substringAfterLast(':')
                .replace(Regex("[^A-Za-z0-9_.-]"), "_").let {
                    when {
                        it.equals("secrets.z", true) -> "secrets.z"
                        it.endsWith(".z", true) -> it
                        else -> it + ".z"
                    }
                }
            val body = context.contentResolver.openInputStream(uri)?.bufferedReader()?.use { it.readText() }
                ?: error("Unable to read selected file")
            files[name] = body
            openFile(name)
            status = "Imported " + name
        }.onFailure {
            Toast.makeText(context, it.message ?: "Import failed", Toast.LENGTH_LONG).show()
        }
    }
    val exportFile = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/plain")) { uri ->
        if (uri != null) runCatching {
            context.contentResolver.openOutputStream(uri)?.bufferedWriter()?.use { it.write(editorText) }
                ?: error("Unable to export file")
            status = "Exported " + selectedFile
        }.onFailure { Toast.makeText(context, it.message ?: "Export failed", Toast.LENGTH_LONG).show() }
    }
    val exportBuild = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/zip")) { uri ->
        if (uri != null) runCatching {
            val entry = if (pendingBuildFiles.containsKey("index.z")) "index.z" else pendingBuildFiles.keys.firstOrNull { it.endsWith(".z", true) } ?: "index.z"
            val compiled = ZMobileCompiler.compileProject(pendingBuildFiles, entry)
            require(compiled.ok) { compiled.diagnostics.take(5).joinToString("; ") { it.file + ":" + it.line + " " + it.message } }
            val bundle = ZBuildExporter.export(compiled, pendingBuildTarget)
            context.contentResolver.openOutputStream(uri)?.use { raw ->
                ZipOutputStream(raw).use { zip ->
                    bundle.toSortedMap().forEach { (path, bytes) ->
                        zip.putNextEntry(ZipEntry(path)); zip.write(bytes); zip.closeEntry()
                    }
                }
            } ?: error("Unable to write build source bundle")
            status = pendingBuildTarget.uppercase() + " source bundle exported"
            Toast.makeText(context, status, Toast.LENGTH_LONG).show()
            if (pendingBuildTarget == "android") {
                val documentId = runCatching { DocumentsContract.getDocumentId(uri) }.getOrNull()
                require(uri.authority == "com.android.externalstorage.documents" &&
                    documentId != null && documentId.startsWith("primary:Download/")) {
                    "Save the Android source ZIP inside shared storage / Download so Termux can access it."
                }
                val relativePath = documentId!!.removePrefix("primary:")
                require(relativePath.startsWith("Download/") && relativePath.split('/').none { it == ".." || it.isBlank() }) {
                    "Only a normal file inside shared Download can be passed to Termux."
                }
                val shellQuote: (String) -> String = { "'" + it.replace("'", "'\\''") + "'" }
                val termuxHome = "${'$'}HOME"
                val projectPath = termuxHome + "/zstudio-build/" + currentProject
                val sourcePath = termuxHome + "/storage/shared/" + relativePath
                val command = listOf(
                    "termux-setup-storage",
                    "pkg install -y unzip openjdk-17 gradle",
                    "mkdir -p " + shellQuote(projectPath),
                    "unzip -o " + shellQuote(sourcePath) + " -d " + shellQuote(projectPath),
                    "cd " + shellQuote(projectPath) + " && bash build-local.sh && cp release/Z-App-debug.apk " +
                        shellQuote(termuxHome + "/storage/shared/Download/Z-App-debug.apk") +
                        " && echo 'APK output: Download/Z-App-debug.apk'"
                ).joinToString(" && ")
                status = "Source exported. Starting Termux local APK build; SDK platform 35 must be configured there."
                if (sendTermuxCommand(context, command, true)) status = "Build command sent to Termux. Check Termux for dependency installation and APK result."
            }
        }.onFailure { Toast.makeText(context, it.message ?: "Build export failed", Toast.LENGTH_LONG).show() }
    }
    val importPlugin = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri != null) runCatching {
            val input = context.contentResolver.openInputStream(uri) ?: error("Unable to open plugin archive")
            val bytes = input.use { stream ->
                val buffer = ByteArray(4096); val output = java.io.ByteArrayOutputStream(); var total = 0
                while (true) {
                    val count = stream.read(buffer); if (count < 0) break
                    total += count; require(total <= 2 * 1024 * 1024) { "Plugin archive exceeds 2 MiB." }
                    output.write(buffer, 0, count)
                }
                output.toByteArray()
            }
            val plugin = ZIntegrationStore.installPlugin(context, bytes)
            status = "Installed plugin manifest " + plugin.name
            Toast.makeText(context, status, Toast.LENGTH_LONG).show()
        }.onFailure { Toast.makeText(context, it.message ?: "Plugin installation failed", Toast.LENGTH_LONG).show() }
    }
    val exportProject = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/zip")) { uri ->
        if (uri != null) runCatching {
            context.contentResolver.openOutputStream(uri)?.use { raw ->
                ZipOutputStream(raw).use { zip ->
                    files.toSortedMap().filterKeys { !it.substringAfterLast('/').equals("secrets.z", true) }.forEach { (path, body) ->
                        zip.putNextEntry(ZipEntry(currentProject + "/" + path))
                        zip.write(body.toByteArray(Charsets.UTF_8))
                        zip.closeEntry()
                    }
                }
            } ?: error("Unable to create project archive")
            status = "Exported project ZIP (secrets.z excluded)"
        }.onFailure { Toast.makeText(context, it.message ?: "Project export failed", Toast.LENGTH_LONG).show() }
    }

    fun exportBuildBundle(target: String) {
        val snapshot = files.toMap().toMutableMap().apply { put(selectedFile, editorText) }
        val entry = if (snapshot.containsKey("index.z")) "index.z" else selectedFile
        val compiled = ZMobileCompiler.compileProject(snapshot, entry)
        if (!compiled.ok) {
            issues = compiled.diagnostics.map { ZIssue(it.line, it.file + ": " + it.message, it.severity) }
            checkedFile = selectedFile
            status = "Build blocked by compiler diagnostics"
            screen = "Problems"
            return
        }
        pendingBuildFiles = snapshot
        pendingBuildTarget = target
        exportBuild.launch("Z-Studio-" + target + "-Source.zip")
    }

    fun checkCurrentFile() {
        saveCurrent()
        val snapshot = files.toMap().toMutableMap().apply { put(selectedFile, editorText) }
        val entry = if (snapshot.containsKey("index.z")) "index.z" else selectedFile
        val compiled = ZMobileCompiler.compileProject(snapshot, entry)
        issues = compiled.diagnostics.map {
            ZIssue(it.line, it.file + ": " + it.message, it.severity)
        }
        checkedFile = selectedFile
        status = if (compiled.ok) "Project compile successful" else issues.size.toString() + " compiler diagnostic(s)"
        screen = "Problems"
    }

    fun createProject(nameValue: String) {
        val name = nameValue.trim()
        if (!name.matches(Regex("[A-Za-z0-9_-]{1,48}"))) {
            status = "Project name: English letters, numbers, _ and - only"
            return
        }
        if (!File(projectsRoot, name).exists()) {
            File(projectsRoot, name).mkdirs()
            projectNames = listProjectNames(projectsRoot)
            currentProject = name
            status = "Created project " + name
        } else status = "Project already exists"
    }

    fun runTermuxCommand(command: String, interactive: Boolean = true) {
        val launch = context.packageManager.getLaunchIntentForPackage("com.termux")
        if (launch == null) {
            Toast.makeText(context, "Install Termux from the official NetHunter store first.", Toast.LENGTH_LONG).show()
            return
        }
        try {
            val intent = Intent("com.termux.RUN_COMMAND").apply {
                setClassName("com.termux", "com.termux.app.RunCommandService")
                putExtra("com.termux.RUN_COMMAND_PATH", "/data/data/com.termux/files/usr/bin/bash")
                putExtra("com.termux.RUN_COMMAND_ARGUMENTS", arrayOf("-lc", command))
                putExtra("com.termux.RUN_COMMAND_WORKDIR", "/data/data/com.termux/files/home")
                putExtra("com.termux.RUN_COMMAND_BACKGROUND", !interactive)
                putExtra("com.termux.RUN_COMMAND_SESSION_ACTION", "0")
            }
            context.startService(intent)
            status = "Command sent to Termux. Grant RUN_COMMAND permission and enable allow-external-apps there."
        } catch (error: Exception) {
            context.startActivity(launch)
            Toast.makeText(context, "Termux opened. Enable RUN_COMMAND permission and allow-external-apps, then retry.", Toast.LENGTH_LONG).show()
        }
    }

    fun openTermux() {
        runTermuxCommand("nethunter", true)
    }

    fun installKaliRootless() {
        runTermuxCommand(
            "termux-setup-storage && pkg update -y && pkg install -y wget && wget -O install-nethunter-termux https://offs.ec/2MceZWr && chmod +x install-nethunter-termux && ./install-nethunter-termux",
            true
        )
    }

    Column(Modifier.fillMaxSize().background(Bg)) {
        Row(
            Modifier.fillMaxWidth().background(Panel).padding(horizontal = 14.dp, vertical = 11.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(Modifier.size(36.dp).background(Accent, RoundedCornerShape(11.dp)), contentAlignment = Alignment.Center) {
                Text("Z", color = Color.White, fontSize = 23.sp, fontWeight = FontWeight.Black)
            }
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text("Z Studio", color = TextMain, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                Text("Native Android IDE", color = TextMuted, fontSize = 10.sp)
            }
            Box {
                OutlinedButton(onClick = { showProjectMenu = true }, contentPadding = PaddingValues(horizontal = 9.dp, vertical = 5.dp)) {
                    Icon(Icons.Default.Folder, contentDescription = null, modifier = Modifier.size(15.dp))
                    Spacer(Modifier.width(5.dp))
                    Text(currentProject, fontSize = 11.sp)
                }
                DropdownMenu(expanded = showProjectMenu, onDismissRequest = { showProjectMenu = false }) {
                    projectNames.forEach { name ->
                        DropdownMenuItem(text = { Text(name) }, onClick = {
                            showProjectMenu = false
                            openProject(name)
                        })
                    }
                    Divider()
                    DropdownMenuItem(text = { Text("Manage projects…") }, onClick = {
                        showProjectMenu = false
                        projectDialogMode = "manage"
                        dialogValue = ""
                        showProjectDialog = true
                        screen = "Projects"
                    })
                }
            }
            IconButton(onClick = { saveCurrent() }) {
                Icon(Icons.Default.Save, contentDescription = "Save", tint = Green)
            }
            IconButton(onClick = { importFile.launch(arrayOf("text/plain", "application/octet-stream")) }) {
                Icon(Icons.Default.FolderOpen, contentDescription = "Import .z", tint = TextMuted)
            }
        }

        Row(
            Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 7.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(Modifier.weight(1f)) {
                Text("WORKSPACE / " + currentProject, color = TextMuted, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                Text(selectedFile, color = TextMain, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            }
            TextButton(onClick = {
                if (selectedFile.substringAfterLast('/').equals("secrets.z", true)) status = "Plaintext export of secrets.z is disabled for safety."
                else exportFile.launch(selectedFile.substringAfterLast('/'))
            }) { Text("Export file", fontSize = 11.sp) }
            TextButton(onClick = { exportProject.launch(currentProject + ".zip") }) { Text("Project ZIP", fontSize = 11.sp) }
        }

        if (screen == "Editor") {
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 10.dp)) {
                files.keys.sorted().forEach { path ->
                    val active = path == selectedFile
                    Surface(
                        color = if (active) Panel2 else Bg,
                        shape = RoundedCornerShape(topStart = 8.dp, topEnd = 8.dp),
                        modifier = Modifier.padding(end = 4.dp).clickable { openFile(path) }
                    ) {
                        Text(path, color = if (active) TextMain else TextMuted, fontSize = 11.sp,
                            modifier = Modifier.padding(horizontal = 11.dp, vertical = 8.dp))
                    }
                }
            }
        }

        val projectSnapshot = remember(files.toMap(), selectedFile, editorText) {
            files.toMap().toMutableMap().apply { put(selectedFile, editorText) }
        }
        val projectEntry = if (projectSnapshot.containsKey("index.z")) "index.z" else selectedFile
        val liveProject = remember(projectSnapshot, projectEntry) {
            ZMobileCompiler.compileProject(projectSnapshot, projectEntry)
        }
        val activePageName = selectedFile.substringAfterLast('/').substringBeforeLast('.')
        val activePage = liveProject.pages[activePageName]
        val mobileRuntime = remember(currentProject, activePageName, activePage?.behavior) {
            activePage?.let { page ->
                ZMobileRuntime(page.behavior) { capability, input ->
                    withContext(Dispatchers.IO) { ZIntegrationStore.executeCapability(context, capability, input) }
                }
            }
        }
        fun dispatchPreviewActivity(elementId: String, trigger: String) {
            val runtime = mobileRuntime
            if (runtime == null) {
                runtimeMessage = "Compile the project and check the activity binding first."
                return
            }
            scope.launch {
                val result = runtime.dispatch(
                    elementId = elementId,
                    trigger = trigger,
                    onNavigate = { target ->
                        val targetFile = liveProject.pages[target]?.file
                        if (targetFile != null && files.containsKey(targetFile)) {
                            selectedFile = targetFile
                            editorValue = TextFieldValue(highlightZ(files[targetFile].orEmpty()))
                            screen = "Preview"
                            true
                        } else false
                    },
                    onStateChange = { next -> runtimeState = next }
                )
                runtimeEvents = result.events
                runtimeMessage = result.message
                status = result.message
            }
        }

        Box(Modifier.weight(1f).fillMaxWidth()) {
            when (screen) {
                "Editor" -> CodeEditor(
                    value = editorValue,
                    onValueChange = { next ->
                        editorValue = TextFieldValue(highlightZ(next.text), next.selection, next.composition)
                        files[selectedFile] = next.text
                        status = "Editing " + selectedFile
                    }
                )
                "Projects" -> ProjectManager(
                    projects = projectNames,
                    current = currentProject,
                    onOpen = { openProject(it); screen = "Editor" },
                    onCreate = { projectDialogMode = "create"; dialogValue = ""; showProjectDialog = true },
                    onDelete = { deleteProject(it) },
                    onRename = { old, new ->
                        val clean = new.trim()
                        if (clean.matches(Regex("[A-Za-z0-9_-]{1,48}")) && !File(projectsRoot, clean).exists()) {
                            val from = File(projectsRoot, old)
                            val to = File(projectsRoot, clean)
                            val moved = runCatching {
                                ZIntegrationStore.renameProjectSecrets(context, old, clean)
                                require(from.renameTo(to)) { "Project directory rename failed." }
                            }
                            if (moved.isSuccess) {
                                projectNames = listProjectNames(projectsRoot)
                                if (currentProject == old) currentProject = clean
                                status = "Renamed project"
                            } else {
                                runCatching { ZIntegrationStore.renameProjectSecrets(context, clean, old) }
                                status = moved.exceptionOrNull()?.message ?: "Project rename failed."
                            }
                        } else status = "Invalid or existing project name"
                    }
                )
                "Files" -> ProjectFiles(
                    files = files.keys.sorted(),
                    folders = folders.toList().sorted(),
                    selected = selectedFile,
                    onOpen = { openFile(it) },
                    onNewFile = { dialogValue = ""; showNewFileDialog = true },
                    onNewFolder = { dialogValue = ""; showNewFolderDialog = true },
                    onDeleteFile = { deletePath(it, false) },
                    onDeleteFolder = { deletePath(it, true) },
                    onRenameFile = { renameTarget = it; dialogValue = it; showRenameDialog = true }
                )
                "Preview" -> PreviewScreen(
                    roots = activePage?.elements.orEmpty(),
                    touchBoundIds = activePage?.behavior?.activities?.filter { it.trigger == "pointer touch" }?.map { it.elementId }?.toSet().orEmpty(),
                    runtimeState = runtimeState,
                    runtimeEvents = runtimeEvents,
                    runtimeMessage = runtimeMessage,
                    onElementClick = { elementId -> dispatchPreviewActivity(elementId, "click") },
                    onElementTouch = { elementId -> dispatchPreviewActivity(elementId, "pointer touch") }
                )
                "Debugger" -> DebuggerScreen(
                    liveProject, activePageName, runtimeMessage, runtimeState, runtimeEvents,
                    onReset = {
                        mobileRuntime?.reset()
                        runtimeState = emptyMap()
                        runtimeEvents = emptyList()
                        runtimeMessage = "Runtime state reset."
                        status = "Runtime reset"
                    }
                )
                "Tools" -> ZToolsScreen(
                    context = context,
                    project = liveProject,
                    onExportTarget = { exportBuildBundle(it) },
                    onInstallPackages = { packages ->
                        if (packages.isNotEmpty() && packages.all { it.matches(Regex("[a-z0-9+._-]+")) }) {
                            runTermuxCommand("pkg update -y && pkg install -y " + packages.joinToString(" "), true)
                        } else status = "Invalid SDK package selection"
                    },
                    onOpenKali = { openTermux() },
                    onCheckNetHunter = {
                        runTermuxCommand(
                            "echo '=== DEVICE ==='; getprop ro.product.model; echo '=== KERNEL ==='; uname -a; echo '=== ROOT ==='; if command -v su >/dev/null 2>&1; then su -c id 2>&1 || echo 'su exists but root authorization unavailable'; else echo 'No su binary'; fi; echo '=== NETHUNTER ==='; if command -v nethunter >/dev/null 2>&1; then nethunter -r -- uname -a 2>&1 || echo 'Rootless Kali exists; privileged NetHunter access unavailable'; else echo 'NetHunter rootfs not installed'; fi; echo '=== END ==='",
                            true
                        )
                    },
                    onImportPlugin = { importPlugin.launch(arrayOf("application/zip", "application/octet-stream")) }
                )
                "Terminal" -> TerminalScreen(
                    projectDir = projectDir,
                    onOpenTermux = { openTermux() },
                    onInstallKali = { installKaliRootless() },
                    onOpenKaliGuide = {
                        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://www.kali.org/docs/nethunter/nethunter-rootless/")))
                    }
                )
                else -> ProblemsScreen(issues, checkedFile, editorText) { checkCurrentFile() }
            }
        }

        Surface(color = Panel) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 13.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(7.dp).background(if (issues.isEmpty()) Green else Red, RoundedCornerShape(50)))
                Spacer(Modifier.width(7.dp))
                Text(status, color = TextMuted, fontSize = 10.sp, modifier = Modifier.weight(1f))
                Text(files.size.toString() + " FILES", color = TextMuted, fontSize = 10.sp)
            }
        }

        NavigationBar(containerColor = Panel, tonalElevation = 0.dp) {
            val items = listOf(
                Triple("Editor", Icons.Default.Code, "Code"),
                Triple("Files", Icons.Default.Folder, "Files"),
                Triple("Preview", Icons.Default.Visibility, "Preview"),
                Triple("Terminal", Icons.Default.Terminal, "Terminal"),
                Triple("Problems", Icons.Default.BugReport, "Check"),
                Triple("Debugger", Icons.Default.PlayArrow, "Debug"),
                Triple("Tools", Icons.Default.MoreVert, "Tools")
            )
            items.forEach { item ->
                NavigationBarItem(
                    selected = screen == item.first,
                    onClick = {
                        if (item.first == "Problems") checkCurrentFile() else screen = item.first
                    },
                    icon = { Icon(item.second, contentDescription = item.first) },
                    label = { Text(item.third, fontSize = 9.sp) }
                )
            }
        }
    }

    if (showProjectDialog) {
        val createMode = projectDialogMode == "create"
        AlertDialog(
            onDismissRequest = { showProjectDialog = false; dialogValue = "" },
            title = { Text(if (createMode) "Create project" else "Manage projects") },
            text = {
                if (createMode) {
                    OutlinedTextField(value = dialogValue, onValueChange = { dialogValue = it },
                        singleLine = true, label = { Text("Project name") })
                } else {
                    Column(Modifier.heightIn(max = 360.dp).verticalScroll(rememberScrollState())) {
                        projectNames.forEach { name ->
                            Row(Modifier.fillMaxWidth().padding(vertical = 5.dp), verticalAlignment = Alignment.CenterVertically) {
                                Text(name, color = TextMain, modifier = Modifier.weight(1f))
                                TextButton(onClick = { openProject(name); showProjectDialog = false; screen = "Editor" }) { Text("Open") }
                                TextButton(onClick = { deleteProject(name) }) { Text("Delete", color = Red) }
                            }
                        }
                        OutlinedTextField(value = dialogValue, onValueChange = { dialogValue = it }, singleLine = true,
                            label = { Text("New project name") })
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    if (dialogValue.isNotBlank()) createProject(dialogValue)
                    showProjectDialog = false
                    dialogValue = ""
                    screen = "Editor"
                }) { Text(if (createMode) "Create" else "Done") }
            },
            dismissButton = { TextButton(onClick = { showProjectDialog = false; dialogValue = "" }) { Text("Cancel") } }
        )
    }

    if (showNewFileDialog || showNewFolderDialog || showRenameDialog) {
        val title = when {
            showNewFileDialog -> "New Z file (e.g. src/home.z)"
            showNewFolderDialog -> "New folder (e.g. src/components)"
            else -> "Rename file"
        }
        AlertDialog(
            onDismissRequest = { showNewFileDialog = false; showNewFolderDialog = false; showRenameDialog = false },
            title = { Text(title) },
            text = {
                OutlinedTextField(value = dialogValue, onValueChange = { dialogValue = it }, singleLine = true,
                    label = { Text("Relative path") })
            },
            confirmButton = {
                TextButton(onClick = {
                    when {
                        showNewFileDialog -> addFile(dialogValue)
                        showNewFolderDialog -> addFolder(dialogValue)
                        showRenameDialog -> renameFile(renameTarget, dialogValue)
                    }
                    showNewFileDialog = false; showNewFolderDialog = false; showRenameDialog = false
                    dialogValue = ""
                }) { Text("Save") }
            },
            dismissButton = { TextButton(onClick = {
                showNewFileDialog = false; showNewFolderDialog = false; showRenameDialog = false
            }) { Text("Cancel") } }
        )
    }
}

@Composable
private fun CodeEditor(value: TextFieldValue, onValueChange: (TextFieldValue) -> Unit) {
    val completions = remember(value.text, value.selection.end) { completionsFor(value.text, value.selection.end) }
    Column(Modifier.fillMaxSize().background(Color(0xFF10141E))) {
        Row(Modifier.fillMaxWidth().background(Panel).padding(horizontal = 13.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Z SOURCE", color = Accent, fontSize = 10.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.weight(1f))
            Text("Syntax colors  •  Auto-complete", color = TextMuted, fontSize = 9.sp)
        }
        if (completions.isNotEmpty()) {
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 7.dp, vertical = 4.dp)) {
                completions.forEach { completion ->
                    Surface(color = Panel2, shape = RoundedCornerShape(8.dp),
                        modifier = Modifier.padding(horizontal = 3.dp).clickable {
                            val start = value.text.substring(0, value.selection.start).lastIndexOf('\n') + 1
                            val end = value.selection.start
                            val updated = value.text.substring(0, start) + completion + value.text.substring(end)
                            val cursor = start + completion.length
                            onValueChange(TextFieldValue(highlightZ(updated), androidx.compose.ui.text.TextRange(cursor)))
                        }) {
                        Text(completion.trimEnd(), color = Blue, fontSize = 10.sp, modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp))
                    }
                }
            }
        }
        Row(Modifier.fillMaxSize().padding(top = 5.dp)) {
            val lineCount = value.text.count { it == '\n' } + 1
            Column(Modifier.width(39.dp).fillMaxHeight().verticalScroll(rememberScrollState()).padding(end = 7.dp),
                horizontalAlignment = Alignment.End) {
                repeat(lineCount) { index ->
                    Text((index + 1).toString(), color = Color(0xFF59647A), fontSize = 12.sp,
                        fontFamily = FontFamily.Monospace, modifier = Modifier.height(22.sp.value.dp))
                }
            }
            BasicTextField(
                value = value,
                onValueChange = { next ->
                    val insertedNewline = next.text.length == value.text.length + 1 &&
                        next.selection.start > 0 && next.text.getOrNull(next.selection.start - 1) == '\n'
                    if (insertedNewline) {
                        val beforeCursor = next.text.substring(0, next.selection.start - 1)
                        val previousLine = beforeCursor.substringAfterLast('\n')
                        val baseIndent = previousLine.takeWhile { it == ' ' || it == '\t' }
                        val opensElement = Regex("^[A-Za-z][A-Za-z0-9]*\\.+$").matches(previousLine.trim())
                        val indent = baseIndent + if (opensElement) "  " else ""
                        val updated = next.text.substring(0, next.selection.start) + indent +
                            next.text.substring(next.selection.start)
                        val cursor = next.selection.start + indent.length
                        onValueChange(TextFieldValue(highlightZ(updated), androidx.compose.ui.text.TextRange(cursor)))
                    } else onValueChange(next)
                },
                modifier = Modifier.fillMaxSize().padding(end = 10.dp),
                textStyle = TextStyle(color = TextMain, fontSize = 13.sp, lineHeight = 22.sp, fontFamily = FontFamily.Monospace),
                cursorBrush = androidx.compose.ui.graphics.SolidColor(Accent),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, imeAction = ImeAction.Default),
                decorationBox = { inner ->
                    Box(Modifier.fillMaxSize()) {
                        if (value.text.isEmpty()) Text("Write Z code here…", color = TextMuted, fontFamily = FontFamily.Monospace, fontSize = 13.sp)
                        inner()
                    }
                }
            )
        }
    }
}

@Composable
private fun ProjectManager(
    projects: List<String>,
    current: String,
    onOpen: (String) -> Unit,
    onCreate: () -> Unit,
    onDelete: (String) -> Unit,
    onRename: (String, String) -> Unit
) {
    var renameName by remember { mutableStateOf("") }
    var renameTarget by remember { mutableStateOf("") }
    var renameDialog by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize().padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Project Workspace", color = TextMain, fontSize = 19.sp, fontWeight = FontWeight.Bold)
                Text("Create and switch between independent projects", color = TextMuted, fontSize = 11.sp)
            }
            Button(onClick = onCreate) { Icon(Icons.Default.Add, null); Text("New") }
        }
        Spacer(Modifier.height(12.dp))
        projects.forEach { project ->
            Surface(color = if (project == current) Panel2 else Panel, shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.Folder, null, tint = Accent)
                    Spacer(Modifier.width(10.dp))
                    Column(Modifier.weight(1f)) {
                        Text(project, color = TextMain, fontWeight = FontWeight.SemiBold)
                        Text(if (project == current) "Current project" else "Local workspace", color = TextMuted, fontSize = 10.sp)
                    }
                    TextButton(onClick = { onOpen(project) }) { Text("Open") }
                    IconButton(onClick = { renameTarget = project; renameName = project; renameDialog = true }) { Icon(Icons.Default.Edit, null, tint = TextMuted) }
                    IconButton(onClick = { onDelete(project) }) { Icon(Icons.Default.Delete, null, tint = Red) }
                }
            }
        }
    }
    if (renameDialog) {
        AlertDialog(onDismissRequest = { renameDialog = false }, title = { Text("Rename project") },
            text = { OutlinedTextField(value = renameName, onValueChange = { renameName = it }, singleLine = true) },
            confirmButton = { TextButton(onClick = { onRename(renameTarget, renameName); renameDialog = false }) { Text("Rename") } },
            dismissButton = { TextButton(onClick = { renameDialog = false }) { Text("Cancel") } })
    }
}

@Composable
private fun ProjectFiles(
    files: List<String>,
    folders: List<String>,
    selected: String,
    onOpen: (String) -> Unit,
    onNewFile: () -> Unit,
    onNewFolder: () -> Unit,
    onDeleteFile: (String) -> Unit,
    onDeleteFolder: (String) -> Unit,
    onRenameFile: (String) -> Unit
) {
    Column(Modifier.fillMaxSize().padding(14.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("File Explorer", color = TextMain, fontSize = 19.sp, fontWeight = FontWeight.Bold)
                Text("Folders, nested files and project source", color = TextMuted, fontSize = 11.sp)
            }
            IconButton(onClick = onNewFolder) { Icon(Icons.Default.CreateNewFolder, null, tint = Accent) }
            IconButton(onClick = onNewFile) { Icon(Icons.Default.Add, null, tint = Accent) }
        }
        Divider(color = Color(0xFF293044))
        LazyColumn(Modifier.fillMaxSize()) {
            items(folders, key = { "dir:" + it }) { folder ->
                Row(Modifier.fillMaxWidth().padding(start = (8 + folder.count { it == '/' } * 12).dp, top = 4.dp, bottom = 4.dp),
                    verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.Folder, null, tint = Color(0xFFE8B866), modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(folder, color = TextMuted, fontSize = 12.sp, modifier = Modifier.weight(1f))
                    IconButton(onClick = { onDeleteFolder(folder) }, modifier = Modifier.size(32.dp)) {
                        Icon(Icons.Default.Delete, null, tint = Red, modifier = Modifier.size(15.dp))
                    }
                }
            }
            items(files, key = { "file:" + it }) { path ->
                Row(Modifier.fillMaxWidth().background(if (path == selected) Panel2 else Color.Transparent,
                    RoundedCornerShape(8.dp)).clickable { onOpen(path) }
                    .padding(start = (8 + path.count { it == '/' } * 12).dp, end = 4.dp, top = 3.dp, bottom = 3.dp),
                    verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.Code, null, tint = if (path == selected) Accent else Blue, modifier = Modifier.size(17.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(path, color = if (path == selected) TextMain else TextMuted, fontSize = 12.sp, modifier = Modifier.weight(1f))
                    if (path.substringAfterLast('/').equals("secrets.z", true)) {
                        Text(if (path == "secrets.z") "KEYSTORE" else "MOVE TO ROOT",
                            color = if (path == "secrets.z") Green else Color(0xFFFFC078), fontSize = 8.sp, fontWeight = FontWeight.Bold)
                    } else {
                        IconButton(onClick = { onRenameFile(path) }, modifier = Modifier.size(30.dp)) {
                            Icon(Icons.Default.Edit, null, tint = TextMuted, modifier = Modifier.size(14.dp))
                        }
                    }
                    IconButton(onClick = { onDeleteFile(path) }, modifier = Modifier.size(30.dp)) {
                        Icon(Icons.Default.Delete, null, tint = Red, modifier = Modifier.size(14.dp))
                    }
                }
            }
        }
    }
}

@Composable
private fun TerminalScreen(projectDir: File, onOpenTermux: () -> Unit, onInstallKali: () -> Unit, onOpenKaliGuide: () -> Unit) {
    val context = androidx.compose.ui.platform.LocalContext.current
    var command by remember { mutableStateOf("") }
    var output by remember { mutableStateOf("Z Studio local shell\nAndroid app process • project directory as initial working folder\nType help for basic commands.\n") }
    var busy by remember { mutableStateOf(false) }
    var workingDir by remember(projectDir) { mutableStateOf(projectDir.canonicalFile) }
    val scope = rememberCoroutineScope()

    fun runCommand() {
        val raw = command.trim()
        if (raw.isEmpty() || busy) return
        command = ""
        output += "\n$ " + raw + "\n"
        scope.launch {
            busy = true
            try {
                val result = withContext(Dispatchers.IO) {
                    when {
                        raw == "help" -> "Commands: pwd, ls, cd PATH, cat FILE, mkdir NAME, touch FILE, echo TEXT, uname, clear\nThis is Android's app-process shell, not Kali Linux or a filesystem jail."
                        raw == "clear" -> "__CLEAR__"
                        raw == "pwd" -> workingDir.absolutePath
                        raw == "uname" -> "Android " + android.os.Build.VERSION.RELEASE + " (" + android.os.Build.SUPPORTED_ABIS.firstOrNull().orEmpty() + ")"
                        raw == "cd" || raw.startsWith("cd ") -> {
                            val target = raw.removePrefix("cd").trim().ifEmpty { projectDir.absolutePath }
                            val next = if (File(target).isAbsolute) File(target) else File(workingDir, target)
                            val canonical = next.canonicalFile
                            if ((canonical.path == projectDir.canonicalPath || canonical.path.startsWith(projectDir.canonicalPath + File.separator)) && canonical.isDirectory) {
                                workingDir = canonical
                                "Changed directory to " + canonical.relativeTo(projectDir).invariantSeparatorsPath
                            } else "cd: directory not found or outside current project"
                        }
                        else -> {
                            val outputFile = File(context.cacheDir, "zstudio-terminal-" + System.nanoTime() + ".txt")
                            try {
                                val process = ProcessBuilder("/system/bin/sh", "-c", raw)
                                    .directory(workingDir)
                                    .redirectErrorStream(true)
                                    .redirectOutput(outputFile)
                                    .start()
                                val ended = process.waitFor(12, TimeUnit.SECONDS)
                                if (!ended) {
                                    process.destroyForcibly()
                                    "Command timed out after 12 seconds."
                                } else {
                                    val resultText = runCatching { outputFile.readText().take(12000) }.getOrDefault("")
                                    resultText.ifBlank { "Process exited with code " + process.exitValue() }
                                }
                            } finally {
                                outputFile.delete()
                            }
                        }
                    }
                }
                output = if (result == "__CLEAR__") "" else (output + result + "\n").takeLast(24000)
            } catch (error: Exception) {
                output += (error.message ?: "Command failed") + "\n"
            } finally {
                busy = false
            }
        }
    }

    Column(Modifier.fillMaxSize().padding(12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Integrated Terminal", color = TextMain, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                Text(workingDir.relativeTo(projectDir).invariantSeparatorsPath.let { if (it.isBlank()) "/" else "/" + it },
                    color = Green, fontSize = 10.sp)
            }
            OutlinedButton(onClick = onOpenTermux, contentPadding = PaddingValues(horizontal = 9.dp, vertical = 5.dp)) {
                Icon(Icons.Default.Terminal, null, modifier = Modifier.size(15.dp)); Text("Termux / Kali", fontSize = 10.sp)
            }
        }
        Spacer(Modifier.height(8.dp))
        Surface(color = Color(0xFF06090E), shape = RoundedCornerShape(10.dp), modifier = Modifier.weight(1f).fillMaxWidth()) {
            Text(output, color = Color(0xFFB8E6C9), fontFamily = FontFamily.Monospace, fontSize = 11.sp,
                modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(10.dp))
        }
        Spacer(Modifier.height(8.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            BasicTextField(
                value = command,
                onValueChange = { command = it },
                modifier = Modifier.weight(1f).background(Panel2, RoundedCornerShape(9.dp)).padding(12.dp),
                textStyle = TextStyle(color = TextMain, fontFamily = FontFamily.Monospace, fontSize = 12.sp),
                singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                keyboardActions = KeyboardActions(onSend = { runCommand() }),
                cursorBrush = androidx.compose.ui.graphics.SolidColor(Accent),
                decorationBox = { inner ->
                    Box {
                        if (command.isEmpty()) Text("command…", color = TextMuted, fontSize = 12.sp)
                        inner()
                    }
                }
            )
            Spacer(Modifier.width(7.dp))
            Button(onClick = { runCommand() }, enabled = !busy) {
                if (busy) Text("…") else Icon(Icons.Default.PlayArrow, "Run")
            }
        }
        Spacer(Modifier.height(8.dp))
        Surface(color = Color(0xFF30291C), shape = RoundedCornerShape(9.dp), modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.padding(10.dp)) {
                Text("Kali Linux environment", color = Color(0xFFFFD28A), fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                Text("Kali rootfs is not bundled inside this APK. Open Termux and use the official NetHunter Rootless setup to install Kali with PRoot.",
                    color = Color(0xFFD8CBAF), fontSize = 10.sp)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    TextButton(onClick = onInstallKali, contentPadding = PaddingValues(0.dp)) {
                        Text("Install Kali Rootless", color = Color(0xFFFFD28A), fontSize = 10.sp)
                    }
                    Spacer(Modifier.width(10.dp))
                    TextButton(onClick = onOpenKaliGuide, contentPadding = PaddingValues(0.dp)) {
                        Text("Official guide", color = Blue, fontSize = 10.sp)
                    }
                }
            }
        }
    }
}

@Composable
private fun PreviewScreen(
    roots: List<ZMobileElement>,
    touchBoundIds: Set<String>,
    runtimeState: Map<String, String>,
    runtimeEvents: List<ZRuntimeEvent>,
    runtimeMessage: String,
    onElementClick: (String) -> Unit,
    onElementTouch: (String) -> Unit
) {
    Column(Modifier.fillMaxSize().padding(14.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Z Runtime Preview", color = TextMain, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                Text("Compiled project • interactive click bindings", color = TextMuted, fontSize = 11.sp)
            }
            Text(if (roots.isEmpty()) "No page" else "RUN", color = Green, fontSize = 10.sp, fontWeight = FontWeight.Bold)
        }
        Spacer(Modifier.height(10.dp))
        Surface(color = Color(0xFF090B10), shape = RoundedCornerShape(20.dp), modifier = Modifier.weight(1f).fillMaxWidth()) {
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(12.dp)) {
                roots.forEach { PreviewNode(it, touchBoundIds, onElementClick, onElementTouch) }
                if (roots.isEmpty()) Text("No compiled elements. Check the current page.", color = TextMuted, modifier = Modifier.padding(14.dp))
            }
        }
        Spacer(Modifier.height(8.dp))
        Surface(color = Panel, shape = RoundedCornerShape(10.dp), modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.padding(10.dp)) {
                Text(runtimeMessage, color = TextMain, fontSize = 11.sp)
                if (runtimeState.isNotEmpty()) Text("State: " + runtimeState.entries.joinToString { it.key + "=" + it.value }, color = Green, fontSize = 10.sp)
                runtimeEvents.takeLast(3).forEach { Text(it.message, color = if (it.status == "error") Red else TextMuted, fontSize = 10.sp) }
            }
        }
    }
}

@Composable
private fun PreviewNode(node: ZMobileElement, touchBoundIds: Set<String>, onElementClick: (String) -> Unit, onElementTouch: (String) -> Unit) {
    val tag = node.name.lowercase()
    val text = node.property("text") ?: node.property("placeholder") ?: ""
    val id = node.property("id")
    val padding = node.property("padding")?.filter { it.isDigit() }?.toIntOrNull()?.coerceIn(0, 40) ?: 8
    val radius = node.property("border radius")?.filter { it.isDigit() }?.toIntOrNull()?.coerceIn(0, 40) ?: 8
    val bg = parseColorOr(node.property("background"), Color.Transparent)
    val fg = parseColorOr(node.property("color"), TextMain)
    val isText = tag in listOf("h1", "h2", "h3", "p", "text", "label", "span")
    when {
        isText -> Text(text.ifBlank { tag }, color = fg,
            fontSize = (node.property("font size")?.filter { it.isDigit() }?.toIntOrNull() ?: if (tag == "h1") 23 else 14).coerceIn(10, 32).sp,
            fontWeight = if (tag.startsWith("h")) FontWeight.Bold else FontWeight.Normal,
            modifier = Modifier.fillMaxWidth().padding(padding.dp).then(
                if (id != null && id in touchBoundIds) Modifier.clickable { onElementTouch(id) } else Modifier
            ))
        tag == "button" -> Button(
            onClick = { id?.let { elementId ->
                onElementClick(elementId)
                if (elementId in touchBoundIds) onElementTouch(elementId)
            } },
            modifier = Modifier.fillMaxWidth().padding(padding.dp), shape = RoundedCornerShape(radius.dp)
        ) { Text(text.ifBlank { "Button" }, color = fg) }
        tag == "input" -> OutlinedTextField(
            value = "",
            onValueChange = {},
            enabled = false,
            placeholder = { Text(text.ifBlank { "Input field" }) },
            modifier = Modifier.fillMaxWidth().padding(padding.dp)
        )
        tag in listOf("image", "img", "video", "audio") -> Surface(color = Panel2, shape = RoundedCornerShape(radius.dp),
            modifier = Modifier.fillMaxWidth().padding(padding.dp).height(76.dp)) {
            Box(contentAlignment = Alignment.Center) { Text(tag.uppercase() + " PREVIEW", color = TextMuted, fontSize = 11.sp) }
        }
        else -> Column(Modifier.fillMaxWidth().padding(vertical = 3.dp).background(bg, RoundedCornerShape(radius.dp))
            .border(1.dp, Color(0x223D4960), RoundedCornerShape(radius.dp))
            .then(if (id != null && id in touchBoundIds) Modifier.clickable { onElementTouch(id) } else Modifier)
            .padding(padding.dp)) {
            if (text.isNotBlank()) Text(text, color = fg, fontSize = 13.sp)
            node.children.forEach { PreviewNode(it, touchBoundIds, onElementClick, onElementTouch) }
        }
    }
}

@Composable
private fun DebuggerScreen(
    project: ZMobileProjectResult,
    page: String,
    message: String,
    state: Map<String, String>,
    events: List<ZRuntimeEvent>,
    onReset: () -> Unit
) {
    Column(Modifier.fillMaxSize().padding(14.dp).verticalScroll(rememberScrollState())) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Z Debugger", color = TextMain, fontSize = 19.sp, fontWeight = FontWeight.Bold)
                Text("Project: " + project.pages.size + " pages • Active: " + page, color = TextMuted, fontSize = 11.sp)
            }
            OutlinedButton(onClick = onReset) { Text("Reset runtime") }
        }
        Spacer(Modifier.height(10.dp))
        Surface(color = if (project.ok) Color(0xFF123126) else Color(0xFF321C27), shape = RoundedCornerShape(10.dp), modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.padding(11.dp)) {
                Text(if (project.ok) "Compiler: OK" else "Compiler: " + project.diagnostics.size + " diagnostic(s)",
                    color = if (project.ok) Green else Red, fontWeight = FontWeight.SemiBold)
                Text(message, color = TextMuted, fontSize = 11.sp)
            }
        }
        Spacer(Modifier.height(10.dp))
        Text("Runtime state", color = TextMain, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
        if (state.isEmpty()) Text("No state values yet.", color = TextMuted, fontSize = 11.sp)
        state.forEach { (key, value) -> Text(key + " = " + value, color = Green, fontFamily = FontFamily.Monospace, fontSize = 11.sp) }
        Spacer(Modifier.height(10.dp))
        Text("Execution trace", color = TextMain, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
        if (events.isEmpty()) Text("Run a click-bound element in Preview to record an execution trace.", color = TextMuted, fontSize = 11.sp)
        events.forEach { event ->
            Text("#" + event.step + "  " + event.task + "  " + event.message,
                color = if (event.status == "error") Red else TextMuted, fontFamily = FontFamily.Monospace, fontSize = 10.sp)
        }
        Spacer(Modifier.height(10.dp))
        Text("Compiler diagnostics", color = TextMain, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
        project.diagnostics.take(100).forEach { diagnostic ->
            Text(diagnostic.file + ":" + diagnostic.line + "  " + diagnostic.code + "  " + diagnostic.message,
                color = if (diagnostic.severity == "error") Red else Color(0xFFFFC078), fontSize = 10.sp)
        }
    }
}

@Composable
private fun ProblemsScreen(issues: List<ZIssue>, file: String, source: String, onCheck: () -> Unit) {
    Column(Modifier.fillMaxSize().padding(14.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Diagnostics", color = TextMain, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                Text(if (file.isBlank()) "Current file has not been checked" else file, color = TextMuted, fontSize = 11.sp)
            }
            Button(onClick = onCheck) { Text("Check") }
        }
        Spacer(Modifier.height(10.dp))
        if (file.isNotBlank() && issues.isEmpty()) {
            Surface(color = Color(0xFF123126), shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(13.dp)) {
                    Text("✓  No structural syntax errors found", color = Green, fontWeight = FontWeight.SemiBold)
                    Text("The current Android checker validates tag nesting and statement punctuation. It is not the full Z compiler/runtime.",
                        color = Color(0xFFB8D9CC), fontSize = 10.sp)
                }
            }
        } else issues.forEach { issue ->
            Surface(color = Color(0xFF321C27), shape = RoundedCornerShape(9.dp), modifier = Modifier.fillMaxWidth().padding(vertical = 3.dp)) {
                Row(Modifier.padding(10.dp), verticalAlignment = Alignment.Top) {
                    Text("L" + issue.line, color = Red, fontWeight = FontWeight.Bold, fontSize = 11.sp)
                    Spacer(Modifier.width(9.dp))
                    Text(issue.message, color = TextMain, fontSize = 11.sp)
                }
            }
        }
        Spacer(Modifier.height(16.dp))
        Text("Current source snapshot", color = TextMuted, fontSize = 10.sp)
        Text(source.take(1600), color = TextMuted, fontFamily = FontFamily.Monospace, fontSize = 10.sp)
    }
}

private fun parseColorOr(raw: String?, fallback: Color): Color {
    if (raw.isNullOrBlank()) return fallback
    return runCatching {
        val value = raw.trim()
        if (value.startsWith("#")) Color(android.graphics.Color.parseColor(value))
        else when (value.lowercase()) {
            "white" -> Color.White
            "black" -> Color.Black
            "red" -> Color.Red
            "blue" -> Color.Blue
            "green" -> Color.Green
            "yellow" -> Color.Yellow
            "purple" -> Color(0xFF800080)
            else -> fallback
        }
    }.getOrDefault(fallback)
}

private fun parsePreviewTree(source: String): List<ZNode> {
    val roots = mutableListOf<ZNode>()
    val stack = mutableListOf<ZNode>()
    val tagPattern = Regex("^([A-Za-z][A-Za-z0-9]*)(\\.+)$")
    val propertyPattern = Regex("^([A-Za-z][A-Za-z ]*):\\s*(.*)\\.$")
    source.lines().forEach { raw ->
        val line = raw.trim()
        if (line.isBlank() || line.startsWith("//")) return@forEach
        val tag = tagPattern.matchEntire(line)
        if (tag != null) {
            val name = tag.groupValues[1]
            val depth = tag.groupValues[2].length
            val current = stack.lastOrNull()
            if (current != null && current.name == name && current.depth == depth) stack.removeAt(stack.lastIndex)
            else {
                val node = ZNode(name, depth)
                if (current == null) roots.add(node) else current.children.add(node)
                stack.add(node)
            }
            return@forEach
        }
        val property = propertyPattern.matchEntire(line)
        if (property != null && stack.isNotEmpty()) {
            stack.last().props[property.groupValues[1].trim().lowercase()] = property.groupValues[2].trim().trim('"', '\'')
        }
    }
    return roots
}

private fun validateZStructure(source: String): List<ZIssue> {
    val problems = mutableListOf<ZIssue>()
    val stack = mutableListOf<Pair<String, Int>>()
    val tagPattern = Regex("^([A-Za-z][A-Za-z0-9]*)(\\.+)$")
    val propertyPattern = Regex("^[A-Za-z][A-Za-z ]*:\\s*.*\\.$")
    source.lines().forEachIndexed { index, raw ->
        val line = raw.trim()
        val lineNumber = index + 1
        if (line.isBlank() || line.startsWith("//")) return@forEachIndexed
        val tag = tagPattern.matchEntire(line)
        if (tag != null) {
            val name = tag.groupValues[1]
            val depth = tag.groupValues[2].length
            val current = stack.lastOrNull()
            if (current != null && current.second == depth) {
                if (current.first == name) stack.removeAt(stack.lastIndex)
                else problems.add(ZIssue(lineNumber, "Mismatched closing tag '" + name + "'; expected '" + current.first + "'."))
            } else if (current != null && depth >= current.second) {
                problems.add(ZIssue(lineNumber, "A child element must use fewer dots than its parent."))
            } else stack.add(name to depth)
            return@forEachIndexed
        }
        if (propertyPattern.matches(line)) return@forEachIndexed
        problems.add(ZIssue(lineNumber, "Invalid Z statement or missing final period."))
    }
    stack.asReversed().forEach { (name, _) ->
        problems.add(ZIssue(source.lines().size.coerceAtLeast(1), "Unclosed element '" + name + "'."))
    }
    return problems
}

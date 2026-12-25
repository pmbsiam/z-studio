package com.pmbsiam.zstudio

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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.BugReport
import androidx.compose.material.icons.filled.Code
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Folder
import androidx.compose.material.icons.filled.FolderOpen
import androidx.compose.material.icons.filled.Save
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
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
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import java.io.File

private val Bg = Color(0xFF0B0D14)
private val Panel = Color(0xFF141824)
private val Panel2 = Color(0xFF1B2130)
private val Accent = Color(0xFF8B75FF)
private val TextMain = Color(0xFFF1F2FA)
private val TextMuted = Color(0xFF929AAF)
private val Green = Color(0xFF62D6A5)
private val Red = Color(0xFFFF7888)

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

private data class ZIssue(val line: Int, val message: String)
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
                primary = Accent,
                background = Bg,
                surface = Panel,
                onBackground = TextMain,
                onSurface = TextMain
            )) { ZStudioApp() }
        }
    }
}

@Composable
private fun ZStudioApp() {
    val context = androidx.compose.ui.platform.LocalContext.current
    val projectDir = remember { File(context.filesDir, "projects/Default") }
    val files = remember {
        mutableStateMapOf<String, String>().apply {
            val saved = projectDir.listFiles()?.filter { it.isFile && it.extension.equals("z", true) }
                ?.sortedBy { it.name } ?: emptyList()
            saved.forEach { put(it.name, runCatching { it.readText() }.getOrDefault("")) }
            if (isEmpty()) put("index.z", STARTER)
        }
    }
    var selectedFile by remember { mutableStateOf(files.keys.firstOrNull() ?: "index.z") }
    var editorText by remember { mutableStateOf(files[selectedFile] ?: STARTER) }
    var screen by remember { mutableStateOf("Editor") }
    var showNewFile by remember { mutableStateOf(false) }
    var newFileName by remember { mutableStateOf("home.z") }
    var issues by remember { mutableStateOf<List<ZIssue>>(emptyList()) }
    var checkedFile by remember { mutableStateOf("") }
    var status by remember { mutableStateOf("Ready") }

    LaunchedEffect(files.toMap()) {
        delay(250)
        runCatching {
            projectDir.mkdirs()
            files.forEach { (name, body) ->
                if (name.endsWith(".z", true)) File(projectDir, name).writeText(body)
            }
        }
    }

    val openFile = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) runCatching {
            val name = (uri.lastPathSegment ?: "imported.z").substringAfterLast('/').substringAfterLast(':')
                .let { if (it.endsWith(".z", true)) it else "$it.z" }
            val body = context.contentResolver.openInputStream(uri)?.bufferedReader()?.use { it.readText() }
                ?: error("Could not read selected file")
            files[name] = body
            selectedFile = name
            editorText = body
            status = "Imported $name"
            Toast.makeText(context, "Imported $name", Toast.LENGTH_SHORT).show()
        }.onFailure {
            Toast.makeText(context, it.message ?: "Import failed", Toast.LENGTH_LONG).show()
        }
    }
    val exportFile = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/plain")) { uri ->
        if (uri != null) runCatching {
            context.contentResolver.openOutputStream(uri)?.bufferedWriter()?.use { it.write(editorText) }
                ?: error("Could not write the selected destination")
            status = "Exported $selectedFile"
            Toast.makeText(context, "File exported", Toast.LENGTH_SHORT).show()
        }.onFailure {
            Toast.makeText(context, it.message ?: "Export failed", Toast.LENGTH_LONG).show()
        }
    }

    fun selectFile(name: String) {
        selectedFile = name
        editorText = files[name].orEmpty()
        screen = "Editor"
        status = "Opened $name"
    }
    fun checkCurrentFile() {
        files[selectedFile] = editorText
        issues = validateZStructure(editorText)
        checkedFile = selectedFile
        status = if (issues.isEmpty()) "No structural errors found" else issues.size.toString() + " issue(s) found"
        screen = "Output"
    }

    Column(Modifier.fillMaxSize().background(Bg)) {
        Row(
            Modifier.fillMaxWidth().background(Panel).padding(horizontal = 16.dp, vertical = 13.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(Modifier.size(36.dp).background(Accent, RoundedCornerShape(11.dp)), contentAlignment = Alignment.Center) {
                Text("Z", color = Color.White, fontSize = 23.sp, fontWeight = FontWeight.Black)
            }
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text("Z Studio", color = TextMain, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                Text("Z Language IDE", color = TextMuted, fontSize = 11.sp)
            }
            IconButton(onClick = { openFile.launch(arrayOf("text/plain", "application/octet-stream")) }) {
                Icon(Icons.Default.FolderOpen, contentDescription = "Import .z file", tint = TextMuted)
            }
            IconButton(onClick = {
                files[selectedFile] = editorText
                status = "Saved on this device"
                Toast.makeText(context, "Saved on this device", Toast.LENGTH_SHORT).show()
            }) {
                Icon(Icons.Default.Save, contentDescription = "Save", tint = Green)
            }
        }

        Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("PROJECT", color = TextMuted, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                Text("Default Project", color = TextMain, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
            }
            OutlinedButton(onClick = { exportFile.launch(selectedFile) }, contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp)) {
                Text("Export", fontSize = 12.sp)
            }
            Spacer(Modifier.width(7.dp))
            Button(onClick = { checkCurrentFile() }, contentPadding = PaddingValues(horizontal = 12.dp, vertical = 7.dp)) {
                Icon(Icons.Default.BugReport, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(5.dp))
                Text("Check", fontSize = 12.sp)
            }
        }

        Row(
            Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            files.keys.sorted().forEach { name ->
                val selected = name == selectedFile
                Surface(
                    color = if (selected) Panel2 else Bg,
                    shape = RoundedCornerShape(topStart = 9.dp, topEnd = 9.dp),
                    modifier = Modifier.padding(end = 4.dp).clickable { selectFile(name) }
                ) {
                    Text(name, color = if (selected) TextMain else TextMuted, fontSize = 12.sp,
                        modifier = Modifier.padding(horizontal = 13.dp, vertical = 9.dp))
                }
            }
        }

        Box(Modifier.weight(1f).fillMaxWidth()) {
            when (screen) {
                "Editor" -> CodeEditor(editorText, onTextChange = {
                    editorText = it
                    files[selectedFile] = it
                    status = "Editing $selectedFile"
                })
                "Preview" -> PreviewScreen(editorText)
                "Files" -> FilesScreen(
                    names = files.keys.sorted(),
                    selected = selectedFile,
                    onSelect = { selectFile(it) },
                    onAdd = { newFileName = "page" + (files.size + 1) + ".z"; showNewFile = true },
                    onDelete = { name ->
                        if (name != "index.z" && files.size > 1) {
                            files.remove(name)
                            if (selectedFile == name) selectFile(files.keys.first())
                            status = "Deleted $name"
                        } else status = "Keep at least index.z in the project"
                    },
                    onImport = { openFile.launch(arrayOf("text/plain", "application/octet-stream")) }
                )
                else -> OutputScreen(issues, checkedFile)
            }
        }

        Surface(color = Panel) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 7.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(7.dp).background(if (issues.isEmpty()) Green else Red, RoundedCornerShape(50)))
                Spacer(Modifier.width(7.dp))
                Text(status, color = TextMuted, fontSize = 11.sp, modifier = Modifier.weight(1f))
                Text("Z  •  " + files.size + " FILES", color = TextMuted, fontSize = 10.sp)
            }
        }

        NavigationBar(containerColor = Panel, tonalElevation = 0.dp) {
            listOf(
                Triple("Editor", Icons.Default.Code, "Code"),
                Triple("Preview", Icons.Default.Visibility, "Preview"),
                Triple("Files", Icons.Default.Folder, "Files"),
                Triple("Output", Icons.Default.BugReport, "Output")
            ).forEach { item ->
                NavigationBarItem(
                    selected = screen == item.first,
                    onClick = {
                        if (item.first == "Output" && checkedFile.isEmpty()) checkCurrentFile()
                        else screen = item.first
                    },
                    icon = { Icon(item.second, contentDescription = item.first) },
                    label = { Text(item.third, fontSize = 10.sp) }
                )
            }
        }
    }

    if (showNewFile) {
        AlertDialog(
            onDismissRequest = { showNewFile = false },
            title = { Text("Create Z file") },
            text = {
                OutlinedTextField(value = newFileName, onValueChange = { newFileName = it }, singleLine = true, label = { Text("File name") })
            },
            confirmButton = {
                TextButton(onClick = {
                    val clean = newFileName.trim().let { if (it.endsWith(".z", true)) it else "$it.z" }
                    if (clean.matches(Regex("[A-Za-z0-9_-]+\\.z")) && !files.containsKey(clean)) {
                        files[clean] = ""
                        selectFile(clean)
                        status = "Created $clean"
                        showNewFile = false
                    } else Toast.makeText(context, "Use a unique valid file name", Toast.LENGTH_SHORT).show()
                }) { Text("Create") }
            },
            dismissButton = { TextButton(onClick = { showNewFile = false }) { Text("Cancel") } }
        )
    }
}

@Composable
private fun CodeEditor(value: String, onTextChange: (String) -> Unit) {
    Column(Modifier.fillMaxSize().background(Color(0xFF10141E))) {
        Row(Modifier.fillMaxWidth().background(Panel).padding(horizontal = 14.dp, vertical = 9.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Z SOURCE", color = Accent, fontSize = 10.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.weight(1f))
            Text("UTF-8  •  .z", color = TextMuted, fontSize = 10.sp)
        }
        Row(Modifier.fillMaxSize().padding(top = 8.dp)) {
            val lineCount = value.count { it == '\n' } + 1
            Column(
                Modifier.width(42.dp).fillMaxHeight().verticalScroll(rememberScrollState()).padding(end = 8.dp),
                horizontalAlignment = Alignment.End
            ) {
                repeat(lineCount) { index ->
                    Text((index + 1).toString(), color = Color(0xFF59647A), fontSize = 12.sp,
                        fontFamily = FontFamily.Monospace, modifier = Modifier.height(22.dp))
                }
            }
            BasicTextField(
                value = value,
                onValueChange = onTextChange,
                modifier = Modifier.fillMaxSize().padding(end = 12.dp),
                textStyle = TextStyle(color = Color(0xFFE2E7F2), fontSize = 13.sp, lineHeight = 22.sp, fontFamily = FontFamily.Monospace),
                cursorBrush = androidx.compose.ui.graphics.SolidColor(Accent),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None),
                decorationBox = { inner ->
                    Box(Modifier.fillMaxSize()) {
                        if (value.isEmpty()) Text("Write your Z code here…", color = TextMuted, fontFamily = FontFamily.Monospace, fontSize = 13.sp)
                        inner()
                    }
                }
            )
        }
    }
}

@Composable
private fun FilesScreen(
    names: List<String>,
    selected: String,
    onSelect: (String) -> Unit,
    onAdd: () -> Unit,
    onDelete: (String) -> Unit,
    onImport: () -> Unit
) {
    Column(Modifier.fillMaxSize().padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Project Explorer", color = TextMain, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                Text("Local Z source files", color = TextMuted, fontSize = 12.sp)
            }
            IconButton(onClick = onImport) { Icon(Icons.Default.FolderOpen, contentDescription = "Import", tint = TextMuted) }
            IconButton(onClick = onAdd) { Icon(Icons.Default.Add, contentDescription = "New file", tint = Accent) }
        }
        Spacer(Modifier.height(12.dp))
        names.forEach { name ->
            Surface(color = if (selected == name) Panel2 else Panel, shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp).clickable { onSelect(name) }) {
                Row(Modifier.padding(horizontal = 13.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.Code, contentDescription = null, tint = Accent, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(10.dp))
                    Text(name, color = TextMain, fontSize = 13.sp, modifier = Modifier.weight(1f))
                    IconButton(onClick = { onDelete(name) }, modifier = Modifier.size(32.dp)) {
                        Icon(Icons.Default.Delete, contentDescription = "Delete " + name, tint = TextMuted, modifier = Modifier.size(16.dp))
                    }
                }
            }
        }
        Spacer(Modifier.height(12.dp))
        Text("Files are stored locally in the app's private project folder.", color = TextMuted, fontSize = 11.sp)
    }
}

@Composable
private fun OutputScreen(issues: List<ZIssue>, file: String) {
    Column(Modifier.fillMaxSize().padding(16.dp)) {
        Text("Diagnostics", color = TextMain, fontSize = 18.sp, fontWeight = FontWeight.Bold)
        Text(if (file.isBlank()) "Run Check to inspect the current file." else "Structural check • " + file, color = TextMuted, fontSize = 12.sp)
        Spacer(Modifier.height(14.dp))
        if (file.isNotBlank() && issues.isEmpty()) {
            Surface(color = Color(0xFF123126), shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(14.dp)) {
                    Text("✓  No structural syntax errors found", color = Green, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                    Spacer(Modifier.height(5.dp))
                    Text("This mobile check validates tag nesting and statement punctuation. It is not yet the full Z compiler.",
                        color = Color(0xFFB8D9CC), fontSize = 11.sp)
                }
            }
        } else issues.forEach { issue ->
            Surface(color = Color(0xFF321C27), shape = RoundedCornerShape(10.dp), modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                Row(Modifier.padding(12.dp), verticalAlignment = Alignment.Top) {
                    Text("L" + issue.line, color = Red, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                    Spacer(Modifier.width(10.dp))
                    Text(issue.message, color = TextMain, fontSize = 12.sp)
                }
            }
        }
    }
}

@Composable
private fun PreviewScreen(source: String) {
    val roots = remember(source) { parsePreviewTree(source) }
    Column(Modifier.fillMaxSize().padding(16.dp)) {
        Text("Live Preview", color = TextMain, fontSize = 18.sp, fontWeight = FontWeight.Bold)
        Text("Static visual preview of supported elements", color = TextMuted, fontSize = 12.sp)
        Spacer(Modifier.height(14.dp))
        Surface(color = Color(0xFF090B10), shape = RoundedCornerShape(22.dp), modifier = Modifier.fillMaxSize()) {
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(12.dp)) {
                roots.forEach { PreviewNode(it) }
                if (roots.isEmpty()) Text("No previewable elements found.", color = TextMuted, modifier = Modifier.padding(14.dp))
            }
        }
    }
}

@Composable
private fun PreviewNode(node: ZNode) {
    val tag = node.name.lowercase()
    val text = node.props["text"] ?: node.props["placeholder"] ?: ""
    val padding = node.props["padding"]?.filter { it.isDigit() }?.toIntOrNull()?.coerceIn(0, 40) ?: 8
    val radius = node.props["border radius"]?.filter { it.isDigit() }?.toIntOrNull()?.coerceIn(0, 40) ?: 8
    val bg = parseColorOr(node.props["background"], Color.Transparent)
    val fg = parseColorOr(node.props["color"], TextMain)
    val isText = tag in listOf("h1", "h2", "h3", "p", "text", "label", "span")
    when {
        isText -> Text(
            text.ifBlank { tag }, color = fg,
            fontSize = (node.props["font size"]?.filter { it.isDigit() }?.toIntOrNull() ?: if (tag == "h1") 23 else 14).coerceIn(10, 32).sp,
            fontWeight = if (tag.startsWith("h")) FontWeight.Bold else FontWeight.Normal,
            modifier = Modifier.fillMaxWidth().padding(padding.dp)
        )
        tag == "button" -> Button(onClick = {}, modifier = Modifier.fillMaxWidth().padding(padding.dp), shape = RoundedCornerShape(radius.dp)) {
            Text(text.ifBlank { "Button" }, color = fg)
        }
        tag == "input" -> Surface(color = Panel2, shape = RoundedCornerShape(radius.dp), modifier = Modifier.fillMaxWidth().padding(padding.dp)) {
            Text(node.props["placeholder"] ?: "Input field", color = TextMuted, modifier = Modifier.padding(13.dp), fontSize = 13.sp)
        }
        tag == "image" || tag == "img" || tag == "video" || tag == "audio" -> Surface(
            color = Panel2, shape = RoundedCornerShape(radius.dp),
            modifier = Modifier.fillMaxWidth().padding(padding.dp).height(76.dp)
        ) {
            Box(contentAlignment = Alignment.Center) { Text(tag.uppercase() + " PREVIEW", color = TextMuted, fontSize = 11.sp) }
        }
        else -> Column(
            Modifier.fillMaxWidth().padding(vertical = 3.dp).background(bg, RoundedCornerShape(radius.dp))
                .border(1.dp, Color(0x223D4960), RoundedCornerShape(radius.dp)).padding(padding.dp)
        ) {
            if (text.isNotBlank()) Text(text, color = fg, fontSize = 13.sp)
            node.children.forEach { PreviewNode(it) }
        }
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
            stack.last().props[property.groupValues[1].trim().lowercase()] =
                property.groupValues[2].trim().trim('"', '\'')
        }
    }
    return roots
}

private fun validateZStructure(source: String): List<ZIssue> {
    val issues = mutableListOf<ZIssue>()
    val stack = mutableListOf<Pair<String, Int>>()
    val tagPattern = Regex("^([A-Za-z][A-Za-z0-9]*)(\\.+)$")
    val propertyPattern = Regex("^[A-Za-z][A-Za-z ]*:\\s*.*\\.$")
    source.lines().forEachIndexed { index, raw ->
        val line = raw.trim()
        val lineNo = index + 1
        if (line.isBlank() || line.startsWith("//")) return@forEachIndexed
        val tag = tagPattern.matchEntire(line)
        if (tag != null) {
            val name = tag.groupValues[1]
            val depth = tag.groupValues[2].length
            val current = stack.lastOrNull()
            if (current != null && current.second == depth) {
                if (current.first == name) stack.removeAt(stack.lastIndex)
                else issues.add(ZIssue(lineNo, "Mismatched closing tag '$name'; expected '" + current.first + "'."))
            } else if (current != null && depth >= current.second) {
                issues.add(ZIssue(lineNo, "Child elements must use fewer dots than their parent."))
            } else stack.add(name to depth)
            return@forEachIndexed
        }
        if (propertyPattern.matches(line)) return@forEachIndexed
        issues.add(ZIssue(lineNo, "Invalid Z statement or missing final period."))
    }
    stack.asReversed().forEach { (name, _) ->
        issues.add(ZIssue(source.lines().size.coerceAtLeast(1), "Unclosed element '$name'."))
    }
    return issues
}

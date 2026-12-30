package com.pmbsiam.zstudio

import kotlinx.coroutines.runBlocking
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ZMobileCompilerTest {
    private val index = """
div...
  button..
    id: open.
    text: Open.
  button..
div...

file: #home.
work: element:#open task:#go.
task: #go action:#nav.
action: #nav set state count 1.
action: #nav navigate #home.
activity: element:#open on click task:#go.
""".trimIndent()

    private val home = """
div...
  h1..
    text: Welcome.
  h1..
div...
""".trimIndent()

    @Test
    fun compilesMultiPageProjectAndLinksNavigation() {
        val result = ZMobileCompiler.compileProject(mapOf("index.z" to index, "home.z" to home))
        assertTrue(result.diagnostics.joinToString("\n") { it.message }, result.ok)
        assertEquals(setOf("index", "home"), result.pages.keys)
        assertTrue(result.pages.getValue("index").pageReferences.contains("home"))
    }

    @Test
    fun reportsMissingPageReferences() {
        val source = index.replace("file: #home.", "file: #missing.")
        val result = ZMobileCompiler.compileProject(mapOf("index.z" to source))
        assertFalse(result.ok)
        assertTrue(result.diagnostics.any { it.code == "Z3014" })
    }

    @Test
    fun reportsDuplicateCaseSensitiveElementIds() {
        val source = """
div...
  button..
    id: same.
  button..
  text..
    id: same.
  text..
div...
""".trimIndent()
        val result = ZMobileCompiler.compileProject(mapOf("index.z" to source))
        assertFalse(result.ok)
        assertTrue(result.diagnostics.any { it.code == "Z2004" })
    }

    @Test
    fun dispatchesTypedBehaviorAndUpdatesStateBeforeNavigation() = runBlocking {
        val project = ZMobileCompiler.compileProject(mapOf("index.z" to index, "home.z" to home))
        assertTrue(project.diagnostics.joinToString("\n") { it.message }, project.ok)
        val program = project.pages.getValue("index").behavior
        val runtime = ZMobileRuntime(program)
        val navigated = mutableListOf<String>()
        val result = runtime.dispatch(
            elementId = "open",
            trigger = "click",
            onNavigate = { target -> navigated.add(target); true }
        )
        assertTrue(result.message, result.success)
        assertEquals("1", result.state["count"])
        assertEquals(listOf("home"), navigated)
    }

    @Test
    fun refusesUnavailablePrivilegedCapability() = runBlocking {
        val program = ZMobileBehaviorProgram(
            works = listOf(ZMobileWork("open", "go")),
            tasks = listOf(ZMobileTask("go", "nav")),
            actions = mapOf("nav" to listOf(
                ZMobileActionStep("capability", capability = "apiGet", inputJson = "{}")
            )),
            activities = listOf(ZMobileActivity("open", "click", "go")),
            transitions = emptyList()
        )
        val runtime = ZMobileRuntime(program)
        val dispatch = runtime.dispatch("open", "click")
        assertFalse(dispatch.success)
        assertTrue(dispatch.message.contains("provider", ignoreCase = true))
    }

    @Test
    fun executesCapabilityOnlyThroughInjectedTrustedProvider() = runBlocking {
        val program = ZMobileBehaviorProgram(
            works = listOf(ZMobileWork("load", "fetch")),
            tasks = listOf(ZMobileTask("fetch", "request")),
            actions = mapOf("request" to listOf(
                ZMobileActionStep("capability", capability = "apiGet", inputJson = """{"profile":"PublicApi","path":"/items"}""")
            )),
            activities = listOf(ZMobileActivity("load", "click", "fetch")),
            transitions = emptyList()
        )
        var receivedCapability = ""
        var receivedInput = ""
        val runtime = ZMobileRuntime(program, capabilityProvider = { capability, input ->
            receivedCapability = capability
            receivedInput = input
            """{"status":200}"""
        })
        val result = runtime.dispatch("load", "click")
        assertTrue(result.message, result.success)
        assertEquals("apiGet", receivedCapability)
        assertEquals("""{"profile":"PublicApi","path":"/items"}""", receivedInput)
        assertEquals("""{"status":200}""", result.state["capability_apiGet"])
    }

    @Test
    fun failsClosedWhenTrustedCapabilityProviderThrows() = runBlocking {
        val program = ZMobileBehaviorProgram(
            works = listOf(ZMobileWork("load", "fetch")),
            tasks = listOf(ZMobileTask("fetch", "request")),
            actions = mapOf("request" to listOf(
                ZMobileActionStep("capability", capability = "apiRequest", inputJson = "{}")
            )),
            activities = listOf(ZMobileActivity("load", "click", "fetch")),
            transitions = emptyList()
        )
        val runtime = ZMobileRuntime(program, capabilityProvider = { _, _ ->
            throw SecurityException("Plugin permission revoked")
        })
        val result = runtime.dispatch("load", "click")
        assertFalse(result.success)
        assertTrue(result.message.contains("failed", ignoreCase = true))
        assertTrue(result.events.any { it.status == "error" })
    }

    @Test
    fun androidExportIncludesFailClosedLocalBuildPipeline() {
        val project = ZMobileCompiler.compileProject(mapOf("index.z" to index, "home.z" to home))
        assertTrue(project.ok)
        val bundle = ZBuildExporter.export(project, "android")
        val script = String(bundle.getValue("build-local.sh"), Charsets.UTF_8)
        assertTrue(script.startsWith("#!/usr/bin/env bash"))
        assertTrue(script.contains("set -euo pipefail"))
        assertTrue(script.contains("ANDROID_SDK_ROOT"))
        assertTrue(script.contains("assembleDebug"))
        assertTrue(script.contains("test -s"))
        assertTrue(script.contains("Z-App-debug.apk"))
        val guide = String(bundle.getValue("BUILD.txt"), Charsets.UTF_8)
        assertTrue(guide.contains("source ZIP"))
        assertTrue(guide.contains("signed release"))
    }

    @Test
    fun androidExporterProducesRealKotlinLineBreaks() {
        val project = ZMobileCompiler.compileProject(mapOf("index.z" to index, "home.z" to home))
        assertTrue(project.ok)
        val bundle = ZBuildExporter.export(project, "android")
        val generated = String(bundle.getValue("app/src/main/java/com/pmbsiam/zgenerated/MainActivity.kt"), Charsets.UTF_8)
        assertTrue(generated.contains("private fun runTaskindex"))
        assertTrue(generated.contains("\nprivate fun renderhome"))
        assertFalse(generated.contains("\\nprivate fun"))
    }

    @Test
    fun refusesMediaPlaceholdersInEveryExportTarget() {
        val media = listOf(
            "image" to "image..\n  id: hero.\nimage..",
            "video" to "video..\n  id: clip.\nvideo..",
            "audio" to "audio..\n  id: soundtrack.\naudio.."
        )
        media.forEach { (name, element) ->
            val source = element
            val project = ZMobileCompiler.compileProject(mapOf("index.z" to source))
            assertTrue(name + " fixture should compile before backend validation: " + project.diagnostics.joinToString { it.message }, project.ok)
            listOf("web", "android", "windows", "linux", "macos").forEach { target ->
                val error = runCatching { ZBuildExporter.export(project, target) }.exceptionOrNull()
                assertTrue("$name must block $target export without an asset adapter", error?.message?.contains("No placeholder output is generated") == true)
            }
        }
    }

    @Test
    fun rejectsUnsafeProjectPathsAndExcessiveDimensions() {
        val unsafe = ZMobileCompiler.compileProject(mapOf("../index.z" to index), "index.z")
        assertFalse(unsafe.ok)
        assertTrue(unsafe.diagnostics.any { it.code == "Z3018" })
        val excessive = ZMobileCompiler.compileProject(mapOf("index.z" to "div...\n  width: 999999999px.\ndiv..."))
        assertFalse(excessive.ok)
        assertTrue(excessive.diagnostics.any { it.code == "Z3003" })
    }


    @Test
    fun writesGeneratedAndroidProjectForRealGradleBuildInCi() {
        val project = ZMobileCompiler.compileProject(mapOf("index.z" to index, "home.z" to home))
        assertTrue(project.diagnostics.joinToString("\\n") { it.message }, project.ok)
        val bundle = ZBuildExporter.export(project, "android")
        var androidRoot = File(System.getProperty("user.dir")).canonicalFile
        while (androidRoot.parentFile != null && !File(androidRoot, "settings.gradle.kts").isFile) {
            androidRoot = androidRoot.parentFile
        }
        assertTrue("Could not locate android-ide Gradle root", File(androidRoot, "settings.gradle.kts").isFile)
        val output = File(androidRoot, "build/generated-z-app")
        output.deleteRecursively()
        bundle.forEach { (relative, bytes) ->
            val target = File(output, relative)
            require(target.canonicalPath.startsWith(output.canonicalPath + File.separator))
            target.parentFile?.mkdirs()
            target.writeBytes(bytes)
        }
        assertTrue(File(output, "app/src/main/java/com/pmbsiam/zgenerated/MainActivity.kt").isFile)
        assertTrue(File(output, "app/build.gradle.kts").isFile)
    }


    @Test
    fun secretsFileIsNotCompiledOrIncludedInBuildExports() {
        val secretValue = "MOBILE_IDE_SECRET_MUST_NOT_LEAK"
        val project = ZMobileCompiler.compileProject(
            mapOf("index.z" to home, "secrets.z" to "api key: \""+secretValue+"\".")
        )
        assertTrue(project.diagnostics.joinToString("\\n") { it.message }, project.ok)
        assertFalse(project.pages.containsKey("secrets"))
        val bundle = ZBuildExporter.export(project, "web")
        assertFalse(bundle.values.any { String(it, Charsets.UTF_8).contains(secretValue) })
    }


    @Test
    fun rejectsNestedSecretsEnvironmentFiles() {
        val project = ZMobileCompiler.compileProject(mapOf(
            "index.z" to home,
            "config/secrets.z" to "api key: \"DO_NOT_COMPILE\"."
        ))
        assertFalse(project.ok)
        assertTrue(project.diagnostics.any { it.code == "Z3021" })
    }

}

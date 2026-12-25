package com.pmbsiam.zstudio

import kotlinx.coroutines.runBlocking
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
}

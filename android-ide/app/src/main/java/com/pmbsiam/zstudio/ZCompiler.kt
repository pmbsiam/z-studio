package com.pmbsiam.zstudio

import org.json.JSONObject
import org.json.JSONArray
import org.json.JSONTokener
data class ZMobileDiagnostic(val code:String,val severity:String,val message:String,val file:String,val line:Int,val column:Int=1)
data class ZMobileProperty(val name:String,val value:String,val line:Int)
data class ZMobileElement(val name:String,val dotDepth:Int,val line:Int,val properties:List<ZMobileProperty>,val children:List<ZMobileElement>) {
    fun property(name:String):String? = properties.lastOrNull { it.name==name }?.value?.let { cleanValue(it) }
}
data class ZMobileActionStep(val kind:String,val key:String="",val value:String="",val page:String="",val milliseconds:Long=0L,val capability:String="",val inputJson:String="")
data class ZMobileTask(val name:String,val action:String)
data class ZMobileWork(val elementId:String,val task:String)
data class ZMobileActivity(val elementId:String,val trigger:String,val task:String)
data class ZMobileTransition(val afterTask:String,val page:String)
data class ZMobileBehaviorProgram(val works:List<ZMobileWork>,val tasks:List<ZMobileTask>,val actions:Map<String,List<ZMobileActionStep>>,val activities:List<ZMobileActivity>,val transitions:List<ZMobileTransition>)
data class ZMobilePageResult(val name:String,val file:String,val elements:List<ZMobileElement>,val properties:List<ZMobileProperty>,val ids:Set<String>,val pageReferences:Set<String>,val behavior:ZMobileBehaviorProgram)
data class ZMobileProjectResult(val pages:Map<String,ZMobilePageResult>,val diagnostics:List<ZMobileDiagnostic>,val entry:String,val ok:Boolean)

fun cleanValue(raw:String):String {
    val v=raw.trim()
    return if(v.length>=2&&((v.startsWith("\"")&&v.endsWith("\""))||(v.startsWith("'")&&v.endsWith("'")))) v.substring(1,v.length-1) else v
}

object ZMobileCompiler {
    private const val MAX_FILES=256
    private const val MAX_FILE_BYTES=512*1024
    private const val MAX_PROJECT_BYTES=4*1024*1024
    private const val MAX_ELEMENTS_PER_PAGE=5000
    private const val MAX_NESTING=64
    private const val MAX_DIAGNOSTICS=1000

    private val tag=Regex("^([A-Za-z][A-Za-z0-9]*)(\\.+)$")
    private val property=Regex("^([A-Za-z][A-Za-z ]*):[ \\t]*(.*)\\.$")
    private val id=Regex("^[A-Za-z][A-Za-z0-9]*$")
    private val dimension=Regex("^\\d+(?:\\.\\d+)?(?:px|cm|in|%)?$")
    private val positions=setOf("left","right","top","bottom","center","top left","top right","bottom left","bottom right")
    private fun parseJson(raw:String):Any? = runCatching {
        val tokener=JSONTokener(raw)
        val parsed=tokener.nextValue()
        if(tokener.nextClean()!=0.toChar()) null else parsed
    }.getOrNull()
    private fun validJsonString(raw:String)=parseJson(raw) is String
    private fun validJsonContainer(raw:String):Boolean {
        val parsed=parseJson(raw)
        return parsed is JSONObject || parsed is JSONArray
    }
    private data class Node(val name:String,val dots:Int,val line:Int,val props:MutableList<ZMobileProperty> = mutableListOf(),val children:MutableList<Node> = mutableListOf()) {
        fun freeze():ZMobileElement=ZMobileElement(name,dots,line,props.toList(),children.map { it.freeze() })
    }
    private fun issue(out:MutableList<ZMobileDiagnostic>,file:String,line:Int,code:String,message:String,severity:String="error") {
        if(out.size<MAX_DIAGNOSTICS)
            out.add(ZMobileDiagnostic(code,severity,message,file,line.coerceAtLeast(1)))
    }

    private fun safeProjectPath(path:String):Boolean {
        if(path.isBlank()||path.startsWith("/")||path.contains('\\')||path.length>240)return false
        val parts=path.split("/")
        return parts.all { it.isNotBlank()&&it!="."&&it!=".."&&it.matches(Regex("[A-Za-z0-9_.-]{1,96}")) }
    }

    private fun validDimension(value:String):Boolean {
        if(!dimension.matches(value))return false
        val number=value.removeSuffix("px").removeSuffix("cm").removeSuffix("in").removeSuffix("%").toDoubleOrNull()?:return false
        return number.isFinite()&&number in 0.0..100000.0
    }
    private fun walk(nodes:List<ZMobileElement>):List<ZMobileElement> = nodes.flatMap { listOf(it)+walk(it.children) }
    private fun props(nodes:List<ZMobileElement>):List<ZMobileProperty> = nodes.flatMap { it.properties+props(it.children) }

    private fun parsePage(file:String,name:String,source:String,out:MutableList<ZMobileDiagnostic>):ZMobilePageResult {
        val roots=mutableListOf<Node>(); val stack=mutableListOf<Node>(); val top=mutableListOf<ZMobileProperty>(); val ids=linkedMapOf<String,Int>()
        var elementCount=0
        source.split("\n").forEachIndexed { index,raw ->
            val ln=index+1; val text=raw.trim()
            if(text.isEmpty()||text.startsWith("//")) return@forEachIndexed
            val t=tag.matchEntire(text)
            if(t!=null) {
                val tagName=t.groupValues[1]; val dots=t.groupValues[2].length; val current=stack.lastOrNull()
                if(current!=null&&dots==current.dots) {
                    if(tagName==current.name) stack.removeAt(stack.lastIndex)
                    else issue(out,file,ln,"Z2001","Mismatched closing tag '"+tagName+"'; expected '"+current.name+"'.")
                } else if(current!=null&&dots>current.dots) issue(out,file,ln,"Z2002","A child element must use fewer dots than its parent.")
                else {
                    if(stack.size>=MAX_NESTING) {
                        issue(out,file,ln,"Z2010","Element nesting exceeds the maximum depth of "+MAX_NESTING+".")
                        return@forEachIndexed
                    }
                    elementCount++
                    if(elementCount>MAX_ELEMENTS_PER_PAGE) {
                        issue(out,file,ln,"Z2011","Page exceeds the maximum of "+MAX_ELEMENTS_PER_PAGE+" elements.")
                        return@forEachIndexed
                    }
                    val node=Node(tagName,dots,ln)
                    if(current==null) roots.add(node) else current.children.add(node)
                    stack.add(node)
                }
                return@forEachIndexed
            }
            val p=property.matchEntire(text)
            if(p!=null) {
                val declaration=ZMobileProperty(p.groupValues[1].trim(),p.groupValues[2].trim(),ln)
                val owner=stack.lastOrNull()
                if(owner==null) top.add(declaration) else owner.props.add(declaration)
                if(declaration.name=="id") {
                    val value=cleanValue(declaration.value)
                    when {
                        !id.matches(value) -> issue(out,file,ln,"Z2003","Element IDs must start with an English letter and use English letters or numbers.")
                        owner==null -> issue(out,file,ln,"Z3007","An element ID must be declared inside an element.")
                        ids.containsKey(value) -> issue(out,file,ln,"Z2004","Duplicate element ID '"+value+"'. IDs are case-sensitive.")
                        else -> ids[value]=ln
                    }
                }
                val value=cleanValue(declaration.value)
                val sensitive=listOf("api key","secret","password","access token","refresh token","client secret","private key","service role key","credential").any { it.equals(declaration.name,true) }
                val credential=Regex("sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,}|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}")
                val secureRef=Regex("(?:secrets|env):#?[A-Za-z][A-Za-z0-9]*").matches(value)
                if((sensitive&&!secureRef)||credential.containsMatchIn(value)) issue(out,file,ln,"Z2007","Possible hard-coded credential. Store private values in the secure secrets/backend flow.")
                return@forEachIndexed
            }
            issue(out,file,ln,if(text.contains(":")) "Z1002" else "Z1001",
                if(text.contains(":")) "Invalid property statement. Every property must end with a period." else "Invalid Z statement. Expected an element tag or property declaration.")
        }
        stack.asReversed().forEach { issue(out,file,it.line,"Z2006","Element '"+it.name+"' is not closed with the same name and dot count.") }
        val elements=roots.map { it.freeze() }; val every=walk(elements); val allProps=top+props(elements); val refs=linkedSetOf<String>()
        allProps.forEach { p ->
            val value=cleanValue(p.value)
            when(p.name) {
                "width","height" -> if(!validDimension(value)) issue(out,file,p.line,"Z3003","Invalid or excessive "+p.name+". Use a finite number from 0 to 100000, optionally px, cm, in or %.")
                "position" -> if(value !in positions) issue(out,file,p.line,"Z3004","Unsupported position value.")
                "file" -> {
                    val m=Regex("^#([A-Za-z][A-Za-z0-9]*)$").matchEntire(value)
                    if(m==null) issue(out,file,p.line,"Z3005","Page calls must use file:#name.") else refs.add(m.groupValues[1])
                }
                "act changer" -> {
                    val m=Regex("^complete act as then load #([A-Za-z][A-Za-z0-9]*)\\.z$").matchEntire(value)
                    if(m==null||m.groupValues[1].equals("secrets",true)) issue(out,file,p.line,"Z3008","Use: complete act as then load #page.z.")
                    else refs.add(m.groupValues[1])
                }
                "act as" -> if(value.isBlank()||value.length>500) issue(out,file,p.line,"Z3006","Act-as role must contain 1–500 characters.")
            }
            Regex("element:#([A-Za-z][A-Za-z0-9]*)").findAll(value).forEach { match ->
                if(match.groupValues[1] !in ids) issue(out,file,p.line,"Z2008","Unknown element reference 'element:#"+match.groupValues[1]+"'.")
            }
        }
        val behavior=lowerBehavior(file,top,every,ids.keys,refs,out)
        return ZMobilePageResult(name,file,elements,top,ids.keys,refs,behavior)
    }

    private fun lowerBehavior(file:String,top:List<ZMobileProperty>,elements:List<ZMobileElement>,ids:Set<String>,refs:Set<String>,out:MutableList<ZMobileDiagnostic>):ZMobileBehaviorProgram {
        fun decl(name:String)=top.filter { it.name==name }
        val works=mutableListOf<ZMobileWork>(); val tasks=mutableListOf<ZMobileTask>()
        val actions=linkedMapOf<String,MutableList<ZMobileActionStep>>(); val activities=mutableListOf<ZMobileActivity>(); val transitions=mutableListOf<ZMobileTransition>()
        decl("work").forEach { p ->
            val m=Regex("^element:#([A-Za-z][A-Za-z0-9]*) task:#([A-Za-z][A-Za-z0-9]*)$").matchEntire(cleanValue(p.value))
            if(m==null) issue(out,file,p.line,"Z5001","Use: work: element:#elementId task:#taskName.")
            else if(m.groupValues[1] !in ids) issue(out,file,p.line,"Z5002","Unknown work element.")
            else if(works.any { it.elementId==m.groupValues[1] }) issue(out,file,p.line,"Z5003","Duplicate work binding.")
            else works.add(ZMobileWork(m.groupValues[1],m.groupValues[2]))
        }
        decl("task").forEach { p ->
            val m=Regex("^#([A-Za-z][A-Za-z0-9]*) action:#([A-Za-z][A-Za-z0-9]*)$").matchEntire(cleanValue(p.value))
            if(m==null) issue(out,file,p.line,"Z5004","Use: task: #taskName action:#actionName.")
            else if(tasks.any { it.name==m.groupValues[1] }) issue(out,file,p.line,"Z5005","Duplicate task declaration.")
            else tasks.add(ZMobileTask(m.groupValues[1],m.groupValues[2]))
        }
        decl("action").forEach { p ->
            val value=cleanValue(p.value); var actionName:String?=null; var step:ZMobileActionStep?=null
            var m=Regex("^#([A-Za-z][A-Za-z0-9]*) set state ([A-Za-z][A-Za-z0-9]*) (.+)$").matchEntire(value)
            if(m!=null) {
                actionName=m.groupValues[1]; val raw=m.groupValues[3].trim()
                val valid=raw=="true"||raw=="false"||raw=="null"||Regex("-?(?:0|[1-9]\\d*)(?:\\.\\d+)?").matches(raw)||validJsonString(raw)
                if(valid) step=ZMobileActionStep("set state",key=m.groupValues[2],value=raw)
                else issue(out,file,p.line,"Z5006","set state accepts string, finite number, true, false or null.")
            } else {
                m=Regex("^#([A-Za-z][A-Za-z0-9]*) navigate #([A-Za-z][A-Za-z0-9]*)$").matchEntire(value)
                if(m!=null) { actionName=m.groupValues[1]; step=ZMobileActionStep("navigate",page=m.groupValues[2]) }
                else {
                    m=Regex("^#([A-Za-z][A-Za-z0-9]*) wait (\\d+)$").matchEntire(value)
                    if(m!=null) {
                        actionName=m.groupValues[1]; val ms=m.groupValues[2].toLongOrNull()?:Long.MAX_VALUE
                        if(ms<=30000L) step=ZMobileActionStep("wait",milliseconds=ms) else issue(out,file,p.line,"Z5016","Action wait cannot exceed 30000 milliseconds.")
                    } else {
                        m=Regex("^#([A-Za-z][A-Za-z0-9]*) call capability ([A-Za-z][A-Za-z0-9]*) input (\\{.*\\}|\\[.*\\])$").matchEntire(value)
                        if(m!=null) {
                            val json=m.groupValues[3]
                            val validJson=validJsonContainer(json)
                            if(validJson) { actionName=m.groupValues[1]; step=ZMobileActionStep("capability",capability=m.groupValues[2],inputJson=json) }
                            else issue(out,file,p.line,"Z5006","Capability input must be valid JSON.")
                        } else issue(out,file,p.line,"Z5006","Invalid action. Supported: set state, navigate, wait, call capability.")
                    }
                }
            }
            if(actionName!=null&&step!=null) {
                val list=actions.getOrPut(actionName!!) { mutableListOf() }
                if(list.size>=100) issue(out,file,p.line,"Z5015","An action cannot exceed 100 steps.") else list.add(step!!)
            }
        }
        works.forEach { w -> if(tasks.none { it.name==w.task }) issue(out,file,1,"Z5013","Work binding references unknown task '"+w.task+"'.") }
        tasks.forEach { t -> if(!actions.containsKey(t.action)) issue(out,file,1,"Z5008","Task '"+t.name+"' references an action with no steps.") }
        decl("activity").forEach { p ->
            val m=Regex("^element:#([A-Za-z][A-Za-z0-9]*) on (click|pointer touch) task:#([A-Za-z][A-Za-z0-9]*)$").matchEntire(cleanValue(p.value))
            if(m==null) issue(out,file,p.line,"Z5007","Use: activity: element:#elementId on click|pointer touch task:#taskName.")
            else {
                val e=m.groupValues[1]; val trigger=m.groupValues[2]; val task=m.groupValues[3]
                if(works.none { it.elementId==e&&it.task==task }||tasks.none { it.name==task }) issue(out,file,p.line,"Z5009","Activity must trigger the work-bound task on that element.")
                else if(activities.any { it.elementId==e&&it.trigger==trigger }) issue(out,file,p.line,"Z5017","Duplicate activity trigger.")
                else activities.add(ZMobileActivity(e,trigger,task))
            }
        }
        elements.forEach { element ->
            val changer=element.property("act changer")?:return@forEach
            val elementId=element.property("id")
            val m=Regex("^complete act as then load #([A-Za-z][A-Za-z0-9]*)\\.z$").matchEntire(changer)
            val work=works.firstOrNull { it.elementId==elementId }
            if(m==null||work==null||tasks.none { it.name==work.task }) issue(out,file,element.line,"Z5011","An element-scoped act changer requires a work-bound task on the same element.")
            else transitions.add(ZMobileTransition(work.task,m.groupValues[1]))
        }
        return ZMobileBehaviorProgram(works,tasks,actions.mapValues { it.value.toList() },activities,transitions)
    }

    fun compileProject(files:Map<String,String>,entryFile:String="index.z"):ZMobileProjectResult {
        val diagnostics=mutableListOf<ZMobileDiagnostic>(); val pages=linkedMapOf<String,ZMobilePageResult>()
        if(files.size>MAX_FILES) issue(diagnostics,entryFile,1,"Z3016","Project exceeds the maximum of "+MAX_FILES+" files.")
        if(!safeProjectPath(entryFile)||!entryFile.endsWith(".z",true))
            issue(diagnostics,entryFile,1,"Z3017","Entry file must be a safe relative .z path.")
        var totalBytes=0
        files.toSortedMap().entries.take(MAX_FILES).forEach { (path,source) ->
            if(!safeProjectPath(path)) {
                issue(diagnostics,path,1,"Z3018","Unsafe project path. Absolute paths and traversal segments are prohibited.")
                return@forEach
            }
            if(!path.endsWith(".z",true)) return@forEach
            if(path.substringAfterLast('/').equals("secrets.z",true) && path!="secrets.z") {
                issue(diagnostics,path,1,"Z3021","secrets.z is a reserved root environment file; nested secret files are prohibited.")
                return@forEach
            }
            if(path.equals("secrets.z",true)) return@forEach
            val byteCount=source.toByteArray(Charsets.UTF_8).size
            if(byteCount>MAX_FILE_BYTES) {
                issue(diagnostics,path,1,"Z3019","Source file exceeds the 512 KiB compiler limit.")
                return@forEach
            }
            if(totalBytes+byteCount>MAX_PROJECT_BYTES) {
                issue(diagnostics,path,1,"Z3020","Project source exceeds the 4 MiB compiler limit.")
                return@forEach
            }
            totalBytes+=byteCount
            val name=path.substringAfterLast('/').substringBeforeLast('.')
            if(!id.matches(name)||name.equals("secrets",true)) issue(diagnostics,path,1,"Z3013","Invalid or prohibited page filename.")
            else if(pages.containsKey(name)) issue(diagnostics,path,1,"Z3301","Duplicate page symbol '"+name+"'.")
            else pages[name]=parsePage(path,name,source,diagnostics)
        }
        val entry=entryFile.substringAfterLast('/').substringBeforeLast('.')
        if(!pages.containsKey(entry)) issue(diagnostics,entryFile,1,"Z3013","Project entry was not found.")
        pages.values.forEach { page ->
            page.pageReferences.forEach { ref -> if(!pages.containsKey(ref)) issue(diagnostics,page.file,1,"Z3014","Page '"+page.name+"' references missing page '"+ref+"'.") }
            page.behavior.actions.values.flatten().filter { it.kind=="navigate" }.forEach { step ->
                if(!pages.containsKey(step.page)) issue(diagnostics,page.file,1,"Z3015","Action navigation target '"+step.page+"' does not exist.")
            }
            page.behavior.transitions.forEach { tr -> if(!pages.containsKey(tr.page)) issue(diagnostics,page.file,1,"Z3015","Act-changer destination '"+tr.page+"' does not exist.") }
        }
        return ZMobileProjectResult(pages,diagnostics,entry,diagnostics.none { it.severity=="error" })
    }

    fun suggestions(prefix:String):List<String> {
        val words=listOf("file: #","work: element:#","task: #","action: #","activity: element:#","receiving data: ","sending data: ","act as: ","act changer: ","width: ","height: ","position: ","time: ","background: ","color: ","text: ","font size: ","border radius: ")
        return if(prefix.isBlank()) words.take(10) else words.filter { it.startsWith(prefix.trimStart(),true) }.take(8)
    }
}

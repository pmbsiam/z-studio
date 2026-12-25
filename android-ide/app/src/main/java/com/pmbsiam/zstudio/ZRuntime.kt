package com.pmbsiam.zstudio

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay

data class ZRuntimeEvent(val task:String,val step:Int,val message:String,val status:String="info")
data class ZRuntimeResult(val success:Boolean,val message:String,val state:Map<String,String>,val events:List<ZRuntimeEvent>,val navigatedPage:String?=null)

/** Executes bounded, typed Z behavior. Privileged capabilities fail closed until a trusted provider is installed. */
class ZMobileRuntime(
    private val program:ZMobileBehaviorProgram,
    private val maxWaitMs:Long=30000L,
    private val capabilityProvider:(suspend (String,String)->String)?=null
) {
    private val state=linkedMapOf<String,String>()
    suspend fun dispatch(elementId:String,trigger:String,onNavigate:suspend (String)->Boolean={false},onStateChange:(Map<String,String>)->Unit={}):ZRuntimeResult {
        val event=program.activities.firstOrNull { it.elementId==elementId&&it.trigger==trigger }
            ?:return ZRuntimeResult(false,"No registered activity for element "+elementId,state.toMap(),emptyList())
        val task=program.tasks.firstOrNull { it.name==event.task }
            ?:return ZRuntimeResult(false,"Unknown task "+event.task,state.toMap(),emptyList())
        val steps=program.actions[task.action]?:return ZRuntimeResult(false,"Missing action "+task.action,state.toMap(),emptyList())
        val log=mutableListOf<ZRuntimeEvent>()
        try {
            if(steps.size>100) return ZRuntimeResult(false,"Action step limit exceeded.",state.toMap(),log)
            steps.forEachIndexed { index,step ->
                when(step.kind) {
                    "set state" -> {
                        state[step.key]=cleanValue(step.value)
                        onStateChange(state.toMap())
                        log.add(ZRuntimeEvent(task.name,index+1,"State updated: "+step.key,"success"))
                    }
                    "wait" -> {
                        if(step.milliseconds<0L||step.milliseconds>maxWaitMs) return ZRuntimeResult(false,"Wait exceeds safety limit.",state.toMap(),log)
                        delay(step.milliseconds)
                        log.add(ZRuntimeEvent(task.name,index+1,"Waited "+step.milliseconds+" ms"))
                    }
                    "navigate" -> {
                        if(!onNavigate(step.page)) return ZRuntimeResult(false,"Cannot open page "+step.page,state.toMap(),log)
                        log.add(ZRuntimeEvent(task.name,index+1,"Opened page "+step.page,"success"))
                    }
                    "capability" -> {
                        val provider=capabilityProvider
                            ?: return ZRuntimeResult(false,"No trusted provider is registered for "+step.capability+".",state.toMap(),log)
                        val result=provider(step.capability,step.inputJson)
                        state["capability_"+step.capability]=result.take(4096)
                        onStateChange(state.toMap())
                        log.add(ZRuntimeEvent(task.name,index+1,"Capability '"+step.capability+"' completed.","success"))
                    }
                    else -> return ZRuntimeResult(false,"Unsupported behavior step.",state.toMap(),log)
                }
            }
            val transition=program.transitions.firstOrNull { it.afterTask==task.name }
            var next:String?=null
            if(transition!=null) {
                if(!onNavigate(transition.page)) return ZRuntimeResult(false,"Cannot open act-changer page.",state.toMap(),log)
                next=transition.page
                log.add(ZRuntimeEvent(task.name,steps.size+1,"Act-changer opened "+transition.page,"success"))
            }
            return ZRuntimeResult(true,"Task "+task.name+" completed.",state.toMap(),log,next)
        } catch(cancelled:CancellationException) { throw cancelled }
        catch(error:Exception) {
            log.add(ZRuntimeEvent(task.name,log.size+1,error.message?:"Runtime error","error"))
            return ZRuntimeResult(false,"Task "+task.name+" failed.",state.toMap(),log)
        }
    }
    fun snapshot():Map<String,String> = state.toMap()
    fun reset() { state.clear() }
}

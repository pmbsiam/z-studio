package com.pmbsiam.zstudio

import android.content.Context
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.InetAddress
import java.security.KeyStore
import java.util.zip.ZipInputStream
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties

data class ZApiProfile(val name:String,val baseUrl:String,val hasToken:Boolean)
data class ZPluginInfo(val name:String,val version:String,val capabilities:List<String>)

/** AES-GCM secret vault backed by Android Keystore; API tokens are never stored in plaintext preferences. */
object ZIntegrationStore {
    private const val PREFS="zstudio_integrations"
    private const val KEY_ALIAS="com.pmbsiam.zstudio.api.vault.v1"
    private fun prefs(context:Context)=context.getSharedPreferences(PREFS,Context.MODE_PRIVATE)

    private fun key():SecretKey {
        val store=KeyStore.getInstance("AndroidKeyStore").apply{load(null)}
        val existing=store.getKey(KEY_ALIAS,null) as? SecretKey
        if(existing!=null)return existing
        val generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore")
        generator.init(KeyGenParameterSpec.Builder(KEY_ALIAS,KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true)
            .build())
        return generator.generateKey()
    }
    private fun encrypt(value:String):String {
        val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE,key())
        val encrypted=cipher.doFinal(value.toByteArray(Charsets.UTF_8))
        val packed=cipher.iv+encrypted
        return Base64.encodeToString(packed,Base64.NO_WRAP)
    }
    private fun decrypt(value:String):String {
        val packed=Base64.decode(value,Base64.NO_WRAP)
        require(packed.size>12){"Encrypted token is malformed."}
        val iv=packed.copyOfRange(0,12)
        val body=packed.copyOfRange(12,packed.size)
        val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE,key(),GCMParameterSpec(128,iv))
        return String(cipher.doFinal(body),Charsets.UTF_8)
    }

    private fun encryptBound(value:String,aad:String):String {
        val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE,key())
        cipher.updateAAD(aad.toByteArray(Charsets.UTF_8))
        return Base64.encodeToString(cipher.iv+cipher.doFinal(value.toByteArray(Charsets.UTF_8)),Base64.NO_WRAP)
    }

    private fun decryptBound(value:String,aad:String):String {
        val packed=Base64.decode(value,Base64.NO_WRAP)
        require(packed.size>12){"Encrypted project secret file is malformed."}
        val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE,key(),GCMParameterSpec(128,packed.copyOfRange(0,12)))
        cipher.updateAAD(aad.toByteArray(Charsets.UTF_8))
        return String(cipher.doFinal(packed.copyOfRange(12,packed.size)),Charsets.UTF_8)
    }

    private fun projectSecretPrefKey(projectName:String):String {
        require(projectName.matches(Regex("[A-Za-z0-9_-]{1,48}"))){"Invalid project name for secure secrets."}
        return "project-secrets:"+projectName
    }

    /** Stores the reserved root secrets.z source encrypted with Android Keystore and project-bound AES-GCM AAD. */
    fun saveProjectSecrets(context:Context,projectName:String,source:String) {
        require(source.toByteArray(Charsets.UTF_8).size<=512*1024){"secrets.z exceeds the 512 KiB secure-vault limit."}
        val key=projectSecretPrefKey(projectName)
        val encrypted=encryptBound(source,"zstudio|"+projectName+"|secrets.z|v1")
        prefs(context).edit().putString(key,encrypted).apply()
    }

    fun loadProjectSecrets(context:Context,projectName:String):String? {
        val key=projectSecretPrefKey(projectName)
        val encrypted=prefs(context).getString(key,null)?:return null
        return decryptBound(encrypted,"zstudio|"+projectName+"|secrets.z|v1")
    }

    fun removeProjectSecrets(context:Context,projectName:String) {
        prefs(context).edit().remove(projectSecretPrefKey(projectName)).apply()
    }

    fun renameProjectSecrets(context:Context,oldName:String,newName:String) {
        val oldKey=projectSecretPrefKey(oldName)
        val newKey=projectSecretPrefKey(newName)
        val encrypted=prefs(context).getString(oldKey,null)?:return
        val source=decryptBound(encrypted,"zstudio|"+oldName+"|secrets.z|v1")
        val replacement=encryptBound(source,"zstudio|"+newName+"|secrets.z|v1")
        prefs(context).edit().putString(newKey,replacement).remove(oldKey).apply()
    }
    private fun apiArray(context:Context):JSONArray=runCatching { JSONArray(prefs(context).getString("apis","[]")) }.getOrDefault(JSONArray())
    fun apiProfiles(context:Context):List<ZApiProfile> {
        val arr=apiArray(context)
        return (0 until arr.length()).mapNotNull { i ->
            val item=arr.optJSONObject(i)?:return@mapNotNull null
            val name=item.optString("name"); val url=item.optString("url")
            if(name.isBlank()||url.isBlank())null else ZApiProfile(name,url,prefs(context).contains("token:"+name))
        }
    }
    fun saveApi(context:Context,nameValue:String,urlValue:String,token:String) {
        val name=nameValue.trim()
        require(name.matches(Regex("[A-Za-z][A-Za-z0-9_-]{0,31}"))){"Use an API name beginning with a letter (up to 32 characters)."}
        val parsed=URL(urlValue.trim())
        require(parsed.protocol=="https"&&parsed.host.isNotBlank()&&parsed.userInfo==null&&parsed.ref==null){"Only HTTPS endpoints without embedded credentials or fragments are allowed."}
        require(token.length<=4096){"Bearer token exceeds 4096 characters."}
        val arr=apiArray(context)
        val next=JSONArray()
        for(i in 0 until arr.length()) {
            val item=arr.optJSONObject(i)?:continue
            if(item.optString("name")!=name)next.put(item)
        }
        next.put(JSONObject().put("name",name).put("url",parsed.toString()))
        val editor=prefs(context).edit().putString("apis",next.toString())
        if(token.isNotEmpty()) editor.putString("token:"+name,encrypt(token))
        else editor.remove("token:"+name)
        editor.apply()
    }
    fun removeApi(context:Context,name:String) {
        val arr=apiArray(context); val next=JSONArray()
        for(i in 0 until arr.length()) {
            val item=arr.optJSONObject(i)?:continue
            if(item.optString("name")!=name)next.put(item)
        }
        prefs(context).edit().putString("apis",next.toString()).remove("token:"+name).apply()
    }
    private fun isPublicAddress(address:InetAddress):Boolean {
        if(address.isAnyLocalAddress||address.isLoopbackAddress||address.isLinkLocalAddress||
            address.isSiteLocalAddress||address.isMulticastAddress) return false
        val b=address.address
        if(b.size==4) {
            val a=b[0].toInt() and 255
            val second=b[1].toInt() and 255
            val third=b[2].toInt() and 255
            val fourth=b[3].toInt() and 255
            return when {
                a==0 || a==10 || a==127 || a>=224 -> false
                a==100 && second in 64..127 -> false
                a==169 && second==254 -> false
                a==172 && second in 16..31 -> false
                a==192 && second==168 -> false
                a==192 && second==0 && (third==0 || third==2 || (third==88 && fourth==99)) -> false
                a==198 && (second==18 || second==19 || (second==51 && third==100)) -> false
                a==203 && second==0 && third==113 -> false
                else -> true
            }
        }
        if(b.size==16) {
            val first=b[0].toInt() and 255
            val second=b[1].toInt() and 255
            if((first and 0xfe)==0xfc) return false
            if(first==0xfe && (second and 0xc0)==0x80) return false
            if(first==0x20 && second==0x01 && (b[2].toInt() and 255)==0x0d && (b[3].toInt() and 255)==0xb8) return false
        }
        return true
    }

    private fun requirePublicHttpsHost(hostValue:String) {
        val host=hostValue.trim().removePrefix("[").removeSuffix("]").trimEnd('.').lowercase()
        require(host.isNotBlank() && !host.contains(":") && !host.matches(Regex("[0-9.]+")) &&
            host!="localhost" && !host.endsWith(".localhost") && !host.endsWith(".local") &&
            !host.endsWith(".internal") && !host.endsWith(".lan") && !host.endsWith(".home.arpa")) {
            "Private, local and IP-literal API hosts are not allowed."
        }
        val addresses=InetAddress.getAllByName(host)
        require(addresses.isNotEmpty() && addresses.all { isPublicAddress(it) }) {
            "API host resolves to a private or reserved network address."
        }
    }

    private fun openHttps(context:Context,profileName:String,path:String,maxBytes:Int,method:String="GET",body:String?=null):String {
        val profile=apiProfiles(context).firstOrNull { it.name==profileName } ?: error("API profile not found.")
        val base=URL(profile.baseUrl)
        requirePublicHttpsHost(base.host)
        require(method in setOf("GET","POST","PUT","PATCH","DELETE")) { "Unsupported API HTTP method." }
        require(path.length<=1024 && path.matches(Regex("[A-Za-z0-9_./?=&%-]*")) &&
            !path.contains("..") && !Regex("(?i)%2e|%2f|%5c").containsMatchIn(path) && !path.startsWith("//") && !path.startsWith("http",true)) {
            "Unsafe API relative path."
        }
        if(body!=null) {
            require(method in setOf("POST","PUT","PATCH") && body.toByteArray(Charsets.UTF_8).size<=16*1024) {
                "JSON request body is allowed only for POST, PUT or PATCH and is limited to 16 KiB."
            }
            val parsed=runCatching {
                val tokener=org.json.JSONTokener(body)
                val value=tokener.nextValue()
                if(tokener.nextClean()!=0.toChar()) null else value
            }.getOrNull()
            require(parsed is JSONObject || parsed is JSONArray) { "API request body must be a valid JSON object or array." }
        }
        val target=URL(base,path.removePrefix("/"))
        require(target.protocol=="https" && target.host.equals(base.host,true) && target.port==base.port && target.userInfo==null) {
            "API request must remain on the saved HTTPS origin."
        }
        val connection=target.openConnection() as HttpURLConnection
        try {
            connection.requestMethod=method
            connection.connectTimeout=8000
            connection.readTimeout=8000
            connection.instanceFollowRedirects=false
            connection.setRequestProperty("Accept","application/json")
            val token=prefs(context).getString("token:"+profileName,null)?.let { decrypt(it) }
            if(!token.isNullOrEmpty())connection.setRequestProperty("Authorization","Bearer "+token)
            if(body!=null) {
                connection.doOutput=true
                connection.setRequestProperty("Content-Type","application/json; charset=utf-8")
                connection.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            }
            val code=connection.responseCode
            val stream=if(code in 200..299) connection.inputStream else connection.errorStream
            val body=stream?.use { input ->
                val output=java.io.ByteArrayOutputStream()
                val buffer=ByteArray(4096); var total=0
                while(true) {
                    val count=input.read(buffer); if(count<0)break
                    total+=count; require(total<=maxBytes) { "API response exceeds the configured size limit." }
                    output.write(buffer,0,count)
                }
                output.toString("UTF-8")
            }.orEmpty()
            return JSONObject().put("status",code).put("body",body).toString()
        } finally { connection.disconnect() }
    }
    fun testApi(context:Context,name:String):String {
        val result=JSONObject(openHttps(context,name,"",16*1024))
        val code=result.optInt("status")
        return "HTTP "+code+(if(code in 200..299) " — connection successful." else " — endpoint responded with an error.")
    }
    fun executeCapability(context:Context,capability:String,inputJson:String):String {
        require(plugins(context).any { capability in it.capabilities }) { "No installed plugin has registered capability '"+capability+"'." }
        require(capability in setOf("apiGet","apiRequest")) { "Capability provider is not available for '"+capability+"'." }
        require(inputJson.length<=16*1024) { "Capability input exceeds 16 KiB." }
        val input=JSONObject(inputJson)
        val profile=input.optString("profile")
        require(profile.matches(Regex("[A-Za-z][A-Za-z0-9_-]{0,31}"))) { "Invalid API profile name." }
        val path=input.optString("path","")
        if(capability=="apiGet") {
            require(!input.has("body")&&!input.has("method")) { "apiGet accepts only profile and path." }
            return openHttps(context,profile,path,128*1024)
        }
        val method=input.optString("method","GET").uppercase()
        val bodyValue=input.opt("body")
        val body=if(bodyValue==null||bodyValue==JSONObject.NULL)null else bodyValue.toString()
        return openHttps(context,profile,path,4096,method,body)
    }

    private fun pluginArray(context:Context):JSONArray=runCatching { JSONArray(prefs(context).getString("plugins","[]")) }.getOrDefault(JSONArray())
    fun plugins(context:Context):List<ZPluginInfo> {
        val arr=pluginArray(context)
        return (0 until arr.length()).mapNotNull { i ->
            val item=arr.optJSONObject(i)?:return@mapNotNull null
            val caps=item.optJSONArray("capabilities")?:JSONArray()
            ZPluginInfo(item.optString("name"),item.optString("version"),(0 until caps.length()).map { caps.optString(it) })
        }
    }
    /** Installs only a bounded JSON manifest. Arbitrary plugin code is never extracted or executed. */
    fun installPlugin(context:Context,archive:ByteArray):ZPluginInfo {
        require(archive.size<=2*1024*1024){"Plugin archive exceeds 2 MiB."}
        var manifest:String?=null
        ZipInputStream(ByteArrayInputStream(archive)).use { zip ->
            var manifestCount=0
            var expandedBytes=0
            while(true) {
                val entry=zip.nextEntry?:break
                require(entry.name=="plugin.json" && !entry.isDirectory) {
                    "Plugin ZIP may contain only one root plugin.json manifest; executable payloads are not accepted."
                }
                manifestCount++
                require(manifestCount==1){"Plugin ZIP contains duplicate manifests."}
                val out=java.io.ByteArrayOutputStream()
                val buffer=ByteArray(4096)
                while(true) {
                    val count=zip.read(buffer); if(count<0)break
                    expandedBytes+=count
                    require(expandedBytes<=64*1024){"Plugin manifest is too large after decompression."}
                    out.write(buffer,0,count)
                }
                manifest=String(out.toByteArray(),Charsets.UTF_8)
                zip.closeEntry()
            }
            require(manifestCount==1){"Plugin ZIP must contain exactly one root plugin.json manifest."}
        }
        val json=JSONObject(manifest?:throw IllegalArgumentException("Plugin ZIP must contain a root plugin.json manifest."))
        val name=json.optString("name")
        val version=json.optString("version")
        require(name.matches(Regex("[A-Za-z][A-Za-z0-9_-]{0,31}"))){"Invalid plugin name."}
        require(version.matches(Regex("[0-9]+\\.[0-9]+(?:\\.[0-9]+)?"))){"Invalid plugin version."}
        val source=json.optJSONArray("capabilities")?:JSONArray()
        val caps=(0 until source.length()).map { source.getString(it) }
        require(caps.size<=32&&caps.all { it.matches(Regex("[A-Za-z][A-Za-z0-9_-]{0,31}")) }){"Invalid plugin capability list."}
        val stored=JSONObject().put("name",name).put("version",version).put("capabilities",JSONArray(caps))
        val old=pluginArray(context); val next=JSONArray()
        for(i in 0 until old.length()) {
            val item=old.optJSONObject(i)?:continue
            if(item.optString("name")!=name)next.put(item)
        }
        next.put(stored)
        prefs(context).edit().putString("plugins",next.toString()).apply()
        return ZPluginInfo(name,version,caps)
    }
    fun removePlugin(context:Context,name:String) {
        val old=pluginArray(context); val next=JSONArray()
        for(i in 0 until old.length()) {
            val item=old.optJSONObject(i)?:continue
            if(item.optString("name")!=name)next.put(item)
        }
        prefs(context).edit().putString("plugins",next.toString()).apply()
    }
}

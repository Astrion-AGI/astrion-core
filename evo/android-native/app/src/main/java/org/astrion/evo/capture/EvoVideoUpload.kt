package org.astrion.evo.capture

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.Base64

object EvoVideoUpload {
    private fun request(url: URL, method: String, headers: Map<String,String> = emptyMap(), payload: ByteArray? = null): Pair<Int, Pair<Map<String,List<String>?>,String>> {
        val c = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 15000
            readTimeout = 90000
            doInput = true
            headers.forEach { (k,v) -> setRequestProperty(k,v) }
            if (payload != null) { doOutput = true; setFixedLengthStreamingMode(payload.size); outputStream.use { it.write(payload) } }
        }
        val code = c.responseCode
        val text = (if (code in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
        val responseHeaders = c.headerFields
        c.disconnect()
        return code to (responseHeaders to text)
    }

    fun analyze(baseUrl: String, accessKey: String, videoUrl: String, question: String, title: String, framesDir: File): String {
        val base = URL(baseUrl.trim().trimEnd('/') + "/")
        require(base.protocol == "https" && base.host.lowercase().endsWith(".app.github.dev") && base.userInfo == null) { "E.V.O. server must be an HTTPS GitHub Codespaces forwarded URL. Other hosts are blocked to protect your access key." }
        val target = URL(videoUrl)\n        require(target.protocol == "https" && target.host.lowercase() in setOf("youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be")) { "Only public YouTube HTTPS video URLs are supported." }\n        val bootstrap = request(URL(base, "mobile-bootstrap"), "GET")
        require(bootstrap.first == 200) { "E.V.O. server bootstrap failed (HTTP ${bootstrap.first})." }
        val loginCsrf = JSONObject(bootstrap.second.second).optString("loginCsrfToken")
        require(loginCsrf.matches(Regex("[a-fA-F0-9]{64}"))) { "E.V.O. server did not provide a valid login challenge." }
        val loginBody = JSONObject().put("key", accessKey.trim()).toString().toByteArray(Charsets.UTF_8)
        val login = request(URL(base, "login"), "POST", mapOf("Content-Type" to "application/json", "X-EVO-CSRF" to loginCsrf), loginBody)
        require(login.first == 200) { "E.V.O. sign-in failed (HTTP ${login.first}). Check the access key and server URL." }
        val cookie = login.second.first.entries.firstOrNull { it.key.equals("Set-Cookie", true) }?.value?.firstOrNull()?.substringBefore(';')
            ?: throw IllegalStateException("E.V.O. sign-in did not return a session cookie.")
        val csrf = JSONObject(login.second.second).optString("csrfToken")
        require(csrf.matches(Regex("[a-fA-F0-9]{64}"))) { "E.V.O. sign-in did not return a valid session proof." }

        val files = framesDir.listFiles()?.filter { it.extension.equals("jpg", true) }?.sortedBy { it.name } ?: emptyList()
        require(files.isNotEmpty() && files.size <= 6) { "No valid captured frames found." }
        val evidence = JSONArray()
        for (file in files) {
            val bytes = file.readBytes()
            require(bytes.size in 4..150000) { "A captured frame exceeds the safe upload size." }
            val digest = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
            val seconds = Regex("frame_\\d+_(\\d+)ms").find(file.name)?.groupValues?.get(1)?.toLongOrNull()?.div(1000.0)
                ?: ((evidence.length() + 1) * 2.5)
            evidence.put(JSONObject()
                .put("videoTitle", title.take(180))
                .put("videoUrl", videoUrl.take(2048))
                .put("timeSeconds", seconds)
                .put("sha256", digest)
                .put("dataUrl", "data:image/jpeg;base64," + Base64.getEncoder().encodeToString(bytes)))
        }
        val payload = JSONObject().put("query", question.ifBlank { "Analyze the video shown in these user-consented Android screen captures." })
            .put("targetUrl", videoUrl).put("frameEvidence", evidence).toString().toByteArray(Charsets.UTF_8)
        require(payload.size <= 2_700_000) { "Captured evidence exceeds E.V.O.'s upload limit." }
        val result = request(URL(base, "video-research"), "POST", mapOf(
            "Content-Type" to "application/json", "Cookie" to cookie, "X-EVO-CSRF" to csrf
        ), payload)
        require(result.first == 200) { "E.V.O. analysis request failed (HTTP ${result.first}): ${JSONObject(result.second.second).optString("error", "Unknown server error")}" }
        val response = JSONObject(result.second.second)
        val status = response.optString("analysisStatus", "unknown")
        val analysis = response.optJSONObject("analysis")
        if (status != "analyzed" || analysis == null) {
            return "Frames reached E.V.O., but AI analysis is not configured or unavailable. Status: $status. ${response.optString("message")}"
        }
        return buildString {
            append("E.V.O. analyzed ${files.size} captured frames.\n\n")
            append(analysis.optString("summary", "Analysis returned without a summary."))
            append("\n\nVisual observations:")
            val visual = analysis.optJSONArray("visualObservations")
            if (visual != null) for (i in 0 until visual.length()) append("\n• ").append(visual.optString(i))
            append("\n\nGameplay observations:")
            val gameplay = analysis.optJSONArray("gameplayObservations")
            if (gameplay != null) for (i in 0 until gameplay.length()) append("\n• ").append(gameplay.optString(i))
            append("\n\nOriginal design lessons:")
            val lessons = analysis.optJSONArray("originalDesignLessons")
            if (lessons != null) for (i in 0 until lessons.length()) append("\n• ").append(lessons.optString(i))
            append("\n\nNote: frame times are approximate capture-session offsets, not verified YouTube timestamps.")
        }
    }
}

package com.vision.companion

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.TimeUnit

data class ChatMessageItem(
    val id: String,
    val role: String,
    val content: String
)

class VisionClient(
    private val baseUrl: String,
    private val token: String
) {
    private val http = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(45, TimeUnit.SECONDS)
        .build()

    private var webSocket: WebSocket? = null
    private var activeTrack: AudioTrack? = null

    fun connectWebSocket(
        onConnected: (Boolean) -> Unit,
        onState: (String) -> Unit,
        onDelta: (String) -> Unit,
        onCompleted: (String, String) -> Unit,
        onError: (String) -> Unit
    ) {
        val wsUrl = baseUrl.replaceFirst("http", "ws").trimEnd('/') + "/ws?token=$token"
        val req = Request.Builder().url(wsUrl).build()

        webSocket = http.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                onConnected(true)
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                val json = JSONObject(text)
                when (json.optString("type")) {
                    "assistant.state" -> onState(json.optString("state", "idle"))
                    "chat.delta" -> onDelta(json.optString("delta", ""))
                    "voice.tts_chunk" -> {
                        val b64 = json.optString("audioBase64", "")
                        if (b64.isNotEmpty()) playWavBase64(b64)
                    }
                    "chat.completed" -> {
                        val resp = json.getJSONObject("response")
                        val convId = resp.getString("conversationId")
                        val msg = resp.getJSONObject("assistantMessage").getString("content")
                        onCompleted(convId, msg)
                    }
                    "chat.error" -> onError(json.optString("error", "Unknown error"))
                }
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                onConnected(false)
                onError(t.message ?: "WebSocket connection failed")
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                onConnected(false)
            }
        })
    }

    fun sendChat(assistantId: String, conversationId: String?, message: String, source: String = "android") {
        val payload = JSONObject().apply {
            put("type", "chat.send")
            put("requestId", UUID.randomUUID().toString())
            put("assistantId", assistantId)
            if (conversationId != null) put("conversationId", conversationId)
            put("message", message)
            put("source", source)
        }
        webSocket?.send(payload.toString())
    }

    fun selectAssistant(assistantId: String) {
        val payload = JSONObject().apply {
            put("type", "assistant.select")
            put("assistantId", assistantId)
        }
        webSocket?.send(payload.toString())
    }

    fun interrupt() {
        stopPlayback()
        val payload = JSONObject().apply { put("type", "voice.interrupt") }
        webSocket?.send(payload.toString())
    }

    suspend fun transcribePcm(pcmBytes: ByteArray, sampleRate: Int = 16000): String =
        withContext(Dispatchers.IO) {
            val req = Request.Builder()
                .url("${baseUrl.trimEnd('/')}/api/v1/voice/stt?sampleRate=$sampleRate")
                .addHeader("Authorization", "Bearer $token")
                .post(pcmBytes.toRequestBody("application/octet-stream".toMediaType()))
                .build()

            http.newCall(req).execute().use { res ->
                if (!res.isSuccessful) {
                    throw IllegalStateException("STT failed (${res.code})")
                }
                val body = JSONObject(res.body?.string() ?: "{}")
                body.optString("text", "")
            }
        }

    private fun playWavBase64(b64: String) {
        val wav = Base64.decode(b64, Base64.DEFAULT)
        if (wav.size <= 44) return
        val pcm = wav.copyOfRange(44, wav.size)
        stopPlayback()

        val track = AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANT)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            )
            .setAudioFormat(
                AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(22050)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build()
            )
            .setBufferSizeInBytes(pcm.size)
            .setTransferMode(AudioTrack.MODE_STATIC)
            .build()

        activeTrack = track
        track.write(pcm, 0, pcm.size)
        track.play()
    }

    fun stopPlayback() {
        activeTrack?.let {
            try {
                it.stop()
                it.release()
            } catch (_: Exception) {
            }
        }
        activeTrack = null
    }

    fun disconnect() {
        stopPlayback()
        webSocket?.close(1000, "Client closed")
        webSocket = null
    }

    companion object {
        suspend fun pairDevice(
            baseUrl: String,
            deviceName: String,
            pairingCode: String
        ): String = withContext(Dispatchers.IO) {
            val client = OkHttpClient()
            val bodyJson = JSONObject().apply {
                put("deviceName", deviceName)
                put("deviceType", "android")
                put("pairingCode", pairingCode)
            }
            val req = Request.Builder()
                .url("${baseUrl.trimEnd('/')}/api/v1/devices/pair")
                .post(bodyJson.toString().toRequestBody("application/json".toMediaType()))
                .build()

            client.newCall(req).execute().use { res ->
                val text = res.body?.string() ?: "{}"
                if (!res.isSuccessful) {
                    val err = JSONObject(text).optString("error", "Pairing failed")
                    throw IllegalStateException(err)
                }
                JSONObject(text).getString("token")
            }
        }
    }
}

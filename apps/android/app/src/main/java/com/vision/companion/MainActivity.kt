package com.vision.companion

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import java.io.ByteArrayOutputStream
import java.util.UUID

data class AssistantUiMeta(
    val id: String,
    val label: String,
    val subtitle: String,
    val colors: List<Color>
)

private val ASSISTANTS = listOf(
    AssistantUiMeta("jarvis", "JARVIS", "Security AI", listOf(Color(0xFFFDBA74), Color(0xFFEA580C))),
    AssistantUiMeta("friday", "FRIDAY", "Socialization AI", listOf(Color(0xFFC7D2FE), Color(0xFF6366F1))),
    AssistantUiMeta("edith", "EDITH", "Recreational AI", listOf(Color(0xFFFCA5A5), Color(0xFF991B1B))),
    AssistantUiMeta("wall-e", "WALL-E", "Curiosity AI", listOf(Color(0xFFF1F5F9), Color(0xFF64748B))),
    AssistantUiMeta("vision", "VISION", "Central Intelligence", listOf(Color(0xFFFDE68A), Color(0xFFF59E0B)))
)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme {
                Surface(modifier = Modifier.fillMaxSize(), color = Color(0xFFFAF9F6)) {
                    VisionCompanionRoot()
                }
            }
        }
    }
}

@Composable
fun VisionCompanionRoot() {
    val context = LocalContext.current
    val prefs = remember { context.getSharedPreferences("vision_prefs", Context.MODE_PRIVATE) }
    var hostUrl by remember { mutableStateOf(prefs.getString("host_url", "http://192.168.1.100:3927") ?: "") }
    var authToken by remember { mutableStateOf(prefs.getString("auth_token", "") ?: "") }

    if (authToken.isEmpty()) {
        PairingScreen(
            initialUrl = hostUrl,
            onPaired = { url, token ->
                prefs.edit().putString("host_url", url).putString("auth_token", token).apply()
                hostUrl = url
                authToken = token
            }
        )
    } else {
        AssistantScreen(
            hostUrl = hostUrl,
            authToken = authToken,
            onUnpair = {
                prefs.edit().remove("auth_token").apply()
                authToken = ""
            }
        )
    }
}

@Composable
fun PairingScreen(initialUrl: String, onPaired: (String, String) -> Unit) {
    var url by remember { mutableStateOf(initialUrl) }
    var code by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    Column(
        modifier = Modifier.fillMaxSize().padding(28.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text("V.I.S.I.O.N.", fontSize = 28.sp, fontWeight = FontWeight.SemiBold, color = Color(0xFF1C1917))
        Spacer(Modifier.height(6.dp))
        Text("Pair with your Windows VISION host", fontSize = 14.sp, color = Color(0xFF78716C))
        Spacer(Modifier.height(28.dp))

        OutlinedTextField(
            value = url,
            onValueChange = { url = it },
            label = { Text("Desktop Host URL") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = code,
            onValueChange = { code = it },
            label = { Text("6-Digit Pairing Code") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        if (error != null) {
            Spacer(Modifier.height(10.dp))
            Text(error!!, color = Color(0xFFB91C1C), fontSize = 12.sp)
        }
        Spacer(Modifier.height(20.dp))
        Button(
            onClick = {
                loading = true
                error = null
                scope.launch {
                    try {
                        val token = VisionClient.pairDevice(url, Build.MODEL ?: "Android", code.trim())
                        onPaired(url.trim(), token)
                    } catch (e: Exception) {
                        error = e.message ?: "Pairing failed"
                    } finally {
                        loading = false
                    }
                }
            },
            enabled = !loading && url.isNotBlank() && code.length >= 4,
            modifier = Modifier.fillMaxWidth().height(48.dp),
            shape = RoundedCornerShape(24.dp)
        ) {
            Text(if (loading) "Pairing..." else "Connect to Host")
        }
    }
}

@Composable
fun AssistantScreen(hostUrl: String, authToken: String, onUnpair: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val client = remember(hostUrl, authToken) { VisionClient(hostUrl, authToken) }

    var selectedId by remember { mutableStateOf("vision") }
    var assistantState by remember { mutableStateOf("idle") }
    var connected by remember { mutableStateOf(false) }
    var conversationId by remember { mutableStateOf<String?>(null) }
    var messages by remember { mutableStateOf(listOf<ChatMessageItem>()) }
    var streamingText by remember { mutableStateOf("") }
    var textInput by remember { mutableStateOf("") }
    var recording by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    val micPermLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (!granted) errorMsg = "Microphone permission is required for voice."
    }

    LaunchedEffect(client) {
        client.connectWebSocket(
            onConnected = { connected = it },
            onState = { assistantState = it },
            onDelta = { delta -> streamingText += delta },
            onCompleted = { convId, reply ->
                conversationId = convId
                streamingText = ""
                messages = messages + ChatMessageItem(UUID.randomUUID().toString(), "assistant", reply)
            },
            onError = { errorMsg = it }
        )
    }

    DisposableEffect(client) {
        onDispose { client.disconnect() }
    }

    val activeMeta = ASSISTANTS.first { it.id == selectedId }
    val pulseTransition = rememberInfiniteTransition(label = "orb")
    val pulseScale by pulseTransition.animateFloat(
        initialValue = 0.97f,
        targetValue = if (assistantState == "speaking" || assistantState == "listening") 1.09f else 1.02f,
        animationSpec = infiniteRepeatable(tween(1200), RepeatMode.Reverse),
        label = "scale"
    )

    Column(
        modifier = Modifier.fillMaxSize().padding(horizontal = 20.dp, vertical = 16.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        // Top bar
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                if (connected) "Connected" else "Reconnecting...",
                fontSize = 12.sp,
                color = if (connected) Color(0xFF15803D) else Color(0xFFB45309)
            )
            TextButton(onClick = onUnpair) {
                Text("Disconnect", fontSize = 12.sp, color = Color(0xFF78716C))
            }
        }

        // Five Assistant Selectors
        Row(
            modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
            horizontalArrangement = Arrangement.SpaceEvenly
        ) {
            ASSISTANTS.forEach { item ->
                val isSelected = item.id == selectedId
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    modifier = Modifier.clickable {
                        selectedId = item.id
                        conversationId = null
                        messages = emptyList()
                        client.selectAssistant(item.id)
                    }
                ) {
                    Box(
                        modifier = Modifier
                            .size(44.dp)
                            .clip(CircleShape)
                            .background(Brush.radialGradient(item.colors))
                            .then(
                                if (isSelected) Modifier.border(2.5.dp, Color(0xFF1C1917), CircleShape)
                                else Modifier
                            )
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        item.label,
                        fontSize = 10.sp,
                        fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Normal,
                        color = if (isSelected) Color(0xFF1C1917) else Color(0xFF78716C)
                    )
                }
            }
        }

        Spacer(Modifier.height(16.dp))

        // Central Orb
        Box(
            modifier = Modifier
                .size(164.dp)
                .scale(pulseScale)
                .clip(CircleShape)
                .background(Brush.radialGradient(activeMeta.colors))
                .clickable {
                    if (assistantState == "speaking") {
                        client.interrupt()
                    }
                }
        )

        Spacer(Modifier.height(12.dp))
        Text(activeMeta.label, fontSize = 22.sp, fontWeight = FontWeight.SemiBold)
        Text("${activeMeta.subtitle} • ${assistantState.replaceFirstChar { it.uppercase() }}", fontSize = 13.sp, color = Color(0xFF78716C))

        if (errorMsg != null) {
            Text(errorMsg!!, fontSize = 11.sp, color = Color(0xFFB91C1C), modifier = Modifier.padding(top = 6.dp))
        }

        // Transcript
        LazyColumn(
            modifier = Modifier.weight(1f).fillMaxWidth().padding(vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            items(messages, key = { it.id }) { m ->
                Box(
                    modifier = Modifier.fillMaxWidth(),
                    contentAlignment = if (m.role == "user") Alignment.CenterEnd else Alignment.CenterStart
                ) {
                    Text(
                        text = m.content,
                        fontSize = 13.sp,
                        color = if (m.role == "user") Color(0xFF57534E) else Color(0xFF1C1917),
                        modifier = Modifier
                            .background(Color.White, RoundedCornerShape(14.dp))
                            .padding(horizontal = 12.dp, vertical = 8.dp)
                    )
                }
            }
            if (streamingText.isNotEmpty()) {
                item {
                    Text(
                        text = streamingText,
                        fontSize = 13.sp,
                        color = Color(0xFF1C1917),
                        modifier = Modifier
                            .background(Color.White, RoundedCornerShape(14.dp))
                            .padding(horizontal = 12.dp, vertical = 8.dp)
                    )
                }
            }
        }

        // Controls
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            OutlinedTextField(
                value = textInput,
                onValueChange = { textInput = it },
                placeholder = { Text("Message ${activeMeta.label}...") },
                singleLine = true,
                shape = RoundedCornerShape(24.dp),
                modifier = Modifier.weight(1f)
            )
            Button(
                onClick = {
                    val trimmed = textInput.trim()
                    if (trimmed.isNotEmpty()) {
                        messages = messages + ChatMessageItem(UUID.randomUUID().toString(), "user", trimmed)
                        client.sendChat(selectedId, conversationId, trimmed, "android")
                        textInput = ""
                    }
                },
                shape = CircleShape
            ) {
                Text("Send")
            }
        }

        Spacer(Modifier.height(8.dp))

        Button(
            onClick = {
                val hasMic = ContextCompat.checkSelfPermission(
                    context,
                    Manifest.permission.RECORD_AUDIO
                ) == PackageManager.PERMISSION_GRANTED
                if (!hasMic) {
                    micPermLauncher.launch(Manifest.permission.RECORD_AUDIO)
                    return@Button
                }
                if (assistantState == "speaking") {
                    client.interrupt()
                    return@Button
                }
                if (!recording) {
                    recording = true
                    assistantState = "listening"
                    scope.launch(Dispatchers.IO) {
                        val sampleRate = 16000
                        val bufSize = AudioRecord.getMinBufferSize(
                            sampleRate,
                            AudioFormat.CHANNEL_IN_MONO,
                            AudioFormat.ENCODING_PCM_16BIT
                        )
                        val recorder = AudioRecord(
                            MediaRecorder.AudioSource.VOICE_COMMUNICATION,
                            sampleRate,
                            AudioFormat.CHANNEL_IN_MONO,
                            AudioFormat.ENCODING_PCM_16BIT,
                            bufSize
                        )
                        val out = ByteArrayOutputStream()
                        val chunk = ByteArray(bufSize)
                        recorder.startRecording()
                        while (recording) {
                            val read = recorder.read(chunk, 0, chunk.size)
                            if (read > 0) out.write(chunk, 0, read)
                        }
                        recorder.stop()
                        recorder.release()
                        val pcm = out.toByteArray()
                        if (pcm.isNotEmpty()) {
                            try {
                                val transcript = client.transcribePcm(pcm, sampleRate)
                                if (transcript.isNotBlank()) {
                                    messages = messages + ChatMessageItem(UUID.randomUUID().toString(), "user", transcript)
                                    client.sendChat(selectedId, conversationId, transcript, "android")
                                }
                            } catch (e: Exception) {
                                errorMsg = e.message
                            }
                        }
                    }
                } else {
                    recording = false
                }
            },
            shape = RoundedCornerShape(24.dp),
            colors = ButtonDefaults.buttonColors(
                containerColor = if (recording) Color(0xFFEA580C) else Color(0xFF1C1917)
            ),
            modifier = Modifier.fillMaxWidth().height(46.dp)
        ) {
            Text(
                when {
                    assistantState == "speaking" -> "Tap to Interrupt"
                    recording -> "Stop & Send Voice"
                    else -> "Hold / Tap to Speak"
                }
            )
        }
    }
}

import JSZip from "jszip";

export interface AndroidProjectFile {
  path: string;
  name: string;
  language: "kotlin" | "xml" | "gradle" | "markdown";
  role: string;
  description: string;
  content: string;
}

const DEFAULT_WS_ENDPOINT =
  "wss://ais-pre-2nqs3adit525wfpawaycar-293745939287.asia-northeast1.run.app/live";

export const ANDROID_PROJECT_FILES: AndroidProjectFile[] = [
  {
    path: "JARVIS_Android/app/src/main/AndroidManifest.xml",
    name: "AndroidManifest.xml",
    language: "xml",
    role: "Permissions & Foreground Service",
    description:
      "Declares Android 14/15 microphone foreground service, wake lock, notification, and internet permissions so JARVIS keeps running when the screen locks.",
    content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <!-- Network & Background Voice Permissions -->
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MICROPHONE" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />

    <!-- Optional: share approximate GPS with JARVIS globe/context -->
    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />

    <application
        android:allowBackup="false"
        android:label="JARVIS Voice"
        android:theme="@style/Theme.Material3.Dark.NoActionBar">

        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:windowSoftInputMode="adjustResize">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <!-- Keeps mic + WebSocket alive even when phone screen turns off or locks -->
        <service
            android:name=".JarvisVoiceService"
            android:enabled="true"
            android:exported="false"
            android:foregroundServiceType="microphone" />

    </application>

</manifest>
`,
  },
  {
    path: "JARVIS_Android/app/src/main/java/com/jarvis/studio/JarvisVoiceService.kt",
    name: "JarvisVoiceService.kt",
    language: "kotlin",
    role: "Screen-Off Foreground Voice Engine",
    description:
      "Runs a persistent microphone foreground service with a CPU partial WakeLock, 16kHz AudioRecord capture (with echo cancellation), 24kHz AudioTrack playback, and OkHttp WebSocket bridge to JARVIS Studio /live.",
    content: `package com.jarvis.studio

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Base64
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.net.URLEncoder
import java.util.concurrent.TimeUnit
import kotlin.math.sqrt

class JarvisVoiceService : Service() {

    companion object {
        const val ACTION_START = "com.jarvis.studio.ACTION_START"
        const val ACTION_STOP = "com.jarvis.studio.ACTION_STOP"
        const val EXTRA_WS_URL = "extra_ws_url"
        const val DEFAULT_WS_URL = "${DEFAULT_WS_ENDPOINT}"

        private const val CHANNEL_ID = "jarvis_voice_channel"
        private const val NOTIFICATION_ID = 7042
        private const val INPUT_RATE = 16000
        private const val OUTPUT_RATE = 24000

        private val _status = MutableStateFlow("Standby")
        val status: StateFlow<String> = _status

        private val _running = MutableStateFlow(false)
        val running: StateFlow<Boolean> = _running
    }

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val httpClient = OkHttpClient.Builder()
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .pingInterval(20, TimeUnit.SECONDS)
        .build()

    private var wakeLock: PowerManager.WakeLock? = null
    private var webSocket: WebSocket? = null
    private var audioRecord: AudioRecord? = null
    private var echoCanceler: AcousticEchoCanceler? = null
    private var audioTrack: AudioTrack? = null
    private var captureJob: Job? = null

    @Volatile
    private var lastJarvisAudioAtMs: Long = 0L

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopEverything()
            stopSelf()
            return START_NOT_STICKY
        }

        val rawUrl = intent?.getStringExtra(EXTRA_WS_URL)?.trim().orEmpty()
            .ifEmpty { DEFAULT_WS_URL }

        startForegroundMic(buildNotification("Kumokonekta kay JARVIS..."))
        acquireWakeLock()

        if (!_running.value) {
            _running.value = true
            _status.value = "Kumokonekta..."
            initAudioTrack()
            connectWebSocket(rawUrl)
        }
        return START_STICKY
    }

    private fun startForegroundMic(notification: Notification) {
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
        } else {
            0
        }
        ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, type)
    }

    private fun createNotificationChannel() {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val channel = NotificationChannel(
            CHANNEL_ID,
            "JARVIS Background Voice",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "Keeps JARVIS listening even when the screen turns off."
            setShowBadge(false)
        }
        manager.createNotificationChannel(channel)
    }

    private fun buildNotification(text: String): Notification {
        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val stopIntent = PendingIntent.getService(
            this,
            1,
            Intent(this, JarvisVoiceService::class.java).apply { action = ACTION_STOP },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("JARVIS Live Active")
            .setContentText(text)
            .setOngoing(true)
            .setContentIntent(openIntent)
            .addAction(android.R.drawable.ic_media_pause, "Stop", stopIntent)
            .build()
    }

    private fun updateNotification(text: String) {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.notify(NOTIFICATION_ID, buildNotification(text))
    }

    private fun acquireWakeLock() {
        if (wakeLock?.isHeld == true) return
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "jarvis:voice_cpu_lock").apply {
            setReferenceCounted(false)
            acquire(60 * 60 * 1000L) // 1 hour safety cap; renewed on restart
        }
    }

    private fun initAudioTrack() {
        val minBuf = AudioTrack.getMinBufferSize(
            OUTPUT_RATE,
            AudioFormat.CHANNEL_OUT_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        )
        audioTrack = AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            )
            .setAudioFormat(
                AudioFormat.Builder()
                    .setSampleRate(OUTPUT_RATE)
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build()
            )
            .setBufferSizeInBytes(maxOf(minBuf, OUTPUT_RATE / 2))
            .setTransferMode(AudioTrack.MODE_STREAM)
            .build()
            .also { it.play() }
    }

    private fun connectWebSocket(baseUrl: String) {
        val deviceTag = URLEncoder.encode(
            "Android Phone (\${Build.MODEL})",
            "UTF-8"
        )
        val sep = if (baseUrl.contains("?")) "&" else "?"
        val finalUrl = "$baseUrl\${sep}device=$deviceTag"

        val request = Request.Builder().url(finalUrl).build()
        webSocket = httpClient.newWebSocket(request, object : WebSocketListener() {
            override fun onMessage(ws: WebSocket, text: String) {
                if (!_running.value) return
                try {
                    val json = JSONObject(text)
                    when (json.optString("type")) {
                        "ready" -> {
                            _status.value = "Live · Nakikinig kahit naka-lock"
                            updateNotification("Nakikinig kahit naka-off ang screen")
                            startMicLoop(ws)
                        }
                        "audio" -> {
                            val b64 = json.optString("data")
                            if (b64.isNotEmpty()) {
                                val pcm = Base64.decode(b64, Base64.DEFAULT)
                                lastJarvisAudioAtMs = System.currentTimeMillis()
                                _status.value = "Nagsasalita si JARVIS..."
                                audioTrack?.write(pcm, 0, pcm.size)
                            }
                        }
                        "interrupted" -> {
                            audioTrack?.pause()
                            audioTrack?.flush()
                            audioTrack?.play()
                            _status.value = "Live · Nakikinig"
                        }
                        "turn_complete" -> {
                            _status.value = "Live · Nakikinig kahit naka-lock"
                        }
                        "error" -> {
                            val err = json.optString("message", "Server error")
                            _status.value = "Error: $err"
                            updateNotification(err)
                        }
                        "closed" -> {
                            stopEverything()
                            stopSelf()
                        }
                    }
                } catch (_: Exception) {
                    // Ignore malformed packets
                }
            }

            override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) {
                if (_running.value) {
                    _status.value = "Nawala ang connection: \${t.message ?: "offline"}"
                    updateNotification("Disconnected — buksan ang app para i-reconnect")
                    stopEverything()
                    stopSelf()
                }
            }
        })
    }

    @SuppressLint("MissingPermission")
    private fun startMicLoop(ws: WebSocket) {
        if (captureJob?.isActive == true) return
        val minBuf = AudioRecord.getMinBufferSize(
            INPUT_RATE,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        )
        val bufferSize = maxOf(minBuf, 4096)
        val recorder = AudioRecord(
            MediaRecorder.AudioSource.VOICE_COMMUNICATION,
            INPUT_RATE,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
            bufferSize
        )
        audioRecord = recorder

        if (AcousticEchoCanceler.isAvailable()) {
            echoCanceler = AcousticEchoCanceler.create(recorder.audioSessionId)?.apply {
                enabled = true
            }
        }

        recorder.startRecording()
        captureJob = serviceScope.launch {
            val readBuf = ByteArray(2048)
            while (isActive && _running.value) {
                val read = recorder.read(readBuf, 0, readBuf.size)
                if (read <= 0) continue

                // Mild echo-tail suppression so speaker bleed won't interrupt JARVIS
                val sinceJarvis = System.currentTimeMillis() - lastJarvisAudioAtMs
                if (sinceJarvis < 320 && computeRms(readBuf, read) < 0.08) {
                    continue
                }

                val b64 = Base64.encodeToString(readBuf, 0, read, Base64.NO_WRAP)
                val payload = JSONObject().put("audio", b64).toString()
                ws.send(payload)
            }
        }
    }

    private fun computeRms(bytes: ByteArray, length: Int): Double {
        var sumSq = 0.0
        var samples = 0
        var i = 0
        while (i + 1 < length) {
            val s = ((bytes[i + 1].toInt() shl 8) or (bytes[i].toInt() and 0xFF)).toShort()
            val norm = s / 32768.0
            sumSq += norm * norm
            samples++
            i += 2
        }
        return if (samples == 0) 0.0 else sqrt(sumSq / samples)
    }

    private fun stopEverything() {
        _running.value = false
        captureJob?.cancel()
        captureJob = null

        try {
            echoCanceler?.release()
        } catch (_: Exception) {}
        echoCanceler = null

        try {
            audioRecord?.stop()
            audioRecord?.release()
        } catch (_: Exception) {}
        audioRecord = null

        try {
            audioTrack?.stop()
            audioTrack?.release()
        } catch (_: Exception) {}
        audioTrack = null

        try {
            webSocket?.close(1000, "user_stop")
        } catch (_: Exception) {}
        webSocket = null

        try {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        } catch (_: Exception) {}
        wakeLock = null

        _status.value = "Standby"
    }

    override fun onDestroy() {
        stopEverything()
        serviceScope.cancel()
        super.onDestroy()
    }
}
`,
  },
  {
    path: "JARVIS_Android/app/src/main/java/com/jarvis/studio/MainActivity.kt",
    name: "MainActivity.kt",
    language: "kotlin",
    role: "Control Activity & Runtime Permissions",
    description:
      "Requests microphone and notification permissions, saves your JARVIS Studio WebSocket URL, and starts/stops the screen-off JarvisVoiceService.",
    content: `package com.jarvis.studio

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.launch

class MainActivity : AppCompatActivity() {

    private lateinit var urlInput: EditText
    private lateinit var statusView: TextView
    private lateinit var toggleButton: Button

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { grants ->
        val micGranted = grants[Manifest.permission.RECORD_AUDIO] == true
        if (micGranted) {
            startVoiceService()
        } else {
            statusView.text = "Kailangan ng Microphone permission para makausap si JARVIS."
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val prefs = getSharedPreferences("jarvis_prefs", MODE_PRIVATE)
        val savedUrl = prefs.getString("ws_url", JarvisVoiceService.DEFAULT_WS_URL)
            ?: JarvisVoiceService.DEFAULT_WS_URL

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setBackgroundColor(Color.parseColor("#03070E"))
            setPadding(56, 120, 56, 80)
        }

        val title = TextView(this).apply {
            text = "J . A . R . V . I . S"
            textSize = 24f
            letterSpacing = 0.22f
            setTextColor(Color.parseColor("#22D3EE"))
        }

        val subtitle = TextView(this).apply {
            text = "Android Screen-Off Voice Client"
            textSize = 13f
            setTextColor(Color.parseColor("#7C99C4"))
            setPadding(0, 16, 0, 56)
        }

        statusView = TextView(this).apply {
            text = "Standby"
            textSize = 15f
            setTextColor(Color.parseColor("#E6F1FF"))
            gravity = Gravity.CENTER
            setPadding(0, 0, 0, 48)
        }

        val urlLabel = TextView(this).apply {
            text = "JARVIS Studio Live WebSocket URL"
            textSize = 12f
            setTextColor(Color.parseColor("#7C99C4"))
            setPadding(0, 0, 0, 12)
        }

        urlInput = EditText(this).apply {
            setText(savedUrl)
            textSize = 12f
            setTextColor(Color.parseColor("#E6F1FF"))
            setHintTextColor(Color.parseColor("#4D668C"))
            setBackgroundColor(Color.parseColor("#0A1222"))
            setPadding(32, 28, 32, 28)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = 48 }
        }

        toggleButton = Button(this).apply {
            text = "Start Background Voice"
            setBackgroundColor(Color.parseColor("#06B6D4"))
            setTextColor(Color.parseColor("#030B14"))
            isAllCaps = false
            textSize = 15f
            setPadding(48, 36, 48, 36)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
            setOnClickListener {
                if (JarvisVoiceService.running.value) {
                    stopVoiceService()
                } else {
                    prefs.edit().putString("ws_url", urlInput.text.toString().trim()).apply()
                    ensurePermissionsAndStart()
                }
            }
        }

        val hint = TextView(this).apply {
            text = "Kapag Start na, puwede mo nang i-lock o patayin ang screen — tuloy pa rin ang usapan gamit ang Foreground Service."
            textSize = 12f
            gravity = Gravity.CENTER
            setTextColor(Color.parseColor("#6B87B0"))
            setPadding(0, 48, 0, 0)
        }

        root.addView(title)
        root.addView(subtitle)
        root.addView(statusView)
        root.addView(urlLabel)
        root.addView(urlInput)
        root.addView(toggleButton)
        root.addView(hint)
        setContentView(root)

        lifecycleScope.launch {
            combine(JarvisVoiceService.status, JarvisVoiceService.running) { st, run ->
                st to run
            }.collect { (st, run) ->
                statusView.text = st
                toggleButton.text = if (run) "Stop Voice Service" else "Start Background Voice"
                toggleButton.setBackgroundColor(
                    Color.parseColor(if (run) "#EF4444" else "#06B6D4")
                )
            }
        }
    }

    private fun ensurePermissionsAndStart() {
        val needed = mutableListOf<String>()
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED
        ) {
            needed.add(Manifest.permission.RECORD_AUDIO)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
            != PackageManager.PERMISSION_GRANTED
        ) {
            needed.add(Manifest.permission.POST_NOTIFICATIONS)
        }

        if (needed.isEmpty()) {
            startVoiceService()
        } else {
            permissionLauncher.launch(needed.toTypedArray())
        }
    }

    private fun startVoiceService() {
        val wsUrl = urlInput.text.toString().trim().ifEmpty { JarvisVoiceService.DEFAULT_WS_URL }
        val intent = Intent(this, JarvisVoiceService::class.java).apply {
            action = JarvisVoiceService.ACTION_START
            putExtra(JarvisVoiceService.EXTRA_WS_URL, wsUrl)
        }
        ContextCompat.startForegroundService(this, intent)
    }

    private fun stopVoiceService() {
        val intent = Intent(this, JarvisVoiceService::class.java).apply {
            action = JarvisVoiceService.ACTION_STOP
        }
        startService(intent)
    }
}
`,
  },
  {
    path: "JARVIS_Android/app/build.gradle.kts",
    name: "app/build.gradle.kts",
    language: "gradle",
    role: "Android Module Build Config",
    description:
      "Targets Android 15 (API 35) with OkHttp WebSocket, Coroutines, AndroidX Core, and Material 3.",
    content: `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.jarvis.studio"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.jarvis.studio"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("com.google.android.material:material:1.12.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
}
`,
  },
  {
    path: "JARVIS_Android/build.gradle.kts",
    name: "build.gradle.kts",
    language: "gradle",
    role: "Root Gradle Config",
    description: "Declares Android Gradle Plugin and Kotlin versions for Android Studio.",
    content: `plugins {
    id("com.android.application") version "8.7.3" apply false
    id("org.jetbrains.kotlin.android") version "2.0.21" apply false
}
`,
  },
  {
    path: "JARVIS_Android/settings.gradle.kts",
    name: "settings.gradle.kts",
    language: "gradle",
    role: "Gradle Project Settings",
    description: "Configures Maven repositories and includes the :app module.",
    content: `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "JARVIS_Android"
include(":app")
`,
  },
  {
    path: "JARVIS_Android/README_ANDROID.md",
    name: "README_ANDROID.md",
    language: "markdown",
    role: "Taglish Setup Guide",
    description:
      "Step-by-step instructions to build, install on your phone, and disable aggressive battery killers so JARVIS stays awake when locked.",
    content: `# JARVIS Android (Screen-Off Voice Client)

Ito ang native Android (Kotlin) starter project para **tuloy-tuloy mong makausap si JARVIS kahit naka-lock o patay ang screen** ng cellphone mo (hindi kayang gawin ito ng web browser dahil sa Android/iOS limits).

> **Paalala:** Kapag tuluyang **naka-power off** (walang battery/shutdown) ang cellphone, walang app na gagana. Gumagana ito kapag **naka-lock / naka-off lang ang display**.

## Mga Kailangan
1. **Android Studio** (Ladybug / 2024.2 or newer) sa PC mo.
2. **Android phone** (Android 8.0 / API 26 pataas) na naka-enable ang **USB Debugging**.
3. Internet connection at ang live **JARVIS Studio WebSocket URL** mo:
   \`${DEFAULT_WS_ENDPOINT}\`

## Hakbang para I-install
1. I-unzip ang \`JARVIS_Android.zip\`.
2. Buksan ang **Android Studio** → **Open** → piliin ang \`JARVIS_Android\` folder.
3. Hintaying matapos ang **Gradle Sync**.
4. Isaksak ang Android phone mo sa PC via USB cable at i-allow ang USB Debugging.
5. Pindutin ang **Run (green Play button)** para ma-install ang **JARVIS Voice** app sa cellphone mo.
6. Buksan ang app → pindutin ang **Start Background Voice** → i-allow ang **Microphone** at **Notifications**.
7. **Importante (Samsung / Xiaomi / Oppo / Vivo / Realme):** Pumunta sa *Settings → Apps → JARVIS Voice → Battery* → piliin ang **Unrestricted / No restrictions** para hindi patayin ng phone ang background voice kapag naka-lock ang screen.
8. I-lock mo na ang screen — makakausap mo pa rin si JARVIS! Puwede mo ring pindutin ang **Stop** sa notification bar kapag tapos ka na.
`,
  },
];

export async function downloadAndroidZip(): Promise<void> {
  const zip = new JSZip();
  for (const file of ANDROID_PROJECT_FILES) {
    zip.file(file.path, file.content);
  }
  const blob = await zip.generateAsync({ type: "blob" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "JARVIS_Android.zip";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadAndroidSingleFile(file: AndroidProjectFile): void {
  const blob = new Blob([file.content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name.includes("/") ? file.name.split("/").pop() || file.name : file.name;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

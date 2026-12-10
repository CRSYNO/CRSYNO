package com.crsyno.syncplay

import android.Manifest
import android.content.Intent
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import com.google.android.gms.nearby.Nearby
import com.google.android.gms.nearby.connection.AdvertisingOptions
import com.google.android.gms.nearby.connection.ConnectionInfo
import com.google.android.gms.nearby.connection.ConnectionLifecycleCallback
import com.google.android.gms.nearby.connection.ConnectionResolution
import com.google.android.gms.nearby.connection.ConnectionsClient
import com.google.android.gms.nearby.connection.DiscoveredEndpointInfo
import com.google.android.gms.nearby.connection.DiscoveryOptions
import com.google.android.gms.nearby.connection.EndpointDiscoveryCallback
import com.google.android.gms.nearby.connection.Payload
import com.google.android.gms.nearby.connection.PayloadCallback
import com.google.android.gms.nearby.connection.PayloadTransferUpdate
import com.google.android.gms.nearby.connection.Strategy
import kotlin.math.abs

/**
 * SyncPlay: one phone hosts, the others join over Bluetooth / Wi-Fi Direct (Nearby Connections,
 * no internet needed). The host picks a song, it is copied to every phone, and a shared clock
 * makes all phones play the same position at the same moment.
 *
 * Protocol (text messages over Nearby):
 *   guest -> host: PING|t0            host -> guest: PONG|t0|hostTime
 *   host -> guest: SONG|name          (followed by the audio file as a FILE payload)
 *   host -> guest: STATE|playing|refHostTime|refPosMs
 *     "at host time refHostTime the song is at position refPosMs (and playing or not)"
 */
class MainActivity : AppCompatActivity() {

    private val serviceId = "com.crsyno.syncplay"
    private val ui = Handler(Looper.getMainLooper())
    private lateinit var client: ConnectionsClient

    private var isHost = false
    private var started = false

    // connections
    private val peers = mutableSetOf<String>()          // host: connected guests
    private val found = linkedMapOf<String, String>()   // guest: discovered hosts (id -> name)
    private var hostEndpoint: String? = null            // guest: the host we are connected to

    // song
    private var player: MediaPlayer? = null
    private var songReady = false
    private var songName = ""
    private var songUri: Uri? = null                    // host only
    private val incoming = HashMap<Long, Payload>()

    // shared playback state
    private var playing = false
    private var refHost = 0L
    private var refPos = 0L

    // clock sync (guest): hostTime = elapsedRealtime + offset
    private var offset = 0L
    private var bestRtt = Long.MAX_VALUE

    // views
    private lateinit var status: TextView
    private lateinit var hostList: LinearLayout
    private lateinit var btnHost: Button
    private lateinit var btnJoin: Button
    private lateinit var btnPick: Button
    private lateinit var btnPlay: Button

    private fun now() = SystemClock.elapsedRealtime()
    private fun hostNow() = if (isHost) now() else now() + offset

    // ---------------------------------------------------------------- UI

    override fun onCreate(savedInstanceState: android.os.Bundle?) {
        super.onCreate(savedInstanceState)
        client = Nearby.getConnectionsClient(this)

        val pad = (24 * resources.displayMetrics.density).toInt()
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad * 2, pad, pad)
        }
        root.addView(TextView(this).apply {
            text = "SyncPlay"; textSize = 32f; gravity = Gravity.CENTER
        })
        status = TextView(this).apply {
            text = "Choose: Host or Join"; textSize = 16f
            setPadding(0, pad, 0, pad)
        }
        root.addView(status)
        btnHost = Button(this).apply { text = "Host a party"; setOnClickListener { withPermissions { startHosting() } } }
        btnJoin = Button(this).apply { text = "Join a party"; setOnClickListener { withPermissions { startJoining() } } }
        btnPick = Button(this).apply {
            text = "Pick a song"; visibility = View.GONE
            setOnClickListener { pickSong.launch(arrayOf("audio/*")) }
        }
        btnPlay = Button(this).apply {
            text = "Play"; visibility = View.GONE
            setOnClickListener { hostTogglePlay() }
        }
        hostList = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        listOf(btnHost, btnJoin, btnPick, btnPlay, hostList).forEach { root.addView(it) }
        setContentView(root)
    }

    private fun setStatus(s: String) { status.text = s }

    private fun refreshStatus() {
        if (isHost) {
            setStatus("HOSTING — ${peers.size} phone(s) connected\n" +
                if (songName.isEmpty()) "Pick a song to start" else "Song: $songName")
        } else if (hostEndpoint != null) {
            setStatus("Connected to host\n" +
                if (songName.isEmpty()) "Waiting for the host to pick a song…"
                else if (songReady) "Ready: $songName" else "Receiving: $songName…")
        }
    }

    // ---------------------------------------------------------------- permissions

    private var pendingAction: (() -> Unit)? = null
    private val permLauncher = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { res ->
        if (res.values.all { it }) pendingAction?.invoke()
        else setStatus("Permissions are required (Bluetooth / Nearby devices / Location).")
        pendingAction = null
    }

    private fun requiredPermissions(): Array<String> {
        val p = mutableListOf<String>()
        if (Build.VERSION.SDK_INT >= 31) {
            p += Manifest.permission.BLUETOOTH_ADVERTISE
            p += Manifest.permission.BLUETOOTH_CONNECT
            p += Manifest.permission.BLUETOOTH_SCAN
        } else {
            p += Manifest.permission.ACCESS_FINE_LOCATION
        }
        if (Build.VERSION.SDK_INT >= 33) p += Manifest.permission.NEARBY_WIFI_DEVICES
        return p.toTypedArray()
    }

    private fun withPermissions(action: () -> Unit) {
        val missing = requiredPermissions().filter {
            checkSelfPermission(it) != android.content.pm.PackageManager.PERMISSION_GRANTED
        }
        if (missing.isEmpty()) action() else { pendingAction = action; permLauncher.launch(missing.toTypedArray()) }
    }

    // ---------------------------------------------------------------- host

    private fun startHosting() {
        if (started) return
        started = true; isHost = true
        btnHost.visibility = View.GONE; btnJoin.visibility = View.GONE
        btnPick.visibility = View.VISIBLE; btnPlay.visibility = View.VISIBLE
        client.startAdvertising(
            Build.MODEL, serviceId, connCb,
            AdvertisingOptions.Builder().setStrategy(Strategy.P2P_STAR).build()
        ).addOnFailureListener { setStatus("Could not host: ${it.message}") }
        refreshStatus()
        ui.post(tick)
    }

    private val pickSong = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri == null) return@registerForActivityResult
        try { contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) } catch (_: Exception) {}
        songUri = uri
        songName = uri.lastPathSegment?.substringAfterLast('/')?.substringAfterLast(':') ?: "song"
        playing = false; refPos = 0; refHost = now()
        loadPlayer { it.setDataSource(this, uri) }
        sendSong(peers.toList())
        broadcastState()
        refreshStatus()
    }

    private fun sendSong(to: List<String>) {
        val uri = songUri ?: return
        for (id in to) {
            val pfd = contentResolver.openFileDescriptor(uri, "r") ?: continue
            client.sendPayload(id, Payload.fromBytes("SONG|$songName".toByteArray()))
            client.sendPayload(id, Payload.fromFile(pfd))
        }
    }

    private fun hostTogglePlay() {
        if (!songReady) { setStatus("Pick a song first"); return }
        val pos = currentExpectedPos()
        if (playing) {
            playing = false; refPos = pos; refHost = now()
            btnPlay.text = "Play"
        } else {
            playing = true; refPos = pos; refHost = now() + 1500   // 1.5 s lead so all phones can get ready
            btnPlay.text = "Pause"
        }
        broadcastState()
        reconcile()
    }

    private fun currentExpectedPos(): Long =
        if (playing) maxOf(refPos, refPos + (hostNow() - refHost)) else refPos

    private fun broadcastState() {
        if (peers.isEmpty()) return
        client.sendPayload(peers.toList(),
            Payload.fromBytes("STATE|${if (playing) 1 else 0}|$refHost|$refPos".toByteArray()))
    }

    // ---------------------------------------------------------------- guest

    private fun startJoining() {
        if (started) return
        started = true; isHost = false
        btnHost.visibility = View.GONE; btnJoin.visibility = View.GONE
        setStatus("Searching for hosts…")
        client.startDiscovery(
            serviceId, discCb,
            DiscoveryOptions.Builder().setStrategy(Strategy.P2P_STAR).build()
        ).addOnFailureListener { setStatus("Could not search: ${it.message}") }
        ui.post(tick)
    }

    private fun renderHosts() {
        hostList.removeAllViews()
        for ((id, name) in found) {
            hostList.addView(Button(this).apply {
                text = "Join $name"
                setOnClickListener {
                    setStatus("Connecting to $name…")
                    client.requestConnection(Build.MODEL, id, connCb)
                        .addOnFailureListener { setStatus("Connect failed: ${it.message}") }
                }
            })
        }
    }

    private val discCb = object : EndpointDiscoveryCallback() {
        override fun onEndpointFound(id: String, info: DiscoveredEndpointInfo) { found[id] = info.endpointName; renderHosts() }
        override fun onEndpointLost(id: String) { found.remove(id); renderHosts() }
    }

    private fun syncClock() {
        val h = hostEndpoint ?: return
        bestRtt = Long.MAX_VALUE
        for (i in 0 until 6) ui.postDelayed({
            hostEndpoint?.let { client.sendPayload(it, Payload.fromBytes("PING|${now()}".toByteArray())) }
        }, i * 150L)
    }

    // ---------------------------------------------------------------- connection

    private val connCb = object : ConnectionLifecycleCallback() {
        override fun onConnectionInitiated(id: String, info: ConnectionInfo) {
            client.acceptConnection(id, payloadCb)
        }

        override fun onConnectionResult(id: String, result: ConnectionResolution) {
            if (!result.status.isSuccess) { setStatus("Connection failed"); return }
            if (isHost) {
                peers += id
                sendSong(listOf(id))
                broadcastState()
            } else {
                hostEndpoint = id
                client.stopDiscovery()
                hostList.removeAllViews()
                syncClock()
            }
            refreshStatus()
        }

        override fun onDisconnected(id: String) {
            peers -= id
            if (id == hostEndpoint) {
                hostEndpoint = null
                player?.pause()
                setStatus("Disconnected from host")
            } else refreshStatus()
        }
    }

    private val payloadCb = object : PayloadCallback() {
        override fun onPayloadReceived(id: String, p: Payload) {
            when (p.type) {
                Payload.Type.BYTES -> handleMessage(id, String(p.asBytes()!!))
                Payload.Type.FILE -> incoming[p.id] = p
            }
        }

        override fun onPayloadTransferUpdate(id: String, u: PayloadTransferUpdate) {
            if (u.status == PayloadTransferUpdate.Status.SUCCESS) {
                incoming.remove(u.payloadId)?.let { p ->
                    val pfd = p.asFile()?.asParcelFileDescriptor() ?: return
                    loadPlayer { it.setDataSource(pfd.fileDescriptor) }
                }
            } else if (u.status == PayloadTransferUpdate.Status.IN_PROGRESS && u.totalBytes > 0) {
                setStatus("Receiving $songName: ${u.bytesTransferred * 100 / u.totalBytes}%")
            }
        }
    }

    private fun handleMessage(from: String, msg: String) {
        val parts = msg.split("|")
        when (parts[0]) {
            "PING" -> if (isHost)
                client.sendPayload(from, Payload.fromBytes("PONG|${parts[1]}|${now()}".toByteArray()))
            "PONG" -> if (!isHost) {
                val t0 = parts[1].toLong(); val t1 = now(); val rtt = t1 - t0
                if (rtt < bestRtt) { bestRtt = rtt; offset = parts[2].toLong() + rtt / 2 - t1 }
                reconcile()
            }
            "SONG" -> if (!isHost) {
                songName = parts[1]; songReady = false
                player?.release(); player = null
                refreshStatus()
            }
            "STATE" -> if (!isHost) {
                playing = parts[1] == "1"; refHost = parts[2].toLong(); refPos = parts[3].toLong()
                reconcile()
            }
        }
    }

    // ---------------------------------------------------------------- playback

    private fun loadPlayer(source: (MediaPlayer) -> Unit) {
        player?.release()
        songReady = false
        player = MediaPlayer().also { mp ->
            try {
                source(mp)
                mp.setOnPreparedListener { songReady = true; refreshStatus(); reconcile() }
                mp.setOnCompletionListener { if (isHost) { playing = false; refPos = 0; refHost = now(); btnPlay.text = "Play"; broadcastState() } }
                mp.prepareAsync()
            } catch (e: Exception) { setStatus("Cannot play this file: ${e.message}") }
        }
    }

    private val reconcileRun = Runnable { reconcile() }

    /** Make the local player match the shared state. Safe to call at any time. */
    private fun reconcile() {
        val mp = player ?: return
        if (!songReady) return
        ui.removeCallbacks(reconcileRun)
        if (!playing) {
            if (mp.isPlaying) mp.pause()
            if (abs(mp.currentPosition - refPos) > 50) mp.seekTo(refPos.toInt())
            return
        }
        val expected = refPos + (hostNow() - refHost)
        if (expected < 0) {                       // start moment is still in the future
            if (mp.isPlaying) mp.pause()
            mp.seekTo(refPos.toInt())
            ui.postDelayed(reconcileRun, -expected)
            return
        }
        if (expected >= mp.duration) { if (mp.isPlaying) mp.pause(); return }
        if (!mp.isPlaying || abs(mp.currentPosition - expected) > 80) {
            mp.seekTo(expected.toInt())
            if (!mp.isPlaying) mp.start()
        }
    }

    /** Every 2 s: re-sync drift; host re-broadcasts state (also helps late joiners); guests refresh clock every ~10 s. */
    private var ticks = 0
    private val tick = object : Runnable {
        override fun run() {
            ticks++
            if (isHost) broadcastState() else if (ticks % 5 == 0) syncClock()
            reconcile()
            ui.postDelayed(this, 2000)
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        ui.removeCallbacksAndMessages(null)
        client.stopAllEndpoints(); client.stopAdvertising(); client.stopDiscovery()
        player?.release()
    }
}

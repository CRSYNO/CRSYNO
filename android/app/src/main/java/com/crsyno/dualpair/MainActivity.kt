package com.crsyno.dualpair

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Handler
import android.os.Looper
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.net.wifi.WifiNetworkSpecifier
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.widget.*
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.PrintWriter
import java.net.ServerSocket
import java.net.Socket
import kotlin.random.Random

/**
 * Pairs exactly two phones on the same Wi-Fi: Device A hosts and shows a 4-digit code,
 * Device B enters the code, finds A via mDNS (NSD) and connects over TCP.
 * Once paired: live latency (ping every 2 s) and chat. Optional "2nd Wi-Fi" connects a second
 * network at the same time (needs a phone that supports concurrent Wi-Fi).
 * Protocol (one line each): HELLO name | PING ts | PONG ts | MSG text
 */
class MainActivity : Activity() {
    private lateinit var nsd: NsdManager
    private lateinit var cm: ConnectivityManager
    private lateinit var status: TextView
    private lateinit var log: TextView
    private lateinit var rtt: TextView
    private lateinit var codeBox: EditText
    private lateinit var msgBox: EditText
    private var server: ServerSocket? = null
    private var sock: Socket? = null
    private var out: PrintWriter? = null
    private var regListener: NsdManager.RegistrationListener? = null
    private var discListener: NsdManager.DiscoveryListener? = null
    private lateinit var netList: LinearLayout
    private lateinit var slotsView: TextView
    private val slotName = arrayOfNulls<String>(2)
    private val slotState = arrayOf("", "")
    private val slotCb = arrayOfNulls<ConnectivityManager.NetworkCallback>(2)
    private var nextReplace = 0
    private lateinit var wifi: WifiManager
    private var scanRx: BroadcastReceiver? = null
    private val handler = Handler(Looper.getMainLooper())
    private val scanLoop = object : Runnable { override fun run() { try { wifi.startScan() } catch (_: Exception) {}; handler.postDelayed(this, 12000) } }
    private val myName = Build.MODEL ?: "Phone"
    @Volatile private var peer = "peer"
    @Volatile private var alive = false

    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        nsd = getSystemService(Context.NSD_SERVICE) as NsdManager
        cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        wifi = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
        requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION) +
            (if (Build.VERSION.SDK_INT >= 33) arrayOf(Manifest.permission.NEARBY_WIFI_DEVICES) else emptyArray()), 1)

        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(40, 60, 40, 40) }
        fun btn(t: String, f: () -> Unit) = Button(this).apply { text = t; setOnClickListener { f() }; root.addView(this) }
        root.addView(TextView(this).apply { text = "📶 Dual Wi‑Fi Pair"; textSize = 24f })
        status = TextView(this).apply { text = "Not paired"; textSize = 16f; setPadding(0, 16, 0, 8) }; root.addView(status)
        btn("Host (Device A) – show code") { host() }
        codeBox = EditText(this).apply { hint = "4-digit code"; inputType = InputType.TYPE_CLASS_NUMBER }; root.addView(codeBox)
        btn("Join (Device B)") { join(codeBox.text.toString().trim()) }
        rtt = TextView(this).apply { text = "Latency: –" }; root.addView(rtt)
        msgBox = EditText(this).apply { hint = "Message" }; root.addView(msgBox)
        btn("Send") { val t = msgBox.text.toString(); if (t.isNotBlank()) { send("MSG $t"); addLog("Me: $t"); msgBox.setText("") } }
        btn("Unpair") { closeAll(); ui { status.text = "Not paired"; rtt.text = "Latency: –" } }

        val dualSupported = if (Build.VERSION.SDK_INT >= 31) wifi.isStaConcurrencyForLocalOnlyConnectionsSupported else false
        root.addView(TextView(this).apply { textSize = 18f; setPadding(0, 30, 0, 6)
            text = "Nearby Wi‑Fi – tap one, enter password\nDual Wi‑Fi: " + if (dualSupported) "supported ✅" else "not reported by this phone ⚠️ (may still work)" })
        btn("Scan now") { try { wifi.startScan() } catch (_: Exception) {}; renderNets() }
        slotsView = TextView(this).apply { text = "Wi‑Fi 1: –\nWi‑Fi 2: –"; setPadding(0, 8, 0, 8) }; root.addView(slotsView)
        netList = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }; root.addView(netList)
        log = TextView(this); root.addView(log)
        setContentView(ScrollView(this).apply { addView(root) })
        scanRx = object : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) = renderNets() }
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(scanRx, IntentFilter(WifiManager.SCAN_RESULTS_AVAILABLE_ACTION), Context.RECEIVER_NOT_EXPORTED)
        else registerReceiver(scanRx, IntentFilter(WifiManager.SCAN_RESULTS_AVAILABLE_ACTION))
        renderNets(); handler.post(scanLoop)
    }

    private fun ui(f: () -> Unit) = runOnUiThread(f)
    private fun addLog(s: String) = ui { log.append(s + "\n") }
    private fun send(line: String) { Thread { out?.println(line) }.start() }

    // ---- Device A: listen + advertise "DP-<code>" over mDNS ----
    private fun host() {
        closeAll()
        val code = Random.nextInt(10000).toString().padStart(4, '0')
        Thread {
            try {
                val ss = ServerSocket(0).also { server = it }
                val info = NsdServiceInfo().apply { serviceName = "DP-$code"; serviceType = "_dualpair._tcp."; port = ss.localPort }
                regListener = object : NsdManager.RegistrationListener {
                    override fun onServiceRegistered(i: NsdServiceInfo) {}
                    override fun onRegistrationFailed(i: NsdServiceInfo, e: Int) = addLog("mDNS register failed ($e)")
                    override fun onServiceUnregistered(i: NsdServiceInfo) {}
                    override fun onUnregistrationFailed(i: NsdServiceInfo, e: Int) {}
                }
                nsd.registerService(info, NsdManager.PROTOCOL_DNS_SD, regListener)
                ui { status.text = "Your code: $code – waiting for Device B…" }
                attach(ss.accept()) // exactly one peer; further devices can't connect after we stop listening
                ss.close()
            } catch (e: Exception) { if (!alive) addLog("Host stopped: ${e.message}") }
        }.start()
    }

    // ---- Device B: find "DP-<code>" then connect ----
    private fun join(code: String) {
        if (code.length != 4) { status.text = "Enter the 4-digit code"; return }
        closeAll(); status.text = "Searching for DP-$code…"
        discListener = object : NsdManager.DiscoveryListener {
            override fun onServiceFound(s: NsdServiceInfo) {
                if (s.serviceName != "DP-$code") return
                nsd.resolveService(s, object : NsdManager.ResolveListener {
                    override fun onResolveFailed(i: NsdServiceInfo, e: Int) = addLog("Resolve failed ($e)")
                    override fun onServiceResolved(i: NsdServiceInfo) {
                        Thread { try { attach(Socket(i.host, i.port)) } catch (e: Exception) { addLog("Connect failed: ${e.message}") } }.start()
                    }
                })
            }
            override fun onDiscoveryStarted(t: String) {}
            override fun onServiceLost(s: NsdServiceInfo) {}
            override fun onDiscoveryStopped(t: String) {}
            override fun onStartDiscoveryFailed(t: String, e: Int) = addLog("Discovery failed ($e)")
            override fun onStopDiscoveryFailed(t: String, e: Int) {}
        }
        nsd.discoverServices("_dualpair._tcp.", NsdManager.PROTOCOL_DNS_SD, discListener)
    }

    // ---- shared: run the line protocol on a connected socket ----
    private fun attach(s: Socket) {
        sock = s; alive = true
        out = PrintWriter(s.getOutputStream(), true)
        stopDiscovery()
        out?.println("HELLO $myName")
        Thread { // pinger
            while (alive) { out?.println("PING ${System.currentTimeMillis()}"); Thread.sleep(2000) }
        }.start()
        try {
            val r = BufferedReader(InputStreamReader(s.getInputStream()))
            while (true) {
                val line = r.readLine() ?: break
                val sp = line.indexOf(' '); val cmd = if (sp < 0) line else line.substring(0, sp); val arg = if (sp < 0) "" else line.substring(sp + 1)
                when (cmd) {
                    "HELLO" -> { peer = arg; ui { status.text = "Paired with $arg ✅" } }
                    "PING" -> out?.println("PONG $arg")
                    "PONG" -> arg.toLongOrNull()?.let { t -> ui { rtt.text = "Latency: ${System.currentTimeMillis() - t} ms" } }
                    "MSG" -> addLog("$peer: $arg")
                }
            }
        } catch (_: Exception) {}
        if (alive) ui { status.text = "Other device left"; rtt.text = "Latency: –" }
        alive = false
    }

    override fun onRequestPermissionsResult(rc: Int, p: Array<out String>, r: IntArray) { try { wifi.startScan() } catch (_: Exception) {}; renderNets() }

    // ---- auto-detected Wi-Fi list: tap -> password -> connect (two slots = two networks at once) ----
    private fun renderNets() = ui {
        netList.removeAllViews()
        val res = try { wifi.scanResults } catch (e: SecurityException) { emptyList() }
        val nets = res.filter { it.SSID.isNotBlank() }.groupBy { it.SSID }.map { (_, l) -> l.maxByOrNull { it.level }!! }
            .sortedByDescending { it.level }.take(12)
        if (nets.isEmpty()) netList.addView(TextView(this).apply { text = "No networks yet. Turn on Wi‑Fi and Location, allow the permission, then tap Scan now." })
        for (n in nets) {
            val secured = n.capabilities.contains("WPA") || n.capabilities.contains("WEP") || n.capabilities.contains("SAE")
            val bars = "▂▄▆█".take((WifiManager.calculateSignalLevel(n.level, 4) + 1).coerceIn(1, 4))
            netList.addView(Button(this).apply { text = "${n.SSID}   $bars ${if (secured) "🔒" else ""}"; setOnClickListener { pick(n.SSID, n.capabilities, secured) } })
        }
    }

    private fun pick(ssid: String, caps: String, secured: Boolean) {
        if (!secured) return connectNet(ssid, "", caps)
        val pw = EditText(this).apply { hint = "Wi‑Fi password"; inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD }
        AlertDialog.Builder(this).setTitle(ssid).setView(pw)
            .setPositiveButton("Connect") { _, _ -> connectNet(ssid, pw.text.toString(), caps) }.setNegativeButton("Cancel", null).show()
    }

    private fun updateSlots() = ui { slotsView.text = (0..1).joinToString("\n") { "Wi‑Fi ${it + 1}: ${slotName[it] ?: "–"} ${slotState[it]}" } }

    private fun connectNet(ssid: String, pass: String, caps: String) {
        if (Build.VERSION.SDK_INT < 29) { addLog("Connecting to a network from the app needs Android 10+"); return }
        val slot = when { slotName[0] == null -> 0; slotName[1] == null -> 1; else -> nextReplace.also { nextReplace = 1 - it } }
        slotCb[slot]?.let { try { cm.unregisterNetworkCallback(it) } catch (_: Exception) {} }
        slotName[slot] = ssid; slotState[slot] = "⏳ connecting…"; updateSlots()
        val sb = WifiNetworkSpecifier.Builder().setSsid(ssid)
        if (pass.isNotEmpty()) { if (caps.contains("SAE") && !caps.contains("PSK")) sb.setWpa3Passphrase(pass) else sb.setWpa2Passphrase(pass) }
        val req = NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).setNetworkSpecifier(sb.build()).build()
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(n: Network) { slotState[slot] = "✅ connected"; updateSlots() }
            override fun onUnavailable() { slotState[slot] = "❌ failed (wrong password, or phone can't hold two Wi‑Fi at once)"; updateSlots() }
            override fun onLost(n: Network) { slotState[slot] = "⚠️ lost"; updateSlots() }
        }
        slotCb[slot] = cb
        cm.requestNetwork(req, cb, 45000)
    }

    private fun stopDiscovery() { discListener?.let { try { nsd.stopServiceDiscovery(it) } catch (_: Exception) {} }; discListener = null }
    private fun closeAll() {
        alive = false
        stopDiscovery()
        regListener?.let { try { nsd.unregisterService(it) } catch (_: Exception) {} }; regListener = null
        try { server?.close() } catch (_: Exception) {}
        try { sock?.close() } catch (_: Exception) {}
        server = null; sock = null; out = null
    }
    override fun onDestroy() { closeAll(); handler.removeCallbacks(scanLoop); scanRx?.let { unregisterReceiver(it) }
        slotCb.forEach { cb -> cb?.let { try { cm.unregisterNetworkCallback(it) } catch (_: Exception) {} } }; super.onDestroy() }
}

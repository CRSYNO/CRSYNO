package com.crsyno.dualpair

import android.Manifest
import android.app.Activity
import android.content.Context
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
    private var secondNet: ConnectivityManager.NetworkCallback? = null
    private val myName = Build.MODEL ?: "Phone"
    @Volatile private var peer = "peer"
    @Volatile private var alive = false

    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        nsd = getSystemService(Context.NSD_SERVICE) as NsdManager
        cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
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

        val dualSupported = if (Build.VERSION.SDK_INT >= 31)
            (getSystemService(Context.WIFI_SERVICE) as WifiManager).isStaConcurrencyForLocalOnlyConnectionsSupported else false
        root.addView(TextView(this).apply { text = "\nSecond Wi‑Fi (dual Wi‑Fi) – " + if (dualSupported) "supported ✅" else "not reported by this phone ⚠️ (may still work)" })
        val ssid = EditText(this).apply { hint = "2nd network SSID" }; root.addView(ssid)
        val pass = EditText(this).apply { hint = "Password"; inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD }; root.addView(pass)
        btn("Connect 2nd Wi‑Fi") { connectSecond(ssid.text.toString(), pass.text.toString()) }
        log = TextView(this); root.addView(ScrollView(this).apply { addView(log) }, LinearLayout.LayoutParams(-1, 0, 1f))
        setContentView(root)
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

    // ---- second Wi-Fi at the same time as the current one (API 29+, local-only link) ----
    private fun connectSecond(ssid: String, pass: String) {
        if (Build.VERSION.SDK_INT < 29) { addLog("Needs Android 10+"); return }
        if (ssid.isBlank()) { addLog("Enter the 2nd SSID"); return }
        secondNet?.let { cm.unregisterNetworkCallback(it) }
        val spec = WifiNetworkSpecifier.Builder().setSsid(ssid).apply { if (pass.isNotEmpty()) setWpa2Passphrase(pass) }.build()
        val req = NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).setNetworkSpecifier(spec).build()
        secondNet = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(n: Network) = addLog("2nd Wi‑Fi connected: $ssid (first Wi‑Fi stays up if the phone supports dual Wi‑Fi)")
            override fun onUnavailable() = addLog("2nd Wi‑Fi unavailable (wrong password, out of range, or phone can't run two Wi‑Fi at once)")
            override fun onLost(n: Network) = addLog("2nd Wi‑Fi lost")
        }
        cm.requestNetwork(req, secondNet!!)
        addLog("Connecting to $ssid…")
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
    override fun onDestroy() { closeAll(); secondNet?.let { cm.unregisterNetworkCallback(it) }; super.onDestroy() }
}

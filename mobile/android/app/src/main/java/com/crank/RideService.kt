@file:Suppress("DEPRECATION", "MissingPermission")

package com.crank

import android.app.*
import android.bluetooth.*
import android.bluetooth.le.*
import android.content.*
import android.graphics.*
import android.media.*
import android.net.Uri
import android.os.*
import android.provider.Settings
import android.view.*
import android.widget.*
import com.facebook.react.*
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager
import java.io.File
import org.json.*

class RidePackage : ReactPackage {
    override fun createNativeModules(c: ReactApplicationContext) = listOf(RideModule(c), RiderAuth(c))

    override fun createViewManagers(c: ReactApplicationContext) = emptyList<ViewManager<*, *>>()
}

class RideModule(val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
    override fun getName() = "Ride"

    val handler = Handler(Looper.getMainLooper())
    val devices = mutableMapOf<String, JSONObject>()
    var scan: ScanCallback? = null

    @ReactMethod
    fun dragHaptic() {
        handler.post {
            ctx.currentActivity?.window?.decorView?.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
        }
    }

    @ReactMethod
    fun call(op: String, data: String, p: Promise) {
        handler.post {
            try {
                val service = RideService.live
                val meta = File(ctx.filesDir, "current")
                val log = File(ctx.filesDir, "samples")
                var result = "{}"
                when (op) {
                    "scan" -> {
                        val scanner =
                            ctx.getSystemService(BluetoothManager::class.java)
                                .adapter
                                .bluetoothLeScanner ?: error("Turn Bluetooth on")
                        scan?.let { scanner.stopScan(it) }
                        devices.clear()
                        val cb =
                            object : ScanCallback() {
                                override fun onScanResult(type: Int, r: ScanResult) {
                                    val name =
                                        r.scanRecord?.deviceName
                                            ?: r.device.name
                                            ?: ("Sensor · " + r.device.address.takeLast(5))
                                    val addr = r.device.address
                                    devices[addr] = JSONObject().put("id", addr).put("name", name)
                                }
                            }
                        scan = cb
                        scanner.startScan(cb)
                        handler.postDelayed({ runCatching { scanner.stopScan(cb) } }, 12000)
                    }
                    "devices" -> result = JSONArray(devices.values.toList()).toString()
                    "selectDevice" -> checkNotNull(service) { "Ride has ended" }.selectDevice(JSONObject(data))
                    "overlayState" ->
                        result = JSONObject().put("allowed", Settings.canDrawOverlays(ctx)).toString()
                    "setOverlay" -> {
                        service?.config?.put("mini", JSONObject(data).getBoolean("enabled"))
                        service?.overlayFailed = false
                    }
                    "overlay" ->
                        if (!Settings.canDrawOverlays(ctx))
                            ctx.startActivity(
                                Intent(
                                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                                        Uri.parse("package:" + ctx.packageName),
                                    )
                                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            )
                    "start" -> {
                        check(service == null && !meta.exists()) {
                            "Finish the previous ride first"
                        }
                        scan?.let { cb ->
                            runCatching {
                                ctx.getSystemService(BluetoothManager::class.java)
                                    .adapter
                                    .bluetoothLeScanner
                                    ?.stopScan(cb)
                            }
                            scan = null
                        }
                        val intent = Intent(ctx, RideService::class.java).putExtra("config", data)
                        if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(intent)
                        else ctx.startService(intent)
                    }
                    "state" ->
                        result =
                            service?.state(JSONObject(data).optInt("traceFrom"))?.toString()
                                ?: if (meta.exists()) """{"done":true}""" else "{}"
                    "result" ->
                        if (meta.exists())
                            result =
                                JSONObject(meta.readText())
                                    .put(
                                        "samples",
                                        JSONArray(
                                            log.readLines().mapNotNull {
                                                runCatching { JSONArray(it) }.getOrNull()
                                            }
                                        ),
                                    )
                                    .toString()
                    "clear" -> {
                        if (service == null) {
                            meta.delete()
                            log.delete()
                        }
                    }
                    else -> service?.action(op)
                }
                p.resolve(result)
            } catch (e: Exception) {
                p.reject("ride", e.message, e)
            }
        }
    }
}

class RideService : Service() {
    companion object {
        var live: RideService? = null
    }

    override fun onBind(i: Intent?) = null

    val main = Handler(Looper.getMainLooper())
    val wm by lazy { getSystemService(WindowManager::class.java) }
    val wake by lazy {
        getSystemService(PowerManager::class.java)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "crank:ride")
    }
    var overlayFailed = false
    var pane: LinearLayout? = null
    var ending = false
    lateinit var line: LinearLayout
    lateinit var wattsLabel: TextView
    lateinit var remainingLabel: TextView
    lateinit var sub: TextView
    lateinit var toggle: Button
    lateinit var config: JSONObject
    lateinit var steps: JSONArray
    var bike: Bike? = null
    var strap: Bike? = null
    var paused = false
    var sim = false
    var notice = ""
    var power = 0
    var rpm = 0
    var hr = 0
    var watts = 0
    var index = 0
    var at = 0
    var elapsed = 0
    var percent = 100
    var lap = 0
    var origin = 0L
    var next = 0L
    var tone: ToneGenerator? = null
    val trace = mutableListOf<Int>()
    val heartTrace = mutableListOf<Int>()
    val edits = JSONArray()
    val log by lazy { File(filesDir, "samples") }

    fun step() = steps.getJSONObject(index)

    fun duration() = step().getInt("seconds")

    fun state(traceFrom: Int) =
        JSONObject()
            .put("active", true)
            .put("mini", config.optBoolean("mini"))
            .put("overlayFailed", overlayFailed)
            .put("ftp", config.getInt("ftp"))
            .put("name", config.getString("name"))
            .put("steps", steps)
            .put("power", power)
            .put("hr", hr)
            .put("rpm", rpm)
            .put("target", watts)
            .put("percent", percent)
            .put("index", index)
            .put("at", at)
            .put("elapsed", elapsed)
            .put("notice", notice)
            .put("trainerDetails", bike?.diagnostics())
            .put("strapReady", strap?.ready == true)
            .put("trainerReady", sim || bike?.ready == true)
            .put("paused", paused)
            .put("sim", sim)
            .put("edits", edits)
            .put("heartTrace", JSONArray(heartTrace.subList(traceFrom.coerceIn(0, heartTrace.size), heartTrace.size)))
            .put("trace", JSONArray(trace.subList(traceFrom.coerceIn(0, trace.size), trace.size)))

    override fun onStartCommand(i: Intent?, flags: Int, startId: Int): Int {
        if (live != null) return START_NOT_STICKY
        val nm = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26)
            nm.createNotificationChannel(
                NotificationChannel("ride", "Workout", NotificationManager.IMPORTANCE_LOW)
            )
        val builder =
            if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, "ride")
            else Notification.Builder(this)
        val pi =
            PendingIntent.getActivity(
                this,
                0,
                Intent(this, MainActivity::class.java),
                PendingIntent.FLAG_IMMUTABLE,
            )
        startForeground(
            12,
            builder
                .setContentTitle("Crank · Ride active")
                .setSmallIcon(android.R.drawable.ic_media_play)
                .setContentIntent(pi)
                .setOngoing(true)
                .build(),
        )
        config = JSONObject(i!!.getStringExtra("config")!!)
        sim = config.getBoolean("sim")
        steps = config.getJSONArray("steps")
        log.writeText("")
        File(filesDir, "current").writeText(config.toString())
        live = this
        wake.acquire(14 * 3600000L)
        tone = runCatching { ToneGenerator(AudioManager.STREAM_MUSIC, 55) }.getOrNull()
        if (!sim) {
            notice = "Connecting to trainer…"
            bike = Bike(this, config.getString("trainer"), false).also { it.connect() }
            if (config.optString("strap").isNotEmpty())
                strap = Bike(this, config.getString("strap"), true).also { it.connect() }
        }
        main.post(loop)
        return START_NOT_STICKY
    }

    fun selectDevice(data: JSONObject) {
        check(!ending && !sim) { "No Bluetooth ride in progress" }
        val role = data.getString("role")
        val id = data.getString("id")
        require(role == "trainer" || role == "strap")
        require(id.isEmpty() || BluetoothAdapter.checkBluetoothAddress(id))
        require(id.isEmpty() || id != config.optString(if (role == "trainer") "strap" else "trainer"))
        val heart = role == "strap"
        val replacement = if (id.isEmpty()) null else Bike(this, id, heart)
        if (heart) {
            strap?.close()
            strap = replacement
            hr = 0
        } else {
            paused = true
            next = 0
            watts = 0
            power = 0
            rpm = 0
            bike?.let { old ->
                runCatching { old.stopTrainer() }
                Handler(Looper.getMainLooper()).postDelayed({ old.close() }, 350)
            }
            bike = replacement
            notice = if (id.isEmpty()) "Select a trainer in Bluetooth" else "Connecting to trainer…"
        }
        config.put(role, id).put(role + "Name", data.optString("name"))
        replacement?.connect()
    }

    fun action(op: String) {
        if (ending) return
        if (op == "skip" || (op == "repeat" && at > 0)) {
            edits.put(JSONObject().put("index", index).put("seconds", at).put("restart", op == "repeat"))
        }
        when (op) {
            "pause" -> {
                if (paused && !sim && bike?.ready != true) return
                paused = !paused
                if (!paused) {
                    notice = ""
                    bike?.lastData = SystemClock.elapsedRealtime()
                }
                next = 0
            }
            "plus" -> percent = minOf(150, percent + 1)
            "minus" -> percent = maxOf(50, percent - 1)
            "skip" -> {
                index++
                lap++
                at = 0
                next = 0
            }
            "repeat" -> {
                at = 0
                lap++
            }
            "extend" -> step().put("seconds", duration() + 60)
            "finish" -> {
                finish()
                return
            }
        }
        if (index >= steps.length()) {
            finish()
            return
        }
        update()
    }

    fun update(position: Int = at) {
        val s = step()
        val ramp = s.optJSONArray("ramp")
        val pct =
            if (ramp == null) s.optDouble("ftp", 0.0)
            else
                ramp.getDouble(0) +
                    (ramp.getDouble(1) - ramp.getDouble(0)) * minOf(position, duration() - 1) /
                        maxOf(1, duration() - 1)
        watts =
            if (paused || s.optBoolean("free")) 0
            else
                Math.round(s.optDouble("watts", config.getInt("ftp") * pct / 100) * percent / 100)
                    .toInt()
                    .coerceIn(1, 1500)
        bike?.tick(watts)
        strap?.tick(0)
        if (sim) {
            power = if (paused) 0 else (if (watts == 0) 120 else watts) + (-4..4).random()
            rpm = if (paused) 0 else 89
            hr = 100 + power / 5
        }
    }

    val loop =
        object : Runnable {
            override fun run() {
                val now = SystemClock.elapsedRealtime()
                update(if (now < next) maxOf(0, at - 1) else at)
                if (!paused && (sim || bike?.ready == true) && now >= next) {
                    if (origin == 0L) {
                        origin = now
                        config.put("started", System.currentTimeMillis())
                        File(filesDir, "current").writeText(config.toString())
                    }
                    if (at >= duration()) {
                        index++
                        at = 0
                        lap++
                        if (index >= steps.length()) {
                            finish()
                            return
                        }
                        update()
                    }
                    if (duration() - at <= 3 || at == 0)
                        tone?.startTone(
                            if (at == 0) ToneGenerator.TONE_PROP_ACK
                            else ToneGenerator.TONE_PROP_BEEP,
                            140,
                        )
                    log.appendText("[${(now-origin+500)/1000},$power,$rpm,$hr,$watts,$lap]\n")
                    trace.add(power)
                    heartTrace.add(hr)
                    at++
                    elapsed++
                    next = if (next == 0L || now - next > 1200) now + 1000 else next + 1000
                }
                overlay()
                main.postDelayed(this, 200)
            }
        }

    private fun hideOverlay() {
        pane?.let { runCatching { wm.removeView(it) } }
        pane = null
    }

    fun overlay() {
        val show =
            config.optBoolean("mini") && Settings.canDrawOverlays(this) && !MainActivity.visible
        if (!show) {
            hideOverlay()
            return
        }
        if (overlayFailed) return
        if (pane == null) {
            val params =
                WindowManager.LayoutParams(
                    -2,
                    -2,
                    if (Build.VERSION.SDK_INT >= 26) 2038 else 2002,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
                    PixelFormat.TRANSLUCENT,
                )
            val panel = LinearLayout(this)
            panel.orientation = LinearLayout.VERTICAL
            val density = resources.displayMetrics.density
            fun dp(value: Int) = (value * density).toInt()
            panel.background =
                android.graphics.drawable.GradientDrawable().apply {
                    setColor(Color.rgb(21, 24, 29))
                    cornerRadius = dp(20).toFloat()
                    setStroke(dp(1), Color.rgb(65, 71, 81))
                }
            panel.elevation = dp(7).toFloat()
            panel.setPadding(dp(14), dp(9), dp(14), dp(11))
            line = LinearLayout(this)
            val face = Typeface.createFromAsset(assets, "fonts/BarlowCondensed-Bold.ttf")
            fun reading(color: Int) =
                TextView(this).apply {
                    typeface = face
                    setTextColor(color)
                    textSize = 33f
                    setSingleLine(true)
                    includeFontPadding = false
                    line.addView(this, LinearLayout.LayoutParams(0, -2, 1f))
                }
            wattsLabel = reading(Color.rgb(213, 246, 138))
            remainingLabel = reading(Color.WHITE).apply { gravity = Gravity.END }
            panel.addView(line, LinearLayout.LayoutParams(dp(238), -2))
            sub =
                TextView(this).apply {
                    typeface = Typeface.createFromAsset(assets, "fonts/Manrope-Medium.ttf")
                    textSize = 11.5f
                    setTextColor(Color.rgb(180, 192, 211))
                    setPadding(0, dp(3), 0, dp(10))
                    gravity = Gravity.CENTER
                }
            panel.addView(sub)
            var x = 0f
            var y = 0f
            line.setOnTouchListener { _, e ->
                if (e.action == MotionEvent.ACTION_DOWN) {
                    x = e.rawX - params.x
                    y = e.rawY - params.y
                }
                if (e.action == MotionEvent.ACTION_MOVE) {
                    params.x = (e.rawX - x).toInt()
                    params.y = (e.rawY - y).toInt()
                    runCatching { wm.updateViewLayout(panel, params) }.onFailure {
                        hideOverlay()
                        overlayFailed = true
                    }
                }
                true
            }
            val row = LinearLayout(this)
            panel.addView(row)
            for ((label, op) in listOf("−" to "minus", "Ⅱ" to "pause", "+" to "plus")) {
                val b = Button(this)
                b.text = label
                b.background =
                    android.graphics.drawable.GradientDrawable().apply {
                        setColor(
                            if (op == "pause") Color.rgb(162, 196, 255) else Color.rgb(39, 44, 53)
                        )
                        cornerRadius = dp(12).toFloat()
                    }
                b.setTextColor(
                    if (op == "pause") Color.rgb(17, 36, 64) else Color.rgb(211, 216, 224)
                )
                b.textSize = 18f
                b.contentDescription =
                    when (op) {
                        "minus" -> "Decrease intensity"
                        "plus" -> "Increase intensity"
                        else -> "Pause or resume"
                    }
                b.setOnClickListener { action(op) }
                row.addView(
                    b,
                    LinearLayout.LayoutParams(dp(if (op == "pause") 94 else 63), dp(43)).apply {
                        setMargins(dp(3), 0, dp(3), 0)
                    },
                )
                if (op == "pause") toggle = b
            }
            runCatching {
                wm.addView(panel, params)
                pane = panel
            }.onFailure {
                overlayFailed = true
                return
            }
        }
        val t = maxOf(0, duration() - at)
        wattsLabel.text = "$power W"
        remainingLabel.text = "%02d:%02d".format(t / 60, t % 60)
        sub.text =
            if (paused) "Paused   ·   $percent%"
            else "→ $watts W    ·    $rpm rpm    ·    $hr bpm    ·    $percent%"
        toggle.isEnabled = sim || bike?.ready == true
        toggle.text = if (!toggle.isEnabled) "…" else if (paused) "▶" else "Ⅱ"
    }

    fun finish() {
        if (ending) return
        ending = true
        index = minOf(index, steps.length() - 1)
        main.removeCallbacksAndMessages(null)
        bike?.stopTrainer()
        hideOverlay()
        main.postDelayed({ stopSelf() }, 350)
    }

    override fun onDestroy() {
        main.removeCallbacksAndMessages(null)
        hideOverlay()
        tone?.release()
        bike?.close()
        strap?.close()
        if (wake.isHeld) wake.release()
        live = null
        super.onDestroy()
    }
}

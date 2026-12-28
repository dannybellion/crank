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
    override fun createNativeModules(c: ReactApplicationContext) = listOf(RideModule(c), RiderAuth(c), Updater(c))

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
    lateinit var powerLabel: TextView
    lateinit var remainingLabel: TextView
    lateinit var heartLabel: TextView
    lateinit var targetLabel: TextView
    lateinit var rpmLabel: TextView
    lateinit var percentLabel: TextView
    lateinit var graph: MiniGraph
    lateinit var config: JSONObject
    lateinit var steps: JSONArray
    var bike: Bike? = null
    var strap: Bike? = null
    var paused = false
    var autoPaused = false
    // When the rider last stopped, or while auto-paused, started pedalling.
    var pedalChange = 0L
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
    val targetTrace = mutableListOf<Int>()
    val edits = JSONArray()
    val log by lazy { File(filesDir, "samples") }

    fun step() = steps.getJSONObject(index)

    fun duration() = step().getInt("seconds")

    val appIntent
        get() = Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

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
            .put("autoPaused", paused && autoPaused)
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
                appIntent,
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
            pause(true)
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

    fun pause(on: Boolean, auto: Boolean = false) {
        paused = on
        autoPaused = auto
        pedalChange = 0
        next = 0
        if (!on) {
            notice = ""
            bike?.lastData = SystemClock.elapsedRealtime()
        }
    }

    // Stop the ride after three seconds without power and carry on once the rider
    // pedals again. A ride paused by hand waits for the resume button.
    fun watchPedals(now: Long) {
        if (sim || bike?.ready != true || (paused && !autoPaused) || (power > 0) != paused) {
            pedalChange = 0
            return
        }
        if (pedalChange == 0L) pedalChange = now
        else if (now - pedalChange > (if (paused) 800 else 3000)) pause(!paused, !paused)
    }

    fun action(op: String) {
        if (ending) return
        if (op == "skip" || (op == "repeat" && at > 0)) {
            edits.put(JSONObject().put("index", index).put("seconds", at).put("restart", op == "repeat"))
        }
        when (op) {
            "pause" -> {
                if (paused && !sim && bike?.ready != true) return
                pause(!paused)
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
        overlay()
    }

    // Watts planned for a second counted from the start of the current interval.
    // Runs on into later intervals. Null after the workout ends.
    fun targetAt(position: Int): Int? {
        var i = index
        var second = position
        while (second >= steps.getJSONObject(i).getInt("seconds")) {
            second -= steps.getJSONObject(i).getInt("seconds")
            if (++i >= steps.length()) return null
        }
        val s = steps.getJSONObject(i)
        if (s.optBoolean("free")) return 0
        val ramp = s.optJSONArray("ramp")
        val pct =
            if (ramp == null) s.optDouble("ftp", 0.0)
            else
                ramp.getDouble(0) +
                    (ramp.getDouble(1) - ramp.getDouble(0)) * second /
                        maxOf(1, s.getInt("seconds") - 1)
        return Math.round(s.optDouble("watts", config.getInt("ftp") * pct / 100) * percent / 100)
            .toInt()
            .coerceIn(1, 1500)
    }

    fun update() {
        // `at` moves on as soon as a second is recorded, so step back to the one being ridden.
        val position =
            (if (SystemClock.elapsedRealtime() < next) at - 1 else at).coerceIn(0, duration() - 1)
        watts = if (paused) 0 else targetAt(position)!!
        // A KICKR CORE takes one to two seconds to reach a new target. Ask a second early.
        bike?.tick(if (paused) 0 else targetAt(position + 1) ?: watts)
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
                watchPedals(now)
                update()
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
                    targetTrace.add(watts)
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
            val numbers = Typeface.createFromAsset(assets, "fonts/BarlowCondensed-Bold.ttf")
            val details = Typeface.createFromAsset(assets, "fonts/Manrope-Medium.ttf")
            // Fixed sizes, like the ride screen, so three readings always fit side by side.
            fun readings(face: Typeface, size: Float, vararg colors: Int): List<TextView> {
                val row = LinearLayout(this)
                panel.addView(row, LinearLayout.LayoutParams(dp(238), -2))
                return colors.mapIndexed { i, color ->
                    TextView(this).apply {
                        typeface = face
                        setTextColor(color)
                        setTextSize(android.util.TypedValue.COMPLEX_UNIT_DIP, size)
                        setSingleLine(true)
                        includeFontPadding = false
                        gravity = listOf(Gravity.START, Gravity.CENTER, Gravity.END)[i]
                        row.addView(this, LinearLayout.LayoutParams(0, -2, 1f))
                    }
                }
            }
            val top =
                readings(
                    numbers,
                    27f,
                    Color.rgb(213, 246, 138),
                    Color.WHITE,
                    Color.rgb(255, 136, 126),
                )
            powerLabel = top[0]
            remainingLabel = top[1]
            heartLabel = top[2]
            val grey = Color.rgb(180, 192, 211)
            val below = readings(details, 12.5f, Color.rgb(155, 191, 255), grey, grey)
            targetLabel = below[0]
            rpmLabel = below[1]
            percentLabel = below[2]

            // Drag to move. A tap anywhere outside the buttons returns to the ride.
            val slop = ViewConfiguration.get(this).scaledTouchSlop
            var downX = 0f
            var downY = 0f
            var fromX = 0
            var fromY = 0
            var dragging = false
            panel.setOnClickListener { startActivity(appIntent) }
            panel.setOnTouchListener { _, e ->
                val dx = e.rawX - downX
                val dy = e.rawY - downY
                when (e.action) {
                    MotionEvent.ACTION_DOWN -> {
                        downX = e.rawX
                        downY = e.rawY
                        fromX = params.x
                        fromY = params.y
                        dragging = false
                    }
                    MotionEvent.ACTION_MOVE -> {
                        if (maxOf(Math.abs(dx), Math.abs(dy)) > slop) dragging = true
                        if (dragging) {
                            params.x = fromX + dx.toInt()
                            params.y = fromY + dy.toInt()
                            runCatching { wm.updateViewLayout(panel, params) }.onFailure {
                                hideOverlay()
                                overlayFailed = true
                            }
                        }
                    }
                    MotionEvent.ACTION_UP -> if (!dragging) panel.performClick()
                }
                true
            }
            val row = LinearLayout(this)
            row.setPadding(0, dp(9), 0, 0)
            panel.addView(row, LinearLayout.LayoutParams(dp(238), -2))
            fun button(label: String, op: String, description: String) {
                val b = Button(this)
                b.text = label
                b.background =
                    android.graphics.drawable.GradientDrawable().apply {
                        setColor(Color.rgb(39, 44, 53))
                        cornerRadius = dp(12).toFloat()
                    }
                b.setTextColor(Color.rgb(211, 216, 224))
                b.textSize = 18f
                b.contentDescription = description
                b.setOnClickListener { action(op) }
                row.addView(b, LinearLayout.LayoutParams(dp(60), dp(43)))
            }
            button("−", "minus", "Decrease intensity")
            graph = MiniGraph(this)
            row.addView(
                graph,
                LinearLayout.LayoutParams(0, dp(43), 1f).apply { setMargins(dp(8), 0, dp(8), 0) },
            )
            button("+", "plus", "Increase intensity")
            runCatching {
                wm.addView(panel, params)
                pane = panel
            }.onFailure {
                overlayFailed = true
                return
            }
        }
        val t = maxOf(0, duration() - at)
        fun reading(value: Any, unit: String) =
            android.text.SpannableString("$value $unit").apply {
                setSpan(android.text.style.RelativeSizeSpan(0.55f), length - unit.length, length, 0)
            }
        powerLabel.text = reading(power, "W")
        remainingLabel.text = "%02d:%02d".format(t / 60, t % 60)
        heartLabel.text = reading(if (hr > 0) hr else "—", "bpm")
        targetLabel.text = if (watts > 0) "→ $watts W" else "→ —"
        rpmLabel.text = "$rpm rpm"
        percentLabel.text = "$percent%"
        graph.status =
            if (!sim && bike?.ready != true) "Connecting…" else if (paused && autoPaused) "Pedal to resume"
            else if (paused) "Paused"
            else ""
        graph.refresh()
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

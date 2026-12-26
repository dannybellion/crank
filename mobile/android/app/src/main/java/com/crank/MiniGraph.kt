package com.crank

import android.graphics.*
import android.view.View

// The last 90 seconds of power against target and the next 30 seconds of the workout.
class MiniGraph(val ride: RideService) : View(ride) {
    private val past = 90
    private val ahead = 30
    private val density = resources.displayMetrics.density
    private val blue = Color.rgb(155, 191, 255)
    private val fill = Paint().apply { color = blue }
    private val line =
        Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeJoin = Paint.Join.ROUND
        }
    private val label =
        Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            textAlign = Paint.Align.CENTER
            textSize = 12 * density
            typeface = Typeface.createFromAsset(ride.assets, "fonts/Manrope-Bold.ttf")
        }
    private var shown = emptyList<Any>()

    var status = ""

    fun refresh() {
        val current = ride.run { listOf(trace.size, index, at, duration(), percent, status) }
        if (current == shown) return
        shown = current
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        val from = maxOf(0, ride.trace.size - past)
        val power = ride.trace.subList(from, ride.trace.size)
        val targets =
            ride.targetTrace.subList(from, ride.targetTrace.size) +
                (0 until ahead).mapNotNull { ride.targetAt(ride.at + it) }
        val peak = maxOf(ride.config.getInt("ftp"), targets.maxOrNull() ?: 0, power.maxOrNull() ?: 0)
        val second = width / (past + ahead).toFloat()
        val now = past * second
        val start = now - power.size * second
        fun y(watts: Int) = height - (height - 2 * density) * watts / peak

        // Each second is a flat block, so interval changes stay vertical.
        val outline = Path()
        var previous = 0
        targets.forEachIndexed { i, watts ->
            val left = start + i * second
            if (watts > 0) {
                fill.alpha = if (i < power.size) 45 else 80
                canvas.drawRect(left, y(watts), left + second, height.toFloat(), fill)
                if (previous > 0) outline.lineTo(left, y(watts)) else outline.moveTo(left, y(watts))
                outline.lineTo(left + second, y(watts))
            }
            previous = watts
        }
        line.color = blue
        line.strokeWidth = density
        canvas.drawPath(outline, line)

        val ridden = Path()
        power.forEachIndexed { i, watts ->
            val x = start + (i + 1) * second
            if (i == 0) ridden.moveTo(x, y(watts)) else ridden.lineTo(x, y(watts))
        }
        line.color = Color.rgb(213, 246, 138)
        line.strokeWidth = 1.5f * density
        canvas.drawPath(ridden, line)

        line.color = Color.WHITE
        line.strokeWidth = density
        canvas.drawLine(now, 0f, now, height.toFloat(), line)

        if (status.isNotEmpty()) {
            canvas.drawColor(Color.argb(190, 21, 24, 29))
            canvas.drawText(status, width / 2f, height / 2f + label.textSize / 3, label)
        }
    }
}

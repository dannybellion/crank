package com.crank

import java.util.UUID
import kotlin.math.roundToInt

// Wahoo's cycling power extension. Never send vendor commands to a standard power meter.
// https://github.com/StephenDone/kickr_bluetooth/wiki/Cycling-Power-Service
object Wahoo {
    val control = UUID.fromString("a026e005-0a7d-4ab3-97fa-f1500f9feb8b")

    fun command(op: Int, watts: Int): ByteArray =
        when (op) {
            0 -> byteArrayOf(0x20, 0xee.toByte(), 0xfc.toByte())
            5 -> byteArrayOf(0x42, watts.toByte(), (watts shr 8).toByte())
            4,
            8 -> byteArrayOf(0x41, 0) // Leave ERG at the lowest load level.
            else -> error("Unknown Wahoo operation")
        }
}

// Cycling Power Measurement (2A63). The crank event clock ticks at 1024 Hz.
// Both event time and crank count wrap independently at 16 bits.
class CyclingPower {
    private var count: Int? = null
    private var timestamp = 0
    private var lastChange = 0L

    fun read(data: ByteArray, now: Long): Pair<Int?, Int> {
        val flags = data.word(0)
        val watts = data.word(2).toShort().toInt().coerceAtLeast(0)
        if (flags and 32 == 0) return null to watts
        var p = 4
        if (flags and 1 != 0) p++
        if (flags and 4 != 0) p += 2
        if (flags and 16 != 0) p += 6
        val turns = data.word(p)
        val time = data.word(p + 2)
        val previous = count
        val dt = (time - timestamp) and 65535
        if (previous != null && turns == previous)
            return (if (now - lastChange > 3000) 0 else null) to watts
        val elapsed = now - lastChange
        lastChange = now
        count = turns
        timestamp = time
        if (previous == null || dt == 0 || elapsed >= 64000) return null to watts
        val rpm = (((turns - previous) and 65535) * 61440.0 / dt).roundToInt()
        return rpm.takeIf { it in 0..250 } to watts
    }
}

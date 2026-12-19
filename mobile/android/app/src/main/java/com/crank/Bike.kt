@file:Suppress("DEPRECATION", "MissingPermission")

package com.crank

import android.bluetooth.*
import android.bluetooth.le.*
import android.os.*
import java.util.UUID
import org.json.*

fun uuid(code: String) = UUID.fromString("0000$code-0000-1000-8000-00805f9b34fb")

fun ByteArray.u(i: Int) = this[i].toInt() and 255

fun ByteArray.word(i: Int) = u(i) + 256 * u(i + 1)

fun indoor(b: ByteArray): Pair<Int?, Int?> {
    val flags = b.word(0)
    fun has(bit: Int) = flags and (1 shl bit) != 0
    var p = if (has(0)) 2 else 4
    if (has(1)) p += 2
    val rpm =
        if (has(2)) {
            p += 2
            b.word(p - 2) / 2
        } else null
    if (has(3)) p += 2
    if (has(4)) p += 3
    if (has(5)) p += 2
    val power = if (has(6)) b.word(p).toShort().toInt().coerceAtLeast(0) else null
    return Pair(rpm, power)
}

class Bike(val ride: RideService, val address: String, val heart: Boolean) :
    BluetoothGattCallback() {
    val h = Handler(Looper.getMainLooper())
    var gatt: BluetoothGatt? = null
    var cp: BluetoothGattCharacteristic? = null
    var pending = -1
    var wanted = 0
    var last = -1
    var sent = 0
    var ready = false
    var closed = false
    var stopping = false
    var whenSent = 0L
    var lastData = 0L

    fun connect() {
        if (closed || stopping) return
        try {
            gatt =
                ride
                    .getSystemService(BluetoothManager::class.java)
                    .adapter
                    .getRemoteDevice(address)
                    .connectGatt(ride, false, this, BluetoothDevice.TRANSPORT_LE)
            val current = gatt
            h.postDelayed({ if (current == gatt && !ready) retry() }, 15000)
        } catch (e: Exception) {
            retry()
        }
    }

    fun stopTrainer() {
        stopping = true
        if (ready && pending < 0) send(8)
    }

    fun close() {
        closed = true
        h.removeCallbacksAndMessages(null)
        runCatching {
            gatt?.disconnect()
            gatt?.close()
        }
        gatt = null
    }

    fun retry() {
        if (closed || stopping) return
        h.removeCallbacksAndMessages(null)
        runCatching { gatt?.close() }
        gatt = null
        cp = null
        ready = false
        pending = -1
        last = -1
        if (heart) ride.hr = 0
        else {
            ride.power = 0
            ride.rpm = 0
            ride.paused = true
            ride.notice = "Trainer disconnected · reconnecting"
        }
        h.postDelayed({ connect() }, 3000)
    }

    fun on(g: BluetoothGatt, action: () -> Unit) {
        h.post {
            if (g == gatt && !closed)
                try {
                    action()
                } catch (e: Exception) {
                    retry()
                }
        }
    }

    override fun onConnectionStateChange(g: BluetoothGatt, status: Int, state: Int) =
        on(g) { if (state != BluetoothProfile.STATE_CONNECTED || !g.discoverServices()) retry() }

    fun subscribe(g: BluetoothGatt, id: String) {
        val c = g.getService(uuid(if (heart) "180d" else "1826")).getCharacteristic(uuid(id))
        val d = c.getDescriptor(uuid("2902"))
        if (id == "2ad9") cp = c
        d.value =
            if (id == "2ad9") BluetoothGattDescriptor.ENABLE_INDICATION_VALUE
            else BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
        if (!g.setCharacteristicNotification(c, true) || !g.writeDescriptor(d)) retry()
    }

    override fun onServicesDiscovered(g: BluetoothGatt, status: Int) =
        on(g) { subscribe(g, if (heart) "2a37" else "2ad2") }

    override fun onDescriptorWrite(g: BluetoothGatt, d: BluetoothGattDescriptor, status: Int) =
        on(g) {
            if (status != 0) retry()
            else if (heart) {
                ready = true
                lastData = SystemClock.elapsedRealtime()
            } else if (cp == null) subscribe(g, "2ad9") else send(0)
        }

    fun send(op: Int) {
        val c = cp ?: return
        pending = op
        whenSent = SystemClock.elapsedRealtime()
        sent = wanted
        c.writeType = BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
        c.value =
            when (op) {
                5 -> byteArrayOf(5, sent.toByte(), (sent shr 8).toByte())
                4 -> byteArrayOf(4, 0, 0)
                8 -> byteArrayOf(8, 1)
                else -> byteArrayOf(op.toByte())
            }
        if (gatt?.writeCharacteristic(c) != true) retry()
    }

    fun tick(w: Int) {
        wanted = w
        val now = SystemClock.elapsedRealtime()
        if (pending >= 0 && now - whenSent > 5000 || ready && now - lastData > 10000) {
            retry()
            return
        }
        if (ready && !heart && pending < 0 && last != w) send(if (w == 0) 4 else 5)
    }

    override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic) {
        val b = c.value.clone()
        on(g) {
            if (heart) {
                ride.hr = if (b.u(0) and 1 == 1) b.word(1) else b.u(1)
                lastData = SystemClock.elapsedRealtime()
            } else if (c.uuid == uuid("2ad2")) {
                val (rpm, power) = indoor(b)
                if (rpm != null) ride.rpm = rpm
                if (power != null) {
                    ride.power = power
                    lastData = SystemClock.elapsedRealtime()
                }
            } else if (b.size >= 3 && b.u(0) == 128 && b.u(1) == pending) {
                val op = pending
                pending = -1
                if (stopping) {
                    if (op != 8) send(8)
                    return@on
                }
                if (b.u(2) != 1 && op != 7) {
                    retry()
                    ride.notice = "ERG command rejected · close other trainer apps"
                    return@on
                }
                when (op) {
                    0 -> send(7)
                    7 -> {
                        ready = true
                        lastData = SystemClock.elapsedRealtime()
                        ride.notice = if (ride.paused) "Reconnected · resume when ready" else ""
                        tick(wanted)
                    }
                    4,
                    5 -> {
                        last = sent
                        tick(wanted)
                    }
                }
            }
        }
    }
}

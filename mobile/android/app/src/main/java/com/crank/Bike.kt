@file:Suppress("DEPRECATION", "MissingPermission")

package com.crank

import android.bluetooth.*
import android.os.*
import java.util.UUID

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

    private var writeComplete = false
    private var response: Int? = null
    private var stage = "Bluetooth"
    private val events = ArrayDeque<String>()

    private fun record(message: String) {
        if (heart) return
        if (events.size >= 15) events.removeFirst()
        events.addLast(message)
    }

    fun diagnostics() = events.joinToString("\n")

    private fun phase(name: String) {
        stage = name
        record(name)
    }

    fun connect() {
        if (closed || stopping) return
        phase("Bluetooth connection")
        try {
            gatt =
                ride
                    .getSystemService(BluetoothManager::class.java)
                    .adapter
                    .getRemoteDevice(address)
                    .connectGatt(ride, false, this, BluetoothDevice.TRANSPORT_LE)
            val current = gatt
            h.postDelayed(
                { if (current == gatt && !ready) retry("$stage timed out · retrying") },
                15000,
            )
        } catch (e: Exception) {
            retry("Bluetooth failed (${e.javaClass.simpleName})")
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

    private fun retry(reason: String) {
        if (closed || stopping) return
        record(reason)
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
            ride.notice = reason
            wanted = 0
        }
        h.postDelayed({ connect() }, 3000)
    }

    fun on(g: BluetoothGatt, action: () -> Unit) {
        h.post {
            if (g == gatt && !closed)
                try {
                    action()
                } catch (e: Exception) {
                    retry("$stage failed (${e.javaClass.simpleName})")
                }
        }
    }

    override fun onConnectionStateChange(g: BluetoothGatt, status: Int, state: Int) =
        on(g) {
            if (status != 0 || state != BluetoothProfile.STATE_CONNECTED) {
                retry("Bluetooth disconnected ($status) · retrying")
                return@on
            }
            phase("Service discovery")
            if (!g.discoverServices()) retry("Service discovery failed · retrying")
        }

    private fun subscribe(g: BluetoothGatt, id: String) {
        val service =
            g.getService(uuid(if (heart) "180d" else "1826"))
                ?: return retry("FTMS unavailable · check KICKR firmware")
        val c = service.getCharacteristic(uuid(id)) ?: return retry("Missing Bluetooth channel $id")
        val d = c.getDescriptor(uuid("2902")) ?: return retry("Missing subscription for $id")
        phase(if (id == "2ad9") "Control subscription" else "Sensor subscription")
        if (id == "2ad9") cp = c
        d.value =
            if (id == "2ad9") BluetoothGattDescriptor.ENABLE_INDICATION_VALUE
            else BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
        if (!g.setCharacteristicNotification(c, true) || !g.writeDescriptor(d))
            retry("$stage failed · retrying")
    }

    override fun onServicesDiscovered(g: BluetoothGatt, status: Int) =
        on(g) {
            if (status != 0) retry("Service discovery failed ($status) · retrying")
            else subscribe(g, if (heart) "2a37" else "2ad2")
        }

    override fun onDescriptorWrite(g: BluetoothGatt, d: BluetoothGattDescriptor, status: Int) =
        on(g) {
            if (status != 0) retry("$stage failed ($status) · retrying")
            else if (heart) {
                ready = true
                lastData = SystemClock.elapsedRealtime()
            } else if (cp == null) subscribe(g, "2ad9") else send(0)
        }

    fun send(op: Int) {
        val c = cp ?: return
        phase(
            when (op) {
                0 -> "ERG control"
                4 -> "Resistance"
                5 -> "Power target"
                7 -> "Trainer start"
                else -> "Trainer stop"
            }
        )
        writeComplete = false
        response = null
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
        if (gatt?.writeCharacteristic(c) != true) retry("$stage write blocked · retrying")
    }

    fun tick(w: Int) {
        wanted = w
        val now = SystemClock.elapsedRealtime()
        if (pending >= 0 && now - whenSent > 5000) {
            val missing = if (writeComplete) "reply" else "write"
            retry("$stage $missing timed out · retrying")
            return
        }
        if (ready && now - lastData > 10000 && (heart || !ride.paused)) {
            retry("No power data for 10s · retrying")
            return
        }
        if (ready && !heart && pending < 0 && last != w) send(if (w == 0) 4 else 5)
    }

    override fun onCharacteristicWrite(
        g: BluetoothGatt,
        c: BluetoothGattCharacteristic,
        status: Int,
    ) =
        on(g) {
            if (c.uuid != uuid("2ad9") || pending < 0) return@on
            if (status != 0) {
                retry("$stage write failed ($status) · retrying")
                return@on
            }
            writeComplete = true
            completeCommand()
        }

    override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic) {
        onCharacteristicChanged(g, c, c.value?.clone() ?: return)
    }

    override fun onCharacteristicChanged(
        g: BluetoothGatt,
        c: BluetoothGattCharacteristic,
        value: ByteArray,
    ) =
        on(g) {
            if (heart) {
                ride.hr = if (value.u(0) and 1 == 1) value.word(1) else value.u(1)
                lastData = SystemClock.elapsedRealtime()
            } else if (c.uuid == uuid("2ad2")) {
                val (rpm, power) = indoor(value)
                if (rpm != null) ride.rpm = rpm
                if (power != null) {
                    ride.power = power
                    lastData = SystemClock.elapsedRealtime()
                }
            } else if (
                c.uuid == uuid("2ad9") &&
                    value.size >= 3 &&
                    value.u(0) == 128 &&
                    value.u(1) == pending
            ) {
                response = value.u(2)
                completeCommand()
            }
        }

    // An FTMS indication can arrive before Android releases the outstanding GATT write.
    private fun completeCommand() {
        val result = response ?: return
        if (!writeComplete || pending < 0) return
        val op = pending
        pending = -1
        record("FTMS $op → $result")
        if (stopping) {
            if (op != 8) send(8)
            return
        }
        // Some trainers accept power targets without implementing Start/Resume.
        if (result != 1 && !(op == 7 && result == 2)) {
            retry("$stage rejected (FTMS $result) · retrying")
            return
        }
        when (op) {
            0 -> send(7)
            7 -> {
                ready = true
                lastData = SystemClock.elapsedRealtime()
                if (ride.paused) {
                    last = 0
                    ride.notice = "Reconnected · resume when ready"
                } else {
                    ride.notice = ""
                    tick(wanted)
                }
            }
            4,
            5 -> {
                last = sent
                tick(wanted)
            }
        }
    }
}

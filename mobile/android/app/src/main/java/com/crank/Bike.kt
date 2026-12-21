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

    private var cyclingPower: CyclingPower? = null
    private val wahoo
        get() = cyclingPower != null

    private val controlId
        get() = if (wahoo) Wahoo.control else uuid("2ad9")

    private var commandId = -1
    private var writeComplete = false
    private var response: Int? = null
    private var tryWahooTarget = false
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
        cyclingPower = null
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

    private fun subscribe(g: BluetoothGatt, control: Boolean) {
        val serviceId =
            when {
                heart -> "180d"
                wahoo -> "1818"
                else -> "1826"
            }
        val id =
            when {
                control -> controlId
                heart -> uuid("2a37")
                wahoo -> uuid("2a63")
                else -> uuid("2ad2")
            }
        val c =
            g.getService(uuid(serviceId))?.getCharacteristic(id)
                ?: return retry("Missing Bluetooth channel ${id.toString().take(8)}")
        val d = c.getDescriptor(uuid("2902")) ?: return retry("Missing subscription on $serviceId")
        phase(if (control) "Control subscription" else "Sensor subscription")
        if (control) cp = c
        val notifyOnly =
            c.properties and BluetoothGattCharacteristic.PROPERTY_INDICATE == 0 &&
                c.properties and BluetoothGattCharacteristic.PROPERTY_NOTIFY != 0
        d.value =
            if (control && !notifyOnly) BluetoothGattDescriptor.ENABLE_INDICATION_VALUE
            else BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
        if (!g.setCharacteristicNotification(c, true) || !g.writeDescriptor(d))
            retry("$stage failed · retrying")
    }

    override fun onServicesDiscovered(g: BluetoothGatt, status: Int) =
        on(g) {
            if (status != 0) return@on retry("Service discovery failed ($status) · retrying")
            if (!heart) {
                record(
                    "Services: " +
                        g.services.joinToString(" ") {
                            it.uuid.toString().take(8).removePrefix("0000")
                        }
                )
                val ftms = g.getService(uuid("1826"))
                val cycling = g.getService(uuid("1818"))
                if (
                    ftms?.getCharacteristic(uuid("2ad2")) != null &&
                        ftms.getCharacteristic(uuid("2ad9")) != null
                ) {
                    record("FTMS")
                } else if (
                    cycling?.getCharacteristic(Wahoo.control) != null &&
                        cycling.getCharacteristic(uuid("2a63")) != null
                ) {
                    cyclingPower = CyclingPower()
                    record("Wahoo Cycling Power")
                } else {
                    if (cycling != null)
                        record(
                            "Cycling: " +
                                cycling.characteristics.joinToString(" ") {
                                    it.uuid.toString().take(8)
                                }
                        )
                    return@on retry("No trainer control · check selected device")
                }
            }
            subscribe(g, false)
        }

    override fun onDescriptorWrite(g: BluetoothGatt, d: BluetoothGattDescriptor, status: Int) =
        on(g) {
            if (status != 0) retry("$stage failed ($status) · retrying")
            else if (heart) {
                ready = true
                lastData = SystemClock.elapsedRealtime()
            } else if (cp == null) subscribe(g, true) else send(0)
        }

    fun send(op: Int) {
        val c = cp ?: return
        phase(
            when (op) {
                0 -> if (wahoo) "Wahoo setup" else "ERG control"
                4 -> "Resistance"
                5 -> "Power target"
                7 -> "Trainer start"
                else -> "Trainer stop"
            }
        )
        writeComplete = false
        response = null
        tryWahooTarget = false
        pending = op
        whenSent = SystemClock.elapsedRealtime()
        sent = wanted
        c.writeType = BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
        val packet =
            if (wahoo) Wahoo.command(op, sent)
            else
                when (op) {
                    5 -> byteArrayOf(5, sent.toByte(), (sent shr 8).toByte())
                    4 -> byteArrayOf(4, 0, 0)
                    8 -> byteArrayOf(8, 1)
                    else -> byteArrayOf(op.toByte())
                }
        if (wahoo && op == 5) record("Requesting $sent W")
        commandId = packet.u(0)
        c.value = packet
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
            if (c.uuid != controlId || pending < 0) return@on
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
            // Keep accepting the stop acknowledgement while a detached trainer drains.
            if (stopping && c.uuid != controlId) return@on
            if (heart) {
                ride.hr = if (value.u(0) and 1 == 1) value.word(1) else value.u(1)
                lastData = SystemClock.elapsedRealtime()
            } else if (c.uuid == uuid(if (wahoo) "2a63" else "2ad2")) {
                val (rpm, power) =
                    cyclingPower?.read(value, SystemClock.elapsedRealtime()) ?: indoor(value)
                if (rpm != null) ride.rpm = rpm
                if (power != null) {
                    ride.power = power
                    lastData = SystemClock.elapsedRealtime()
                }
            } else if (c.uuid == controlId && pending >= 0 && value.size >= 2) {
                if (wahoo) record("Reply: " + value.take(6).joinToString(" ") { "%02x".format(it) })
                if (value.u(1) != commandId) return@on
                if (wahoo) {
                    if (value.u(0) != 1) return@on
                    // A CORE may reply 01 20 02 yet accept ERG. This is permission to
                    // try the target, never confirmation of a power command.
                    // https://github.com/dvmarinoff/Auuki/issues/50
                    tryWahooTarget = value.contentEquals(byteArrayOf(1, 0x20, 2))
                    response = if (value.size == 2) 1 else value.u(2)
                } else {
                    if (value.size < 3 || value.u(0) != 128) return@on
                    response = value.u(2)
                }
                completeCommand()
            }
        }

    // An FTMS indication can arrive before Android releases the outstanding GATT write.
    private fun completeCommand() {
        val result = response ?: return
        if (!writeComplete || pending < 0) return
        val op = pending
        pending = -1
        val protocol = if (wahoo) "Wahoo" else "FTMS"
        record("$protocol $commandId → $result")
        if (stopping) {
            if (op != 8) send(8)
            return
        }
        // Some trainers accept power targets without implementing Start/Resume.
        if (result != 1 && !tryWahooTarget && !(op == 7 && result == 2)) {
            retry("$stage rejected ($protocol $result) · retrying")
            return
        }
        when (op) {
            0 ->
                when {
                    !wahoo -> send(7)
                    ride.paused -> trainerStarted()
                    else -> send(if (wanted == 0) 4 else 5)
                }
            7 -> trainerStarted()
            4,
            5 -> {
                last = sent
                if (wahoo && !ready) trainerStarted() else tick(wanted)
            }
        }
    }

    private fun trainerStarted() {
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
}

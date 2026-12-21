@file:Suppress("DEPRECATION")

package com.crank

import android.bluetooth.*
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import org.junit.Assert.*
import org.junit.Test
import org.mockito.Mockito.*

class ConnectionTest {
    private fun withBike(test: (Bike, BluetoothGatt, RideService) -> Unit) {
        mockStatic(Looper::class.java).use {
            mockConstruction(Handler::class.java) { handler, _ ->
                    `when`(handler.post(any(Runnable::class.java))).thenAnswer {
                        it.getArgument<Runnable>(0).run()
                        true
                    }
                }
                .use {
                    val ride = mock(RideService::class.java)
                    val g = mock(BluetoothGatt::class.java)
                    val bike = Bike(ride, "test", false)
                    bike.gatt = g
                    test(bike, g, ride)
                }
        }
    }

    @Test
    fun replacingStrapDoesNotPauseRideOrAcceptOldReadings() = withBike { _, g, ride ->
        mockStatic(SystemClock::class.java).use {
            val strap = Bike(ride, "previous", true)
            val hr = mock(BluetoothGattCharacteristic::class.java)
            strap.gatt = g
            strap.onCharacteristicChanged(g, hr, byteArrayOf(0, 118))
            verify(ride).hr = 118
            strap.close()
            strap.onCharacteristicChanged(g, hr, byteArrayOf(0, 122))
            strap.onConnectionStateChange(g, 0, BluetoothProfile.STATE_DISCONNECTED)
            verify(ride, never()).hr = 122
            verify(ride, never()).paused = true
        }
    }

    @Test
    fun distinguishesMissingFtmsFromLostConnection() = withBike { bike, g, ride ->
        bike.onServicesDiscovered(g, BluetoothGatt.GATT_SUCCESS)
        verify(ride).paused = true
        verify(ride).notice = "No trainer control · check selected device"
    }

    @Test
    fun reportsAndroidConnectionFailure() = withBike { bike, g, ride ->
        bike.onConnectionStateChange(g, 133, BluetoothProfile.STATE_DISCONNECTED)
        verify(ride).paused = true
        verify(ride).notice = "Bluetooth disconnected (133) · retrying"
    }

    @Test
    fun waitsForAndroidWriteEvenWhenTrainerRepliesFirst() = withBike { bike, g, ride ->
        mockStatic(SystemClock::class.java).use {
            val cp = mock(BluetoothGattCharacteristic::class.java)
            `when`(cp.uuid).thenReturn(uuid("2ad9"))
            `when`(g.writeCharacteristic(cp)).thenReturn(true, false)
            bike.cp = cp
            bike.send(0)
            `when`(cp.value).thenReturn(byteArrayOf(-128, 0, 1))
            bike.onCharacteristicChanged(g, cp)
            verify(g, times(1)).writeCharacteristic(cp)
            `when`(g.writeCharacteristic(cp)).thenReturn(true)
            bike.onCharacteristicWrite(g, cp, 0)
            verify(g, times(2)).writeCharacteristic(cp)
            assertEquals(7, bike.pending)
            verify(ride, never()).paused = true
        }
    }

    @Test
    fun reportsAndroidWriteStatus() = withBike { bike, g, ride ->
        mockStatic(SystemClock::class.java).use {
            val cp = mock(BluetoothGattCharacteristic::class.java)
            `when`(cp.uuid).thenReturn(uuid("2ad9"))
            `when`(g.writeCharacteristic(cp)).thenReturn(true)
            bike.cp = cp
            bike.send(0)
            bike.onCharacteristicWrite(g, cp, 5)
            verify(ride).notice = "ERG control write failed (5) · retrying"
        }
    }

    @Test
    fun setsPowerAfterControlAndStart() = withBike { bike, g, _ ->
        mockStatic(SystemClock::class.java).use {
            val cp = mock(BluetoothGattCharacteristic::class.java)
            `when`(cp.uuid).thenReturn(uuid("2ad9"))
            `when`(g.writeCharacteristic(cp)).thenReturn(true)
            bike.cp = cp
            bike.tick(135)
            bike.send(0)
            for (op in listOf(0, 7, 5)) {
                assertEquals(op, bike.pending)
                bike.onCharacteristicWrite(g, cp, 0)
                assertEquals(op, bike.pending)
                bike.onCharacteristicChanged(g, cp, byteArrayOf(-128, op.toByte(), 1))
            }
            assertTrue(bike.ready)
            assertEquals(135, bike.last)
            verify(g, times(3)).writeCharacteristic(cp)
        }
    }

    @Test
    fun doesNotSetPowerWhileReconnectingPaused() = withBike { bike, g, ride ->
        mockStatic(SystemClock::class.java).use {
            val cp = mock(BluetoothGattCharacteristic::class.java)
            `when`(cp.uuid).thenReturn(uuid("2ad9"))
            `when`(g.writeCharacteristic(cp)).thenReturn(true)
            `when`(ride.paused).thenReturn(true)
            bike.cp = cp
            bike.send(7)
            bike.onCharacteristicWrite(g, cp, 0)
            bike.onCharacteristicChanged(g, cp, byteArrayOf(-128, 7, 1))
            bike.tick(0)
            verify(g, times(1)).writeCharacteristic(cp)
            verify(ride).notice = "Reconnected · resume when ready"
        }
    }

    @Test
    fun kickrWithoutFtmsUsesWahooControlAndCyclingPower() = checkKickr(byteArrayOf(1, 0x20, 1, 0))

    @Test
    fun coreSetupReplyStillRequiresTheFirstPowerConfirmation() = checkKickr(byteArrayOf(1, 0x20, 2))

    @Test fun rejectedPowerTargetDoesNotStartTheRide() = checkKickr(byteArrayOf(1, 0x20, 2), true)

    private fun checkKickr(setup: ByteArray, rejectPower: Boolean = false) =
        withBike { bike, g, ride ->
            mockStatic(SystemClock::class.java).use {
                val service = mock(BluetoothGattService::class.java)
                val power = mock(BluetoothGattCharacteristic::class.java)
                val cp = mock(BluetoothGattCharacteristic::class.java)
                val d = mock(BluetoothGattDescriptor::class.java)
                val controlId = java.util.UUID.fromString("a026e005-0a7d-4ab3-97fa-f1500f9feb8b")
                `when`(power.uuid).thenReturn(uuid("2a63"))
                `when`(cp.uuid).thenReturn(controlId)
                `when`(g.getService(uuid("1818"))).thenReturn(service)
                `when`(service.getCharacteristic(uuid("2a63"))).thenReturn(power)
                `when`(service.getCharacteristic(controlId)).thenReturn(cp)
                for (c in listOf(cp, power)) {
                    `when`(c.getDescriptor(uuid("2902"))).thenReturn(d)
                    `when`(g.setCharacteristicNotification(c, true)).thenReturn(true)
                }
                `when`(g.writeDescriptor(d)).thenReturn(true)
                `when`(g.writeCharacteristic(cp)).thenReturn(true)
                bike.tick(135)
                bike.onServicesDiscovered(g, 0)
                verify(g).setCharacteristicNotification(power, true)
                bike.onDescriptorWrite(g, d, 0)
                verify(g).setCharacteristicNotification(cp, true)
                bike.onDescriptorWrite(g, d, 0)
                verify(cp).value = byteArrayOf(0x20, -18, -4)
                fun confirm(op: Int) {
                    bike.onCharacteristicWrite(g, cp, 0)
                    bike.onCharacteristicChanged(g, cp, byteArrayOf(1, op.toByte(), 1, 0))
                }
                bike.onCharacteristicChanged(g, cp, setup)
                bike.onCharacteristicWrite(g, cp, 0)
                verify(cp).value = byteArrayOf(0x42, -121, 0)
                assertFalse(bike.ready)
                if (rejectPower) {
                    bike.onCharacteristicWrite(g, cp, 0)
                    bike.onCharacteristicChanged(g, cp, byteArrayOf(1, 0x42, 2))
                    assertFalse(bike.ready)
                    verify(ride).paused = true
                    verify(ride).notice = "Power target rejected (Wahoo 2) · retrying"
                    return@use
                }
                confirm(0x42)
                assertTrue(bike.ready)
                bike.onCharacteristicChanged(g, power, byteArrayOf(32, 0, -121, 0, 1, 0, 0, 0))
                bike.onCharacteristicChanged(g, power, byteArrayOf(32, 0, -120, 0, 4, 0, 0, 8))
                verify(ride).power = 136
                verify(ride).rpm = 90
                bike.tick(0)
                verify(cp).value = byteArrayOf(0x41, 0)
                confirm(0x41)
                bike.tick(300)
                verify(cp).value = byteArrayOf(0x42, 44, 1)
                confirm(0x42)
                bike.stopTrainer()
                // Late readings from a detached trainer cannot replace the new trainer's watts.
                bike.onCharacteristicChanged(g, power, byteArrayOf(0, 0, -119, 0))
                verify(ride, never()).power = 137
                verify(cp, times(2)).value = byteArrayOf(0x41, 0)
            }
        }

    @Test
    fun cyclingPowerHandlesOptionalFieldsAndCounterWrap() {
        val cps = CyclingPower()
        fun packet(count: Int, time: Int) =
            byteArrayOf(
                0x35,
                0,
                44,
                1,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                count.toByte(),
                (count shr 8).toByte(),
                time.toByte(),
                (time shr 8).toByte(),
            )
        assertEquals(Pair(null, 300), cps.read(packet(65535, 65000), 1000))
        assertEquals(Pair(60, 300), cps.read(packet(0, 488), 2000))
        assertEquals(Pair(0, 300), cps.read(packet(0, 488), 6000))
        assertEquals(Pair(null, 135), cps.read(byteArrayOf(0, 0, -121, 0), 6500))
    }

    @Test
    fun ordinaryPowerMeterCannotBecomeTrainer() = withBike { bike, g, ride ->
        val service = mock(BluetoothGattService::class.java)
        `when`(g.getService(uuid("1818"))).thenReturn(service)
        bike.onServicesDiscovered(g, 0)
        verify(ride).paused = true
        assertFalse(bike.ready)
        verify(g, never()).writeCharacteristic(any(BluetoothGattCharacteristic::class.java))
    }
}

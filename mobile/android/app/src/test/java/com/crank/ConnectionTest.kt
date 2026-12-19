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
    fun distinguishesMissingFtmsFromLostConnection() = withBike { bike, g, ride ->
        bike.onServicesDiscovered(g, BluetoothGatt.GATT_SUCCESS)
        verify(ride).paused = true
        verify(ride).notice = "FTMS unavailable · check KICKR firmware"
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
}

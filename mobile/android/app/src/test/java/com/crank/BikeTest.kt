package com.crank

import org.junit.Assert.*
import org.junit.Test

class BikeTest {
    @Test
    fun handlesSpeedCadenceAndPower() {
        assertEquals(Pair(87, 300), indoor(byteArrayOf(68, 0, 0, 0, 174.toByte(), 0, 44, 1)))
    }

    @Test
    fun skipsOptionalFields() {
        assertEquals(
            Pair(91, 210),
            indoor(byteArrayOf(127, 0, 1, 0, 182.toByte(), 0, 1, 0, 1, 2, 3, 0, 0, 210.toByte(), 0)),
        )
    }

    @Test
    fun noPowerKeepsPriorMeasurement() {
        assertEquals(Pair(80, null), indoor(byteArrayOf(5, 0, 160.toByte(), 0)))
    }

    @Test
    fun negativePowerIsZero() {
        assertEquals(Pair(null, 0), indoor(byteArrayOf(65, 0, -2, -1)))
    }
}

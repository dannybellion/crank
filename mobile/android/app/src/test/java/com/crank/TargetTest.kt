package com.crank

import android.os.*
import org.json.*
import org.junit.Assert.*
import org.junit.Test
import org.mockito.ArgumentMatchers.anyDouble
import org.mockito.Mockito.*

class TargetTest {
    private fun step(seconds: Int, watts: Double) =
        mock(JSONObject::class.java).also {
            `when`(it.getInt("seconds")).thenReturn(seconds)
            `when`(it.optDouble(eq("watts"), anyDouble())).thenReturn(watts)
        }

    @Test
    fun asksForTheNextIntervalOneSecondEarlyWithoutChangingTheRecordedTarget() {
        val plan = listOf(step(10, 100.0), step(10, 200.0))
        val list = mock(JSONArray::class.java)
        `when`(list.length()).thenReturn(plan.size)
        plan.forEachIndexed { i, step -> `when`(list.getJSONObject(i)).thenReturn(step) }
        mockStatic(SystemClock::class.java).use { clock ->
            clock.`when`<Long> { SystemClock.elapsedRealtime() }.thenReturn(500L)
            val ride = mock(RideService::class.java, CALLS_REAL_METHODS)
            val bike = mock(Bike::class.java)
            ride.config = mock(JSONObject::class.java)
            ride.steps = list
            ride.bike = bike
            ride.percent = 100
            ride.next = 1000L
            // `at` is the next second to record, so 9 means the ninth second is being ridden.
            fun check(index: Int, at: Int, target: Int, sent: Int) {
                clearInvocations(bike)
                ride.index = index
                ride.at = at
                ride.update()
                assertEquals(target, ride.watts)
                verify(bike).tick(sent)
            }
            check(0, 9, 100, 100)
            check(0, 10, 100, 200)
            check(1, 0, 200, 200)
            check(1, 10, 200, 200)
            ride.paused = true
            check(0, 10, 0, 0)
        }
    }

    @Test
    fun stopsWithoutPowerAndCarriesOnWhenPedalling() {
        mockStatic(SystemClock::class.java).use {
            val ride = mock(RideService::class.java, CALLS_REAL_METHODS)
            val bike = mock(Bike::class.java)
            `when`(bike.ready).thenReturn(true)
            ride.bike = bike
            fun at(now: Long, power: Int, paused: Boolean) {
                ride.power = power
                ride.watchPedals(now)
                assertEquals("at $now", paused, ride.paused)
            }
            at(1000, 200, false)
            at(2000, 0, false)
            at(4900, 0, false)
            // A short drop is not a stop.
            at(5000, 180, false)
            at(6000, 0, false)
            at(9000, 0, false)
            at(9200, 0, true)
            // One stray reading does not restart the ride.
            at(20000, 30, true)
            at(20400, 0, true)
            at(21000, 60, true)
            at(22000, 90, false)
            // Pausing by hand waits for the rider, even if they keep pedalling.
            ride.pause(true)
            at(23000, 90, true)
            at(30000, 90, true)
            ride.pause(false)
            // A lost trainer is not a rider who stopped.
            `when`(bike.ready).thenReturn(false)
            at(31000, 0, false)
            at(40000, 0, false)
        }
    }
}

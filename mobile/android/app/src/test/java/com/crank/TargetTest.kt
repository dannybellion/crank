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
}

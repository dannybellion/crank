package com.crank

import com.clerk.api.Clerk
import com.clerk.api.auth.types.VerificationType
import com.clerk.api.network.model.error.ClerkErrorResponse
import com.clerk.api.network.serialization.ClerkResult
import com.clerk.api.signin.verifyCode
import com.clerk.api.signup.sendCode
import com.clerk.api.signup.verifyCode
import com.clerk.api.sso.OAuthProvider
import com.facebook.react.bridge.*
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.first

/** Clerk owns device credentials. Only short-lived session tokens cross the bridge. */
class RiderAuth(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    override fun getName() = "RiderAuth"
    override fun getConstants() = mapOf<String, Any>(
        "standalone" to (BuildConfig.APPLICATION_ID == "com.crank.standalone"),
        "enabled" to reactApplicationContext.getString(R.string.clerk_publishable_key).isNotBlank()
    )
    override fun invalidate() {
        scope.cancel()
        super.invalidate()
    }

    private class Problem(val code: String, message: String) : Exception(message)
    private fun <T : Any> ClerkResult<T, ClerkErrorResponse>.required(): T = when (this) {
        is ClerkResult.Success -> value
        is ClerkResult.Failure -> {
            val first = error?.errors?.firstOrNull()
            throw Problem(first?.code ?: "connection", first?.longMessage ?: first?.message
                ?: "Couldn’t reach Clerk. Check your connection and try again.")
        }
    }

    private fun runAuth(promise: Promise, block: suspend () -> Any?) {
        scope.launch {
            try {
                if (Clerk.initializationError.value != null) Clerk.reinitialize()
                withTimeout(15000) { Clerk.isInitialized.first { it } }
                promise.resolve(block())
            } catch (e: Problem) {
                promise.reject(e.code, e.message)
            } catch (e: Exception) {
                android.util.Log.w("CrankAuth", "Sign-in failed: " + e.javaClass.simpleName)
                promise.reject("connection", "Couldn’t complete sign-in. Check your connection and try again.")
            }
        }
    }

    // A previous attempt might have verified with Clerk but failed to reach Crank.
    private suspend fun startFresh() {
        if (Clerk.session != null) Clerk.auth.signOut().required()
    }

    @ReactMethod
    fun sendEmail(address: String, create: Boolean, promise: Promise) = runAuth(promise) {
        startFresh()
        if (create) {
            Clerk.auth.signUp { email = address }.required().sendCode { email = address }.required()
        } else {
            Clerk.auth.signInWithOtp { email = address }.required()
        }
        null
    }

    @ReactMethod
    fun verify(code: String, create: Boolean, promise: Promise) = runAuth(promise) {
        if (create) {
            Clerk.auth.currentSignUp?.verifyCode(code, VerificationType.EMAIL)?.required()
        } else {
            Clerk.auth.currentSignIn?.verifyCode(code)?.required()
        }
        verified()
    }

    @ReactMethod
    fun social(provider: String, promise: Promise) = runAuth(promise) {
        startFresh()
        Clerk.auth.signInWithOAuth(
            provider = if (provider == "apple") OAuthProvider.APPLE else OAuthProvider.GOOGLE,
            transferable = true
        ).required()
        verified()
    }

    private fun verified(): Any? {
        if (Clerk.session == null) throw Problem("incomplete", "Finish signing in with the browser option.")
        return null
    }

    @ReactMethod
    fun token(promise: Promise) = runAuth(promise) {
        if (Clerk.session == null) throw Problem("expired", "Sign in again to sync.")
        Clerk.auth.getToken().required()
    }

    @ReactMethod
    fun end(promise: Promise) = runAuth(promise) {
        Clerk.auth.signOut()
        null
    }
}

package com.crank

import android.app.PendingIntent
import android.content.*
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.facebook.react.bridge.*
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * Installs a newer Crank from its GitHub releases. Android only accepts it when it carries the same
 * signing key as the installed app.
 */
class Updater(val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
    companion object {
        const val RELEASES = "https://github.com/dannybellion/crank/releases/download/"
        var waiting: Promise? = null

        fun prefs(ctx: Context): SharedPreferences =
            ctx.getSharedPreferences("updater", Context.MODE_PRIVATE)
    }

    override fun getName() = "Updater"

    override fun getConstants() = mapOf<String, Any>("version" to BuildConfig.VERSION_NAME)

    /** Resolves with "permission" or "confirm" when Android needs an answer from the rider first. */
    @ReactMethod
    fun install(url: String, promise: Promise) {
        val pm = ctx.packageManager
        if (!url.startsWith(RELEASES)) return promise.reject("update", "Unknown download")
        if (Build.VERSION.SDK_INT >= 26 && !pm.canRequestPackageInstalls()) {
            ctx.startActivity(
                Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + ctx.packageName),
                    )
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            )
            return promise.resolve("permission")
        }
        thread {
            val installer = pm.packageInstaller
            var id = -1
            try {
                val params =
                    PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
                params.setAppPackageName(ctx.packageName)
                if (Build.VERSION.SDK_INT >= 31)
                    params.setRequireUserAction(
                        PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED
                    )
                id = installer.createSession(params)
                installer.openSession(id).use { session ->
                    download(url, session)
                    // The update closes Crank, so never do it under a rider.
                    check(RideService.live == null) { "Finish your ride, then update." }
                    waiting = promise
                    prefs(ctx).edit().putBoolean("reopen", true).commit()
                    val flags =
                        PendingIntent.FLAG_UPDATE_CURRENT or
                            (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
                    session.commit(
                        PendingIntent.getBroadcast(
                                ctx,
                                id,
                                Intent(ctx, UpdateReceiver::class.java),
                                flags,
                            )
                            .intentSender
                    )
                }
            } catch (e: Exception) {
                if (id >= 0) runCatching { installer.abandonSession(id) }
                waiting = null
                prefs(ctx).edit().clear().apply()
                promise.reject("update", e.message, e)
            }
        }
    }

    private fun download(url: String, session: PackageInstaller.Session) {
        val connection = URL(url).openConnection() as HttpURLConnection
        connection.connectTimeout = 15000
        connection.readTimeout = 30000
        try {
            check(connection.responseCode == 200) { "GitHub replied ${connection.responseCode}" }
            val size = connection.contentLength.toLong()
            var done = 0L
            var shown = -1
            session.openWrite("crank", 0, size).use { out ->
                connection.inputStream.use { input ->
                    val buffer = ByteArray(65536)
                    while (true) {
                        val n = input.read(buffer)
                        if (n < 0) break
                        out.write(buffer, 0, n)
                        done += n
                        val percent = if (size > 0) (done * 100 / size).toInt() else 0
                        if (percent != shown) {
                            shown = percent
                            ctx.emitDeviceEvent("updateProgress", percent)
                        }
                    }
                }
                session.fsync(out)
            }
            check(size <= 0 || done == size) { "The download was cut short" }
        } finally {
            connection.disconnect()
        }
    }
}

class UpdateReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        val prefs = Updater.prefs(ctx)
        if (intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) {
            // Android closes an app to update it. Come back if the rider asked for this one.
            // It ignores this without permission to display over other apps.
            if (prefs.getBoolean("reopen", false))
                runCatching {
                    ctx.startActivity(
                        Intent(ctx, MainActivity::class.java)
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    )
                }
            prefs.edit().clear().apply()
            return
        }
        val promise = Updater.waiting
        Updater.waiting = null
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, -1)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION")
                val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
                runCatching { ctx.startActivity(confirm!!.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                    .onSuccess { promise?.resolve("confirm") }
                    .onFailure { promise?.reject("update", it.message, it) }
            }
            PackageInstaller.STATUS_SUCCESS -> promise?.resolve("done")
            else -> {
                prefs.edit().clear().apply()
                promise?.reject(
                    "update",
                    intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)
                        ?: "Android couldn’t install the update",
                )
            }
        }
    }
}

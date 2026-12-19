# Crank

Crank is a single-rider indoor cycling app. The phone controls the trainer and records the workout locally. The Cloudflare Worker stores the workout library, snapshots planned sessions, serves MCP, generates FIT files and forwards completed rides to Intervals.icu.

## First ride on Android

1. Install the signed APK from this private repository's Releases. The build includes arm64 and x86_64.
2. In Settings, paste the private pairing code from `~/.config/crank/app` on the development machine. Tap **Pair this device**. Check the header says **Synced**. Pull down to refresh.
3. Enter your actual FTP in watts and tap **Save FTP**. The starter value is 200 W. Pair before editing because the cloud value wins at pairing.
4. Try a practice session by turning on **Simulated ride**. Simulations are labelled in the calendar and never sent to Intervals.icu.
5. For a real ride, wake the KICKR CORE and chest strap, close other apps controlling the trainer, allow nearby devices, then use **Find devices**. Choose each sensor's role. Turn off simulation. The trainer needs firmware with Bluetooth FTMS.
6. Enable **Floating player** and grant display over other apps. Drag the text area to move it. Some Android screens hide overlays. Return through the Crank notification.
7. In **Calendar**, choose a date and tap **Plan**. Tap a session to start it, move it or remove it. The library also supports starting a ride immediately. Tapping the month switch expands the week. Rides are recorded without a network connection.
8. For automatic exports, enter your Intervals.icu API key in **Settings**. Get it from the developer section of your [Intervals.icu settings](https://intervals.icu/settings). Connecting queues any previous real rides. Pull to refresh the status. Failed transfers can be retried from a ride summary. Disconnect clears the stored token.

Use a short low-power ride for the first physical test. Verify the selected trainer, actual resistance, heart rate, pause and return from another app before relying on unattended transitions. If resistance is unexpected, stop pedalling and end the ride. A disconnection pauses the session. Resume when the trainer has reconnected.

**Ride controls** change intensity by one percent, pause or resume, restart the current interval, extend by a minute, skip or end. A completed or interrupted recording is recovered on the next open. Long recordings are held locally until the app can reach Crank. Reopen the app after finishing in the background so it can upload. Clearing app storage removes pending rides.

## MCP

On this machine the Crank server is registered in the Codex profile. Start a new Codex session to load it. Other clients use Streamable HTTP at `https://crank-training.velora-build.workers.dev/mcp` with an Authorization bearer token from `~/.config/crank/mcp`. Do not put either credential in a prompt or commit it.

Try asking “Make a new sweet spot workout with a ten-minute ramp, three eight-minute blocks at 90% FTP, three minutes recovery between efforts and a five-minute cooldown. Schedule it for Tuesday.”

* `get_training` reads FTP, sessions and completed rides. An activity id returns its lap summaries.
* `find_workouts` searches by name. An id gets all the steps.
* `save_workout` creates a reusable workout or replaces an existing one by id. Include a date to schedule a snapshot. A change to the library doesn't rewrite existing sessions.
* `plan_training` applies a batch of schedule, move, replace and remove operations atomically.

Writes accept `preview: true` and a plan version. Supply the latest version for retry protection. Dates are YYYY-MM-DD. A leaf step has seconds and one of ftp (percent), watts, ramp (two percentages) or free (true). Add cadence as a pair of rpm values and message for a cue. Repeat groups can contain one more level of repeats. The maximum is 500 expanded steps and 12 hours per prescription. Estimated TSS and IF use the planned power profile. Free riding contributes zero to estimates.

## Development

Use Node 24. Each folder has a separate npm lockfile.

* In `server` run `npm ci`, `npm run check` and `npm test`. The FIT runtime installer reduces the Garmin output stream reservation to fit the Worker. Use `node tests/live.mjs` for authenticated live read and preview checks. Deploy with `npm run deploy`.
* The Worker uses D1, R2 and a Queue. Bindings are in `server/wrangler.jsonc`. Initialise the database with `server/schema.sql`. Secrets APP and MCP are separate random credentials. VAULT is a base64 encoded 32-byte AES key used to encrypt the Intervals credential. Keep a private backup of the credential directory including the signing key. Changing VAULT requires reconnecting Intervals.
* In `mobile` run `npm ci --legacy-peer-deps`, `npx tsc --noEmit` and `npm test -- --runInBand`. Android uses JDK 17 and SDK 36. Set ANDROID_HOME, then in android run `./gradlew :app:testDebugUnitTest assembleRelease -PreactNativeArchitectures=arm64-v8a,x86_64`. Signing reads `~/.config/crank/crank.jks` and `~/.config/crank/signing`.
* On macOS, install pods under `mobile/ios`, open Crank.xcworkspace, select a signing team for com.dannybellion.crank and archive for TestFlight. The iPad workflow builds an unsigned simulator target. The iPad player is a resizable app window. The Android overlay is platform-specific. Core Bluetooth events drive background updates on iPad, so real hardware testing is essential.

### Operations

Only the private pairing token grants access to the app API and ride recordings. The separate MCP token can read training data and change the plan. This deployment is for one rider. The APK contains neither token. Intervals exports use an external id and a local sync status. If a network response is lost after the external service accepts a file, check the calendar before manually retrying.

# Crank

Crank is an indoor cycling app with individual rider accounts. The phone controls the trainer and records the workout locally. The Cloudflare Worker stores the workout library, snapshots planned sessions, serves MCP, generates FIT files and forwards completed rides to Intervals.icu.

## First ride on Android

1. Install a build configured for your server. If you're hosting your own instance, follow the [server setup and migration guide](docs/rider-accounts.md).
2. Choose **Get started** for a new account or **Sign in** to return. In a private deployment, ask the server owner for access. On a previously paired phone, install the update in place and choose **Create account** to link the existing profile. **Maybe later** keeps your current access. Resume from **Settings → Account → Link account**.
3. New profiles start with an optional setup for FTP, trainer, heart rate and Intervals.icu. You can leave individual steps for later in Settings. Check your FTP before riding. The starting value is 200 W.
4. Try a practice session by turning on **Simulated ride**. Simulations are labelled in the calendar and never sent to Intervals.icu.
5. For a real ride, wake the KICKR CORE and chest strap, close other apps controlling the trainer, allow nearby devices, then use **Find devices**. Choose each sensor's role. Turn off simulation. Android supports FTMS and a Wahoo Cycling Power control path for the KICKR CORE.
6. Enable **Floating player** and grant display over other apps. You can also use the window icon beside End during a ride. Drag the text area to move it. Some Android screens hide overlays. Return through the Crank notification.
7. In **Calendar**, tap an empty day or the date beside a workout to plan a ride. Hold a planned workout until it lifts. Drag it to the highlighted day and release. Hold near the top or bottom to scroll. Tap the workout to start it or use **Reschedule** or **Remove**. Tap a completed ride for its full summary. Swipe down to see earlier rides and up to see future weeks. Tap **Today** to return. The arrows move by week and the month name opens the date picker. In **Library** browse by the highest target intensity or search by workout name or zone. Recovery and free rides appear under Endurance. Sweet spot appears under Tempo. Tap any workout to start it. Rides are recorded without a network connection.
8. For automatic exports, enter your Intervals.icu API key in **Settings**. Get it from the developer section of your [Intervals.icu settings](https://intervals.icu/settings). Connecting queues any previous real rides. Pull to refresh the status. Failed transfers can be retried from a ride summary. Disconnect clears the stored token.

Use a short low-power ride for the first physical test. Verify the selected trainer, actual resistance, heart rate, pause and return from another app before relying on unattended transitions. If resistance is unexpected, stop pedalling and end the ride. A disconnection pauses the session. Resume when the trainer has reconnected.

**Ride controls** change intensity by one percent, pause or resume, restart the current interval, extend by a minute, skip or end. A completed or interrupted recording is recovered on the next open. Long recordings are held locally until the app can reach Crank. Reopen the app after finishing in the background so it can upload. Clearing app storage removes pending rides.

## MCP

Add your server’s HTTPS URL ending in `/mcp` as a remote connector in Claude or another OAuth-capable MCP client. Check the return address, approve the requested access and sign in with the same account as your phone. In Crank, open **Settings → Connected apps** to revoke a connector. Revoking a connector leaves the phone signed in.

Try asking “Make a new sweet spot workout with a ten-minute ramp, three eight-minute blocks at 90% FTP, three minutes recovery between efforts and a five-minute cooldown. Schedule it for Tuesday.”

* `get_training` reads FTP, sessions and completed rides. An activity id returns its lap summaries.
* `find_workouts` searches by name. An id gets all the steps.
* `save_workout` creates a reusable workout or replaces an existing one by id. Include a date to schedule a snapshot. A change to the library doesn't rewrite existing sessions.
* `plan_training` applies a batch of schedule, move, replace and remove operations atomically.

Writes accept `preview: true` and a plan version. Supply the latest version for retry protection. Dates are YYYY-MM-DD. A leaf step has seconds and one of ftp (percent), watts, ramp (two percentages) or free (true). Add cadence as a pair of rpm values and message for a cue. Repeat groups can contain one more level of repeats. The maximum is 500 expanded steps and 12 hours per prescription. Estimated TSS and IF use the planned power profile. Free riding contributes zero to estimates.

## Development

Use Node 24. Each folder has a separate lockfile. The default configuration uses placeholder hosts. Testing requires no production credentials.

* In `server` run `npm ci`, `npm run check`, `npm test` and `npx wrangler deploy --dry-run`. The FIT runtime installer reduces the Garmin output stream reservation to fit the Worker. The OAuth integration test uses a simulated identity provider and local Cloudflare bindings.
* In `mobile` run `npm ci --legacy-peer-deps`, `npx tsc --noEmit` and `npm test -- --runInBand`. Android uses JDK 17 and SDK 36. Set ANDROID_HOME, then in `android` run `./gradlew :app:testDebugUnitTest :app:assembleDebug`. Start Metro with `npm start` in `mobile`. Release signing reads the private keystore and password from `~/.config/crank/crank.jks` and `~/.config/crank/signing` using alias `crank`.
* For iPad, install pods under `mobile/ios` on macOS, open Crank.xcworkspace and choose a signing team and bundle identifier. The iPad player uses a resizable app window. Verify background Bluetooth on real hardware.

See [contributing](CONTRIBUTING.md) and [security](SECURITY.md). This branch is a private development preview.

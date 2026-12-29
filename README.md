# Crank

**Plan a week of indoor rides, jump on the turbo and see how the session went.**

Crank is a free indoor cycling app I built for my own training. Most evenings I want to pick a workout I’ve done before, put something on to watch and let the trainer handle the resistance. During the ride, the two things I keep looking for are right there in big numbers — my power and the time left in the interval.

<p align="center">
  <img src="docs/screens/ride.png" width="30%" alt="Crank showing 236 watts with 1 minute 38 seconds left in a tempo interval">
  <img src="docs/screens/summary.png" width="30%" alt="Ride summary comparing power, target and heart rate across three efforts">
  <img src="docs/screens/power-curve.png" width="30%" alt="Power curve comparing this ride with the previous 90 days">
</p>

*From left to right — riding an interval, reviewing the session and comparing your best efforts. Android preview with simulated data.*

[Get started](#can-i-ride-it-today) · [First ride](#your-first-ride) · [Create workouts](#describe-a-workout) · [Host your own](docs/rider-accounts.md) · [Development](#development)

## Can I ride it today?

**On iPhone, iPad or Android** you can [try Crank in a browser](https://veloracycling.com/tools/crank) right now. Choose a workout, adjust the intensity and skip ahead. The browser demo uses simulated readings and doesn’t connect to a trainer.

**Android** — [get the standalone preview](https://github.com/dannybellion/crank/releases/tag/v1.12.0-preview.1). Download `Crank-1.12.0-standalone.apk` to your phone and open it to install. No account needed. Later versions appear in the app with an **Update** button. It starts in simulation mode and includes three workouts. Training history stays on this device. Uninstalling or clearing app storage deletes it.

**iPhone and iPad** — the native app is experimental. There’s no public TestFlight link yet. Trainer control and background recording still need testing on Apple hardware. The floating player is Android-only.

**Hosted accounts** — the standalone APK works independently of the server. To use cloud sync or an AI assistant, you need a separate build configured for your own server or an invitation from a host. See the [server and account guide](docs/rider-accounts.md).

## Your first ride

1. **Open Settings.** Check your FTP in Settings. Crank starts at 200 watts and uses this value to calculate your targets.
2. **Try a short session.** Turn on **Simulated ride**, open **Library** and pick an endurance workout. Try pausing, skipping an interval and changing the intensity. End the ride and tap it in **Calendar** to see the results.
3. **Connect your kit.** Wake your trainer, close any other app controlling it and allow Bluetooth access. Tap **Find devices**, select your trainer and add a heart-rate strap if you have one. Turn off **Simulated ride**.
4. **Start easy.** Pick a short, low-power effort. In ERG mode the trainer adjusts resistance to hold the target. Check that the resistance follows the target and that pause works. If the resistance feels wrong, stop pedalling and end the session.

I’ve ridden Crank on a Wahoo KICKR CORE. The Android app supports Bluetooth FTMS and a separate Wahoo control path for the CORE. If you try another trainer, I’d love to hear which model and firmware you used.

## Plan the week

Tap a day in **Calendar** to add a workout. If plans change, hold the workout until it lifts and drag it to another day. Short on time? Search **Library** by name or training zone and ride straight away. You’ll find sweet spot under Tempo and free rides under Endurance.

### Describe a workout

With a hosted account you can ask Claude or another compatible assistant to create and schedule sessions. For example, try this.

> Give me a ten-minute warm-up, then three eight-minute efforts at 90% of FTP with three minutes easy between them. Finish with a five-minute cool-down. Save it as Tuesday Sweet Spot and put it in next Tuesday’s calendar.

Add your host’s connector address (for example, `https://your-server.example/mcp`) to an assistant that supports remote MCP with OAuth. Sign in with the same account you use on your phone. Check the permissions before approving. The connector can read your training history and edit your library and calendar. Remove access at any time in **Settings → Connected apps**.

## While you ride

- Use **+** and **−** to adjust intensity in one per cent steps. You can also restart an interval, extend it by a minute or skip ahead.
- On Android, stop pedalling for three seconds and the ride pauses. Start again and it carries on.
- Swipe the chart to switch between the whole session and the five minutes around you.
- On Android, tap the window icon beside **End** and allow Crank to display over other apps. Drag the floating player to move it. Tap it to return to your ride, where you can pause.
- Crank records locally if you lose internet access. Reopen the app after a background ride to finish syncing. Clearing app storage removes recordings waiting to upload.

## After the ride

Open a completed ride in **Calendar**. Tap the chart for individual readings or swipe to compare your best sustained power with the previous 90 days. Pull up the card at the bottom for all the numbers. If you wore a heart-rate strap, tap **Efficiency** to compare it with earlier rides. It’s normalised power divided by heart rate (Efficiency Factor), adjusted so that riding harder doesn’t raise it: NP ÷ (heart rate − 60) × 0.57. The result matches ordinary Efficiency Factor at 140 bpm. **Aerobic decoupling** is how much power per heartbeat you lost between the first and second half.

If your server has [Wahoo set up](docs/rider-accounts.md), you can bring in rides from a Wahoo bike computer. Tap **Connect** next to **Wahoo** in **Settings**. If Crank recorded the same ride, it keeps its own copy.

**History** shows how you’re progressing. The top chart has your fitness (a 42-day average of training load) with your efficiency on the same chart. Efficiency only counts steady rides of 20 minutes or more, above 55% of FTP, with normalised power within 15% of average. **Effective power** is what each ride says you’d hold at a set heart rate: zone 2 at 135 bpm, threshold at 160 and VO2 at 170. Only the time spent at each counts, not the whole ride. Zone 2 is 20 minutes or more in one go at 55–75% of FTP, leaving out the first 5 minutes. Efforts of 5 minutes or more at 90–105% of FTP count as threshold. Harder ones of 2½ minutes or more count as VO2. The first 2 minutes of each effort are left out while your heart rate catches up, and a standard critical power curve allows for its length. Below is your power curve against the period before. Green is stronger and red is weaker. Tap or drag across any chart to see the ride behind it. Tap again to clear it. It uses rides recorded in Crank or brought in from Wahoo, with fitness starting from 15.

## Development

Use Node 24. The app and server have separate lockfiles. You can run the tests without a production account.

### Server

```sh
cd server
npm ci
npm run check
npm test
npx wrangler deploy --dry-run
```

For a live installation, follow the [Cloudflare and OpenID Connect setup](docs/rider-accounts.md). The guide covers rider invitations, app configuration and migration from the original single-rider version.

### Mobile app

From the repository root, run

```sh
cd mobile
npm ci --legacy-peer-deps
npx tsc --noEmit
npm test -- --runInBand
```

For a local build, configure `mobile/deployment.local.ts` using the [setup guide](docs/rider-accounts.md). Start Metro with `npm start` in the mobile directory.

**Android** requires JDK 17 and Android SDK 36. Set `ANDROID_HOME`. In a second terminal, run `npm run android` from `mobile` with your device or emulator connected. For native tests and a debug APK, run `./gradlew :app:testDebugUnitTest :app:assembleDebug` from `mobile/android`. Use your own private signing credentials for release builds. Add `-Pstandalone` to Gradle commands for the local-only Android app, which uses a separate package ID and starts without sign-in.

**iOS** requires macOS, Xcode and CocoaPods. The default iOS build opens directly in standalone mode. Leave out `deployment.local.ts` to test without an account, or set a real server origin there for hosted sign-in. Run `pod install` in `mobile/ios`, then open `Crank.xcworkspace`. Select the Crank scheme, choose your signing team and a unique bundle identifier for your device, then run the app. Start with a simulated session. A simulator build alone cannot verify Bluetooth control.

<details>
<summary>MCP tools for developers</summary>

* `get_training` reads FTP, sessions and completed rides. An activity id returns its lap summaries.
* `find_workouts` searches by name. An id gets all the steps.
* `save_workout` creates a reusable workout or replaces an existing one by id. Include a date to schedule a snapshot. A change to the library doesn't rewrite existing sessions.
* `plan_training` applies a batch of schedule, move, replace and remove operations atomically.

Writes accept `preview: true` and a plan version. Supply the latest version for retry protection. Dates are YYYY-MM-DD. A leaf step has seconds and one of ftp (percent), watts, ramp (two percentages) or free (true). Add cadence as a pair of rpm values and message for a cue. Repeat groups can contain one more level of repeats. The maximum is 500 expanded steps and 12 hours per prescription. Estimated TSS and IF use the planned power profile. Free riding contributes zero to estimates.

</details>

## Help improve Crank

[Report a problem](https://github.com/dannybellion/crank/issues) with your phone model, OS version, trainer and what happened. Please leave out personal ride data, account details and keys. See [Contributing](CONTRIBUTING.md) for testing tips and [Security](SECURITY.md) for private reports.

## Licence

Crank’s own code is available under the [MIT licence](LICENSE). Keep the copyright and licence notice with copies and substantial portions of the code.

Third-party components retain their own terms. See the font licences for [Barlow Condensed](mobile/art/barlow-condensed-OFL.txt) and [Manrope](mobile/art/manrope-OFL.txt). The server installs Garmin’s FIT SDK separately through npm. Review its [licence](https://www.npmjs.com/package/@garmin/fitsdk?activeTab=code) in `server/node_modules/@garmin/fitsdk/LICENSE.txt` before use or distribution. The installer changes the SDK’s buffer size locally. This repository does not include the SDK source.

The Android wrapper scripts carry the [React Native MIT notice](docs/licenses/React-Native.txt). The Gradle wrapper JAR and Android Open Source Project text field drawable are covered by [Apache 2.0](docs/licenses/Apache-2.0.txt).

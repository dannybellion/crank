# Crank prints

The three posters are generated offline. Each uses seeded paths for the ridgelines, trees and ink texture, so the images are repeatable. The PNGs are bundled with the app. To reprint them, make @resvg/resvg-js 2.6.2 and pngjs 7.0.0 available to Node and run `node art/print.cjs` from mobile.

Edition.tsx picks a print using the highest prescribed percentage of FTP. The silhouettes help distinguish workouts before a ride. The small graph on each print is drawn from the actual steps. The live player always uses the same blue for targets and yellow-green for recorded power.

Barlow Condensed and Manrope are bundled under the SIL Open Font License. The two license files are in this folder. Both platforms use the TTF files in the Android assets directory.

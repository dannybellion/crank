// Package unmodified Android launcher PNGs. Wrangler imports .bin as ArrayBuffer.
import { readFileSync, writeFileSync } from "node:fs";
const images = ["mdpi", "xhdpi", "xxxhdpi"].map((density) =>
  readFileSync(
    new URL(
      "../../mobile/android/app/src/main/res/mipmap-" +
        density +
        "/ic_launcher.png",
      import.meta.url
    )
  )
);
const header = Buffer.alloc(6 + 16 * images.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(images.length, 4);
let offset = header.length;
images.forEach((png, i) => {
  const entry = 6 + 16 * i;
  header.writeUInt8(png.readUInt32BE(16), entry);
  header.writeUInt8(png.readUInt32BE(20), entry + 1);
  header.writeUInt16LE(1, entry + 4);
  header.writeUInt16LE(24, entry + 6);
  header.writeUInt32LE(png.length, entry + 8);
  header.writeUInt32LE(offset, entry + 12);
  offset += png.length;
});
writeFileSync(
  new URL("favicon.ico.bin", import.meta.url),
  Buffer.concat([header, ...images])
);
writeFileSync(new URL("favicon.png.bin", import.meta.url), images.at(-1));

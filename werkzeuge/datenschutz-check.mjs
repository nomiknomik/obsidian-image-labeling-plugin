// Privacy check: prevents real (patient) images from reaching the public repo.
// Runs in CI and via "npm run datenschutz". Rules:
//  1. Image files only in tests/fixtures/ (synthetic, <= 20 kB), docs/screenshots/
//     (PNG only, captures with synthetic test images) and docs/logo.png.
//  2. No JPEGs with camera make/model or GPS in the EXIF.
//  3. No HEIC/DICOM/RAW formats.
import { execSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";

const BILD = /\.(jpe?g|png|heic|heif|tiff?|bmp|webp|gif|dcm|dng|cr2|nef|arw)$/i;
const dateien = execSync("git ls-files --cached --others --exclude-standard", { encoding: "utf8" }).split("\n").filter(Boolean);
const fehler = [];

// Looks for tags in the TIFF/EXIF block: 0x010F (Make), 0x0110 (Model), 0x8825 (GPS).
function exifVerdaechtig(buf) {
  const i = buf.indexOf(Buffer.from("Exif\0\0"));
  if (i < 0) return [];
  const t = i + 6, le = buf.toString("latin1", t, t + 2) === "II";
  const u16 = o => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
  const u32 = o => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
  const gefunden = [];
  try {
    const ifd = t + u32(t + 4), n = u16(ifd);
    for (let k = 0; k < n; k++) {
      const tag = u16(ifd + 2 + k * 12);
      if (tag === 0x010f) gefunden.push("camera make");
      if (tag === 0x0110) gefunden.push("camera model");
      if (tag === 0x8825) gefunden.push("GPS");
    }
  } catch { gefunden.push("EXIF unreadable"); }
  return gefunden;
}

for (const d of dateien.filter(f => BILD.test(f))) {
  const fixture = d.startsWith("tests/fixtures/");
  const screenshot = d.startsWith("docs/screenshots/") || d === "docs/logo.png";
  if (!fixture && !screenshot) { fehler.push(`${d}: images are only allowed in tests/fixtures/ or docs/screenshots/`); continue; }
  if (/\.(heic|heif|dcm|dng|cr2|nef|arw|tiff?)$/i.test(d)) { fehler.push(`${d}: format not allowed`); continue; }
  if (screenshot && !/\.png$/i.test(d)) { fehler.push(`${d}: screenshots must be PNG`); continue; }
  if (fixture && statSync(d).size > 20 * 1024) fehler.push(`${d}: fixture > 20 kB - test fixtures must be small synthetic images`);
  const exif = exifVerdaechtig(readFileSync(d));
  if (exif.length) fehler.push(`${d}: EXIF contains ${exif.join(", ")} - looks like a real camera photo`);
}

if (fehler.length) {
  console.error("Privacy check FAILED:\n  " + fehler.join("\n  "));
  process.exit(1);
}
console.log(`Privacy check ok (${dateien.length} files checked).`);

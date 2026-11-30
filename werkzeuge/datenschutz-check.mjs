// Datenschutz-Pruefung: verhindert, dass echte (Patienten-)Bilder ins
// oeffentliche Repo gelangen. Laeuft in CI und per "npm run datenschutz".
// Regeln:
//  1. Bilddateien nur in tests/fixtures/ (synthetisch, <= 20 kB) und
//     docs/screenshots/ (nur PNG, Aufnahmen mit synthetischen Testbildern) und docs/logo.png.
//  2. Keine JPEGs mit Kamera-Hersteller/-Modell oder GPS im EXIF.
//  3. Keine HEIC/DICOM/RAW-Formate.
import { execSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";

const BILD = /\.(jpe?g|png|heic|heif|tiff?|bmp|webp|gif|dcm|dng|cr2|nef|arw)$/i;
const dateien = execSync("git ls-files --cached --others --exclude-standard", { encoding: "utf8" }).split("\n").filter(Boolean);
const fehler = [];

// Sucht im TIFF/EXIF-Block nach Tags 0x010F (Make), 0x0110 (Model), 0x8825 (GPS).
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
      if (tag === 0x010f) gefunden.push("Kamerahersteller");
      if (tag === 0x0110) gefunden.push("Kameramodell");
      if (tag === 0x8825) gefunden.push("GPS");
    }
  } catch { gefunden.push("EXIF unlesbar"); }
  return gefunden;
}

for (const d of dateien.filter(f => BILD.test(f))) {
  const fixture = d.startsWith("tests/fixtures/");
  const screenshot = d.startsWith("docs/screenshots/") || d === "docs/logo.png";
  if (!fixture && !screenshot) { fehler.push(`${d}: Bilder nur in tests/fixtures/ oder docs/screenshots/ erlaubt`); continue; }
  if (/\.(heic|heif|dcm|dng|cr2|nef|arw|tiff?)$/i.test(d)) { fehler.push(`${d}: Format nicht erlaubt`); continue; }
  if (screenshot && !/\.png$/i.test(d)) { fehler.push(`${d}: Screenshots nur als PNG`); continue; }
  if (fixture && statSync(d).size > 20 * 1024) fehler.push(`${d}: Fixture > 20 kB - Test-Fixtures muessen kleine synthetische Bilder sein`);
  const exif = exifVerdaechtig(readFileSync(d));
  if (exif.length) fehler.push(`${d}: EXIF enthaelt ${exif.join(", ")} - sieht nach echtem Kamerafoto aus`);
}

if (fehler.length) {
  console.error("Datenschutz-Pruefung FEHLGESCHLAGEN:\n  " + fehler.join("\n  "));
  process.exit(1);
}
console.log(`Datenschutz-Pruefung ok (${dateien.length} Dateien geprueft).`);

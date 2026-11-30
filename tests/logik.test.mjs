// Unit-Tests der portierten Fachlogik (ohne Obsidian). Aufruf: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";
import { fileURLToPath } from "node:url";
import path from "node:path";

const hier = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.join(hier, "fixtures");

// TS-Module fuer Node buendeln (kein Obsidian-Import in diesen Modulen).
const code = buildSync({
  stdin: {
    contents: `export * from "./src/exif"; export * from "./src/state"; export * from "./src/markdown"; export * from "./src/projektdaten";`,
    resolveDir: path.join(hier, ".."), loader: "ts",
  },
  bundle: true, format: "esm", platform: "neutral", write: false,
}).outputFiles[0].text;
const m = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));

const leer = () => ({ farbe: "#5A5A5A", werkzeug: "auswahl", neueGroesse: 1, editorBreite: 700, sortierModus: "exif" });
const bild = (id, dateiname, extra = {}) => ({
  id, dateiname, originalPfad: null, exportBasisname: dateiname.replace(/\.[^.]+$/, ""), exportname: "",
  format: /png$/i.test(dateiname) ? "png" : "jpeg", aufnahmezeit: null, hatExif: false, aktiv: true,
  titel: "", notiz: "", annotationen: [], img: null, breite: 100, hoehe: 100, lastModifiedMs: 0,
  importReihenfolge: 0, vaultPfad: null, originalFehlt: false, ...extra,
});

test("EXIF: DateTimeOriginal aus Fixtures, PNG/ohne EXIF -> null", () => {
  const buf = f => { const b = readFileSync(path.join(fixtures, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
  assert.match(m.liesAufnahmezeitAusPuffer(buf("probe-2.jpg")) ?? "", /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
  assert.equal(m.liesAufnahmezeitAusPuffer(buf("probe-ohne-exif.jpg")), null);
  assert.equal(m.liesAufnahmezeitAusPuffer(buf("probe-screenshot.png")), null);
});

test("Natuerliche Sortierung: IMG_2 vor IMG_10", () => {
  const namen = ["IMG_10.jpg", "IMG_2.jpg", "IMG_1.jpg"].sort(m.vergleichDateinameNatuerlich);
  assert.deepEqual(namen, ["IMG_1.jpg", "IMG_2.jpg", "IMG_10.jpg"]);
});

test("Unsortiert: neue Bilder werden angehaengt, Handreihenfolge bleibt", () => {
  const s = new m.ProjektState({ ...leer(), sortierModus: "unsortiert" });
  s.bilderHinzufuegen([bild("a", "IMG_2.jpg"), bild("b", "IMG_1.jpg")]);
  s.bildVerschieben(1, 0);
  s.bilderHinzufuegen([bild("c", "IMG_0.jpg")]);
  assert.deepEqual(s.bilder.map(b => b.id), ["b", "a", "c"]);
  s.sortierModusSetzen("dateiname");
  assert.deepEqual(s.bilder.map(b => b.id), ["c", "b", "a"]);
});

test("Dateinamen: immer Datum + optionaler Praefix; Kollision _2", () => {
  const s = new m.ProjektState(leer());
  s.datum = "2026-11-30";
  s.bilderHinzufuegen([bild("a", "IMG_1.JPG"), bild("b", "IMG_1.jpg"), bild("c", "scr.png")]);
  assert.deepEqual(s.bilder.map(b => b.exportname).sort(),
    ["2026-11-30_IMG_1.jpg", "2026-11-30_IMG_1_2.jpg", "2026-11-30_scr.png"]);
  s.praefixSetzen("OP1");
  assert.ok(s.bilder.every(b => b.exportname.startsWith("2026-11-30_OP1_")));
});

test("Eigener Name: laufende Nummer nur fuer aktive Bilder, ohne Luecke", () => {
  const s = new m.ProjektState({ ...leer(), sortierModus: "unsortiert" });
  s.bilderHinzufuegen([bild("a", "1.jpg"), bild("b", "2.jpg"), bild("c", "3.jpg")]);
  s.eigenerNameSetzen("Appendektomie");
  s.bildAktivToggeln("b");
  assert.deepEqual(s.bilder.filter(b => b.aktiv).map(b => b.exportname), ["Appendektomie_01.jpg", "Appendektomie_02.jpg"]);
});

test("Markdown: Titel ueber Bild, Fussnoten pro Bild ab 1, Notiz als Absatz, Leeres weglassen", () => {
  const md = m.erzeugeMarkdown([
    { aktiv: true, titel: "Situs", notiz: "Bemerkung", exportname: "x.jpg", annotationen: [{ typ: "pfeil" }, { typ: "nummer", text: "A. mesenterica inferior" }, { typ: "nummer", text: "Ureter links" }] },
    { aktiv: false, titel: "weg", notiz: "", exportname: "y.jpg", annotationen: [] },
    { aktiv: true, titel: "", notiz: "", exportname: "z.jpg", annotationen: [] },
  ]);
  assert.equal(md, "##### Situs\n![[x.jpg]]\n1. A. mesenterica inferior\n2. Ureter links\n\nBemerkung\n\n![[z.jpg]]");
});

test("Nummern werden nach Loeschen fortlaufend neu vergeben", () => {
  const s = new m.ProjektState(leer());
  s.bilderHinzufuegen([bild("a", "1.jpg")]);
  for (const t of ["eins", "zwei", "drei"]) s.annotationHinzufuegen("a", { typ: "nummer", id: s.neueAnnotationId(), pos: [0.1, 0.1], nummer: 0, text: t, farbe: "#fff", groesse: 1 });
  s.annotationLoeschen("a", s.bilder[0].annotationen[0].id);
  assert.deepEqual(s.bilder[0].annotationen.map(a => a.nummer), [1, 2]);
  s.undo();
  assert.deepEqual(s.bilder[0].annotationen.map(a => a.nummer), [1, 2, 3]);
});

test("Projektdaten: Kompression, Block finden und ersetzen", async () => {
  const daten = { v: 1, projektId: "abc12345", datum: "2026-11-30", sortierModus: "exif",
    export: { maxKante: 0, qualitaet: 0.92, praefix: "", eigenerName: "" },
    bilder: Array.from({ length: 20 }, (_, i) => ({ id: "img_" + i, dateiname: `IMG_${4800 + i}.JPG`, originalPfad: `C:\\Kamera\\DCIM\\IMG_${4800 + i}.JPG`,
      exportBasisname: `IMG_${4800 + i}`, format: "jpeg", aufnahmezeit: "2026-11-30T10:00:00", hatExif: true, lastModifiedMs: 1, importReihenfolge: i,
      aktiv: true, titel: "Situs nach Mobilisation", notiz: "", annotationen: [{ typ: "pfeil", id: "a_1", von: [0.1, 0.2], nach: [0.3, 0.4], farbe: "#FFFFFF", staerke: 1 }],
      vaultPfad: `Anhänge/2026-11-30_IMG_${4800 + i}.jpg` })) };
  const block = await m.blockErzeugen(daten, "![[a.jpg]]");
  const json = JSON.stringify(daten).length;
  const erste = block.split("\n")[0].length;
  assert.ok(erste < json / 3, `komprimiert ${erste} vs. JSON ${json}`);
  const notiz = `# OP\n\nText davor\n\n${block}\n\nText danach\n`;
  const gef = await m.bloeckeFinden(notiz);
  assert.equal(gef.length, 1);
  assert.deepEqual(gef[0].daten, daten);
  const neu = m.blockErsetzen(notiz, "abc12345", "NEU");
  assert.equal(neu, "# OP\n\nText davor\n\nNEU\n\nText danach\n");
  assert.equal(m.blockErsetzen(notiz, "anderes1", "X"), null);
});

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
    contents: `export * from "./src/exif"; export * from "./src/state"; export * from "./src/markdown"; export * from "./src/projektdaten"; export * from "./src/nativ"; export * from "./src/zuschnitt"; export { textPositionAmPfeil } from "./src/renderer";`,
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
  importReihenfolge: 0, vaultPfad: null, fussnoten: [], ...extra,
});

test("EXIF: DateTimeOriginal from fixtures, PNG/without EXIF -> null", () => {
  const buf = f => { const b = readFileSync(path.join(fixtures, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
  assert.match(m.liesAufnahmezeitAusPuffer(buf("probe-2.jpg")) ?? "", /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
  assert.equal(m.liesAufnahmezeitAusPuffer(buf("probe-ohne-exif.jpg")), null);
  assert.equal(m.liesAufnahmezeitAusPuffer(buf("probe-screenshot.png")), null);
});

test("Natural sort: IMG_2 before IMG_10", () => {
  const namen = ["IMG_10.jpg", "IMG_2.jpg", "IMG_1.jpg"].sort(m.vergleichDateinameNatuerlich);
  assert.deepEqual(namen, ["IMG_1.jpg", "IMG_2.jpg", "IMG_10.jpg"]);
});

test("Unsorted: new images are appended, manual order stays", () => {
  const s = new m.ProjektState({ ...leer(), sortierModus: "unsortiert" });
  s.bilderHinzufuegen([bild("a", "IMG_2.jpg"), bild("b", "IMG_1.jpg")]);
  s.bildVerschieben(1, 0);
  s.bilderHinzufuegen([bild("c", "IMG_0.jpg")]);
  assert.deepEqual(s.bilder.map(b => b.id), ["b", "a", "c"]);
  s.sortierModusSetzen("dateiname");
  assert.deepEqual(s.bilder.map(b => b.id), ["c", "b", "a"]);
});

test("File names: always date + optional prefix + running number; originals are replaced", () => {
  const s = new m.ProjektState(leer());
  s.datum = "2026-11-30";
  s.bilderHinzufuegen([bild("a", "IMG_1.JPG"), bild("b", "IMG_1.jpg"), bild("c", "scr.png")]);
  assert.deepEqual(s.bilder.map(b => b.exportname).sort(),
    ["2026-11-30_01.jpg", "2026-11-30_02.jpg", "2026-11-30_03.png"]);
  s.praefixSetzen("OP1");
  assert.ok(s.bilder.every(b => b.exportname.startsWith("2026-11-30_OP1_")));
  s.bildAktivToggeln("b");
  assert.deepEqual(s.bilder.filter(b => b.aktiv).map(b => b.exportname).sort(), ["2026-11-30_OP1_01.jpg", "2026-11-30_OP1_02.png"]);
});

test("Custom name: running number only for active images, no gap", () => {
  const s = new m.ProjektState({ ...leer(), sortierModus: "unsortiert" });
  s.bilderHinzufuegen([bild("a", "1.jpg"), bild("b", "2.jpg"), bild("c", "3.jpg")]);
  s.eigenerNameSetzen("Appendectomy");
  s.bildAktivToggeln("b");
  assert.deepEqual(s.bilder.filter(b => b.aktiv).map(b => b.exportname), ["Appendectomy_01.jpg", "Appendectomy_02.jpg"]);
});

test("Markdown: title above image, footnotes per image from 1, note as paragraph, omit empty", () => {
  const md = m.erzeugeMarkdown([
    { aktiv: true, titel: "Situs", notiz: "Remark", exportname: "x.jpg", annotationen: [{ typ: "pfeil" }, { typ: "nummer", text: "Inferior mesenteric artery" }, { typ: "nummer", text: "Left ureter" }] },
    { aktiv: false, titel: "weg", notiz: "", exportname: "y.jpg", annotationen: [] },
    { aktiv: true, titel: "", notiz: "", exportname: "z.jpg", annotationen: [] },
  ]);
  assert.equal(md, "##### Situs\n![[x.jpg]]\n1. Inferior mesenteric artery\n2. Left ureter\n\nRemark\n\n![[z.jpg]]");
});

test("Markdown template: custom layout, empty placeholder lines are dropped", () => {
  const b = { aktiv: true, titel: "", notiz: "", exportname: "x.jpg", annotationen: [{ typ: "nummer", text: "A" }] };
  assert.equal(m.erzeugeMarkdown([b], "**{{title}}**\n![[{{file}}]]\n{{footnotes}}\n{{note}}"), "![[x.jpg]]\n1. A");
  assert.equal(m.erzeugeMarkdown([{ ...b, titel: "T", notiz: "N" }], "> {{title}}\n![[{{file}}]]\n{{note}}"), "> T\n![[x.jpg]]\nN");
});

test("Deselected images never share a name with an active image", () => {
  const s = new m.ProjektState({ ...leer(), sortierModus: "unsortiert" });
  s.datum = "2026-11-30";
  s.bilderHinzufuegen([bild("a", "1.jpg"), bild("b", "2.jpg"), bild("c", "3.jpg")]);
  s.bildAktivToggeln("a");
  const namen = s.bilder.map(b => b.exportname);
  assert.equal(new Set(namen).size, 3);
  assert.deepEqual(s.bilder.filter(b => b.aktiv).map(b => b.exportname), ["2026-11-30_01.jpg", "2026-11-30_02.jpg"]);
});

test("Block replace: blank line after the callout, two blocks, deleted callout", async () => {
  const daten = id => ({ v: 2, projektId: id, datum: null, sortierModus: "exif", export: {}, bilder: [] });
  const b1 = await m.blockErzeugen(daten("aaaaaaaa"), "one");
  const b2 = await m.blockErzeugen(daten("bbbbbbbb"), "two");
  const text = `${b1}\n\n${b2}\nAFTER`;
  const neu = m.blockErsetzen(text, "bbbbbbbb", "NEW");
  assert.equal(neu, `${b1}\n\nNEW\n\nAFTER`);
  assert.equal((await m.bloeckeFinden(text)).length, 2);
  const ohneCallout = "%%op-bild-labeling v3 cccccccc%%\nx\n%%/op-bild-labeling cccccccc%%\nrest";
  const g = await m.bloeckeFinden(ohneCallout);
  assert.equal(g[0].daten, null);
  assert.equal(m.blockErsetzen(ohneCallout, "cccccccc", "N"), "N\n\nrest");
});

test("Fixed (vault) names are never handed out again to new images", () => {
  const s = new m.ProjektState({ ...leer(), sortierModus: "unsortiert" });
  s.datum = "2026-11-30";
  s.bilderHinzufuegen([bild("a", "1.jpg", { festerName: "2026-11-30_01.jpg" }), bild("b", "2.jpg", { festerName: "my-name.jpg" })]);
  s.bilderHinzufuegen([bild("c", "3.jpg")]);
  const namen = s.bilder.map(b => b.exportname);
  assert.deepEqual(namen, ["2026-11-30_01.jpg", "my-name.jpg", "2026-11-30_02.jpg"]);
  s.praefixSetzen("X"); // explicit rename request releases the fixed names
  assert.ok(s.bilder.every(b => b.exportname.startsWith("2026-11-30_X_")));
});

test("Project data: 0.2.0 callout, multi-line details and CRLF are still read", async () => {
  const daten = { v: 2, projektId: "abc12345", datum: null, sortierModus: "exif", export: {}, bilder: [] };
  const b64 = (await m.blockErzeugen(daten, "x")).match(/op-bild-labeling-daten abc12345 ([A-Za-z0-9+/=]+)</)[1];
  const callout = `%%op-bild-labeling v3 abc12345%%\nx\n%%/op-bild-labeling abc12345%%\n\n> [!info]- Project data\n> op-bild-labeling-daten abc12345 ${b64}\n`;
  const mehrzeilig = `%%op-bild-labeling v3 abc12345%%\r\nx\r\n%%/op-bild-labeling abc12345%%\r\n\r\n<details>\r\n<summary>Project data</summary>\r\nop-bild-labeling-daten abc12345 ${b64}\r\n</details>\r\n`;
  for (const t of [callout, mehrzeilig]) {
    const g = await m.bloeckeFinden(t);
    assert.deepEqual(g[0].daten, daten);
    assert.equal(m.blockErsetzen(t, "abc12345", "NEU").startsWith("NEU"), true);
  }
});

test("Project data: old formats are normalised (deselected dropped), new format passes through", () => {
  const alt = { v: 2, projektId: "x", datum: null, sortierModus: "exif", export: {}, bilder: [
    { dateiname: "IMG_1.JPG", aktiv: true, titel: "T1", notiz: "N1", vaultPfad: "Attachments/2026-11-30_IMG_1.jpg",
      annotationen: [{ typ: "pfeil" }, { typ: "nummer", text: "A" }, { typ: "nummer", text: "B" }] },
    { dateiname: "IMG_2.JPG", aktiv: false, titel: "weg", notiz: "", vaultPfad: null, annotationen: [] },
  ] };
  assert.deepEqual(m.eintraegeNormalisieren(alt), [{ name: "2026-11-30_IMG_1.jpg", pfad: "Attachments/2026-11-30_IMG_1.jpg", titel: "T1", notiz: "N1", fussnoten: ["A", "B"] }]);
  const neu = { v: 3, projektId: "x", datum: null, sortierModus: "exif", export: {}, bilder: [{ name: "a.jpg", titel: "t", notiz: "", fussnoten: ["F"] }] };
  assert.deepEqual(m.eintraegeNormalisieren(neu), [{ name: "a.jpg", pfad: null, titel: "t", notiz: "", fussnoten: ["F"] }]);
});

test("Footnotes burned into a saved image come first, new markers continue the numbering", () => {
  const b = { aktiv: true, titel: "", notiz: "", exportname: "x.jpg", fussnoten: ["old A", "old B"], annotationen: [{ typ: "nummer", text: "new" }] };
  assert.equal(m.erzeugeMarkdown([b]), "![[x.jpg]]\n1. old A\n2. old B\n3. new");
  const s = new m.ProjektState(leer());
  s.bilderHinzufuegen([bild("a", "1.jpg", { fussnoten: ["old A", "old B"] })]);
  s.annotationHinzufuegen("a", { typ: "nummer", id: s.neueAnnotationId(), pos: [0.1, 0.1], nummer: 0, text: "new", farbe: "#fff", groesse: 1 });
  assert.equal(s.bilder[0].annotationen[0].nummer, 3);
});

test("Numbers are renumbered consecutively after deleting", () => {
  const s = new m.ProjektState(leer());
  s.bilderHinzufuegen([bild("a", "1.jpg")]);
  for (const t of ["eins", "zwei", "drei"]) s.annotationHinzufuegen("a", { typ: "nummer", id: s.neueAnnotationId(), pos: [0.1, 0.1], nummer: 0, text: t, farbe: "#fff", groesse: 1 });
  s.annotationLoeschen("a", s.bilder[0].annotationen[0].id);
  assert.deepEqual(s.bilder[0].annotationen.map(a => a.nummer), [1, 2]);
  s.undo();
  assert.deepEqual(s.bilder[0].annotationen.map(a => a.nummer), [1, 2, 3]);
});

test("Project data: compression, find and replace block", async () => {
  const daten = { v: 2, projektId: "abc12345", datum: "2026-11-30", sortierModus: "exif",
    export: { maxKante: 0, qualitaet: 0.92, praefix: "", eigenerName: "" },
    bilder: Array.from({ length: 20 }, (_, i) => ({ id: "img_" + i, dateiname: `IMG_${4800 + i}.JPG`, originalPfad: `C:\\Kamera\\DCIM\\IMG_${4800 + i}.JPG`,
      exportBasisname: `IMG_${4800 + i}`, format: "jpeg", aufnahmezeit: "2026-11-30T10:00:00", hatExif: true, lastModifiedMs: 1, importReihenfolge: i,
      aktiv: true, titel: "Situs after mobilization", notiz: "", annotationen: [{ typ: "pfeil", id: "a_1", von: [0.1, 0.2], nach: [0.3, 0.4], farbe: "#FFFFFF", staerke: 1 }],
      vaultPfad: `Anhänge/2026-11-30_IMG_${4800 + i}.jpg` })) };
  const block = await m.blockErzeugen(daten, "![[a.jpg]]");
  const json = JSON.stringify(daten).length;
  const datenZeile = block.split("\n").pop().length;
  assert.ok(datenZeile < json / 3, `compressed ${datenZeile} vs. JSON ${json}`);
  assert.ok(block.startsWith("%%op-bild-labeling v3 abc12345%%\n![[a.jpg]]\n%%/op-bild-labeling abc12345%%\n\n<details><summary>"), "block layout");
  const notiz = `# OP\n\nText davor\n\n${block}\n\nText danach\n`;
  const gef = await m.bloeckeFinden(notiz);
  assert.equal(gef.length, 1);
  assert.deepEqual(gef[0].daten, daten);
  const neu = m.blockErsetzen(notiz, "abc12345", "NEU");
  assert.equal(neu, "# OP\n\nText davor\n\nNEU\n\nText danach\n");
  assert.equal(m.blockErsetzen(notiz, "anderes1", "X"), null);
  // Format v1 (data in the start comment) is still read and replaced.
  const v1 = "%%op-bild-labeling v1 abc12345 " + block.match(/op-bild-labeling-daten abc12345 ([A-Za-z0-9+/=]+)</)[1] + "%%\nalt\n%%/op-bild-labeling abc12345%%";
  const g1 = await m.bloeckeFinden("A\n" + v1 + "\nB");
  assert.deepEqual(g1[0].daten, daten);
  assert.equal(m.blockErsetzen("A\n" + v1 + "\nB", "abc12345", "NEU"), "A\nNEU\n\nB");
});

test("native mode: finds embeds in order, unique, png/jpg only, no URLs", () => {
  const t = "a ![[x.jpg|400]] b ![](<my pic.png>) c ![[x.jpg]] ![[doc.pdf]] ![](https://e.com/a.png) ![](p%20q.jpeg)";
  assert.deepEqual(m.bildLinksFinden(t), ["x.jpg", "my pic.png", "p q.jpeg"]);
});

test("native mode: text region is written below the embed, idempotent, readable", () => {
  const t0 = "intro\n![[ordner/x.jpg]]\nrest";
  const a = m.textBereichSchreiben(t0, "x.jpg", { titel: "Situs", fussnoten: ["Artery", "Ureter"], notiz: "free" });
  assert.equal(a, "intro\n![[ordner/x.jpg]]\n%%opbl-text x.jpg%%\n##### Situs\n\n1. Artery\n2. Ureter\n\nfree\n%%/opbl-text%%\nrest");
  const b = m.textBereichSchreiben(a, "x.jpg", { titel: "Situs", fussnoten: ["Artery", "Ureter", "Vein"], notiz: "free" });
  assert.equal(b.split("%%opbl-text").length, 2); // still one region
  assert.deepEqual(m.textBereichLesen(b, "x.jpg"), { titel: "Situs", fussnoten: ["Artery", "Ureter", "Vein"], notiz: "free" });
  // emptied text removes the region and restores the original note
  assert.equal(m.textBereichSchreiben(b, "x.jpg", { titel: "", fussnoten: [], notiz: "" }), t0);
  assert.equal(m.textBereichSchreiben(t0, "missing.jpg", { titel: "t", fussnoten: [], notiz: "" }), null);
});

test("Crop: rectangle from drag points, too small = null, nested crops combine", () => {
  assert.deepEqual(m.rechteckAusPunkten([0.8, 0.6], [0.2, -0.5]), { x: 0.2, y: 0, b: 0.6000000000000001, h: 0.6 });
  assert.equal(m.rechteckAusPunkten([0.5, 0.5], [0.51, 0.9]), null);
  const z = m.zuschnittKombinieren({ x: 0.2, y: 0.2, b: 0.5, h: 0.5 }, { x: 0.5, y: 0, b: 0.5, h: 1 });
  assert.deepEqual(z, { x: 0.45, y: 0.2, b: 0.25, h: 0.5 });
  assert.deepEqual(m.sichtbareGroesse({ breite: 400, hoehe: 200, zuschnitt: z }), { breite: 100, hoehe: 100 });
  assert.deepEqual(m.quellRechteck({ breite: 400, hoehe: 200 }), { sx: 0, sy: 0, sb: 400, sh: 200 });
});

test("Crop handles: hit test (corners > edges > inside), dragging, moving, clamping", () => {
  const r = { x: 0.2, y: 0.2, b: 0.6, h: 0.6 };
  const t = 0.02;
  assert.equal(m.griffTreffer(r, [0.21, 0.19], t, t), "nw");
  assert.equal(m.griffTreffer(r, [0.8, 0.8], t, t), "se");
  assert.equal(m.griffTreffer(r, [0.5, 0.2], t, t), "n");
  assert.equal(m.griffTreffer(r, [0.3, 0.81], t, t), "s"); // whole edge grabbable
  assert.equal(m.griffTreffer(r, [0.19, 0.5], t, t), "w");
  assert.equal(m.griffTreffer(r, [0.5, 0.5], t, t), "innen");
  assert.equal(m.griffTreffer(r, [0.05, 0.5], t, t), null);
  // whole image: handles sit on the frame border
  assert.equal(m.griffTreffer(m.ZUSCHNITT_VOLL, [0.99, 0.995], t, t), "se");
  assert.equal(m.griffTreffer(m.ZUSCHNITT_VOLL, [0.5, 0.005], t, t), "n");
  assert.ok(m.istVollbild(m.ZUSCHNITT_VOLL) && !m.istVollbild(r));
  const nah = (a, b) => Object.keys(b).forEach(k => assert.ok(Math.abs(a[k] - b[k]) < 1e-9, `${k}: ${a[k]} != ${b[k]}`));
  nah(m.rechteckZiehen(m.ZUSCHNITT_VOLL, "se", -0.4, -0.3), { x: 0, y: 0, b: 0.6, h: 0.7 });
  nah(m.rechteckZiehen(m.ZUSCHNITT_VOLL, "w", 0.25, 0.4), { x: 0.25, y: 0, b: 0.75, h: 1 }); // edge ignores dy
  nah(m.rechteckZiehen(r, "ne", 0.5, -0.5), { x: 0.2, y: 0, b: 0.8, h: 0.8 }); // clamped to the frame
  nah(m.rechteckZiehen(r, "n", 0, 0.9), { x: 0.2, y: 0.8 - m.ZUSCHNITT_MIN, b: 0.6, h: m.ZUSCHNITT_MIN }); // never below min size
  nah(m.rechteckZiehen(r, "innen", 0.5, -0.1), { x: 0.4, y: 0.1, b: 0.6, h: 0.6 }); // moved, stops at the border
  assert.deepEqual(Object.keys(m.griffPositionen(r)).length, 8);
  assert.deepEqual(m.griffPositionen(r).e, [0.8, 0.5]);
});

test("Crop: annotations move into the new frame, outside anchors are dropped, undo restores", () => {
  const s = new m.ProjektState(leer());
  s.bilderHinzufuegen([bild("a", "x.jpg", { annotationen: [
    { typ: "stern", id: "a_1", pos: [0.5, 0.5], farbe: "#FFFFFF", groesse: 1 },
    { typ: "nummer", id: "a_2", pos: [0.9, 0.9], nummer: 1, text: "outside", farbe: "#FFFFFF", groesse: 1 },
    { typ: "pfeil", id: "a_3", von: [0.0, 0.0], nach: [0.3, 0.3], farbe: "#FFFFFF", staerke: 1 },
  ] })]);
  const entfernt = s.zuschnittAnwenden("a", { x: 0.25, y: 0.25, b: 0.5, h: 0.5 });
  assert.equal(entfernt, 1);
  const b = s.bilder[0];
  assert.deepEqual(b.zuschnitt, { x: 0.25, y: 0.25, b: 0.5, h: 0.5 });
  assert.deepEqual(b.annotationen.map(a => a.id), ["a_1", "a_3"]);
  assert.deepEqual(b.annotationen[0].pos, [0.5, 0.5]);
  assert.deepEqual(b.annotationen[1].nach, [0.09999999999999998, 0.09999999999999998]);
  s.zuschnittZuruecksetzen("a");
  assert.equal(b.zuschnitt, undefined);
  assert.deepEqual(b.annotationen[0].pos, [0.5, 0.5]);
  s.undo(); // back to cropped
  assert.deepEqual(s.bilder[0].zuschnitt, { x: 0.25, y: 0.25, b: 0.5, h: 0.5 });
  s.undo(); // back to uncropped with all three annotations
  assert.equal(s.bilder[0].zuschnitt, undefined);
  assert.equal(s.bilder[0].annotationen.length, 3);
});

test("Arrow label: placed beyond the tail, away from the tip, inside the image", () => {
  const near = (p, q) => assert.ok(Math.abs(p[0] - q[0]) < 1e-9 && Math.abs(p[1] - q[1]) < 1e-9, JSON.stringify(p) + " != " + JSON.stringify(q));
  const g = [0.01, 0.01];
  // tail to the lower right of the tip: text starts right/below the tail
  near(m.textPositionAmPfeil([0.5, 0.5], [0.2, 0.2], 0.1, 0.04, g), [0.5 + 0.01 / Math.SQRT2, 0.5 + 0.01 / Math.SQRT2]);
  // tail left of the tip (horizontal): text ends at the tail, vertically centred
  near(m.textPositionAmPfeil([0.3, 0.5], [0.6, 0.5], 0.1, 0.04, g), [0.19, 0.48]);
  // tail straight above the tip: text centred above the tail
  near(m.textPositionAmPfeil([0.5, 0.3], [0.5, 0.6], 0.1, 0.04, g), [0.45, 0.25]);
  // at the image edge: clamped inside
  near(m.textPositionAmPfeil([0.98, 0.99], [0.5, 0.5], 0.1, 0.04, g), [0.9, 0.96]);
  near(m.textPositionAmPfeil([0.01, 0.02], [0.5, 0.5], 0.1, 0.04, g), [0, 0]);
});

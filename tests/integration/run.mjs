// Integrationstest: echtes Plugin + Obsidian-Nachbau in Chromium (Playwright).
// Aufruf: node tests/integration/run.mjs   (Screenshots -> tests/integration/out/)
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { buildSync } from "esbuild";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const hier = path.dirname(fileURLToPath(import.meta.url));
const wurzel = path.join(hier, "..", "..");
const fixtures = path.join(wurzel, "tests", "fixtures");
const out = path.join(hier, "out");
mkdirSync(out, { recursive: true });

const js = buildSync({
  entryPoints: [path.join(hier, "einstieg.ts")], bundle: true, format: "iife", write: false, platform: "browser",
  alias: { obsidian: path.join(hier, "obsidian-mock.ts") },
}).outputFiles[0].text;
const css = readFileSync(path.join(wurzel, "styles.css"), "utf8");
const themeCss = `body{margin:0;font-family:sans-serif;--background-primary:#1e1e1e;--background-primary-alt:#262626;--background-secondary:#2a2a2a;
--background-modifier-border:#3f3f3f;--text-normal:#ddd;--text-muted:#999;--text-warning:#e0a800;--interactive-accent:#7b6cd9;--text-on-accent:#fff;
--font-ui-small:13px;--font-ui-smaller:12px;--font-monospace:monospace;background:#1e1e1e;color:#ddd}
button,input,select,textarea{background:#333;color:#ddd;border:1px solid #555;border-radius:4px;padding:4px 8px}
.view-content{height:100vh}.modal{position:fixed;top:30%;left:30%;background:#333;padding:16px;z-index:9;border:1px solid #777}`;

const HEUTE = (() => { const d = new Date(), p = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; })();
const fehler = [];
let schritt = 0;
async function check(name, fn) {
  schritt++;
  try { await fn(); console.log(`ok ${schritt} - ${name}`); }
  catch (e) { fehler.push(name); console.log(`not ok ${schritt} - ${name}\n   ${e.message.split("\n").join("\n   ")}`); }
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
const konsolenFehler = [];
page.on("pageerror", e => konsolenFehler.push(e.message));
page.on("console", m => { if (m.type() === "error") konsolenFehler.push(m.text()); });
// Datenschutz: jede Netzwerkanfrage ausser der Testseite selbst ist ein Fehler.
const netz = [];
await page.route("**/*", r => { netz.push(r.request().url()); r.abort(); });
await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${themeCss}${css}</style></head><body><script>${js}</script></body></html>`);
await page.waitForFunction(() => window.__bereit);

const DATEIEN = ["probe-10.jpg", "probe-2.jpg", "probe-rot.jpg", "probe-screenshot.png"];
// Testdateien fuer Drag&Drop (wie aus Explorer/Finder gezogen)
await page.evaluate(d => { window.__testDateien = Object.fromEntries(d); },
  [...DATEIEN, "probe-blau.jpg"].map(n => [n, readFileSync(path.join(fixtures, n)).toString("base64")]));
const ziehen = namen => page.evaluate(namen => {
  const dt = new DataTransfer();
  for (const n of namen) {
    const bin = atob(window.__testDateien[n]); const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    dt.items.add(new File([u], n, { type: n.endsWith(".png") ? "image/png" : "image/jpeg" }));
  }
  const ziel = document.querySelector(".opbl-canvas-wrapper");
  ziel.dispatchEvent(new DragEvent("dragover", { dataTransfer: dt, bubbles: true, cancelable: true }));
  ziel.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
}, namen);

const vault = () => page.evaluate(() => [...window.__app.vault.dateien.entries()].map(([p, e]) => ({ p, typ: typeof e.inhalt === "string" ? "text" : "bin", text: typeof e.inhalt === "string" ? e.inhalt : null, groesse: typeof e.inhalt === "string" ? e.inhalt.length : e.inhalt.byteLength })));
const notizText = async name => (await vault()).find(d => d.p === name)?.text;
const notices = () => page.evaluate(() => window.__notices.splice(0));
const modalEingabe = async text => { await page.waitForSelector(".modal input"); await page.fill(".modal input", text); await page.press(".modal input", "Enter"); await page.waitForSelector(".modal", { state: "detached" }); };
const bilderLaden = async dateien => {
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.locator(".opbl-kopf button", { hasText: "Bilder laden" }).click()]);
  await chooser.setFiles(dateien);
};
const knopf = t => page.locator(".opbl-root button", { hasText: t }).first();
const canvasKlick = async (fx, fy) => { const b = await page.locator(".opbl-canvas").boundingBox(); await page.mouse.click(b.x + b.width * fx, b.y + b.height * fy); };
const canvasZiehen = async (x1, y1, x2, y2) => {
  const b = await page.locator(".opbl-canvas").boundingBox();
  await page.mouse.move(b.x + b.width * x1, b.y + b.height * y1); await page.mouse.down();
  await page.mouse.move(b.x + b.width * x2, b.y + b.height * y2, { steps: 8 }); await page.mouse.up();
};
const st = () => page.evaluate(() => { const v = window.__app.workspace.getLeavesOfType("op-bild-labeling-editor")[0].view; return JSON.parse(JSON.stringify({ bilder: v.state.bilder.map(b => ({ ...b, img: undefined })), projektId: v.state.projektId, datum: v.state.datum, ziel: v.state.zielNotizPfad })); });

await check("Editor-Tab oeffnet sich", async () => {
  await page.evaluate(() => window.__plugin.editorOeffnen());
  await page.waitForSelector(".opbl-root");
});

await check("Bilder von ausserhalb des Vaults laden (Dateidialog), EXIF-Sortierung", async () => {
  await bilderLaden(DATEIEN.map(n => path.join(fixtures, n)));
  await page.waitForFunction(() => document.querySelectorAll(".opbl-miniatur").length === 4);
  const s = await st();
  assert.ok(s.bilder.every(b => !("originalPfad" in b)), "keine lokalen Pfade gespeichert");
  const mitExif = s.bilder.filter(b => b.hatExif);
  assert.ok(mitExif.length >= 2, "EXIF gelesen");
  for (let i = 1; i < mitExif.length; i++) assert.ok(mitExif[i - 1].aufnahmezeit <= mitExif[i].aufnahmezeit, "chronologisch");
  assert.equal(await page.evaluate(() => window.__app.vault.dateien.size), 0, "nichts in den Vault kopiert");
});

await check("Reorder per Maus im Filmstreifen", async () => {
  const vorher = (await st()).bilder.map(b => b.id);
  const m = page.locator(".opbl-miniatur");
  const a = await m.nth(0).boundingBox(), z = await m.nth(2).boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + 30); await page.mouse.down();
  await page.mouse.move(z.x + z.width / 2, z.y + z.height - 5, { steps: 10 }); await page.mouse.up();
  const nachher = (await st()).bilder.map(b => b.id);
  assert.deepEqual(nachher, [vorher[1], vorher[2], vorher[0], vorher[3]]);
});

await check("Annotieren: Pfeil, Stern, Asterisk, Nummer (mit Dialog), Text; Titel + Notiz", async () => {
  await page.locator(".opbl-miniatur").nth(0).click({ position: { x: 40, y: 40 } });
  await knopf("Pfeil").click(); await canvasZiehen(0.2, 0.2, 0.5, 0.5);
  await page.locator(".opbl-swatch").nth(2).click();
  await knopf("Stern").click(); await canvasKlick(0.7, 0.3);
  await knopf("Asterisk").click(); await canvasKlick(0.8, 0.6);
  await knopf("Nummer").click(); await canvasKlick(0.3, 0.7); await modalEingabe("A. mesenterica inferior");
  await canvasKlick(0.6, 0.8); await modalEingabe("Ureter links");
  await knopf("Text").click(); await canvasKlick(0.1, 0.9); await modalEingabe("Kompresse");
  await page.fill(".opbl-felder input[type=text]", "Situs nach Mobilisation");
  await page.fill(".opbl-felder textarea", "Freie Bemerkung.");
  const b = (await st()).bilder[0];
  assert.deepEqual(b.annotationen.map(a => a.typ), ["pfeil", "stern", "asterisk", "nummer", "nummer", "text"]);
  assert.equal(b.annotationen[1].farbe, "#FFB067", "zuletzt gewaehlte Farbe bleibt aktiv");
  const md = await page.inputValue(".opbl-markdown");
  assert.ok(md.startsWith("##### Situs nach Mobilisation\n![[" + HEUTE + "_"), md);
  assert.ok(md.includes("1. A. mesenterica inferior\n2. Ureter links\n\nFreie Bemerkung."), md);
});

await check("Pfeilrichtung: Ende ziehen und Doppelklick kehrt um; Undo/Redo", async () => {
  await knopf("Auswahl").click();
  await canvasKlick(0.35, 0.35); // Schaft -> auswaehlen
  let p = (await st()).bilder[0].annotationen[0];
  await canvasZiehen(0.5, 0.5, 0.6, 0.3); // "nach"-Ende greifen
  p = (await st()).bilder[0].annotationen[0];
  assert.ok(Math.abs(p.nach[0] - 0.6) < 0.01 && Math.abs(p.nach[1] - 0.3) < 0.01, "Ende verschoben: " + p.nach);
  assert.ok(Math.abs(p.von[0] - 0.2) < 0.01, "anderes Ende bleibt");
  const b = await page.locator(".opbl-canvas").boundingBox();
  await page.mouse.dblclick(b.x + b.width * 0.4, b.y + b.height * 0.25);
  const q = (await st()).bilder[0].annotationen[0];
  assert.ok(Math.abs(q.von[0] - 0.6) < 0.01 && Math.abs(q.nach[0] - 0.2) < 0.01, "umgekehrt");
  await page.locator(".opbl-canvas").click({ position: { x: 3, y: 3 } });
  await page.keyboard.press("Control+z");
  assert.ok(Math.abs((await st()).bilder[0].annotationen[0].von[0] - 0.2) < 0.01, "Undo");
  await page.keyboard.press("Control+Shift+z");
  assert.ok(Math.abs((await st()).bilder[0].annotationen[0].von[0] - 0.6) < 0.01, "Redo");
});

await check("Groesse skaliert ausgewaehlte Annotation", async () => {
  await canvasKlick(0.7, 0.3); // Stern
  await page.locator(".opbl-groesse input").fill("2");
  const stern = (await st()).bilder[0].annotationen.find(a => a.typ === "stern");
  assert.equal(stern.groesse, 2);
});

await check("Abwahl per Checkbox: nicht im Markdown", async () => {
  const idx = (await st()).bilder.findIndex((b, i) => i > 0 && b.format === "jpeg");
  await page.locator(".opbl-miniatur input[type=checkbox]").nth(idx).click();
  const s = await st();
  assert.equal(s.bilder[idx].aktiv, false);
  const md = await page.inputValue(".opbl-markdown");
  assert.ok(!md.includes(s.bilder[idx].exportBasisname), "abgewaehltes Bild fehlt im Markdown");
  await page.screenshot({ path: path.join(out, "01-editor.png") });
});

let notizPfad;
await check("Speichern als neue Notiz: Bilder im Anhangsordner, EXIF entfernt, Block mit Projektdaten", async () => {
  await knopf("Als neue Notiz").click();
  await page.waitForFunction(() => window.__notices.some(n => n.includes("gespeichert")));
  const v = await vault();
  const bilder = v.filter(d => d.p.startsWith("Anhänge/") && d.typ === "bin");
  assert.equal(bilder.length, 3, "3 aktive Bilder: " + bilder.map(b => b.p));
  assert.ok(bilder.every(b => b.p.startsWith("Anhänge/" + HEUTE + "_")), "Datum im Namen");
  assert.ok(bilder.some(b => b.p.endsWith(".png")), "PNG bleibt PNG");
  const notiz = v.find(d => d.p.endsWith(".md"));
  notizPfad = notiz.p;
  assert.equal(notizPfad, `${HEUTE} OP-Bilder.md`);
  assert.match(notiz.text, /^%%op-bild-labeling v1 [a-z0-9]{8} [A-Za-z0-9+/=]+%%\n##### Situs nach Mobilisation\n!\[\[/);
  assert.match(notiz.text, /\n%%\/op-bild-labeling [a-z0-9]{8}%%\n$/);
  const exif = await page.evaluate(p => { const b = new Uint8Array(window.__app.vault.dateien.get(p).inhalt); return String.fromCharCode(...b.slice(0, 4000)).includes("Exif"); }, bilder.find(b => b.p.endsWith(".jpg")).p);
  assert.equal(exif, false, "kein EXIF in gespeichertem JPG");
  const b64 = await page.evaluate(p => { const b = new Uint8Array(window.__app.vault.dateien.get(p).inhalt); let s = ""; b.forEach(x => (s += String.fromCharCode(x))); return btoa(s); }, bilder.find(b => b.p.includes("probe-10")).p);
  writeFileSync(path.join(out, "03-gespeichert-probe-10.jpg"), Buffer.from(b64, "base64"));
  console.log("   Notiz:\n   " + notiz.text.replace(/(%%op-bild-labeling v1 \S+ )(\S{30})\S+/, "$1$2…").split("\n").join("\n   "));
});

await check("Wiederoeffnen aus der Notiz: Vault-Bilder gesperrt, Originale per Drag&Drop zuordnen", async () => {
  const vorher = await st();
  await knopf("Zurücksetzen").click(); await page.locator(".modal button", { hasText: "Verwerfen" }).click();
  assert.equal((await st()).bilder.length, 0);
  await page.evaluate(p => window.__plugin.ausNotizOeffnen(window.__app.vault.getAbstractFileByPath(p)), notizPfad);
  const s = await st();
  assert.equal(s.bilder.length, 4);
  assert.equal(s.projektId, vorher.projektId);
  assert.equal(s.ziel, notizPfad);
  assert.ok(s.bilder.every(b => b.originalFehlt), "ohne fs: zunaechst alle gesperrt");
  assert.deepEqual(s.bilder.map(b => [b.titel, b.aktiv, b.annotationen.length]), vorher.bilder.map(b => [b.titel, b.aktiv, b.annotationen.length]));
  assert.ok(!(await notizText(notizPfad)).includes("/extern/"), "kein Pfad in der Notiz");
  assert.ok(await knopf("aktualisieren").isVisible(), "Knopf 'In … aktualisieren' sichtbar");
  await notices();
  await ziehen(DATEIEN);
  await page.waitForFunction(() => window.__notices.some(n => n.includes("4 Original(e) zugeordnet")));
  const s2 = await st();
  assert.ok(s2.bilder.every(b => !b.originalFehlt), "alle zugeordnet");
  assert.equal(s2.bilder.length, 4, "keine Duplikate durch Drag&Drop");
});

await check("Erneut speichern mit eigenem Dateinamen: Dateien umbenannt, kein Duplikat, Block ersetzt", async () => {
  await page.fill(".opbl-export-optionen input[placeholder*='Appendektomie']", "Appendektomie");
  await page.evaluate(() => window.__notices.splice(0));
  await knopf("aktualisieren").click();
  await page.waitForFunction(() => window.__notices.some(n => n.includes("gespeichert")));
  const v = await vault();
  const bilder = v.filter(d => d.typ === "bin").map(d => d.p).sort();
  assert.equal(bilder.length, 3, bilder.join());
  assert.ok(bilder.every(b => /^Anhänge\/Appendektomie_0[123]\.(jpg|png)$/.test(b)), bilder.join());
  assert.deepEqual(bilder.map(b => b.match(/_(\d\d)\./)[1]).sort(), ["01", "02", "03"]);
  const t = await notizText(notizPfad);
  assert.equal((t.match(/%%op-bild-labeling v1/g) || []).length, 1, "genau ein Block");
  assert.ok(t.includes("![[Appendektomie_01.jpg]]"));
});

await check("Original fehlt: Bild wird aus dem Vault angezeigt, gesperrt, beim Speichern nicht ueberschrieben; Originale suchen", async () => {
  await page.evaluate(p => window.__plugin.ausNotizOeffnen(window.__app.vault.getAbstractFileByPath(p)), notizPfad);
  const s0 = await st();
  await notices();
  await ziehen(s0.bilder.slice(1).map(b => b.dateiname));
  await page.waitForFunction(() => window.__notices.some(n => n.includes("3 Original(e) zugeordnet, 1 fehlen noch")));
  await page.locator(".opbl-miniatur").nth(0).click({ position: { x: 40, y: 40 } });
  const s = await st();
  assert.equal(s.bilder[0].originalFehlt, true);
  assert.equal(await page.locator(".opbl-wz-btn", { hasText: "Pfeil" }).isDisabled(), true, "Werkzeuge gesperrt");
  await page.screenshot({ path: path.join(out, "02-original-fehlt.png") });
  const pfad0 = s.bilder[0].vaultPfad;
  const vorher = await page.evaluate(p => window.__app.vault.dateien.get(p).inhalt.byteLength, pfad0);
  await knopf("aktualisieren").click();
  await page.waitForFunction(() => window.__notices.some(n => n.includes("gespeichert")));
  assert.ok((await notices()).some(x => x.includes("1 unverändert (Original fehlt)")));
  const nachher = await page.evaluate(p => window.__app.vault.dateien.get(p).inhalt.byteLength, pfad0);
  assert.equal(nachher, vorher, "Datei unveraendert");
});

await check("Originale suchen… ordnet per Dateiname zu", async () => {
  // Zuruecksetzen auf Zustand "Original fehlt" und ueber den Knopf zuordnen
  const s = await st();
  const fehlendes = s.bilder.find(b => b.originalFehlt);
  assert.ok(fehlendes, "es fehlt ein Original");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), knopf("Originale suchen").click()]);
  await chooser.setFiles([path.join(fixtures, fehlendes.dateiname)]);
  await page.waitForFunction(() => window.__notices.some(n => n.includes("Original(e) zugeordnet")));
  assert.equal((await st()).bilder.find(b => b.id === fehlendes.id).originalFehlt, false);
});

await check("In bestehende Notiz einfuegen: aktuelle Notiz (Cursor) und frei gewaehlte Notiz (Ende)", async () => {
  await page.evaluate(async () => {
    const app = window.__app;
    const f = await app.vault.create("OP-Bericht.md", "# OP-Bericht\n\nBefund ...\n");
    const leaf = app.workspace.getLeaf(); await leaf.openFile(f);
  });
  await knopf("Zurücksetzen").click(); await page.locator(".modal button", { hasText: "Verwerfen" }).click();
  await bilderLaden([path.join(fixtures, "probe-rot.jpg")]);
  await page.waitForFunction(() => document.querySelectorAll(".opbl-miniatur").length === 1);
  assert.ok((await knopf("In aktuelle Notiz").textContent()).includes("OP-Bericht"));
  await page.evaluate(() => window.__notices.splice(0));
  await knopf("In aktuelle Notiz").click();
  await page.waitForFunction(() => window.__notices.some(n => n.includes("gespeichert")));
  const eingefuegt = await page.evaluate(() => window.__editorEinfuegungen);
  assert.equal(eingefuegt.length, 1);
  assert.match(eingefuegt[0], /%%op-bild-labeling v1 .*\n!\[\[\d{4}-\d{2}-\d{2}_probe-rot( \d)?\.jpg\]\]/s);

  await knopf("Zurücksetzen").click(); await page.locator(".modal button", { hasText: "Verwerfen" }).click();
  await bilderLaden([path.join(fixtures, "probe-blau.jpg")]);
  await page.waitForFunction(() => document.querySelectorAll(".opbl-miniatur").length === 1);
  await page.evaluate(() => window.__notices.splice(0));
  await knopf("In Notiz wählen").click();
  await page.waitForFunction(() => window.__suggest);
  await page.evaluate(() => window.__suggest.waehle(window.__suggest.liste.findIndex(f => f.path === "OP-Bericht.md")));
  await page.waitForFunction(() => window.__notices.some(n => n.includes("gespeichert")));
  const t = await notizText("OP-Bericht.md");
  assert.match(t, /^# OP-Bericht\n\nBefund \.\.\.\n\n%%op-bild-labeling v1 .*probe-blau\.jpg\]\]\n%%\/op-bild-labeling [a-z0-9]+%%\n$/s);
});

await check("Keine Netzwerkzugriffe, keine Laufzeitfehler", async () => {
  assert.deepEqual(netz.filter(u => !u.startsWith("blob:") && !u.startsWith("data:")), []);
  assert.deepEqual(konsolenFehler, []);
});

await browser.close();
console.log(fehler.length ? `\n${fehler.length} FEHLGESCHLAGEN` : "\nAlle Integrationstests bestanden.");
process.exit(fehler.length ? 1 : 0);

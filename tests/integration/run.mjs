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

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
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
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.locator(".opbl-kopf button", { hasText: "Load images" }).click()]);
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

await check("Editor tab opens", async () => {
  await page.evaluate(() => window.__plugin.editorOeffnen());
  await page.waitForSelector(".opbl-root");
});

await check("Load images from outside the vault (file dialog), EXIF sorting", async () => {
  await bilderLaden(DATEIEN.map(n => path.join(fixtures, n)));
  await page.waitForFunction(() => document.querySelectorAll(".opbl-miniatur").length === 4);
  const s = await st();
  assert.ok(s.bilder.every(b => !("originalPfad" in b)), "no local paths stored");
  const mitExif = s.bilder.filter(b => b.hatExif);
  assert.ok(mitExif.length >= 2, "EXIF read");
  for (let i = 1; i < mitExif.length; i++) assert.ok(mitExif[i - 1].aufnahmezeit <= mitExif[i].aufnahmezeit, "chronological");
  assert.equal(await page.evaluate(() => window.__app.vault.dateien.size), 0, "nothing copied into the vault");
});

await check("Reorder with the mouse in the film strip", async () => {
  const vorher = (await st()).bilder.map(b => b.id);
  const m = page.locator(".opbl-miniatur");
  const a = await m.nth(0).boundingBox(), z = await m.nth(2).boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + 30); await page.mouse.down();
  await page.mouse.move(z.x + z.width / 2, z.y + z.height - 5, { steps: 10 }); await page.mouse.up();
  const nachher = (await st()).bilder.map(b => b.id);
  assert.deepEqual(nachher, [vorher[1], vorher[2], vorher[0], vorher[3]]);
});

await check("Annotate: arrow, star, asterisk, number (with dialog), text; title + note", async () => {
  await page.locator(".opbl-miniatur").nth(0).click({ position: { x: 40, y: 40 } });
  await knopf("Arrow").click(); await canvasZiehen(0.2, 0.2, 0.5, 0.5);
  await page.locator(".opbl-swatch").nth(2).click();
  await knopf("Star").click(); await canvasKlick(0.7, 0.3);
  await knopf("Asterisk").click(); await canvasKlick(0.8, 0.6);
  await knopf("Number").click(); await canvasKlick(0.3, 0.7); await modalEingabe("Inferior mesenteric artery");
  await canvasKlick(0.6, 0.8); await modalEingabe("Left ureter");
  await knopf("Text").click(); await canvasKlick(0.1, 0.9); await modalEingabe("Compress");
  await page.fill(".opbl-felder input[type=text]", "Situs after mobilization");
  await page.fill(".opbl-felder textarea", "Free remark.");
  const b = (await st()).bilder[0];
  assert.deepEqual(b.annotationen.map(a => a.typ), ["pfeil", "stern", "asterisk", "nummer", "nummer", "text"]);
  assert.equal(b.annotationen[1].farbe, "#FFB067", "last chosen colour stays active");
  const md = await page.inputValue(".opbl-markdown");
  assert.ok(md.startsWith("##### Situs after mobilization\n![[" + HEUTE + "_"), md);
  assert.ok(md.includes("1. Inferior mesenteric artery\n2. Left ureter\n\nFree remark."), md);
});

await check("Arrow: tip at first click, drag tail, double-click reverses; undo/redo", async () => {
  await knopf("Select").click();
  await canvasKlick(0.35, 0.35); // shaft -> select
  let p = (await st()).bilder[0].annotationen[0];
  assert.ok(Math.abs(p.nach[0] - 0.2) < 0.01 && Math.abs(p.von[0] - 0.5) < 0.01, "tip (nach) at first click, tail (von) at the drag end: " + JSON.stringify(p));
  await canvasZiehen(0.5, 0.5, 0.6, 0.3); // grab the tail
  p = (await st()).bilder[0].annotationen[0];
  assert.ok(Math.abs(p.von[0] - 0.6) < 0.01 && Math.abs(p.von[1] - 0.3) < 0.01, "tail moved: " + p.von);
  assert.ok(Math.abs(p.nach[0] - 0.2) < 0.01, "other end stays");
  const b = await page.locator(".opbl-canvas").boundingBox();
  await page.mouse.dblclick(b.x + b.width * 0.4, b.y + b.height * 0.25);
  const q = (await st()).bilder[0].annotationen[0];
  assert.ok(Math.abs(q.von[0] - 0.2) < 0.01 && Math.abs(q.nach[0] - 0.6) < 0.01, "reversed");
  await page.locator(".opbl-canvas").click({ position: { x: 3, y: 3 } });
  await page.keyboard.press("Control+z");
  assert.ok(Math.abs((await st()).bilder[0].annotationen[0].von[0] - 0.6) < 0.01, "Undo");
  await page.keyboard.press("Control+Shift+z");
  assert.ok(Math.abs((await st()).bilder[0].annotationen[0].von[0] - 0.2) < 0.01, "Redo");
});

await check("Size scales the selected annotation", async () => {
  await canvasKlick(0.7, 0.3); // Stern
  await page.locator(".opbl-groesse input").fill("2");
  const stern = (await st()).bilder[0].annotationen.find(a => a.typ === "stern");
  assert.equal(stern.groesse, 2);
});

await check("Deselect via checkbox: not in the Markdown", async () => {
  const idx = (await st()).bilder.findIndex((b, i) => i > 0 && b.format === "jpeg");
  await page.locator(".opbl-miniatur input[type=checkbox]").nth(idx).click();
  const s = await st();
  assert.equal(s.bilder[idx].aktiv, false);
  const md = await page.inputValue(".opbl-markdown");
  assert.equal((md.match(/!\[\[/g) || []).length, s.bilder.filter(b => b.aktiv).length, "deselected image is missing from the Markdown");
  await page.screenshot({ path: path.join(out, "01-editor.png") });
});

let notizPfad;
await check("Save as new note: images in the attachment folder, EXIF removed, block with project data", async () => {
  await knopf("As new note").click();
  await page.waitForFunction(() => window.__notices.some(n => n.includes("saved")));
  const v = await vault();
  const bilder = v.filter(d => d.p.startsWith("Attachments/") && d.typ === "bin");
  assert.equal(bilder.length, 3, "3 active images: " + bilder.map(b => b.p));
  assert.ok(bilder.every(b => b.p.startsWith("Attachments/" + HEUTE + "_")), "date in the name");
  assert.ok(bilder.some(b => b.p.endsWith(".png")), "PNG stays PNG");
  const notiz = v.find(d => d.p.endsWith(".md"));
  notizPfad = notiz.p;
  assert.equal(notizPfad, `${HEUTE} Images.md`);
  assert.match(notiz.text, /^%%op-bild-labeling v2 [a-z0-9]{8}%%\n##### Situs after mobilization\n!\[\[/);
  assert.match(notiz.text, /\n%%\/op-bild-labeling [a-z0-9]{8}%%\n\n> \[!info\]- Project data[^\n]*\n> op-bild-labeling-daten [a-z0-9]{8} [A-Za-z0-9+/=]+\n$/, "project data collapsed at the very bottom: ");
  const exif = await page.evaluate(p => { const b = new Uint8Array(window.__app.vault.dateien.get(p).inhalt); return String.fromCharCode(...b.slice(0, 4000)).includes("Exif"); }, bilder.find(b => b.p.endsWith(".jpg")).p);
  assert.equal(exif, false, "no EXIF in saved JPG");
  const b64 = await page.evaluate(p => { const b = new Uint8Array(window.__app.vault.dateien.get(p).inhalt); let s = ""; b.forEach(x => (s += String.fromCharCode(x))); return btoa(s); }, bilder.find(b => b.p.endsWith(".jpg")).p);
  writeFileSync(path.join(out, "03-saved.jpg"), Buffer.from(b64, "base64"));
  console.log("   Note:\n   " + notiz.text.replace(/(op-bild-labeling-daten )(\S{30})\S+/, "$1$2…").split("\n").join("\n   "));
});

await check("Reopen from the note: vault images locked, match originals via drag and drop", async () => {
  const vorher = await st();
  await knopf("Reset").click(); await page.locator(".modal button", { hasText: "Discard" }).click();
  assert.equal((await st()).bilder.length, 0);
  await page.evaluate(p => window.__plugin.ausNotizOeffnen(window.__app.vault.getAbstractFileByPath(p)), notizPfad);
  const s = await st();
  assert.equal(s.bilder.length, 4);
  assert.equal(s.projektId, vorher.projektId);
  assert.equal(s.ziel, notizPfad);
  assert.ok(s.bilder.every(b => b.originalFehlt), "without fs: all locked at first");
  assert.deepEqual(s.bilder.map(b => [b.titel, b.aktiv, b.annotationen.length]), vorher.bilder.map(b => [b.titel, b.aktiv, b.annotationen.length]));
  assert.ok(!(await notizText(notizPfad)).includes("/extern/"), "no path in the note");
  assert.ok(await knopf("Update in").isVisible(), "'Update in …' button visible");
  await notices();
  await ziehen(DATEIEN);
  await page.waitForFunction(() => window.__notices.some(n => n.includes("4 original(s) matched")));
  const s2 = await st();
  assert.ok(s2.bilder.every(b => !b.originalFehlt), "all matched");
  assert.equal(s2.bilder.length, 4, "no duplicates from drag and drop");
});

await check("Save again with a custom file name: files renamed, no duplicate, block replaced", async () => {
  await page.fill(".opbl-export-optionen label:has-text('Custom file name') input", "Appendectomy");
  await page.evaluate(() => window.__notices.splice(0));
  await knopf("Update in").click();
  await page.waitForFunction(() => window.__notices.some(n => n.includes("saved")));
  const v = await vault();
  const bilder = v.filter(d => d.typ === "bin").map(d => d.p).sort();
  assert.equal(bilder.length, 3, bilder.join());
  assert.ok(bilder.every(b => /^Attachments\/Appendectomy_0[123]\.(jpg|png)$/.test(b)), bilder.join());
  assert.deepEqual(bilder.map(b => b.match(/_(\d\d)\./)[1]).sort(), ["01", "02", "03"]);
  const t = await notizText(notizPfad);
  assert.equal((t.match(/%%op-bild-labeling v2/g) || []).length, 1, "exactly one block");
  assert.ok(t.includes("![[Appendectomy_01.jpg]]"));
});

await check("Original missing: image shown from the vault, locked, not overwritten on save", async () => {
  await page.evaluate(p => window.__plugin.ausNotizOeffnen(window.__app.vault.getAbstractFileByPath(p)), notizPfad);
  const s0 = await st();
  await notices();
  await ziehen(s0.bilder.slice(1).map(b => b.dateiname));
  await page.waitForFunction(() => window.__notices.some(n => n.includes("3 original(s) matched, 1 still missing")));
  await page.locator(".opbl-miniatur").nth(0).click({ position: { x: 40, y: 40 } });
  const s = await st();
  assert.equal(s.bilder[0].originalFehlt, true);
  assert.equal(await page.locator(".opbl-wz-btn", { hasText: "Arrow" }).isDisabled(), true, "tools locked");
  await page.screenshot({ path: path.join(out, "02-original-fehlt.png") });
  const pfad0 = s.bilder[0].vaultPfad;
  const vorher = await page.evaluate(p => window.__app.vault.dateien.get(p).inhalt.byteLength, pfad0);
  await knopf("Update in").click();
  await page.waitForFunction(() => window.__notices.some(n => n.includes("saved")));
  assert.ok((await notices()).some(x => x.includes("1 unchanged (original missing)")));
  const nachher = await page.evaluate(p => window.__app.vault.dateien.get(p).inhalt.byteLength, pfad0);
  assert.equal(nachher, vorher, "file unchanged");
});

await check("Find originals… matches by file name", async () => {
  // Zuruecksetzen auf Zustand "Original fehlt" und ueber den Knopf zuordnen
  const s = await st();
  const fehlendes = s.bilder.find(b => b.originalFehlt);
  assert.ok(fehlendes, "one original is missing");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), knopf("Find originals").click()]);
  await chooser.setFiles([path.join(fixtures, fehlendes.dateiname)]);
  await page.waitForFunction(() => window.__notices.some(n => n.includes("original(s) matched")));
  assert.equal((await st()).bilder.find(b => b.id === fehlendes.id).originalFehlt, false);
});

await check("Insert into an existing note: current note (cursor) and chosen note (end)", async () => {
  await page.evaluate(async () => {
    const app = window.__app;
    const f = await app.vault.create("Surgery report.md", "# Surgery report\n\nFindings ...\n");
    const leaf = app.workspace.getLeaf(); await leaf.openFile(f);
  });
  await knopf("Reset").click(); await page.locator(".modal button", { hasText: "Discard" }).click();
  await bilderLaden([path.join(fixtures, "probe-rot.jpg")]);
  await page.waitForFunction(() => document.querySelectorAll(".opbl-miniatur").length === 1);
  assert.ok((await knopf("Into current note").textContent()).includes("Surgery report"));
  await page.evaluate(() => window.__notices.splice(0));
  await knopf("Into current note").click();
  await page.waitForFunction(() => window.__notices.some(n => n.includes("saved")));
  const eingefuegt = await page.evaluate(() => window.__editorEinfuegungen);
  assert.equal(eingefuegt.length, 1);
  assert.match(eingefuegt[0], /%%op-bild-labeling v2 [a-z0-9]+%%\n!\[\[\d{4}-\d{2}-\d{2}_01( \d)?\.jpg\]\]/s);

  await knopf("Reset").click(); await page.locator(".modal button", { hasText: "Discard" }).click();
  await bilderLaden([path.join(fixtures, "probe-blau.jpg")]);
  await page.waitForFunction(() => document.querySelectorAll(".opbl-miniatur").length === 1);
  await page.evaluate(() => window.__notices.splice(0));
  await knopf("Into chosen note").click();
  await page.waitForFunction(() => window.__suggest);
  await page.evaluate(() => window.__suggest.waehle(window.__suggest.liste.findIndex(f => f.path === "Surgery report.md")));
  await page.waitForFunction(() => window.__notices.some(n => n.includes("saved")));
  const t = await notizText("Surgery report.md");
  assert.match(t, /^# Surgery report\n\nFindings \.\.\.\n\n%%op-bild-labeling v2 [a-z0-9]+%%\n!\[\[\d{4}-\d{2}-\d{2}_01( \d)?\.jpg\]\]\n%%\/op-bild-labeling [a-z0-9]+%%\n\n> \[!info\]- [^\n]*\n> op-bild-labeling-daten [a-z0-9]{8} [A-Za-z0-9+/=]+\n$/);
});

await check("SVG (experimental): clean original + vector annotations, reopen without matching originals", async () => {
  await knopf("Reset").click(); await page.locator(".modal button", { hasText: "Discard" }).click();
  await bilderLaden([path.join(fixtures, "probe-rot.jpg")]);
  await page.waitForFunction(() => document.querySelectorAll(".opbl-miniatur").length === 1);
  await page.locator(".opbl-miniatur").nth(0).click({ position: { x: 40, y: 40 } });
  await knopf("Arrow").click(); await canvasZiehen(0.3, 0.3, 0.6, 0.5);
  await knopf("Number").click(); await canvasKlick(0.7, 0.7); await modalEingabe("Structure A");
  await page.selectOption(".opbl-export-optionen label:has-text('Image format') select", "svg");
  await page.fill(".opbl-export-optionen label:has-text('Note title') input", "SVG test");
  await page.evaluate(() => window.__notices.splice(0));
  await knopf("As new note").click();
  await page.waitForFunction(() => window.__notices.some(n => n.includes("saved")));
  const v = await vault();
  const svgDatei = v.find(d => d.p.endsWith(".svg"));
  assert.ok(svgDatei, "an .svg file was written: " + v.map(d => d.p));
  const svgText = await page.evaluate(p => new TextDecoder().decode(window.__app.vault.dateien.get(p).inhalt), svgDatei.p);
  assert.match(svgText, /<image [^>]*href="data:image\/jpeg;base64,/, "clean original embedded");
  assert.ok(svgText.includes("data-opbl=") && svgText.includes("<text"), "annotations as separate vector elements");
  assert.ok(!svgText.includes("Exif"), "no EXIF in the embedded original");
  writeFileSync(path.join(out, "05-saved.svg"), svgText);
  const note = v.find(d => d.p === "SVG test.md");
  assert.ok(note && note.text.includes(".svg]]"), "note embeds the svg: " + (note && note.text.slice(0, 120)));
  const gerendert = await page.evaluate(svg => new Promise(res => {
    const img = new Image();
    img.onload = () => res([img.naturalWidth, img.naturalHeight]);
    img.onerror = () => res(null);
    img.src = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  }), svgText);
  assert.ok(gerendert && gerendert[0] > 0, "browser renders the SVG as an image");
  await page.screenshot({ path: path.join(out, "04-svg-saved.png") });
  await knopf("Reset").click(); await page.locator(".modal button", { hasText: "Discard" }).click();
  await page.evaluate(() => window.__plugin.ausNotizOeffnen(window.__app.vault.getAbstractFileByPath("SVG test.md")));
  const s = await st();
  assert.equal(s.bilder.length, 1);
  assert.equal(s.bilder[0].originalFehlt, false, "original recovered from the SVG - no drag and drop needed");
  assert.equal(s.bilder[0].annotationen.length, 2, "annotations restored from the project data");
});

await check("No network access, no runtime errors", async () => {
  assert.deepEqual(netz.filter(u => !u.startsWith("blob:") && !u.startsWith("data:")), []);
  assert.deepEqual(konsolenFehler, []);
});

await browser.close();
console.log(fehler.length ? `\n${fehler.length} FAILED` : "\nAll integration tests passed.");
process.exit(fehler.length ? 1 : 0);

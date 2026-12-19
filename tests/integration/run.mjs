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
const modalEsc = async () => { await page.waitForSelector(".modal input"); await page.press(".modal input", "Escape"); await page.waitForSelector(".modal", { state: "detached" }); };
const werkzeug = () => page.evaluate(() => window.__app.workspace.getLeavesOfType("op-bild-labeling-editor")[0].view.state.werkzeug);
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
  await knopf("Arrow").click(); await canvasZiehen(0.2, 0.2, 0.5, 0.5); await modalEsc();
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
  await page.locator(".opbl-groesse input").first().fill("2");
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
  assert.match(notiz.text, /^%%op-bild-labeling v3 [a-z0-9]{8}%%\n##### Situs after mobilization\n!\[\[/);
  assert.match(notiz.text, /\n%%\/op-bild-labeling [a-z0-9]{8}%%\n\n<details><summary>Project data[^<]*<\/summary>op-bild-labeling-daten [a-z0-9]{8} [A-Za-z0-9+/=]+<\/details>\n$/, "project data collapsed at the very bottom: ");
  const exif = await page.evaluate(p => { const b = new Uint8Array(window.__app.vault.dateien.get(p).inhalt); return String.fromCharCode(...b.slice(0, 4000)).includes("Exif"); }, bilder.find(b => b.p.endsWith(".jpg")).p);
  assert.equal(exif, false, "no EXIF in saved JPG");
  const b64 = await page.evaluate(p => { const b = new Uint8Array(window.__app.vault.dateien.get(p).inhalt); let s = ""; b.forEach(x => (s += String.fromCharCode(x))); return btoa(s); }, bilder.find(b => b.p.endsWith(".jpg")).p);
  writeFileSync(path.join(out, "03-saved.jpg"), Buffer.from(b64, "base64"));
  console.log("   Note:\n   " + notiz.text.replace(/(op-bild-labeling-daten )(\S{30})\S+/, "$1$2…").split("\n").join("\n   "));
});

await check("Reopen from the note: images come straight from the vault, no originals needed", async () => {
  const vorher = await st();
  await knopf("Reset").click(); await page.locator(".modal button", { hasText: "Discard" }).click();
  assert.equal((await st()).bilder.length, 0);
  await page.evaluate(p => window.__plugin.ausNotizOeffnen(window.__app.vault.getAbstractFileByPath(p)), notizPfad);
  const s = await st();
  assert.equal(s.bilder.length, 3, "the deselected image is discarded");
  assert.equal(s.projektId, vorher.projektId);
  assert.equal(s.ziel, notizPfad);
  const aktivVorher = vorher.bilder.filter(b => b.aktiv);
  assert.deepEqual(s.bilder.map(b => [b.titel, b.notiz]), aktivVorher.map(b => [b.titel, b.notiz]));
  assert.deepEqual(s.bilder.map(b => b.fussnoten), aktivVorher.map(b => b.annotationen.filter(a => a.typ === "nummer").map(a => a.text)), "footnote texts kept");
  assert.ok(s.bilder.every(b => b.annotationen.length === 0 && b.ausVault), "annotations are part of the saved images");
  assert.ok(s.bilder.every(b => b.vaultPfad && b.exportname === b.vaultPfad.split("/").pop()), "names = vault file names");
  const t = await notizText(notizPfad);
  // the stored data mentions only the new file names - no original names, ids or vectors
  const b64 = t.match(/op-bild-labeling-daten [a-z0-9]{8} ([A-Za-z0-9+/=]+)</)[1];
  const json = await page.evaluate(async b => {
    const bin = atob(b); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
  }, b64);
  assert.ok(!/probe-|dateiname|annotationen|img_|vaultPfad|originalPfad/.test(json), "no original names / ids / vectors in the data: " + json.slice(0, 300));
  assert.ok(await knopf("Update in").isVisible(), "'Update in …' button visible");
  assert.equal(await page.locator(".opbl-kopf button", { hasText: "Find originals" }).count(), 0, "no originals needed any more");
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
  assert.equal((t.match(/%%op-bild-labeling v3/g) || []).length, 1, "exactly one block");
  assert.ok(t.includes("![[Appendectomy_01.jpg]]"));
});

await check("Reopened image: untouched file stays as is; new annotation is burned in and footnotes continue", async () => {
  await page.evaluate(p => window.__plugin.ausNotizOeffnen(window.__app.vault.getAbstractFileByPath(p)), notizPfad);
  await page.locator(".opbl-miniatur").nth(0).click({ position: { x: 40, y: 40 } });
  const s0 = await st();
  const pfad0 = s0.bilder[0].vaultPfad, pfad1 = s0.bilder[1].vaultPfad;
  const gross = p => page.evaluate(q => window.__app.vault.dateien.get(q).inhalt.byteLength, p);
  const vor0 = await gross(pfad0), vor1 = await gross(pfad1);
  await knopf("Number").click(); await canvasKlick(0.5, 0.5); await modalEingabe("New structure");
  await page.screenshot({ path: path.join(out, "02-reopened.png") });
  await page.evaluate(() => window.__notices.splice(0));
  await knopf("Update in").click();
  await page.waitForFunction(() => window.__notices.some(n => n.includes("saved")));
  assert.ok((await notices()).some(x => x.includes("unchanged")));
  assert.equal(await gross(pfad1), vor1, "image without new annotation is not rewritten");
  assert.notEqual(await gross(pfad0), vor0, "image with a new annotation was re-rendered");
  const name0 = pfad0.split("/").pop();
  assert.equal(await page.evaluate(n => window.__app.vault.dateien.get(".trash/" + n)?.inhalt.byteLength, name0), vor0, "previous version moved to the trash");
  assert.ok(!(await page.evaluate(n => window.__app.vault.dateien.has(".trash/" + n), pfad1.split("/").pop())), "unchanged image not trashed");
  const s = await st();
  assert.equal(s.bilder[0].annotationen.length, 0, "burned in");
  const n = s0.bilder[0].fussnoten.length;
  assert.equal(s.bilder[0].fussnoten.length, n + 1);
  assert.equal(s.bilder[0].fussnoten[n], "New structure");
  const md = await page.inputValue(".opbl-markdown");
  assert.ok(md.includes(`${n + 1}. New structure`), md);
  const t = await notizText(notizPfad);
  assert.ok(t.includes(`${n + 1}. New structure`), "note updated");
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
  assert.match(eingefuegt[0], /%%op-bild-labeling v3 [a-z0-9]+%%\n!\[\[\d{4}-\d{2}-\d{2}_01( \d)?\.jpg\]\]/s);

  await knopf("Reset").click(); await page.locator(".modal button", { hasText: "Discard" }).click();
  await bilderLaden([path.join(fixtures, "probe-blau.jpg")]);
  await page.waitForFunction(() => document.querySelectorAll(".opbl-miniatur").length === 1);
  await page.evaluate(() => window.__notices.splice(0));
  await knopf("Into chosen note").click();
  await page.waitForFunction(() => window.__suggest);
  await page.evaluate(() => window.__suggest.waehle(window.__suggest.liste.findIndex(f => f.path === "Surgery report.md")));
  await page.waitForFunction(() => window.__notices.some(n => n.includes("saved")));
  const t = await notizText("Surgery report.md");
  assert.match(t, /^# Surgery report\n\nFindings \.\.\.\n\n%%op-bild-labeling v3 [a-z0-9]+%%\n!\[\[\d{4}-\d{2}-\d{2}_01( \d)?\.jpg\]\]\n%%\/op-bild-labeling [a-z0-9]+%%\n\n<details><summary>[^<]*<\/summary>op-bild-labeling-daten [a-z0-9]{8} [A-Za-z0-9+/=]+<\/details>\n$/);
});

await check("Reopen: renamed vault files are used, deselected images are discarded, default opacity 50%", async () => {
  await knopf("Reset").click(); await page.locator(".modal button", { hasText: "Discard" }).click();
  await bilderLaden([path.join(fixtures, "probe-rot.jpg"), path.join(fixtures, "probe-blau.jpg"), path.join(fixtures, "probe-2.jpg")]);
  await page.waitForFunction(() => document.querySelectorAll(".opbl-miniatur").length === 3);
  await page.locator(".opbl-miniatur").nth(0).click({ position: { x: 40, y: 40 } });
  await knopf("Star").click(); await canvasKlick(0.5, 0.5);
  const stern = (await st()).bilder[0].annotationen[0];
  assert.equal(stern.deckkraft, 0.5, "default opacity 50%");
  await page.locator(".opbl-miniatur input[type=checkbox]").nth(2).click(); // deselect the third image
  await page.fill(".opbl-export-optionen label:has-text('Note title') input", "Rename test");
  await page.evaluate(() => window.__notices.splice(0));
  await knopf("As new note").click();
  await page.waitForFunction(() => window.__notices.some(n => n.includes("saved")));
  let t = await notizText("Rename test.md");
  // rename the first saved image by hand (Obsidian would also update the link in the note)
  const erste = t.match(/!\[\[([^\]]+)\]\]/)[1];
  await page.evaluate(([alt, neu]) => {
    const v = window.__app.vault, e = [...v.dateien.entries()].find(([p]) => p.endsWith("/" + alt));
    v.dateien.delete(e[0]);
    const np = e[0].replace(alt, neu); e[1].datei.path = np; e[1].datei.name = neu; v.dateien.set(np, e[1]);
    const n = v.dateien.get("Rename test.md"); n.inhalt = n.inhalt.split("![[" + alt + "]]").join("![[" + neu + "]]");
  }, [erste, "my-own-name.jpg"]);
  await knopf("Reset").click(); await page.locator(".modal button", { hasText: "Discard" }).click();
  await page.evaluate(() => window.__plugin.ausNotizOeffnen(window.__app.vault.getAbstractFileByPath("Rename test.md")));
  const s = await st();
  assert.equal(s.bilder.length, 2, "the deselected image is gone, with its data: " + s.bilder.length);
  assert.equal(s.bilder[0].exportname, "my-own-name.jpg", "renamed file name is used: " + s.bilder[0].exportname);
  assert.ok(s.bilder[0].vaultPfad.endsWith("my-own-name.jpg"));
  assert.ok((await page.inputValue(".opbl-markdown")).includes("![[my-own-name.jpg]]"), "markdown uses the new name");
});

await check("Native note: all embedded images load, only the edited one is overwritten, note untouched", async () => {
  const info = await page.evaluate(() => {
    const v = window.__app.vault;
    const bilder = [...v.dateien.entries()].filter(([p, e]) => /\.jpe?g$/i.test(p) && e.inhalt instanceof ArrayBuffer).slice(0, 2).map(([p]) => p);
    const text = "# Plain note\n![[" + bilder[0] + "]]\nsome text\n![](" + bilder[1] + ")\n";
    v.dateien.set("Native.md", { datei: Object.assign(new (v.getAbstractFileByPath(bilder[0]).constructor)(), { path: "Native.md", name: "Native.md" }), inhalt: text });
    return { bilder, text };
  });
  const vorher = await page.evaluate(b => b.map(p => new Uint8Array(window.__app.vault.dateien.get(p).inhalt).length + ":" + new Uint8Array(window.__app.vault.dateien.get(p).inhalt).slice(0, 4000).reduce((a, x) => (a * 31 + x) % 1e9, 7)), info.bilder);
  const trashVorher = await page.evaluate(() => [...window.__app.vault.dateien.keys()].filter(p => p.startsWith(".trash/")));
  await page.evaluate(() => window.__plugin.ausNotizOeffnen(window.__app.vault.getAbstractFileByPath("Native.md")));
  let s = await st();
  assert.equal(s.bilder.length, 2, "both embedded images loaded");
  await page.evaluate(() => {
    const v = window.__plugin.app.workspace.getLeavesOfType("op-bild-labeling-editor")[0].view;
    v.state.bilder[0].annotationen.push({ typ: "stern", id: "nt1", pos: [0.5, 0.5], farbe: "#FFFFFF", groesse: 1 });
    v.state.schmutzig = true; v.state.aendern();
  });
  await knopf("Save edited images").click();
  await page.waitForFunction(() => document.querySelector(".opbl-ziel")?.textContent?.startsWith("Native note"));
  await page.waitForTimeout(500);
  const nachher = await page.evaluate(b => b.map(p => new Uint8Array(window.__app.vault.dateien.get(p).inhalt).length + ":" + new Uint8Array(window.__app.vault.dateien.get(p).inhalt).slice(0, 4000).reduce((a, x) => (a * 31 + x) % 1e9, 7)), info.bilder);
  assert.notEqual(nachher[0], vorher[0], "edited image rewritten");
  assert.equal(nachher[1], vorher[1], "unedited image untouched");
  const papierkorb = await page.evaluate(([b, t]) => {
    const v = window.__app.vault, name = b.split("/").pop();
    const pfade = [...v.dateien.keys()].filter(p => p.startsWith(".trash/") && !t.includes(p));
    const e = pfade.length === 1 && pfade[0].startsWith(".trash/" + name.replace(/\.[^.]+$/, "")) ? v.dateien.get(pfade[0]) : null;
    return { pfade, sig: e ? new Uint8Array(e.inhalt).length + ":" + new Uint8Array(e.inhalt).slice(0, 4000).reduce((a, x) => (a * 31 + x) % 1e9, 7) : null,
      gleicherPfad: !!v.getAbstractFileByPath(b) };
  }, [info.bilder[0], trashVorher]);
  assert.equal(papierkorb.sig, vorher[0], "original moved to the trash unchanged: " + papierkorb.pfade.join());
  assert.equal(papierkorb.pfade.length, 1, "only the edited image is trashed: " + papierkorb.pfade.join());
  assert.ok(papierkorb.gleicherPfad, "new image saved under the same path");
  assert.equal(await page.evaluate(() => window.__systemTrash), true, "system trash requested");
  assert.equal(await page.evaluate(() => window.__app.vault.dateien.get("Native.md").inhalt), info.text, "note unchanged");
});

await check("Crop: whole image preselected, drag handles/move, apply, save - the vault file gets the cropped size", async () => {
  const pfad = await page.evaluate(() => window.__plugin.app.workspace.getLeavesOfType("op-bild-labeling-editor")[0].view.state.bilder[1].vaultPfad);
  const groesse = p => page.evaluate(async p => {
    const bmp = await createImageBitmap(new Blob([window.__app.vault.dateien.get(p).inhalt]));
    return [bmp.width, bmp.height];
  }, p);
  const vorher = await groesse(pfad);
  await page.evaluate(() => { const v = window.__plugin.app.workspace.getLeavesOfType("op-bild-labeling-editor")[0].view; v.state.bildAuswaehlen(v.state.bilder[1].id); });
  await knopf("Crop").click();
  const rechteck = () => page.evaluate(() => window.__plugin.app.workspace.getLeavesOfType("op-bild-labeling-editor")[0].view.zuschnittRechteck);
  assert.deepEqual(await rechteck(), { x: 0, y: 0, b: 1, h: 1 }, "whole image preselected");
  const box = await page.locator("canvas.opbl-canvas").boundingBox();
  const ziehen = async (x1, y1, x2, y2) => {
    await page.mouse.move(box.x + box.width * x1, box.y + box.height * y1);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * x2, box.y + box.height * y2, { steps: 4 });
    await page.mouse.up();
  };
  // corner dot bottom right, then top left corner, then nudge the right edge and back
  await ziehen(0.998, 0.998, 0.5, 0.6);
  await ziehen(0.002, 0.002, 0.1, 0.2);
  await page.locator("canvas.opbl-canvas").screenshot({ path: path.join(out, "zuschnitt-griffe.png") });
  await ziehen(0.3, 0.4, 0.4, 0.5); // inside: move the rectangle
  const r = await rechteck();
  assert.ok(Math.abs(r.x - 0.2) < 0.02 && Math.abs(r.y - 0.3) < 0.02 && Math.abs(r.b - 0.4) < 0.02 && Math.abs(r.h - 0.4) < 0.02, "handles + move: " + JSON.stringify(r));
  await ziehen(0.6, 0.5, 0.75, 0.5); // right edge rectangle: wider
  await ziehen(0.4, 0.7, 0.4, 0.8); // bottom edge: taller
  await page.screenshot({ path: path.join(out, "zuschnitt.png") });
  await knopf("Apply crop").click();
  const z = await page.evaluate(() => window.__plugin.app.workspace.getLeavesOfType("op-bild-labeling-editor")[0].view.state.bilder[1].zuschnitt);
  assert.ok(z && Math.abs(z.x - 0.2) < 0.02 && Math.abs(z.y - 0.3) < 0.02 && Math.abs(z.b - 0.55) < 0.02 && Math.abs(z.h - 0.5) < 0.02, "crop stored: " + JSON.stringify(z));
  await knopf("Save edited images").click();
  await page.waitForFunction(() => !window.__plugin.app.workspace.getLeavesOfType("op-bild-labeling-editor")[0].view.state.bilder[1].zuschnitt);
  const nachher = await groesse(pfad);
  assert.ok(Math.abs(nachher[0] - vorher[0] * 0.55) <= 3 && Math.abs(nachher[1] - vorher[1] / 2) <= 2, `${vorher} -> ${nachher}`);
});

await check("Arrow label: prompt after drawing, Esc/empty = arrow only, one undo step, back to Select after 3 s", async () => {
  await page.locator(".opbl-miniatur").nth(1).click({ position: { x: 40, y: 40 } });
  const anzahl = async () => (await st()).bilder[1].annotationen.length;
  const start = await anzahl();
  await knopf("Arrow").click();
  await canvasZiehen(0.3, 0.3, 0.6, 0.6); await modalEingabe("Ureter");
  let a = (await st()).bilder[1].annotationen.slice(start);
  assert.deepEqual(a.map(x => x.typ), ["pfeil", "text"], JSON.stringify(a));
  assert.equal(a[1].text, "Ureter");
  assert.equal(a[1].farbe, a[0].farbe, "label in arrow colour");
  assert.ok(a[1].pos[0] >= 0.6 && a[1].pos[1] >= 0.6 && a[1].pos[0] < 0.7 && a[1].pos[1] < 0.7, "label just beyond the tail: " + a[1].pos);
  assert.equal(await werkzeug(), "pfeil", "tool stays active right after the label");
  await page.locator(".opbl-canvas").screenshot({ path: path.join(out, "03-arrow-label.png") });
  // a second arrow within 3 s, cancelled with Esc and with an empty entry
  await canvasZiehen(0.8, 0.2, 0.6, 0.1); await modalEsc();
  await canvasZiehen(0.8, 0.8, 0.9, 0.5); await modalEingabe("   ");
  a = (await st()).bilder[1].annotationen.slice(start);
  assert.deepEqual(a.map(x => x.typ), ["pfeil", "text", "pfeil", "pfeil"], "no label after Esc / empty input");
  await page.evaluate(() => window.__app.workspace.getLeavesOfType("op-bild-labeling-editor")[0].view.contentEl.focus());
  await page.keyboard.press("Control+z"); await page.keyboard.press("Control+z"); await page.keyboard.press("Control+z");
  assert.equal(await anzahl(), start, "third undo removes arrow and label together");
  await page.keyboard.press("Control+Shift+z");
  assert.equal(await anzahl(), start + 2, "redo restores both");
  assert.equal(await werkzeug(), "pfeil");
  await page.waitForTimeout(3300);
  assert.equal(await werkzeug(), "auswahl", "switched back to Select");
  assert.ok(await page.locator(".opbl-wz-btn.is-active", { hasText: "Select" }).count(), "toolbar shows Select");
  // the timer does not override a tool chosen by hand
  await knopf("Arrow").click(); await canvasZiehen(0.1, 0.5, 0.2, 0.6); await modalEsc();
  await knopf("Star").click();
  await page.waitForTimeout(3300);
  assert.equal(await werkzeug(), "stern");
});

await check("No network access, no runtime errors", async () => {
  assert.deepEqual(netz.filter(u => !u.startsWith("blob:") && !u.startsWith("data:")), []);
  assert.deepEqual(konsolenFehler, []);
});

await browser.close();
console.log(fehler.length ? `\n${fehler.length} FAILED` : "\nAll integration tests passed.");
process.exit(fehler.length ? 1 : 0);

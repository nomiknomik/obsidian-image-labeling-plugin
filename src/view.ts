// Editor tab (ItemView): event handling, toolbar, form fields, buttons - no domain logic.

import { ItemView, Notice, TFile, WorkspaceLeaf } from "obsidian";
import type OpBildLabelingPlugin from "./main";
import { ProjektState } from "./state";
import { deckkraftAlt, zeichneAnnotation, zeichneBild, textPositionAmPfeil, textSchriftPx, trefferAnnotation, trefferPfeilEndpunkt } from "./renderer";
import { erzeugeMarkdown } from "./markdown";
import { sortierbarMachen } from "./sortable";
import { basisname, bildAusDatei, bildElementLaden, istBildDatei } from "./quelle";
import { bestaetigen, blockWaehlen, notizWaehlen, textAbfragen } from "./dialoge";
import { bloeckeFinden, eintraegeNormalisieren, GefundenerBlock, NormalisierterEintrag } from "./projektdaten";
import { speichern, speichernNativ, Ziel } from "./speichern";
import { bildLinksFinden, textBereichLesen } from "./nativ";
import { Annotation, Bild, FARBNAMEN, FARBPALETTE, PfeilAnnotation, Punkt, SortierModus, Werkzeug, Zuschnitt } from "./typen";
import { griffPositionen, griffTreffer, istVollbild, rechteckAusPunkten, rechteckZiehen, sichtbareGroesse, ZUSCHNITT_VOLL, ZuschnittGriff } from "./zuschnitt";

// Arrow tool: back to Select this long after the last arrow (and its label).
export const AUTO_AUSWAHL_MS = 3000;

export const VIEW_TYP = "op-bild-labeling-editor";
// Crop handles: dot radius in pixels and cursor classes per handle.
const ZUSCHNITT_GRIFF_RADIUS = 6;
const ZUSCHNITT_CURSOR_KLASSEN = ["nw", "n", "ne", "e", "se", "s", "sw", "w", "innen"].map(g => "opbl-griff-" + g);

// Only these files are adopted from a note's block (same rule as the file import).
const ISTBILD = /\.(png|jpe?g)$/i;

const WERKZEUGE: [Werkzeug, string][] = [
  ["auswahl", "Select"], ["pfeil", "Arrow"], ["stern", "Star"],
  ["asterisk", "Asterisk"], ["nummer", "Number"], ["text", "Text"],
];

export class OpBildView extends ItemView {
  state!: ProjektState;
  private urls = new Set<string>();
  private el: Record<string, HTMLElement> = {};
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D;
  private markdownManuell = false;
  private beschaeftigt = false;
  private leerHalten = false; // space held: drag moves elements regardless of the tool
  // Crop mode: id of the image being cropped and the rectangle drawn so far
  // (relative to the visible frame). Not persisted, only a view state.
  private zuschnittBildId: string | null = null;
  private zuschnittRechteck: Zuschnitt | null = null;
  private autoAuswahlTimer: number | null = null; // arrow tool -> Select after a pause

  constructor(leaf: WorkspaceLeaf, private plugin: OpBildLabelingPlugin) {
    super(leaf);
  }

  getViewType(): string { return VIEW_TYP; }
  getDisplayText(): string { return "Image Labeling"; }
  getIcon(): string { return "image-labeling"; }

  async onOpen(): Promise<void> {
    const e = this.plugin.einstellungen;
    this.state = new ProjektState(e.ui, ui => { e.ui = ui; void this.plugin.einstellungenSpeichern(); });
    this.state.exportOptionen.maxKante = e.maxKante;
    this.state.exportOptionen.qualitaet = e.qualitaet;
    this.aufbauen();
    this.state.beobachten(() => this.neuZeichnen());
    this.neuZeichnen();
  }

  async onClose(): Promise<void> {
    if (this.state?.schmutzig && this.state.bilder.length) {
      new Notice("Image Labeling: unsaved changes were discarded.");
    }
    this.autoAuswahlStoppen();
    this.urlsFreigeben();
  }

  private urlsFreigeben(): void {
    this.urls.forEach(u => URL.revokeObjectURL(u));
    this.urls.clear();
  }

  // ---------------------------------------------------------------- Aufbau
  private aufbauen(): void {
    const root = this.contentEl;
    root.empty();
    root.addClass("opbl-root");
    root.tabIndex = -1;

    // Kopfzeile
    const kopf = root.createDiv("opbl-kopf");
    const dateiInput = kopf.createEl("input", { type: "file", attr: { accept: "image/jpeg,image/png,.jpg,.jpeg,.png", multiple: "" } });
    dateiInput.hide();
    const btnLaden = kopf.createEl("button", { text: "Load images…", cls: "mod-cta" });
    btnLaden.title = "Pick images from any folder (also outside the vault)";
    btnLaden.onclick = () => dateiInput.click();
    dateiInput.onchange = () => {
      const dateien = Array.from(dateiInput.files || []);
      dateiInput.value = "";
      void this.dateienImportieren(dateien);
    };
    const btnAusNotiz = kopf.createEl("button", { text: "Load from note…" });
    btnAusNotiz.title = "Load the images of the current note (plain embeds or a saved image block)";
    btnAusNotiz.onclick = async () => {
      const datei = this.plugin.letzteMarkdownDatei();
      const bloecke = datei ? await bloeckeFinden(await this.app.vault.cachedRead(datei)) : [];
      if (datei && bloecke.length) { await this.ausNotizLaden(datei); return; }
      if (datei && bildLinksFinden(await this.app.vault.cachedRead(datei)).length) { await this.nativLaden(datei); return; }
      const gewaehlt = await notizWaehlen(this.app);
      if (gewaehlt) await this.notizOeffnen(gewaehlt);
    };
    const btnReset = kopf.createEl("button", { text: "Reset" });
    btnReset.title = "Discard all loaded images and annotations";
    btnReset.onclick = async () => {
      if (!this.state.bilder.length) return;
      if (await bestaetigen(this.app, "Reset", "Really discard all loaded images and annotations? This cannot be undone (images and notes already saved are kept).", "Discard")) {
        this.zuruecksetzen();
      }
    };
    this.el.status = kopf.createSpan("opbl-status");
    kopf.createDiv("opbl-fuellung");
    this.el.ziel = kopf.createSpan("opbl-ziel");
    kopf.createSpan({ cls: "opbl-version", text: "v" + this.plugin.manifest.version });

    const haupt = root.createDiv("opbl-haupt");

    // Filmstreifen
    const film = haupt.createDiv("opbl-filmstreifen");
    const sortLeiste = film.createDiv("opbl-sortier-leiste");
    sortLeiste.createEl("label", { text: "Sort by" });
    const sortSelect = sortLeiste.createEl("select", { cls: "dropdown" });
    ([["exif", "EXIF capture time"], ["dateiname", "File name"], ["dateidatum", "File date"], ["unsortiert", "Unsorted (as loaded)"]] as [SortierModus, string][])
      .forEach(([v, t]) => sortSelect.createEl("option", { value: v, text: t }));
    sortSelect.value = this.state.sortierModus;
    sortSelect.onchange = () => this.state.sortierModusSetzen(sortSelect.value as SortierModus);
    this.el.sortierung = sortSelect;
    this.el.filmLeer = film.createDiv({ cls: "opbl-film-leer", text: "Add images via \"Load images…\" or by dragging them in from Explorer/Finder." });
    this.el.film = film;
    sortierbarMachen(film, () => Array.from(film.querySelectorAll<HTMLElement>(".opbl-miniatur")), (v, n) => this.state.bildVerschieben(v, n));

    // Editor
    const editor = haupt.createDiv("opbl-editor");
    const ansicht = editor.createDiv("opbl-ansicht-leiste");
    ansicht.createEl("label", { text: "View width" });
    const breite = ansicht.createEl("input", { type: "range", attr: { min: "300", max: "2000", step: "50" } });
    breite.value = String(this.state.editorBreite);
    this.el.breiteWert = ansicht.createSpan({ cls: "opbl-breite-wert" });
    breite.oninput = () => this.state.editorBreiteSetzen(Number(breite.value));
    ansicht.createSpan({ cls: "opbl-dim", text: "(700 px = Obsidian note width)" });

    const wrapper = editor.createDiv("opbl-canvas-wrapper");
    this.canvas = wrapper.createEl("canvas", { cls: "opbl-canvas" });
    const ctx = this.canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas not available");
    this.ctx = ctx;
    this.el.leer = wrapper.createDiv({ cls: "opbl-leer-hinweis" });
    this.el.leer.createDiv({ text: "No image selected." });
    this.el.leer.createDiv({ text: "Load images on the left or drag them here." });

    const wz = editor.createDiv("opbl-werkzeugleiste");
    this.el.wz = wz;
    WERKZEUGE.forEach(([w, t]) => {
      const b = wz.createEl("button", { text: t, cls: "opbl-wz-btn", attr: { "data-werkzeug": w } });
      b.onclick = () => { this.autoAuswahlStoppen(); this.state.werkzeugSetzen(w); };
    });
    wz.createDiv("opbl-trenner");
    const swatches = wz.createSpan("opbl-swatches");
    FARBPALETTE.forEach((f, i) => {
      const s = swatches.createEl("button", { cls: `opbl-swatch opbl-farbe-${i}`, attr: { "data-farbe": f, "aria-label": FARBNAMEN[f] || f } });
      s.onclick = () => this.state.farbeSetzen(f);
    });
    this.el.swatches = swatches;
    wz.createDiv("opbl-trenner");
    const gLabel = wz.createEl("label", { cls: "opbl-groesse", text: "Size " });
    const groesse = gLabel.createEl("input", { type: "range", attr: { min: "0.4", max: "3", step: "0.1" } });
    groesse.value = String(this.state.neueGroesse);
    groesse.oninput = () => this.state.groesseSetzen(Number(groesse.value));
    this.el.groesse = groesse;
    const dLabel = wz.createEl("label", { cls: "opbl-groesse", text: "Opacity " });
    const deckkraft = dLabel.createEl("input", { type: "range", attr: { min: "10", max: "100", step: "5" } });
    const deckWert = dLabel.createSpan({ cls: "opbl-dim" });
    deckkraft.value = String(Math.round(this.state.neueDeckkraft * 100));
    deckkraft.oninput = () => this.state.deckkraftSetzen(Number(deckkraft.value) / 100);
    Object.assign(this.el, { deckkraft, deckWert });
    wz.createDiv("opbl-trenner");
    const btnLoeschen = wz.createEl("button", { text: "Delete" });
    btnLoeschen.title = "Delete selected annotation (Del)";
    btnLoeschen.onclick = () => this.auswahlLoeschen();
    const btnUndo = wz.createEl("button", { text: "⟲ Undo" });
    btnUndo.title = "Undo (Ctrl/Cmd+Z)";
    btnUndo.onclick = () => this.state.undo();
    const btnRedo = wz.createEl("button", { text: "⟳ Redo" });
    btnRedo.title = "Redo (Ctrl/Cmd+Shift+Z)";
    btnRedo.onclick = () => this.state.redo();
    Object.assign(this.el, { btnLoeschen, btnUndo, btnRedo });
    wz.createDiv("opbl-trenner");
    const btnCrop = wz.createEl("button", { text: "Crop" });
    btnCrop.title = "Crop the image: drag the handles at the corners and edges (or draw a new rectangle), then apply (Enter). Esc cancels.";
    btnCrop.onclick = () => this.zuschnittStarten();
    const btnCropOk = wz.createEl("button", { text: "Apply crop", cls: "mod-cta" });
    btnCropOk.onclick = () => this.zuschnittUebernehmen();
    const btnCropAbbruch = wz.createEl("button", { text: "Cancel" });
    btnCropAbbruch.onclick = () => this.zuschnittBeenden();
    const btnCropReset = wz.createEl("button", { text: "Remove crop" });
    btnCropReset.title = "Show the whole image again (only possible until the crop is saved)";
    btnCropReset.onclick = () => { const b = this.state.aktivesBild(); if (b) this.state.zuschnittZuruecksetzen(b.id); };
    Object.assign(this.el, { btnCrop, btnCropOk, btnCropAbbruch, btnCropReset });

    const felder = editor.createDiv("opbl-felder");
    const g1 = felder.createDiv("opbl-feld-gruppe");
    g1.createEl("label", { text: "Title" });
    const titel = g1.createEl("input", { type: "text", attr: { placeholder: "optional" } });
    titel.oninput = () => { const b = this.state.aktivesBild(); if (b) this.state.titelSetzen(b.id, titel.value); };
    const g2 = felder.createDiv("opbl-feld-gruppe");
    g2.createEl("label", { text: "Note" });
    const notiz = g2.createEl("textarea", { attr: { placeholder: "optional, multi-line" } });
    notiz.oninput = () => { const b = this.state.aktivesBild(); if (b) this.state.notizSetzen(b.id, notiz.value); };
    const g3 = felder.createDiv("opbl-feld-gruppe opbl-fussnoten-gruppe");
    g3.createEl("label", { text: "Footnotes (from number markers)" });
    this.el.fussnoten = g3.createDiv("opbl-fussnoten");
    Object.assign(this.el, { titel, notiz });

    // Ausgabe
    const ausgabe = root.createDiv("opbl-ausgabe");
    const opt = ausgabe.createDiv("opbl-export-optionen");
    this.el.opt = opt;
    const lk = opt.createEl("label", { text: "Long edge" });
    const maxKante = lk.createEl("select", { cls: "dropdown" });
    [["0", "Original"], ["3000", "3000 px"], ["2000", "2000 px"], ["1600", "1600 px"]].forEach(([v, t]) => maxKante.createEl("option", { value: v, text: t }));
    maxKante.onchange = () => { this.state.exportOptionen.maxKante = Number(maxKante.value); this.state.schmutzig = true; };
    const ql = opt.createEl("label", { text: "Quality " });
    const qualWert = ql.createSpan({ cls: "opbl-dim" });
    const qualitaet = ql.createEl("input", { type: "range", attr: { min: "0.7", max: "1", step: "0.01" } });
    qualitaet.oninput = () => { this.state.exportOptionen.qualitaet = Number(qualitaet.value); this.state.schmutzig = true; qualWert.setText(qualitaet.value); };
    const nt = opt.createEl("label", { text: "Note title (new note)" });
    nt.title = "File name (= title) of a NEW note. Empty = name pattern from the settings.";
    const notizTitel = nt.createEl("input", { type: "text", attr: { placeholder: "e.g. Appendectomy" } });
    notizTitel.oninput = () => this.state.notizTitelSetzen(notizTitel.value);
    const pl = opt.createEl("label", { text: "Prefix (optional)" });
    pl.title = "File names are today's date + optional prefix + running number, e.g. 2026-12-01_OP1_01.jpg. Original names are always replaced.";
    const praefix = pl.createEl("input", { type: "text", attr: { placeholder: "e.g. OP1" } });
    praefix.oninput = () => this.state.praefixSetzen(praefix.value);
    const en = opt.createEl("label", { text: "Custom file name" });
    en.title = "Replaces date and prefix with this name + running number (e.g. Appendectomy_01.jpg).";
    const eigenerName = en.createEl("input", { type: "text", attr: { placeholder: "e.g. Appendectomy" } });
    eigenerName.oninput = () => this.state.eigenerNameSetzen(eigenerName.value);
    this.el.namensVorschau = opt.createDiv("opbl-namens-vorschau");
    Object.assign(this.el, { maxKante, qualitaet, qualWert, praefix, eigenerName, notizTitel });

    const mdBereich = ausgabe.createDiv("opbl-markdown-bereich");
    this.el.mdBereich = mdBereich;
    const md = mdBereich.createEl("textarea", { cls: "opbl-markdown", attr: { placeholder: "Markdown appears here as soon as at least one image is active. Freely editable." } });
    md.oninput = () => (this.markdownManuell = true);
    this.el.markdown = md;
    const mdKnoepfe = mdBereich.createDiv("opbl-knopfreihe");
    const btnNeu = mdKnoepfe.createEl("button", { text: "Regenerate" });
    btnNeu.title = "Discards manual edits and regenerates the Markdown from titles, notes and numbers";
    btnNeu.onclick = () => { this.markdownManuell = false; this.markdownAktualisieren(); };
    this.el.mdHinweis = mdKnoepfe.createSpan({ cls: "opbl-dim" });

    const sp = ausgabe.createDiv("opbl-speichern");
    sp.createDiv({ cls: "opbl-speichern-titel", text: "Save to vault" });
    const btnUrsprung = sp.createEl("button", { cls: "mod-cta" });
    btnUrsprung.onclick = () => this.speichernNach("ursprung");
    const btnNeueNotiz = sp.createEl("button", { text: "As new note" });
    btnNeueNotiz.title = "Save the images and create a new note (from the template in the settings)";
    btnNeueNotiz.onclick = () => this.speichernNach("neu");
    const btnAktuell = sp.createEl("button", { text: "Into current note" });
    btnAktuell.onclick = () => this.speichernNach("aktuell");
    const btnWaehlen = sp.createEl("button", { text: "Into chosen note…" });
    btnWaehlen.title = "Save the images and insert the block at the end of a note you choose";
    btnWaehlen.onclick = () => this.speichernNach("waehlen");
    Object.assign(this.el, { btnUrsprung, btnNeueNotiz, btnAktuell, btnWaehlen });

    // Native-note mode: only edited images are replaced (original goes to the trash).
    const nativ = ausgabe.createDiv("opbl-speichern");
    const btnNativ = nativ.createEl("button", { text: "Save edited images", cls: "mod-cta" });
    btnNativ.title = "Replace only the edited images (same name, originals go to the system trash). The note is not changed.";
    btnNativ.onclick = () => void this.nativSpeichern();
    const textLabel = nativ.createEl("label", { cls: "opbl-dim" });
    const textBox = textLabel.createEl("input", { type: "checkbox" });
    textLabel.createSpan({ text: " Also write title, footnotes and note below the images" });
    textLabel.title = "Optional: inserts a small text region under each edited image in the note.";
    Object.assign(this.el, { nativBereich: nativ, btnNativ, textBox });

    this.canvasEreignisse();
    this.tastatur();
    this.dragDrop();
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.speicherKnoepfeAktualisieren()));
  }

  // ---------------------------------------------------------------- Import
  private async dateienImportieren(dateien: File[]): Promise<void> {
    const bilder = dateien.filter(istBildDatei);
    if (!bilder.length) return;
    this.status(`Loading ${bilder.length} image(s)…`);
    const neue: Bild[] = [];
    for (const f of bilder) {
      try {
        neue.push(await bildAusDatei(f, this.state.neueBildId(), this.urls));
      } catch {
        new Notice(`"${f.name}" could not be read.`);
      }
    }
    this.state.bilderHinzufuegen(neue);
    this.status("");
  }

  // ---------------------------------------------------------------- Laden aus Notiz
  async ausNotizLaden(datei: TFile, block?: GefundenerBlock): Promise<void> {
    if (!block) {
      const bloecke = await bloeckeFinden(await this.app.vault.read(datei));
      if (!bloecke.length) { new Notice(`No image block found in "${datei.basename}".`); return; }
      const gewaehlt = bloecke.length === 1 ? bloecke[0] : await blockWaehlen(this.app, bloecke);
      if (!gewaehlt) return;
      block = gewaehlt;
    }
    const daten = block.daten;
    if (!daten) { new Notice("The project data in this block is damaged and cannot be read."); return; }
    if (this.state.schmutzig && this.state.bilder.length &&
      !(await bestaetigen(this.app, "Replace project", "The current, unsaved project will be discarded.", "Discard"))) return;

    this.status("Loading project from note…");
    this.zuruecksetzen(false);
    const s = this.state;
    s.projektId = daten.projektId;
    s.datum = daten.datum;
    s.zielNotizPfad = datei.path;
    s.sortierModus = "unsortiert"; // keep the order of the note
    s.exportOptionen = { ...s.exportOptionen, ...daten.export };

    // The images are the files embedded in the note's block (in order). The
    // stored data only supplies title, note and footnote texts, matched by
    // the file name as it is now; old formats are matched by their saved path.
    const text = await this.app.vault.read(datei);
    const aktuell = (await bloeckeFinden(text)).find(x => x.projektId === daten.projektId);
    const innen = aktuell ? this.blockInhalt(text.slice(aktuell.start, aktuell.ende)) : "";
    const dateien: TFile[] = [];
    for (const m of innen.matchAll(/!\[\[([^\]|#]+)[^\]]*\]\]/g)) {
      const f = this.app.metadataCache.getFirstLinkpathDest(m[1].trim(), datei.path);
      if (f instanceof TFile && ISTBILD.test(f.name) && !dateien.includes(f)) dateien.push(f);
    }
    const eintraege = eintraegeNormalisieren(daten);
    if (!dateien.length) {
      // block without embeds (hand-edited): fall back to the stored names
      for (const e of eintraege) {
        const f = e.pfad ? this.app.vault.getAbstractFileByPath(e.pfad)
          : e.name ? this.app.metadataCache.getFirstLinkpathDest(e.name, datei.path) : null;
        if (f instanceof TFile && ISTBILD.test(f.name) && !dateien.includes(f)) dateien.push(f);
      }
    }
    const zuordnung = new Map<TFile, NormalisierterEintrag>();
    const vergeben = new Set<NormalisierterEintrag>();
    for (const f of dateien) {
      const e = eintraege.find(x => !vergeben.has(x) && (x.name === f.name || x.pfad === f.path));
      if (e) { zuordnung.set(f, e); vergeben.add(e); }
    }
    const offeneDateien = dateien.filter(f => !zuordnung.has(f));
    const offeneEintraege = eintraege.filter(e => !vergeben.has(e));
    if (offeneDateien.length === offeneEintraege.length) offeneDateien.forEach((f, i) => zuordnung.set(f, offeneEintraege[i]));

    let fehler = 0;
    for (const f of dateien) {
      const img = await bildElementLaden(new Blob([await this.app.vault.readBinary(f)], { type: /\.png$/i.test(f.name) ? "image/png" : "image/jpeg" }), this.urls).catch(() => null);
      if (!img) { fehler++; continue; }
      const e = zuordnung.get(f);
      s.bilder.push({
        id: s.neueBildId(), dateiname: f.name, exportBasisname: basisname(f.name), exportname: f.name,
        format: /\.png$/i.test(f.name) ? "png" : "jpeg", aufnahmezeit: null, hatExif: true, aktiv: true,
        titel: e?.titel ?? "", notiz: e?.notiz ?? "", annotationen: [], img,
        breite: img.naturalWidth, hoehe: img.naturalHeight, lastModifiedMs: f.stat.mtime, importReihenfolge: s.bilder.length + 1,
        vaultPfad: f.path, fussnoten: e?.fussnoten ?? [], ausVault: true,
        festerName: f.name, // the vault's current file name, whatever it is
      });
    }
    s.zaehlerNachLaden();
    s.aktivesBildId = s.bilder[0]?.id ?? null;
    s.schmutzig = false;
    s.exportnamenAktualisieren();

    // Markdown: steht in der Notiz etwas anderes als die automatische
    // Erzeugung (von Hand bearbeitet), wird der Notiztext uebernommen.
    const generiert = erzeugeMarkdown(s.bilder, this.plugin.einstellungen.markdownVorlage);
    // Compare without embed file names: notes saved by 0.1.x contain the old
    // names, which would wrongly count as hand-editing.
    const ohneNamen = (t: string) => t.trim().replace(/!\[\[[^\]]*\]\]/g, "![[]]");
    this.markdownManuell = !!innen && ohneNamen(innen) !== ohneNamen(generiert);
    if (this.markdownManuell) (this.el.markdown as HTMLTextAreaElement).value = innen;

    s.aendern();
    this.status("");
    const teile = [`Project loaded from "${datei.basename}": ${s.bilder.length} image(s)`];
    teile.push("Existing annotations are part of the saved images; new ones are drawn on top");
    if (fehler) teile.push(`${fehler} image(s) could not be loaded`);
    if (this.markdownManuell) teile.push("Markdown taken from the note (hand-edited)");
    new Notice(teile.join(". ") + ".", 8000);
  }

  // Opens a note: image block (project data) or plain embeds (native mode).
  async notizOeffnen(datei: TFile): Promise<void> {
    const text = await this.app.vault.read(datei);
    if ((await bloeckeFinden(text)).length) return this.ausNotizLaden(datei);
    if (bildLinksFinden(text).length) return this.nativLaden(datei);
    new Notice(`No images found in "${datei.basename}".`);
  }

  // Native mode: load ALL png/jpg files embedded anywhere in a plain note.
  async nativLaden(datei: TFile): Promise<void> {
    const text = await this.app.vault.read(datei);
    const dateien: TFile[] = [];
    for (const l of bildLinksFinden(text)) {
      const f = this.app.metadataCache.getFirstLinkpathDest(l, datei.path);
      if (f instanceof TFile && ISTBILD.test(f.name) && !dateien.includes(f)) dateien.push(f);
    }
    if (!dateien.length) { new Notice(`No images found in "${datei.basename}".`); return; }
    if (this.state.schmutzig && this.state.bilder.length &&
      !(await bestaetigen(this.app, "Replace project", "The current, unsaved project will be discarded.", "Discard"))) return;

    this.status("Loading images from note…");
    this.zuruecksetzen(false);
    const s = this.state;
    s.nativ = true;
    s.zielNotizPfad = datei.path;
    s.sortierModus = "unsortiert";
    let fehler = 0;
    for (const f of dateien) {
      const png = /\.png$/i.test(f.name);
      const img = await bildElementLaden(new Blob([await this.app.vault.readBinary(f)], { type: png ? "image/png" : "image/jpeg" }), this.urls).catch(() => null);
      if (!img) { fehler++; continue; }
      const t = textBereichLesen(text, f.name);
      s.bilder.push({
        id: s.neueBildId(), dateiname: f.name, exportBasisname: basisname(f.name), exportname: f.name,
        format: png ? "png" : "jpeg", aufnahmezeit: null, hatExif: true, aktiv: true,
        titel: t?.titel ?? "", notiz: t?.notiz ?? "", annotationen: [], img,
        breite: img.naturalWidth, hoehe: img.naturalHeight, lastModifiedMs: f.stat.mtime, importReihenfolge: s.bilder.length + 1,
        vaultPfad: f.path, fussnoten: t?.fussnoten ?? [], ausVault: true, festerName: f.name,
      });
    }
    s.zaehlerNachLaden();
    s.aktivesBildId = s.bilder[0]?.id ?? null;
    s.schmutzig = false;
    s.aendern();
    this.status("");
    new Notice(`${s.bilder.length} image(s) loaded from "${datei.basename}"` + (fehler ? `, ${fehler} could not be loaded` : "") + ". Only edited images are saved.", 6000);
  }

  private async nativSpeichern(): Promise<void> {
    if (this.beschaeftigt) return;
    const f = this.state.zielNotizPfad ? this.app.vault.getAbstractFileByPath(this.state.zielNotizPfad) : null;
    if (!(f instanceof TFile)) { new Notice("The source note no longer exists."); return; }
    this.beschaeftigt = true;
    try {
      const text = (this.el.textBox as HTMLInputElement).checked;
      const erg = await speichernNativ(this.app, this.state, f, text, t => this.status(t));
      await this.einbrennenAbschliessen(erg.neuEingebrannt);
      new Notice(`${erg.bilderGeschrieben} edited image(s) saved` + (erg.bilderUebersprungen ? `, ${erg.bilderUebersprungen} unchanged` : "") + ".");
    } catch (e) {
      console.error("Image Labeling: saving failed", e);
      new Notice("Saving failed: " + (e instanceof Error ? e.message : String(e)), 10000);
    } finally {
      this.beschaeftigt = false;
      this.status("");
      this.speicherKnoepfeAktualisieren();
    }
  }

  // Text between the start comment line and the end comment line
  // (the collapsed data element after the end comment is not part of it).
  private blockInhalt(block: string): string {
    const zeilen = block.split("\n");
    const ende = zeilen.findIndex((z, i) => i > 0 && z.startsWith("%%/op-bild-labeling"));
    return zeilen.slice(1, ende === -1 ? zeilen.length - 1 : ende).join("\n");
  }

  private zuruecksetzen(benachrichtigen = true): void {
    this.markdownManuell = false;
    (this.el.markdown as HTMLTextAreaElement).value = "";
    this.state.projektZuruecksetzen();
    this.state.sortierModus = this.plugin.einstellungen.ui.sortierModus; // reopening a note forces "unsorted"
    this.urlsFreigeben();
    if (benachrichtigen) this.status("");
  }

  // ---------------------------------------------------------------- Speichern
  private async speichernNach(art: "ursprung" | "neu" | "aktuell" | "waehlen"): Promise<void> {
    if (this.beschaeftigt) return;
    if (!this.state.bilder.some(b => b.aktiv)) { new Notice("No active image to save."); return; }
    let ziel: Ziel;
    if (art === "neu") ziel = { art: "neu" };
    else if (art === "ursprung") {
      const f = this.state.zielNotizPfad ? this.app.vault.getAbstractFileByPath(this.state.zielNotizPfad) : null;
      if (!(f instanceof TFile)) { new Notice("The source note no longer exists."); return; }
      ziel = { art: "notiz", datei: f, editor: this.plugin.offeneMarkdownView(f) };
    } else if (art === "aktuell") {
      const f = this.plugin.letzteMarkdownDatei();
      if (!f) { new Notice("No open note found. Open a note first or use \"Into chosen note…\"."); return; }
      ziel = { art: "notiz", datei: f, editor: this.plugin.offeneMarkdownView(f) };
    } else {
      const f = await notizWaehlen(this.app);
      if (!f) return;
      // Deliberately without editor: the block is appended (or replaced).
      ziel = { art: "notiz", datei: f, editor: null };
    }

    this.beschaeftigt = true;
    try {
      const md = (this.el.markdown as HTMLTextAreaElement).value;
      const erg = await speichern(this.app, this.state, this.plugin.einstellungen, md, ziel, t => this.status(t));
      if (this.markdownManuell) (this.el.markdown as HTMLTextAreaElement).value = erg.markdownFeld;
      await this.einbrennenAbschliessen(erg.neuEingebrannt);
      new Notice(`${erg.bilderGeschrieben} image(s) saved` +
        (erg.bilderUebersprungen ? `, ${erg.bilderUebersprungen} unchanged` : "") +
        ` → "${erg.notiz.basename}".`);
      if (art === "neu") await this.app.workspace.getLeaf("tab").openFile(erg.notiz);
    } catch (e) {
      console.error("Image Labeling: saving failed", e);
      new Notice("Saving failed: " + (e instanceof Error ? e.message : String(e)), 10000);
    } finally {
      this.beschaeftigt = false;
      this.status("");
      this.speicherKnoepfeAktualisieren();
    }
  }

  // Reopened images that just got new annotations burned in: the saved file
  // is now the image, so reload it and turn the markers into footnote texts.
  private async einbrennenAbschliessen(eintraege: { bild: Bild; annotationen: Annotation[] }[]): Promise<void> {
    for (const { bild: b, annotationen } of eintraege) {
      const f = b.vaultPfad ? this.app.vault.getAbstractFileByPath(b.vaultPfad) : null;
      const img = f instanceof TFile
        ? await bildElementLaden(new Blob([await this.app.vault.readBinary(f)], { type: b.format === "png" ? "image/png" : "image/jpeg" }), this.urls).catch(() => null)
        : null;
      // The burned-in markers are folded into footnote texts and removed even if
      // the reload failed - otherwise the next save would draw them twice.
      // Annotations added while saving were not rendered and stay editable.
      const ids = new Set(annotationen.map(a => a.id));
      b.fussnoten = [...b.fussnoten, ...annotationen.filter(a => a.typ === "nummer").map(a => a.text)];
      b.annotationen = b.annotationen.filter(a => !ids.has(a.id));
      delete b.zuschnitt; // the saved file is already cropped
      if (img) {
        URL.revokeObjectURL(b.img.src); this.urls.delete(b.img.src);
        b.img = img; b.breite = img.naturalWidth; b.hoehe = img.naturalHeight;
      } else {
        new Notice(`"${b.exportname}" was saved but could not be reloaded - reopen the note to continue editing it.`, 8000);
      }
    }
    if (eintraege.length) { this.state.undoStack = []; this.state.redoStack = []; }
    this.state.auswahlAnnotationId = null;
    this.state.aendern();
  }

  private speicherKnoepfeAktualisieren(): void {
    const ursprung = this.el.btnUrsprung;
    if (!ursprung) return;
    const nativ = this.state.nativ;
    this.el.nativBereich?.toggle(nativ);
    this.el.opt?.toggle(!nativ);
    this.el.mdBereich?.toggle(!nativ);
    ursprung.parentElement?.toggle(!nativ);
    if (nativ) {
      const n = this.app.vault.getAbstractFileByPath(this.state.zielNotizPfad ?? "");
      this.el.ziel.setText(n instanceof TFile ? `Native note: ${n.basename}` : "");
      (this.el.btnNativ as HTMLButtonElement).disabled = this.beschaeftigt ||
        !this.state.bilder.some(b => b.aktiv && (b.annotationen.length || b.zuschnitt || ((this.el.textBox as HTMLInputElement).checked && (b.titel.trim() || b.notiz.trim()))));
      return;
    }
    const pfad = this.state.zielNotizPfad;
    const datei = pfad ? this.app.vault.getAbstractFileByPath(pfad) : null;
    ursprung.toggle(datei instanceof TFile);
    if (datei instanceof TFile) {
      ursprung.setText(`Update in "${datei.basename}"`);
      ursprung.title = "Replace the images (originals go to the system trash) and the image block in this note";
    }
    const aktuell = this.plugin.letzteMarkdownDatei();
    this.el.btnAktuell.setText(aktuell ? `Into current note ("${aktuell.basename}")` : "Into current note");
    this.el.btnAktuell.title = "Save the images and insert the block at the cursor of the most recently opened note";
    (this.el.btnAktuell as HTMLButtonElement).disabled = !aktuell;
    const leer = !this.state.bilder.some(b => b.aktiv);
    [this.el.btnUrsprung, this.el.btnNeueNotiz, this.el.btnAktuell, this.el.btnWaehlen].forEach(b => {
      if (leer || this.beschaeftigt) (b as HTMLButtonElement).disabled = true;
      else if (b !== this.el.btnAktuell) (b as HTMLButtonElement).disabled = false;
    });
    this.el.ziel.setText(datei instanceof TFile ? `Linked to: ${datei.basename}` : "");
  }

  // ---------------------------------------------------------------- Neuzeichnen
  private neuZeichnen(): void {
    if (this.zuschnittBildId && this.zuschnittBildId !== this.state.aktivesBildId) {
      this.zuschnittBildId = null; this.zuschnittRechteck = null; this.status("");
    }
    this.filmstreifenZeichnen();
    this.editorZeichnen();
    this.felderAktualisieren();
    this.werkzeugleisteAktualisieren();
    this.markdownAktualisieren();
    this.optionenAktualisieren();
    this.speicherKnoepfeAktualisieren();
  }

  private status(t: string): void { this.el.status?.setText(t); }

  private filmstreifenZeichnen(): void {
    const film = this.el.film;
    const scroll = film.scrollTop; // Neuaufbau setzt scrollTop sonst auf 0
    film.querySelectorAll(".opbl-miniatur").forEach(el => el.remove());
    this.el.filmLeer.toggle(this.state.bilder.length === 0);
    this.state.bilder.forEach((b, index) => {
      const el = film.createDiv("opbl-miniatur");
      el.toggleClass("is-active", b.id === this.state.aktivesBildId);
      el.toggleClass("opbl-abgewaehlt", !b.aktiv);
      el.dataset.bildId = b.id;
      const img = el.createEl("img", { attr: { alt: b.dateiname, draggable: "false" } });
      img.src = b.img.src;
      img.draggable = false;
      const zeile = el.createDiv("opbl-miniatur-zeile");
      const cb = zeile.createEl("input", { type: "checkbox" });
      cb.checked = b.aktiv;
      cb.title = "Deselected images are not saved and do not appear in the Markdown";
      cb.addEventListener("click", ev => { ev.stopPropagation(); this.state.bildAktivToggeln(b.id); });
      zeile.createSpan({ cls: "opbl-miniatur-index", text: String(index + 1) });
      if (!b.hatExif) zeile.createSpan({ cls: "opbl-warnung", text: "⚠", attr: { title: "No EXIF timestamp, sorted by file date/name" } });
      el.title = b.dateiname;
      el.addEventListener("click", ev => {
        if ((ev.target as HTMLElement).tagName === "INPUT") return;
        this.state.bildAuswaehlen(b.id);
      });
    });
    film.scrollTop = scroll;
  }

  private editorZeichnen(): void {
    const b = this.state.aktivesBild();
    const c = this.canvas;
    this.el.breiteWert.setText(this.state.editorBreite + " px");
    if (!b) {
      c.width = 10; c.height = 10;
      c.hide();
      this.el.leer.show();
      return;
    }
    c.show();
    this.el.leer.hide();
    // Darstellungsbreite frei waehlbar, nach oben durch die native Breite gedeckelt.
    const g = sichtbareGroesse(b); // cropped size
    const zielBreite = Math.max(10, Math.round(Math.min(this.state.editorBreite, g.breite)));
    const zielHoehe = Math.max(10, Math.round(zielBreite / (g.breite / g.hoehe)));
    c.width = zielBreite;
    c.height = zielHoehe;
    zeichneBild(this.ctx, b, zielBreite, zielHoehe);
    if (this.zuschnittBildId === b.id) this.zuschnittMarkieren(zielBreite, zielHoehe);
    else this.auswahlMarkieren(b, zielBreite, zielHoehe);
    c.toggleClass("opbl-werkzeug-auswahl", this.state.werkzeug === "auswahl" && this.zuschnittBildId !== b.id);
    c.toggleClass("opbl-zuschnitt-modus", this.zuschnittBildId === b.id);
    if (this.zuschnittBildId !== b.id) for (const k of ZUSCHNITT_CURSOR_KLASSEN) c.removeClass(k);
  }

  // Crop mode: darken everything outside the rectangle (view only).
  private zuschnittMarkieren(w: number, h: number): void {
    const r = this.zuschnittRechteck;
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,0.5)";
    if (!r) { ctx.fillRect(0, 0, w, h); ctx.restore(); return; }
    const x = r.x * w, y = r.y * h, rb = r.b * w, rh = r.h * h;
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.rect(x, y, rb, rh);
    ctx.fill("evenodd");
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = "rgba(255,255,255,0.95)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, rb, rh);
    // Handles: dots at the corners, small rectangles at the edge middles.
    // Kept fully on the canvas so they stay visible when the rectangle
    // covers the whole image.
    ctx.setLineDash([]);
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "rgba(0,0,0,0.75)";
    ctx.lineWidth = 1.5;
    const rad = ZUSCHNITT_GRIFF_RADIUS, lang = 16, kurz = 6;
    const innen = (v: number, max: number, rand: number) => Math.min(max - rand, Math.max(rand, v));
    for (const [griff, p] of Object.entries(griffPositionen(r))) {
      if (griff.length === 2) { // corner
        const gx = innen(p[0] * w, w, rad + 1), gy = innen(p[1] * h, h, rad + 1);
        ctx.beginPath();
        ctx.arc(gx, gy, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        const waagrecht = griff === "n" || griff === "s";
        const gb = waagrecht ? lang : kurz, gh = waagrecht ? kurz : lang;
        const gx = innen(p[0] * w, w, gb / 2 + 1) - gb / 2, gy = innen(p[1] * h, h, gh / 2 + 1) - gh / 2;
        ctx.fillRect(gx, gy, gb, gh);
        ctx.strokeRect(gx, gy, gb, gh);
      }
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- Crop
  private zuschnittStarten(): void {
    const b = this.state.aktivesBild();
    if (!b) return;
    this.autoAuswahlStoppen(); // no tool switch while cropping
    this.zuschnittBildId = b.id;
    this.zuschnittRechteck = { ...ZUSCHNITT_VOLL }; // start with the whole image
    this.state.annotationAuswaehlen(null);
    this.status("Crop: drag the handles at the corners and edges (or drag inside to move), then apply (Enter). Esc cancels.");
    this.neuZeichnen();
  }

  private zuschnittBeenden(): void {
    if (!this.zuschnittBildId) return;
    this.zuschnittBildId = null;
    this.zuschnittRechteck = null;
    this.status("");
    this.neuZeichnen();
  }

  private zuschnittUebernehmen(): void {
    const id = this.zuschnittBildId, r = this.zuschnittRechteck;
    if (!id || !r) return;
    this.zuschnittBildId = null;
    this.zuschnittRechteck = null;
    this.status("");
    if (istVollbild(r)) { this.neuZeichnen(); return; } // nothing to crop
    const entfernt = this.state.zuschnittAnwenden(id, r);
    if (entfernt) new Notice(`${entfernt} annotation(s) outside the crop were removed (undo restores them).`);
  }

  // Dezente Markierung der ausgewaehlten Annotation (nur Ansicht, nie Export).
  private auswahlMarkieren(b: Bild, w: number, h: number): void {
    const a = this.state.aktiveAnnotation();
    if (!a) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = "rgba(76,154,255,0.95)";
    ctx.lineWidth = 1.5;
    const r = 9;
    const punkte: Punkt[] = a.typ === "pfeil" ? [a.von, a.nach] : [a.pos];
    punkte.forEach(p => {
      ctx.beginPath();
      ctx.arc(p[0] * w, p[1] * h, r, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.restore();
  }

  private felderAktualisieren(): void {
    const b = this.state.aktivesBild();
    const titel = this.el.titel as HTMLInputElement;
    const notiz = this.el.notiz as HTMLTextAreaElement;
    titel.disabled = notiz.disabled = !b;
    if (activeDocument.activeElement !== titel) titel.value = b ? b.titel : "";
    if (activeDocument.activeElement !== notiz) notiz.value = b ? b.notiz : "";
    const fn = this.el.fussnoten;
    fn.empty();
    if (!b) return;
    const texte = [...b.fussnoten, ...b.annotationen.filter(a => a.typ === "nummer").map(a => (a as { text?: string }).text || "(no text)")];
    if (!texte.length) { fn.setText("No number markers set."); return; }
    const ol = fn.createEl("ol");
    texte.forEach(t => ol.createEl("li", { text: t || "(no text)" }));
  }

  private werkzeugleisteAktualisieren(): void {
    this.el.wz.querySelectorAll<HTMLButtonElement>(".opbl-wz-btn").forEach(btn => {
      btn.toggleClass("is-active", btn.dataset.werkzeug === this.state.werkzeug);
    });
    this.el.swatches.querySelectorAll<HTMLElement>(".opbl-swatch").forEach(s => s.toggleClass("is-active", s.dataset.farbe === this.state.farbe));
    const g = this.el.groesse as HTMLInputElement;
    if (activeDocument.activeElement !== g) g.value = String(this.state.neueGroesse);
    const dk = this.el.deckkraft as HTMLInputElement;
    if (activeDocument.activeElement !== dk) dk.value = String(Math.round(this.state.neueDeckkraft * 100));
    this.el.deckWert.setText(Math.round(this.state.neueDeckkraft * 100) + "%");
    (this.el.btnLoeschen as HTMLButtonElement).disabled = !this.state.auswahlAnnotationId;
    (this.el.btnUndo as HTMLButtonElement).disabled = this.state.undoStack.length === 0;
    (this.el.btnRedo as HTMLButtonElement).disabled = this.state.redoStack.length === 0;
    const b = this.state.aktivesBild();
    const modus = !!b && this.zuschnittBildId === b.id;
    this.el.btnCrop.toggle(!modus);
    this.el.btnCropReset.toggle(!modus && !!b?.zuschnitt);
    this.el.btnCropOk.toggle(modus);
    this.el.btnCropAbbruch.toggle(modus);
    (this.el.btnCrop as HTMLButtonElement).disabled = !b;
    (this.el.btnCropOk as HTMLButtonElement).disabled = !this.zuschnittRechteck;
  }

  // Frei editierbar: nach der ersten Handbearbeitung keine automatische
  // Neuerzeugung mehr, bis "Neu erzeugen" geklickt wird.
  private markdownAktualisieren(): void {
    const feld = this.el.markdown as HTMLTextAreaElement;
    if (!this.markdownManuell) feld.value = erzeugeMarkdown(this.state.bilder, this.plugin.einstellungen.markdownVorlage);
    this.el.mdHinweis.setText(this.markdownManuell ? "Edited by hand - no longer updated automatically." : "");
  }

  private optionenAktualisieren(): void {
    const o = this.state.exportOptionen;
    const setze = (el: HTMLElement, wert: string) => {
      const i = el as HTMLInputElement;
      if (activeDocument.activeElement !== i && i.value !== wert) i.value = wert;
    };
    setze(this.el.sortierung, this.state.sortierModus);
    setze(this.el.maxKante, String(o.maxKante || 0));
    setze(this.el.qualitaet, String(o.qualitaet));
    this.el.qualWert.setText(String(o.qualitaet));
    setze(this.el.praefix, o.praefix || "");
    setze(this.el.eigenerName, o.eigenerName || "");
    setze(this.el.notizTitel, o.notizTitel || "");
    const erstes = this.state.bilder.find(b => b.aktiv);
    this.el.namensVorschau.setText(erstes ? `Example: ${erstes.exportname}` : "");
  }

  // ---------------------------------------------------------------- Canvas
  private canvasEreignisse(): void {
    const canvas = this.canvas;
    let ziehStart: Punkt | null = null;
    let neueAnnotation: Annotation | null = null;
    let bewegt: { annotation: Annotation; modus: "von" | "nach" | "ganz"; startPos?: Punkt; orig: Annotation } | null = null;
    // Crop drag: handle (or "neu" = draw a new rectangle), start point, rectangle at drag start.
    let zuschnittZug: { griff: ZuschnittGriff | "neu"; start: Punkt; orig: Zuschnitt | null } | null = null;
    const griffUnter = (pos: Punkt): ZuschnittGriff | null => {
      const r = this.zuschnittRechteck;
      if (!r) return null;
      const box = canvas.getBoundingClientRect();
      const tol = ZUSCHNITT_GRIFF_RADIUS + 5; // pixels
      return griffTreffer(r, pos, tol / Math.max(1, box.width), tol / Math.max(1, box.height));
    };
    const zuschnittCursor = (g: ZuschnittGriff | "neu" | null) => {
      for (const k of ZUSCHNITT_CURSOR_KLASSEN) canvas.removeClass(k);
      if (g && g !== "neu") canvas.addClass("opbl-griff-" + g);
    };

    const relPos = (ev: MouseEvent): Punkt => {
      const r = canvas.getBoundingClientRect();
      return [
        Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)),
        Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)),
      ];
    };

    this.registerDomEvent(canvas, "pointerdown", async (ev: PointerEvent) => {
      const b = this.state.aktivesBild();
      if (!b || ev.button !== 0) return;
      this.autoAuswahlStoppen(); // still drawing: no automatic switch to Select
      this.contentEl.focus({ preventScroll: true });
      const pos = relPos(ev);
      const s = this.state;

      if (this.zuschnittBildId === b.id) {
        canvas.setPointerCapture(ev.pointerId);
        const r = this.zuschnittRechteck;
        let griff: ZuschnittGriff | "neu" = griffUnter(pos) ?? "neu";
        // Moving a rectangle that covers the whole image is pointless: draw a new one instead.
        if (griff === "innen" && r && istVollbild(r)) griff = "neu";
        zuschnittZug = { griff, start: pos, orig: r ? { ...r } : null };
        zuschnittCursor(griff);
        return;
      }

      if (s.werkzeug === "auswahl" || this.leerHalten) {
        canvas.setPointerCapture(ev.pointerId);
        canvas.addClass("opbl-verschiebt");
        // Bei ausgewaehltem Pfeil zuerst pruefen, ob ein Ende gegriffen wurde
        // (Richtung aendern statt ganzen Pfeil verschieben).
        const aktiverPfeil = b.annotationen.find(a => a.id === s.auswahlAnnotationId && a.typ === "pfeil");
        const ende = aktiverPfeil ? trefferPfeilEndpunkt(aktiverPfeil, pos) : null;
        if (aktiverPfeil && ende) {
          s.beginneZiehGeste();
          bewegt = { annotation: aktiverPfeil, modus: ende, orig: structuredClone(aktiverPfeil) };
          return;
        }
        const treffer = [...b.annotationen].reverse().find(a => trefferAnnotation(a, pos));
        if (treffer) {
          s.farbe = treffer.farbe;
          s.neueGroesse = treffer.typ === "pfeil" ? treffer.staerke ?? 1 : treffer.groesse ?? 1;
          s.neueDeckkraft = treffer.deckkraft ?? deckkraftAlt(treffer);
          s.annotationAuswaehlen(treffer.id);
          s.beginneZiehGeste();
          bewegt = { annotation: treffer, modus: "ganz", startPos: pos, orig: structuredClone(treffer) };
        } else {
          s.annotationAuswaehlen(null);
        }
        return;
      }

      if (s.werkzeug === "pfeil") {
        canvas.setPointerCapture(ev.pointerId);
        ziehStart = pos;
        // The arrow tip sits at the first click; dragging pulls out the tail.
        neueAnnotation = { typ: "pfeil", id: s.neueAnnotationId(), von: pos, nach: pos, farbe: s.farbe, staerke: s.neueGroesse, deckkraft: s.neueDeckkraft };
      } else if (s.werkzeug === "stern" || s.werkzeug === "asterisk") {
        canvas.setPointerCapture(ev.pointerId);
        ziehStart = pos;
        neueAnnotation = { typ: s.werkzeug, id: s.neueAnnotationId(), pos, farbe: s.farbe, groesse: s.neueGroesse, deckkraft: s.neueDeckkraft };
      } else if (s.werkzeug === "nummer") {
        // Werkzeug bleibt aktiv - mehrere Strukturen hintereinander beschriften.
        const text = await textAbfragen(this.app, "Label of the structure");
        if (text === null) return;
        const anzahl = b.annotationen.filter(a => a.typ === "nummer").length;
        s.annotationHinzufuegen(b.id, { typ: "nummer", id: s.neueAnnotationId(), pos, nummer: anzahl + 1, farbe: s.farbe, text, groesse: s.neueGroesse, deckkraft: s.neueDeckkraft });
      } else if (s.werkzeug === "text") {
        const text = await textAbfragen(this.app, "Text");
        if (text) s.annotationHinzufuegen(b.id, { typ: "text", id: s.neueAnnotationId(), pos, text, farbe: s.farbe, groesse: s.neueGroesse, deckkraft: s.neueDeckkraft });
      }
    });

    this.registerDomEvent(canvas, "pointermove", (ev: PointerEvent) => {
      const b = this.state.aktivesBild();
      if (!b) return;
      const pos = relPos(ev);
      if (zuschnittZug) {
        const { griff, start, orig } = zuschnittZug;
        this.zuschnittRechteck = griff === "neu" || !orig
          ? rechteckAusPunkten(start, pos) ?? orig
          : rechteckZiehen(orig, griff, pos[0] - start[0], pos[1] - start[1]);
        this.editorZeichnen();
        this.werkzeugleisteAktualisieren();
        return;
      }
      if (this.zuschnittBildId === b.id) { zuschnittCursor(griffUnter(pos)); return; }
      if (bewegt) {
        const { modus, orig } = bewegt;
        let akt: Partial<Annotation>;
        if (modus === "von") akt = { von: pos };
        else if (modus === "nach") akt = { nach: pos };
        else {
          const start: Punkt = bewegt.startPos ?? pos;
          const dx = pos[0] - start[0];
          const dy = pos[1] - start[1];
          akt = orig.typ === "pfeil"
            ? { von: [orig.von[0] + dx, orig.von[1] + dy], nach: [orig.nach[0] + dx, orig.nach[1] + dy] }
            : { pos: [orig.pos[0] + dx, orig.pos[1] + dy] };
        }
        this.state.annotationAktualisieren(b.id, bewegt.annotation.id, akt);
        return;
      }
      if (neueAnnotation && neueAnnotation.typ === "pfeil") {
        neueAnnotation.von = pos;
        this.vorschau(b, neueAnnotation);
      } else if (neueAnnotation && ziehStart && (neueAnnotation.typ === "stern" || neueAnnotation.typ === "asterisk")) {
        const d = Math.hypot(pos[0] - ziehStart[0], pos[1] - ziehStart[1]);
        neueAnnotation.groesse = Math.max(0.4, this.state.neueGroesse + d * 12);
        this.vorschau(b, neueAnnotation);
      }
    });

    this.registerDomEvent(canvas, "pointerup", async (ev: PointerEvent) => {
      const b = this.state.aktivesBild();
      if (canvas.hasPointerCapture(ev.pointerId)) canvas.releasePointerCapture(ev.pointerId);
      canvas.removeClass("opbl-verschiebt");
      if (zuschnittZug) {
        zuschnittZug = null;
        this.werkzeugleisteAktualisieren();
        return;
      }
      if (bewegt) {
        bewegt = null;
      } else if (neueAnnotation && b) {
        const a = neueAnnotation;
        neueAnnotation = null;
        ziehStart = null;
        const lang = a.typ !== "pfeil" || Math.hypot(a.nach[0] - a.von[0], a.nach[1] - a.von[1]) > 0.005;
        if (lang) this.state.annotationHinzufuegen(b.id, a);
        else this.neuZeichnen();
        if (lang && a.typ === "pfeil") await this.pfeilBeschriften(b, a);
      }
      neueAnnotation = null;
      ziehStart = null;
    });

    this.registerDomEvent(canvas, "dblclick", async (ev: MouseEvent) => {
      const b = this.state.aktivesBild();
      if (!b || this.state.werkzeug !== "auswahl" || this.zuschnittBildId) return;
      const pos = relPos(ev);
      const treffer = [...b.annotationen].reverse().find(a => trefferAnnotation(a, pos));
      if (!treffer) return;
      if (treffer.typ === "text" || treffer.typ === "nummer") {
        const neu = await textAbfragen(this.app, treffer.typ === "text" ? "Edit text" : "Edit label", treffer.text);
        if (neu !== null) {
          this.state.beginneZiehGeste();
          this.state.annotationAktualisieren(b.id, treffer.id, { text: neu });
        }
      } else if (treffer.typ === "pfeil") {
        // Doppelklick auf den Schaft kehrt die Richtung um.
        this.state.beginneZiehGeste();
        this.state.annotationAktualisieren(b.id, treffer.id, { von: treffer.nach, nach: treffer.von });
      }
    });
  }

  // After drawing an arrow: ask for a label (Esc / empty = arrow only). The
  // label is a normal text annotation beyond the tail, so it can be moved and
  // edited on its own; one undo removes arrow and label together. Then the
  // tool switches back to Select after a short pause.
  private async pfeilBeschriften(b: Bild, pfeil: PfeilAnnotation): Promise<void> {
    const text = ((await textAbfragen(this.app, "Arrow label (optional)")) ?? "").trim();
    const s = this.state;
    if (text && b.annotationen.some(a => a.id === pfeil.id)) {
      const c = this.canvas;
      const groesse = s.neueGroesse;
      const px = textSchriftPx(c.width / 250, groesse);
      this.ctx.save();
      this.ctx.font = `${px}px sans-serif`;
      const breite = this.ctx.measureText(text).width / c.width;
      this.ctx.restore();
      const abstand: [number, number] = [px * 0.6 / c.width, px * 0.6 / c.height];
      const pos = textPositionAmPfeil(pfeil.von, pfeil.nach, breite, px * 1.15 / c.height, abstand);
      s.annotationHinzufuegen(b.id, { typ: "text", id: s.neueAnnotationId(), pos, text, farbe: pfeil.farbe, groesse, deckkraft: pfeil.deckkraft }, false);
    }
    this.autoAuswahlStarten();
  }

  private autoAuswahlStarten(): void {
    this.autoAuswahlStoppen();
    this.autoAuswahlTimer = window.setTimeout(() => {
      this.autoAuswahlTimer = null;
      if (this.state.werkzeug === "pfeil") this.state.werkzeugSetzen("auswahl");
    }, AUTO_AUSWAHL_MS);
  }

  private autoAuswahlStoppen(): void {
    if (this.autoAuswahlTimer !== null) window.clearTimeout(this.autoAuswahlTimer);
    this.autoAuswahlTimer = null;
  }

  private vorschau(b: Bild, a: Annotation): void {
    const c = this.canvas;
    zeichneBild(this.ctx, b, c.width, c.height);
    zeichneAnnotation(this.ctx, a, c.width / 250, c.width, c.height);
  }

  private auswahlLoeschen(): void {
    const b = this.state.aktivesBild();
    if (b && this.state.auswahlAnnotationId) this.state.annotationLoeschen(b.id, this.state.auswahlAnnotationId);
  }

  private leerSetzen(an: boolean): void {
    if (this.leerHalten === an) return;
    this.leerHalten = an;
    this.canvas.toggleClass("opbl-verschiebe-modus", an);
  }

  private tastatur(): void {
    // Holding space: elements can be dragged (the cursor turns into a hand).
    this.registerDomEvent(this.contentEl, "keyup", (ev: KeyboardEvent) => { if (ev.code === "Space") this.leerSetzen(false); });
    this.registerDomEvent(this.contentEl, "focusout", (ev: FocusEvent) => { if (!this.contentEl.contains(ev.relatedTarget as Node | null)) this.leerSetzen(false); });
    this.registerDomEvent(this.contentEl, "keydown", (ev: KeyboardEvent) => {
      const tag = ((ev.target as HTMLElement).tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      if (this.zuschnittBildId && (ev.key === "Enter" || ev.key === "Escape")) {
        ev.preventDefault();
        if (ev.key === "Enter") this.zuschnittUebernehmen(); else this.zuschnittBeenden();
        return;
      }
      if (ev.code === "Space") { ev.preventDefault(); this.leerSetzen(true); return; }
      const mod = ev.ctrlKey || ev.metaKey;
      if (mod && ev.key.toLowerCase() === "z") {
        ev.preventDefault();
        if (ev.shiftKey) this.state.redo(); else this.state.undo();
      } else if (mod && ev.key.toLowerCase() === "y") {
        ev.preventDefault();
        this.state.redo();
      } else if ((ev.key === "Delete" || ev.key === "Backspace") && this.state.auswahlAnnotationId) {
        ev.preventDefault();
        this.auswahlLoeschen();
      }
    });
  }

  // Bilder aus Explorer/Finder in den Tab ziehen (nicht in den Vault kopieren).
  private dragDrop(): void {
    const root = this.contentEl;
    this.registerDomEvent(root, "dragover", (ev: DragEvent) => {
      if (!ev.dataTransfer?.types.includes("Files")) return;
      ev.preventDefault();
      ev.stopPropagation();
      ev.dataTransfer.dropEffect = "copy";
      this.el.film.addClass("opbl-drop-aktiv");
    });
    this.registerDomEvent(root, "dragleave", (ev: DragEvent) => {
      if (!ev.relatedTarget || !root.contains(ev.relatedTarget as Node)) this.el.film.removeClass("opbl-drop-aktiv");
    });
    this.registerDomEvent(root, "drop", (ev: DragEvent) => {
      this.el.film.removeClass("opbl-drop-aktiv");
      const dateien = Array.from(ev.dataTransfer?.files || []);
      if (!dateien.length) return;
      ev.preventDefault();
      ev.stopPropagation();
      void this.dateienImportieren(dateien);
    });
  }
}

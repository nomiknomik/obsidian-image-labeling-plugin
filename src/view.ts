// Editor-Tab (ItemView). Entspricht dem UI-Block von index.html: Ereignis-
// behandlung, Werkzeugleiste, Formularfelder, Knoepfe - ohne Fachlogik.

import { ItemView, Notice, TFile, WorkspaceLeaf } from "obsidian";
import type OpBildLabelingPlugin from "./main";
import { ProjektState } from "./state";
import { zeichneAnnotation, zeichneBild, trefferAnnotation, trefferPfeilEndpunkt } from "./renderer";
import { erzeugeMarkdown } from "./markdown";
import { sortierbarMachen } from "./sortable";
import { bildAusDatei, bildElementLaden, istBildDatei, platzhalterBild } from "./quelle";
import { bestaetigen, blockWaehlen, notizWaehlen, textAbfragen } from "./dialoge";
import { bloeckeFinden, GefundenerBlock } from "./projektdaten";
import { speichern, Ziel } from "./speichern";
import { Annotation, Bild, FARBNAMEN, FARBPALETTE, Punkt, SortierModus, Werkzeug } from "./typen";

export const VIEW_TYP = "op-bild-labeling-editor";

const WERKZEUGE: [Werkzeug, string][] = [
  ["auswahl", "Auswahl"], ["pfeil", "Pfeil"], ["stern", "Stern"],
  ["asterisk", "Asterisk"], ["nummer", "Nummer"], ["text", "Text"],
];

export class OpBildView extends ItemView {
  state!: ProjektState;
  private urls = new Set<string>();
  private el: Record<string, HTMLElement> = {};
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D;
  private markdownManuell = false;
  private beschaeftigt = false;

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
      new Notice("Image Labeling: ungespeicherte Änderungen wurden verworfen.");
    }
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
    const btnLaden = kopf.createEl("button", { text: "Bilder laden…", cls: "mod-cta" });
    btnLaden.title = "Bilder aus einem beliebigen Ordner (auch außerhalb des Vaults) auswählen";
    btnLaden.onclick = () => { this.dateiAuswahlModus = "import"; dateiInput.click(); };
    dateiInput.onchange = () => {
      const dateien = Array.from(dateiInput.files || []);
      dateiInput.value = "";
      if (this.dateiAuswahlModus === "originale") void this.originaleZuordnen(dateien).then(z => { if (!z.size) new Notice("Keine passenden Dateinamen gefunden."); });
      else void this.dateienImportieren(dateien);
    };
    const btnOriginale = kopf.createEl("button", { text: "Originale suchen…" });
    btnOriginale.title = "Originalbilder nach dem Wiederöffnen per Dateiname zuordnen, um die Annotationen zu bearbeiten";
    btnOriginale.onclick = () => { this.dateiAuswahlModus = "originale"; dateiInput.click(); };
    this.el.btnOriginale = btnOriginale;
    const btnAusNotiz = kopf.createEl("button", { text: "Aus Notiz laden…" });
    btnAusNotiz.title = "Einen früher gespeicherten Bilderblock aus einer Notiz wieder öffnen";
    btnAusNotiz.onclick = async () => {
      const datei = this.plugin.letzteMarkdownDatei();
      const bloecke = datei ? await bloeckeFinden(await this.app.vault.cachedRead(datei)) : [];
      if (datei && bloecke.length) { await this.ausNotizLaden(datei); return; }
      const gewaehlt = await notizWaehlen(this.app);
      if (gewaehlt) await this.ausNotizLaden(gewaehlt);
    };
    const btnReset = kopf.createEl("button", { text: "Zurücksetzen" });
    btnReset.title = "Alle geladenen Bilder und Annotationen verwerfen";
    btnReset.onclick = async () => {
      if (!this.state.bilder.length) return;
      if (await bestaetigen(this.app, "Zurücksetzen", "Alle geladenen Bilder und Annotationen wirklich verwerfen? Nicht widerruflich (bereits gespeicherte Bilder und Notizen bleiben erhalten).", "Verwerfen")) {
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
    sortLeiste.createEl("label", { text: "Sortierung" });
    const sortSelect = sortLeiste.createEl("select", { cls: "dropdown" });
    ([["exif", "EXIF-Aufnahmezeit"], ["dateiname", "Dateiname"], ["dateidatum", "Dateidatum"], ["unsortiert", "Unsortiert (wie geladen)"]] as [SortierModus, string][])
      .forEach(([v, t]) => sortSelect.createEl("option", { value: v, text: t }));
    sortSelect.value = this.state.sortierModus;
    sortSelect.onchange = () => this.state.sortierModusSetzen(sortSelect.value as SortierModus);
    this.el.sortierung = sortSelect;
    this.el.filmLeer = film.createDiv({ cls: "opbl-film-leer", text: "Bilder per „Bilder laden…“ oder per Ziehen aus Explorer/Finder hinzufügen." });
    this.el.film = film;
    sortierbarMachen(film, () => Array.from(film.querySelectorAll<HTMLElement>(".opbl-miniatur")), (v, n) => this.state.bildVerschieben(v, n));

    // Editor
    const editor = haupt.createDiv("opbl-editor");
    const ansicht = editor.createDiv("opbl-ansicht-leiste");
    ansicht.createEl("label", { text: "Ansicht-Breite" });
    const breite = ansicht.createEl("input", { type: "range", attr: { min: "300", max: "2000", step: "50" } });
    breite.value = String(this.state.editorBreite);
    this.el.breiteWert = ansicht.createSpan({ cls: "opbl-breite-wert" });
    breite.oninput = () => this.state.editorBreiteSetzen(Number(breite.value));
    ansicht.createSpan({ cls: "opbl-dim", text: "(700 px = Obsidian-Notizbreite)" });
    this.el.originalHinweis = ansicht.createSpan({ cls: "opbl-warnung" });

    const wrapper = editor.createDiv("opbl-canvas-wrapper");
    this.canvas = wrapper.createEl("canvas", { cls: "opbl-canvas" });
    const ctx = this.canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas nicht verfügbar");
    this.ctx = ctx;
    this.el.leer = wrapper.createDiv({ cls: "opbl-leer-hinweis" });
    this.el.leer.createDiv({ text: "Kein Bild ausgewählt." });
    this.el.leer.createDiv({ text: "Bilder links laden oder hierher ziehen." });

    const wz = editor.createDiv("opbl-werkzeugleiste");
    this.el.wz = wz;
    WERKZEUGE.forEach(([w, t]) => {
      const b = wz.createEl("button", { text: t, cls: "opbl-wz-btn", attr: { "data-werkzeug": w } });
      b.onclick = () => this.state.werkzeugSetzen(w);
    });
    wz.createDiv("opbl-trenner");
    const swatches = wz.createSpan("opbl-swatches");
    FARBPALETTE.forEach((f, i) => {
      const s = swatches.createEl("button", { cls: `opbl-swatch opbl-farbe-${i}`, attr: { "data-farbe": f, "aria-label": FARBNAMEN[f] || f } });
      s.onclick = () => this.state.farbeSetzen(f);
    });
    this.el.swatches = swatches;
    wz.createDiv("opbl-trenner");
    const gLabel = wz.createEl("label", { cls: "opbl-groesse", text: "Größe " });
    const groesse = gLabel.createEl("input", { type: "range", attr: { min: "0.4", max: "3", step: "0.1" } });
    groesse.value = String(this.state.neueGroesse);
    groesse.oninput = () => this.state.groesseSetzen(Number(groesse.value));
    this.el.groesse = groesse;
    wz.createDiv("opbl-trenner");
    const btnLoeschen = wz.createEl("button", { text: "Löschen" });
    btnLoeschen.title = "Ausgewählte Annotation löschen (Entf)";
    btnLoeschen.onclick = () => this.auswahlLoeschen();
    const btnUndo = wz.createEl("button", { text: "⟲ Undo" });
    btnUndo.title = "Rückgängig (Strg/Cmd+Z)";
    btnUndo.onclick = () => this.state.undo();
    const btnRedo = wz.createEl("button", { text: "⟳ Redo" });
    btnRedo.title = "Wiederholen (Strg/Cmd+Umschalt+Z)";
    btnRedo.onclick = () => this.state.redo();
    Object.assign(this.el, { btnLoeschen, btnUndo, btnRedo });

    const felder = editor.createDiv("opbl-felder");
    const g1 = felder.createDiv("opbl-feld-gruppe");
    g1.createEl("label", { text: "Titel" });
    const titel = g1.createEl("input", { type: "text", attr: { placeholder: "optional" } });
    titel.oninput = () => { const b = this.state.aktivesBild(); if (b) this.state.titelSetzen(b.id, titel.value); };
    const g2 = felder.createDiv("opbl-feld-gruppe");
    g2.createEl("label", { text: "Notiz" });
    const notiz = g2.createEl("textarea", { attr: { placeholder: "optional, mehrzeilig" } });
    notiz.oninput = () => { const b = this.state.aktivesBild(); if (b) this.state.notizSetzen(b.id, notiz.value); };
    const g3 = felder.createDiv("opbl-feld-gruppe opbl-fussnoten-gruppe");
    g3.createEl("label", { text: "Fußnoten (aus Nummern-Markern)" });
    this.el.fussnoten = g3.createDiv("opbl-fussnoten");
    Object.assign(this.el, { titel, notiz });

    // Ausgabe
    const ausgabe = root.createDiv("opbl-ausgabe");
    const opt = ausgabe.createDiv("opbl-export-optionen");
    const lk = opt.createEl("label", { text: "Lange Kante" });
    const maxKante = lk.createEl("select", { cls: "dropdown" });
    [["0", "Original"], ["3000", "3000 px"], ["2000", "2000 px"], ["1600", "1600 px"]].forEach(([v, t]) => maxKante.createEl("option", { value: v, text: t }));
    maxKante.onchange = () => { this.state.exportOptionen.maxKante = Number(maxKante.value); this.state.schmutzig = true; };
    const ql = opt.createEl("label", { text: "Qualität " });
    const qualWert = ql.createSpan({ cls: "opbl-dim" });
    const qualitaet = ql.createEl("input", { type: "range", attr: { min: "0.7", max: "1", step: "0.01" } });
    qualitaet.oninput = () => { this.state.exportOptionen.qualitaet = Number(qualitaet.value); this.state.schmutzig = true; qualWert.setText(qualitaet.value); };
    const pl = opt.createEl("label", { text: "Zusätzlicher Präfix (optional)" });
    pl.title = "Der Dateiname beginnt immer mit dem Datum (Kollisionsschutz). Dieser Text ist ein optionaler Zusatz dahinter.";
    const praefix = pl.createEl("input", { type: "text", attr: { placeholder: "z. B. OP1" } });
    praefix.oninput = () => this.state.praefixSetzen(praefix.value);
    const en = opt.createEl("label", { text: "Eigener Dateiname" });
    en.title = "Ersetzt den Originalnamen komplett durch diesen Namen + laufende Nummer (z. B. Appendektomie_01.jpg). Wenn gesetzt, werden Datum und Präfix ignoriert.";
    const eigenerName = en.createEl("input", { type: "text", attr: { placeholder: "z. B. Appendektomie" } });
    eigenerName.oninput = () => this.state.eigenerNameSetzen(eigenerName.value);
    this.el.namensVorschau = opt.createDiv("opbl-namens-vorschau");
    Object.assign(this.el, { maxKante, qualitaet, qualWert, praefix, eigenerName });

    const mdBereich = ausgabe.createDiv("opbl-markdown-bereich");
    const md = mdBereich.createEl("textarea", { cls: "opbl-markdown", attr: { placeholder: "Markdown erscheint hier, sobald mindestens ein Bild aktiv ist. Frei editierbar." } });
    md.oninput = () => (this.markdownManuell = true);
    this.el.markdown = md;
    const mdKnoepfe = mdBereich.createDiv("opbl-knopfreihe");
    const btnNeu = mdKnoepfe.createEl("button", { text: "Neu erzeugen" });
    btnNeu.title = "Verwirft manuelle Änderungen und erzeugt den Markdown-Text neu aus Titel/Notiz/Nummern";
    btnNeu.onclick = () => { this.markdownManuell = false; this.markdownAktualisieren(); };
    this.el.mdHinweis = mdKnoepfe.createSpan({ cls: "opbl-dim" });

    const sp = ausgabe.createDiv("opbl-speichern");
    sp.createDiv({ cls: "opbl-speichern-titel", text: "Speichern in den Vault" });
    const btnUrsprung = sp.createEl("button", { cls: "mod-cta" });
    btnUrsprung.onclick = () => this.speichernNach("ursprung");
    const btnNeueNotiz = sp.createEl("button", { text: "Als neue Notiz" });
    btnNeueNotiz.title = "Bilder speichern und eine neue Notiz (aus der Vorlage in den Einstellungen) anlegen";
    btnNeueNotiz.onclick = () => this.speichernNach("neu");
    const btnAktuell = sp.createEl("button", { text: "In aktuelle Notiz" });
    btnAktuell.onclick = () => this.speichernNach("aktuell");
    const btnWaehlen = sp.createEl("button", { text: "In Notiz wählen…" });
    btnWaehlen.title = "Bilder speichern und Block am Ende einer frei gewählten Notiz einfügen";
    btnWaehlen.onclick = () => this.speichernNach("waehlen");
    Object.assign(this.el, { btnUrsprung, btnNeueNotiz, btnAktuell, btnWaehlen });

    this.canvasEreignisse();
    this.tastatur();
    this.dragDrop();
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.speicherKnoepfeAktualisieren()));
  }

  private dateiAuswahlModus: "import" | "originale" = "import";

  // ---------------------------------------------------------------- Import
  // Fehlen nach dem Wiederoeffnen Originale, werden gleichnamige Dateien
  // diesen Bildern zugeordnet; alle uebrigen kommen als neue Bilder dazu.
  private async dateienImportieren(dateien: File[]): Promise<void> {
    let bilder = dateien.filter(istBildDatei);
    if (this.state.bilder.some(b => b.originalFehlt)) {
      const zugeordnet = await this.originaleZuordnen(bilder);
      bilder = bilder.filter(f => !zugeordnet.has(f));
    }
    if (!bilder.length) return;
    this.status(`Lade ${bilder.length} Bild(er)…`);
    const neue: Bild[] = [];
    for (const f of bilder) {
      try {
        neue.push(await bildAusDatei(f, this.state.neueBildId(), this.urls));
      } catch {
        new Notice(`„${f.name}“ konnte nicht gelesen werden.`);
      }
    }
    this.state.bilderHinzufuegen(neue);
    this.status("");
  }

  // Ordnet gewaehlte Dateien per Dateiname den Bildern zu, deren Original
  // beim Wiederoeffnen fehlte.
  private async originaleZuordnen(dateien: File[]): Promise<Set<File>> {
    const fehlend = this.state.bilder.filter(b => b.originalFehlt);
    const verwendet = new Set<File>();
    for (const f of dateien) {
      const b = fehlend.find(x => x.originalFehlt && x.dateiname.toLowerCase() === f.name.toLowerCase());
      if (!b) continue;
      try {
        const neu = await bildAusDatei(f, b.id, this.urls);
        b.img = neu.img; b.breite = neu.breite; b.hoehe = neu.hoehe;
        b.originalFehlt = false;
        verwendet.add(f);
      } catch { /* ungueltige Datei - ueberspringen */ }
    }
    const rest = this.state.bilder.filter(b => b.originalFehlt).length;
    if (verwendet.size) new Notice(`${verwendet.size} Original(e) zugeordnet` + (rest ? `, ${rest} fehlen noch.` : "."));
    this.state.aendern();
    return verwendet;
  }

  // ---------------------------------------------------------------- Laden aus Notiz
  async ausNotizLaden(datei: TFile, block?: GefundenerBlock): Promise<void> {
    if (!block) {
      const bloecke = await bloeckeFinden(await this.app.vault.read(datei));
      if (!bloecke.length) { new Notice(`In „${datei.basename}“ wurde kein Bilderblock gefunden.`); return; }
      const gewaehlt = bloecke.length === 1 ? bloecke[0] : await blockWaehlen(this.app, bloecke);
      if (!gewaehlt) return;
      block = gewaehlt;
    }
    const daten = block.daten;
    if (!daten) { new Notice("Die Projektdaten in diesem Block sind beschädigt und können nicht gelesen werden."); return; }
    if (this.state.schmutzig && this.state.bilder.length &&
      !(await bestaetigen(this.app, "Projekt ersetzen", "Das aktuelle, ungespeicherte Projekt wird verworfen.", "Verwerfen"))) return;

    this.status("Lade Projekt aus Notiz…");
    this.zuruecksetzen(false);
    const s = this.state;
    s.projektId = daten.projektId;
    s.datum = daten.datum;
    s.zielNotizPfad = datei.path;
    s.sortierModus = daten.sortierModus || s.sortierModus;
    s.exportOptionen = { ...s.exportOptionen, ...daten.export };

    // Angezeigt wird zunaechst die gespeicherte (eingebrannte) Vault-Datei.
    // Zum Weiterbearbeiten der Annotationen werden die Originale per
    // Drag&Drop oder "Originale suchen…" ueber den Dateinamen zugeordnet.
    let fehlendeOriginale = 0, verloren = 0;
    for (const g of daten.bilder) {
      let img: HTMLImageElement | null = null;
      const vf = g.vaultPfad ? this.app.vault.getAbstractFileByPath(g.vaultPfad) : null;
      if (vf instanceof TFile) {
        const bytes = await this.app.vault.readBinary(vf);
        img = await bildElementLaden(new Blob([bytes], { type: g.format === "png" ? "image/png" : "image/jpeg" }), this.urls).catch(() => null);
      }
      // Kein Vault-Bild (abgewaehlt und nie gespeichert, oder geloescht):
      // Platzhalter behalten, damit Annotationen/Titel nicht verloren gehen.
      if (!img) {
        img = await platzhalterBild(g.breite ?? 800, g.hoehe ?? 600, g.dateiname, this.urls).catch(() => null);
        if (!img) continue;
        if (g.aktiv) verloren++;
      }
      fehlendeOriginale++;
      const { originalPfad: _alt, ...gespeichert } = g;
      s.bilder.push({
        ...gespeichert,
        exportname: g.exportBasisname,
        img, breite: g.breite ?? img.naturalWidth, hoehe: g.hoehe ?? img.naturalHeight,
        originalFehlt: true,
      });
    }
    s.zaehlerNachLaden();
    s.aktivesBildId = s.bilder[0]?.id ?? null;
    s.schmutzig = false;
    s.exportnamenAktualisieren();

    // Markdown: steht in der Notiz etwas anderes als die automatische
    // Erzeugung (von Hand bearbeitet), wird der Notiztext uebernommen.
    const text = await this.app.vault.read(datei);
    const aktuell = (await bloeckeFinden(text)).find(b => b.projektId === daten.projektId);
    const innen = aktuell ? this.blockInhalt(text.slice(aktuell.start, aktuell.ende)) : "";
    const generiert = erzeugeMarkdown(s.bilder);
    this.markdownManuell = !!innen && innen.trim() !== generiert.trim();
    if (this.markdownManuell) (this.el.markdown as HTMLTextAreaElement).value = innen;

    s.aendern();
    this.status("");
    const teile = [`Projekt aus „${datei.basename}“ geladen: ${s.bilder.length} Bild(er)`];
    if (fehlendeOriginale) teile.push("Zum Bearbeiten der Annotationen die Originalbilder hierher ziehen oder „Originale suchen…“ (Zuordnung über den Dateinamen)");
    if (verloren) teile.push(`${verloren} gespeicherte(s) Bild(er) nicht mehr im Vault – grauer Platzhalter`);
    if (this.markdownManuell) teile.push("Markdown aus der Notiz übernommen (von Hand bearbeitet)");
    new Notice(teile.join(". ") + ".", 8000);
  }

  private blockInhalt(block: string): string {
    const zeilen = block.split("\n");
    return zeilen.slice(1, -1).join("\n");
  }

  private zuruecksetzen(benachrichtigen = true): void {
    this.markdownManuell = false;
    (this.el.markdown as HTMLTextAreaElement).value = "";
    this.state.projektZuruecksetzen();
    this.urlsFreigeben();
    if (benachrichtigen) this.status("");
  }

  // ---------------------------------------------------------------- Speichern
  private async speichernNach(art: "ursprung" | "neu" | "aktuell" | "waehlen"): Promise<void> {
    if (this.beschaeftigt) return;
    if (!this.state.bilder.some(b => b.aktiv)) { new Notice("Kein aktives Bild zum Speichern."); return; }
    let ziel: Ziel;
    if (art === "neu") ziel = { art: "neu" };
    else if (art === "ursprung") {
      const f = this.state.zielNotizPfad ? this.app.vault.getAbstractFileByPath(this.state.zielNotizPfad) : null;
      if (!(f instanceof TFile)) { new Notice("Die Ursprungsnotiz existiert nicht mehr."); return; }
      ziel = { art: "notiz", datei: f, editor: this.plugin.offeneMarkdownView(f) };
    } else if (art === "aktuell") {
      const f = this.plugin.letzteMarkdownDatei();
      if (!f) { new Notice("Keine geöffnete Notiz gefunden. Bitte zuerst eine Notiz öffnen oder „In Notiz wählen…“ nutzen."); return; }
      ziel = { art: "notiz", datei: f, editor: this.plugin.offeneMarkdownView(f) };
    } else {
      const f = await notizWaehlen(this.app);
      if (!f) return;
      // Bewusst ohne Editor: Block wird am Ende angehaengt (bzw. ersetzt).
      ziel = { art: "notiz", datei: f, editor: null };
    }

    this.beschaeftigt = true;
    try {
      const md = (this.el.markdown as HTMLTextAreaElement).value;
      const erg = await speichern(this.app, this.state, this.plugin.einstellungen, md, ziel, t => this.status(t));
      if (this.markdownManuell) (this.el.markdown as HTMLTextAreaElement).value = erg.markdownFeld;
      new Notice(`${erg.bilderGeschrieben} Bild(er) gespeichert` +
        (erg.bilderUebersprungen ? `, ${erg.bilderUebersprungen} unverändert (Original fehlt)` : "") +
        ` → „${erg.notiz.basename}“.`);
      if (art === "neu") await this.app.workspace.getLeaf("tab").openFile(erg.notiz);
    } catch (e) {
      console.error("Image Labeling: Speichern fehlgeschlagen", e);
      new Notice("Speichern fehlgeschlagen: " + (e instanceof Error ? e.message : String(e)), 10000);
    } finally {
      this.beschaeftigt = false;
      this.status("");
      this.speicherKnoepfeAktualisieren();
    }
  }

  private speicherKnoepfeAktualisieren(): void {
    const ursprung = this.el.btnUrsprung;
    if (!ursprung) return;
    const pfad = this.state.zielNotizPfad;
    const datei = pfad ? this.app.vault.getAbstractFileByPath(pfad) : null;
    ursprung.toggle(datei instanceof TFile);
    if (datei instanceof TFile) {
      ursprung.setText(`In „${datei.basename}“ aktualisieren`);
      ursprung.title = "Bilder überschreiben und den Bilderblock in dieser Notiz ersetzen";
    }
    const aktuell = this.plugin.letzteMarkdownDatei();
    this.el.btnAktuell.setText(aktuell ? `In aktuelle Notiz („${aktuell.basename}“)` : "In aktuelle Notiz");
    this.el.btnAktuell.title = "Bilder speichern und Block an der Cursorposition der zuletzt geöffneten Notiz einfügen";
    (this.el.btnAktuell as HTMLButtonElement).disabled = !aktuell;
    const leer = !this.state.bilder.some(b => b.aktiv);
    [this.el.btnUrsprung, this.el.btnNeueNotiz, this.el.btnAktuell, this.el.btnWaehlen].forEach(b => {
      if (leer || this.beschaeftigt) (b as HTMLButtonElement).disabled = true;
      else if (b !== this.el.btnAktuell) (b as HTMLButtonElement).disabled = false;
    });
    this.el.ziel.setText(datei instanceof TFile ? `Verknüpft mit: ${datei.basename}` : "");
  }

  // ---------------------------------------------------------------- Neuzeichnen
  private neuZeichnen(): void {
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
      cb.title = "Abgewählte Bilder werden nicht gespeichert und erscheinen nicht im Markdown";
      cb.addEventListener("click", ev => { ev.stopPropagation(); this.state.bildAktivToggeln(b.id); });
      zeile.createSpan({ cls: "opbl-miniatur-index", text: String(index + 1) });
      if (b.originalFehlt) zeile.createSpan({ cls: "opbl-warnung", text: "⛓", attr: { title: "Original nicht zugeordnet – nur Titel/Notiz/Reihenfolge änderbar" } });
      else if (!b.hatExif) zeile.createSpan({ cls: "opbl-warnung", text: "⚠", attr: { title: "Kein EXIF-Zeitstempel, sortiert nach Dateidatum/-name" } });
      el.title = b.dateiname;
      el.addEventListener("click", ev => {
        if ((ev.target as HTMLElement).tagName === "INPUT") return;
        this.state.bildAuswaehlen(b.id);
      });
    });
    film.scrollTop = scroll;
    this.el.btnOriginale.toggle(this.state.bilder.some(b => b.originalFehlt));
  }

  private editorZeichnen(): void {
    const b = this.state.aktivesBild();
    const c = this.canvas;
    this.el.breiteWert.setText(this.state.editorBreite + " px");
    if (!b) {
      c.width = 10; c.height = 10;
      c.hide();
      this.el.leer.show();
      this.el.originalHinweis.setText("");
      return;
    }
    c.show();
    this.el.leer.hide();
    // Darstellungsbreite frei waehlbar, nach oben durch die native Breite gedeckelt.
    const zielBreite = Math.max(10, Math.round(Math.min(this.state.editorBreite, b.breite)));
    const zielHoehe = Math.max(10, Math.round(zielBreite / (b.breite / b.hoehe)));
    c.width = zielBreite;
    c.height = zielHoehe;
    // Ohne Original zeigt img die gespeicherte Datei - Annotationen sind dort
    // schon eingebrannt und werden nicht erneut gezeichnet.
    zeichneBild(this.ctx, b, zielBreite, zielHoehe, !b.originalFehlt);
    this.auswahlMarkieren(b, zielBreite, zielHoehe);
    c.toggleClass("opbl-werkzeug-auswahl", this.state.werkzeug === "auswahl");
    this.el.originalHinweis.setText(b.originalFehlt ? "Original nicht zugeordnet – Annotationen gesperrt. Original hierher ziehen oder „Originale suchen…“." : "");
  }

  // Dezente Markierung der ausgewaehlten Annotation (nur Ansicht, nie Export).
  private auswahlMarkieren(b: Bild, w: number, h: number): void {
    const a = this.state.aktiveAnnotation();
    if (!a || b.originalFehlt) return;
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
    const nummern = b.annotationen.filter(a => a.typ === "nummer");
    if (!nummern.length) { fn.setText("Keine Nummern-Marker gesetzt."); return; }
    const ol = fn.createEl("ol");
    nummern.forEach(a => ol.createEl("li", { text: (a as { text?: string }).text || "(ohne Text)" }));
  }

  private werkzeugleisteAktualisieren(): void {
    const gesperrt = !!this.state.aktivesBild()?.originalFehlt;
    this.el.wz.querySelectorAll<HTMLButtonElement>(".opbl-wz-btn").forEach(btn => {
      btn.toggleClass("is-active", btn.dataset.werkzeug === this.state.werkzeug);
      btn.disabled = gesperrt && btn.dataset.werkzeug !== "auswahl";
    });
    this.el.swatches.querySelectorAll<HTMLElement>(".opbl-swatch").forEach(s => s.toggleClass("is-active", s.dataset.farbe === this.state.farbe));
    const g = this.el.groesse as HTMLInputElement;
    if (activeDocument.activeElement !== g) g.value = String(this.state.neueGroesse);
    (this.el.btnLoeschen as HTMLButtonElement).disabled = !this.state.auswahlAnnotationId;
    (this.el.btnUndo as HTMLButtonElement).disabled = this.state.undoStack.length === 0;
    (this.el.btnRedo as HTMLButtonElement).disabled = this.state.redoStack.length === 0;
  }

  // Frei editierbar: nach der ersten Handbearbeitung keine automatische
  // Neuerzeugung mehr, bis "Neu erzeugen" geklickt wird.
  private markdownAktualisieren(): void {
    const feld = this.el.markdown as HTMLTextAreaElement;
    if (!this.markdownManuell) feld.value = erzeugeMarkdown(this.state.bilder);
    this.el.mdHinweis.setText(this.markdownManuell ? "Von Hand bearbeitet – wird nicht mehr automatisch aktualisiert." : "");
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
    const erstes = this.state.bilder.find(b => b.aktiv);
    this.el.namensVorschau.setText(erstes ? `Beispiel: ${erstes.exportname}` : "");
  }

  // ---------------------------------------------------------------- Canvas
  private canvasEreignisse(): void {
    const canvas = this.canvas;
    let ziehStart: Punkt | null = null;
    let neueAnnotation: Annotation | null = null;
    let bewegt: { annotation: Annotation; modus: "von" | "nach" | "ganz"; startPos?: Punkt; orig: Annotation } | null = null;

    const relPos = (ev: MouseEvent): Punkt => {
      const r = canvas.getBoundingClientRect();
      return [
        Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)),
        Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)),
      ];
    };

    this.registerDomEvent(canvas, "pointerdown", async (ev: PointerEvent) => {
      const b = this.state.aktivesBild();
      if (!b || b.originalFehlt || ev.button !== 0) return;
      this.contentEl.focus({ preventScroll: true });
      const pos = relPos(ev);
      const s = this.state;

      if (s.werkzeug === "auswahl") {
        canvas.setPointerCapture(ev.pointerId);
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
        neueAnnotation = { typ: "pfeil", id: s.neueAnnotationId(), von: pos, nach: pos, farbe: s.farbe, staerke: s.neueGroesse };
      } else if (s.werkzeug === "stern" || s.werkzeug === "asterisk") {
        canvas.setPointerCapture(ev.pointerId);
        ziehStart = pos;
        neueAnnotation = { typ: s.werkzeug, id: s.neueAnnotationId(), pos, farbe: s.farbe, groesse: s.neueGroesse };
      } else if (s.werkzeug === "nummer") {
        // Werkzeug bleibt aktiv - mehrere Strukturen hintereinander beschriften.
        const text = await textAbfragen(this.app, "Bezeichnung der Struktur");
        if (text === null) return;
        const anzahl = b.annotationen.filter(a => a.typ === "nummer").length;
        s.annotationHinzufuegen(b.id, { typ: "nummer", id: s.neueAnnotationId(), pos, nummer: anzahl + 1, farbe: s.farbe, text, groesse: s.neueGroesse });
      } else if (s.werkzeug === "text") {
        const text = await textAbfragen(this.app, "Text");
        if (text) s.annotationHinzufuegen(b.id, { typ: "text", id: s.neueAnnotationId(), pos, text, farbe: s.farbe, groesse: s.neueGroesse });
      }
    });

    this.registerDomEvent(canvas, "pointermove", (ev: PointerEvent) => {
      const b = this.state.aktivesBild();
      if (!b) return;
      const pos = relPos(ev);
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
        neueAnnotation.nach = pos;
        this.vorschau(b, neueAnnotation);
      } else if (neueAnnotation && ziehStart && (neueAnnotation.typ === "stern" || neueAnnotation.typ === "asterisk")) {
        const d = Math.hypot(pos[0] - ziehStart[0], pos[1] - ziehStart[1]);
        neueAnnotation.groesse = Math.max(0.4, this.state.neueGroesse + d * 12);
        this.vorschau(b, neueAnnotation);
      }
    });

    this.registerDomEvent(canvas, "pointerup", (ev: PointerEvent) => {
      const b = this.state.aktivesBild();
      if (canvas.hasPointerCapture(ev.pointerId)) canvas.releasePointerCapture(ev.pointerId);
      if (bewegt) {
        bewegt = null;
      } else if (neueAnnotation && b) {
        const a = neueAnnotation;
        const lang = a.typ !== "pfeil" || Math.hypot(a.nach[0] - a.von[0], a.nach[1] - a.von[1]) > 0.005;
        if (lang) this.state.annotationHinzufuegen(b.id, a);
        else this.neuZeichnen();
      }
      neueAnnotation = null;
      ziehStart = null;
    });

    this.registerDomEvent(canvas, "dblclick", async (ev: MouseEvent) => {
      const b = this.state.aktivesBild();
      if (!b || b.originalFehlt || this.state.werkzeug !== "auswahl") return;
      const pos = relPos(ev);
      const treffer = [...b.annotationen].reverse().find(a => trefferAnnotation(a, pos));
      if (!treffer) return;
      if (treffer.typ === "text" || treffer.typ === "nummer") {
        const neu = await textAbfragen(this.app, treffer.typ === "text" ? "Text bearbeiten" : "Bezeichnung bearbeiten", treffer.text);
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

  private vorschau(b: Bild, a: Annotation): void {
    const c = this.canvas;
    zeichneBild(this.ctx, b, c.width, c.height);
    zeichneAnnotation(this.ctx, a, c.width / 250, c.width, c.height);
  }

  private auswahlLoeschen(): void {
    const b = this.state.aktivesBild();
    if (b && this.state.auswahlAnnotationId) this.state.annotationLoeschen(b.id, this.state.auswahlAnnotationId);
  }

  private tastatur(): void {
    this.registerDomEvent(this.contentEl, "keydown", (ev: KeyboardEvent) => {
      const tag = ((ev.target as HTMLElement).tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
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

// ProjektState - portiert aus dem State-Block von index.html v0.1.7.
// Einziger Ort, an dem Projektdaten veraendert werden. Mutationen laufen ueber
// die Methoden; aendern() aktualisiert zentral die Exportnamen und
// benachrichtigt die Beobachter (Neuzeichnen).
//
// Unterschiede zum Browser-Tool:
// - Instanz pro geoeffnetem Editor-Tab statt globalem Objekt.
// - UI-Einstellungen (Farbe, Werkzeug, Groesse, Ansicht-Breite, Sortierung)
//   werden ueber Obsidians Plugin-Daten (data.json) persistiert statt
//   localStorage - der Aufrufer reicht dafuer einen Callback herein.
// - projektId/datum/zielNotiz fuer das Wiederoeffnen aus einer Notiz.

import { annotationenOhneZuschnitt, annotationenZuschneiden, zuschnittKombinieren } from "./zuschnitt";
import {
  Annotation, Bild, DECKKRAFT_STANDARD, EDITOR_BREITE_STANDARD, ExportOptionen, FARBPALETTE, SortierModus, Werkzeug, Zuschnitt,
} from "./typen";

const UNDO_TIEFE = 50;

export interface UiEinstellungen {
  farbe: string;
  werkzeug: Werkzeug;
  neueGroesse: number;
  neueDeckkraft: number;
  editorBreite: number;
  sortierModus: SortierModus;
}

export const UI_EINSTELLUNGEN_STANDARD: UiEinstellungen = {
  farbe: FARBPALETTE[0],
  werkzeug: "auswahl",
  neueGroesse: 1.0,
  neueDeckkraft: DECKKRAFT_STANDARD,
  editorBreite: EDITOR_BREITE_STANDARD,
  sortierModus: "exif",
};

type UndoZustand = { id: string; annotationen: Annotation[]; zuschnitt?: Zuschnitt }[];

export function heutigesDatum(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function neueProjektId(): string {
  const zeichen = "abcdefghijklmnopqrstuvwxyz0123456789";
  let id = "";
  for (let i = 0; i < 8; i++) id += zeichen[Math.floor(Math.random() * zeichen.length)];
  return id;
}

// Natuerliche Sortierung: "IMG_2.jpg" vor "IMG_10.jpg".
export function vergleichDateinameNatuerlich(a: string, b: string): number {
  const teileA = a.match(/(\d+|\D+)/g) || [a];
  const teileB = b.match(/(\d+|\D+)/g) || [b];
  const laenge = Math.max(teileA.length, teileB.length);
  for (let i = 0; i < laenge; i++) {
    const x = teileA[i] ?? "", y = teileB[i] ?? "";
    const nx = Number(x), ny = Number(y);
    if (x !== "" && y !== "" && !isNaN(nx) && !isNaN(ny)) {
      if (nx !== ny) return nx - ny;
    } else if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return 0;
}

export class ProjektState {
  bilder: Bild[] = [];
  aktivesBildId: string | null = null;
  auswahlAnnotationId: string | null = null;
  undoStack: UndoZustand[] = [];
  redoStack: UndoZustand[] = [];
  schmutzig = false;
  naechsteBildNr = 1;
  naechsteAnnotationNr = 1;
  naechsteImportReihenfolge = 1;

  // UI-Einstellungen
  werkzeug: Werkzeug;
  farbe: string;
  neueGroesse: number;
  neueDeckkraft: number;
  editorBreite: number;
  sortierModus: SortierModus;

  exportOptionen: ExportOptionen = { maxKante: 0, qualitaet: 0.92, praefix: "", eigenerName: "", notizTitel: "" };

  // Wiederoeffnen aus Notiz
  projektId: string = neueProjektId();
  // Datum im Dateinamen. null = noch nie gespeichert -> heutiges Datum. Wird
  // beim ersten Speichern festgeschrieben, damit erneutes Speichern an einem
  // spaeteren Tag nicht alle Dateien umbenennt.
  datum: string | null = null;
  zielNotizPfad: string | null = null;
  // Native-note mode: plain note with embeds, images are replaced in place (originals to the trash).
  nativ = false;

  private horcher: (() => void)[] = [];

  constructor(einstellungen: UiEinstellungen, private einstellungenGeaendert: (e: UiEinstellungen) => void = () => {}) {
    this.werkzeug = einstellungen.werkzeug;
    this.farbe = FARBPALETTE.includes(einstellungen.farbe) ? einstellungen.farbe : FARBPALETTE[0];
    this.neueGroesse = einstellungen.neueGroesse;
    this.neueDeckkraft = typeof einstellungen.neueDeckkraft === "number" ? einstellungen.neueDeckkraft : DECKKRAFT_STANDARD;
    this.editorBreite = einstellungen.editorBreite;
    this.sortierModus = einstellungen.sortierModus;
  }

  private einstellungenSpeichern(): void {
    this.einstellungenGeaendert({
      farbe: this.farbe, werkzeug: this.werkzeug, neueGroesse: this.neueGroesse, neueDeckkraft: this.neueDeckkraft,
      editorBreite: this.editorBreite, sortierModus: this.sortierModus,
    });
  }

  beobachten(fn: () => void): void { this.horcher.push(fn); }

  aendern(): void {
    this.nummernNeuVergeben();
    this.exportnamenAktualisieren();
    this.horcher.forEach(fn => fn());
  }

  // Abweichung zum Browser-Tool: Nummern-Marker werden pro Bild in ihrer
  // Reihenfolge fortlaufend neu nummeriert (wie die Fussnotenliste im
  // Markdown). Vorher blieb nach dem Loeschen eines Markers im Bild z.B.
  // "1, 3" stehen, waehrend die Liste "1., 2." zeigte.
  private nummernNeuVergeben(): void {
    this.bilder.forEach(b => {
      let n = b.fussnoten?.length ?? 0; // markers already burned in come first
      b.annotationen.forEach(a => { if (a.typ === "nummer") a.nummer = ++n; });
    });
  }

  projektZuruecksetzen(): void {
    this.bilder = [];
    this.aktivesBildId = null;
    this.auswahlAnnotationId = null;
    this.undoStack = [];
    this.redoStack = [];
    this.naechsteBildNr = 1;
    this.naechsteAnnotationNr = 1;
    this.naechsteImportReihenfolge = 1;
    this.projektId = neueProjektId();
    this.datum = null;
    this.zielNotizPfad = null;
    this.nativ = false;
    this.exportOptionen = { ...this.exportOptionen, praefix: "", eigenerName: "", notizTitel: "" };
    this.schmutzig = false;
    this.aendern();
  }

  aktivesBild(): Bild | null {
    return this.bilder.find(b => b.id === this.aktivesBildId) || null;
  }

  neueBildId(): string { return "img_" + this.naechsteBildNr++; }
  neueAnnotationId(): string { return "a_" + this.naechsteAnnotationNr++; }

  // Nach dem Laden eines Projekts die Zaehler hinter die hoechsten
  // vorhandenen IDs setzen, damit keine doppelten IDs entstehen.
  zaehlerNachLaden(): void {
    const nr = (id: string) => Number(id.replace(/^\D+_/, "")) || 0;
    this.naechsteBildNr = Math.max(0, ...this.bilder.map(b => nr(b.id))) + 1;
    this.naechsteAnnotationNr = Math.max(0, ...this.bilder.flatMap(b => b.annotationen.map(a => nr(a.id)))) + 1;
    this.naechsteImportReihenfolge = Math.max(0, ...this.bilder.map(b => b.importReihenfolge)) + 1;
  }

  // Kollisionsschutz innerhalb des Projekts auf dem Basisnamen (ohne Praefix,
  // ohne Endung), damit er unabhaengig vom aenderbaren Praefix stabil bleibt.
  kollisionenAufloesen(neueBilder: Bild[]): void {
    const vorhandeneNamen = new Set(this.bilder.map(b => b.exportBasisname));
    neueBilder.forEach(b => {
      let name = b.exportBasisname;
      let zaehler = 2;
      while (vorhandeneNamen.has(name)) name = b.exportBasisname + "_" + zaehler++;
      b.exportBasisname = name;
      vorhandeneNamen.add(name);
    });
  }

  bilderHinzufuegen(neueBilder: Bild[]): void {
    const warLeer = this.bilder.length === 0;
    this.kollisionenAufloesen(neueBilder);
    neueBilder.forEach(b => (b.importReihenfolge = this.naechsteImportReihenfolge++));
    this.bilder.push(...neueBilder);
    // "Unsortiert" haengt nur an und laesst eine per Hand gezogene
    // Reihenfolge unangetastet (Bug vor 0.1.4).
    if (this.sortierModus !== "unsortiert") this.sortierenAnwenden();
    if (warLeer && this.bilder.length > 0) this.aktivesBildId = this.bilder[0].id;
    this.schmutzig = true;
    this.aendern();
  }

  // Namensschema: Originalnamen werden IMMER ersetzt.
  // - Vorgabe: <Datum>[_<Praefix>]_<laufende Nummer>.<endung>
  // - Eigener Name: <eigenerName>_<laufende Nummer> (ersetzt Datum + Praefix)
  // Die laufende Nummer zaehlt nur aktive Bilder in Anzeigereihenfolge, ohne
  // Luecke, mindestens zweistellig.
  exportnamenAktualisieren(): void {
    const eigenerName = (this.exportOptionen.eigenerName || "").trim();
    const endungVon = (b: Bild) => (b.format === "png" ? ".png" : ".jpg");
    const zusatz = (this.exportOptionen.praefix || "").trim();
    const stamm = eigenerName || ((this.datum || heutigesDatum()) + (zusatz ? "_" + zusatz : ""));
    const gesamtAktiv = this.bilder.filter(b => b.aktiv).length;
    const stellen = Math.max(2, String(gesamtAktiv).length);
    // Names kept from the vault (reopened notes) must never be handed out again.
    const belegt = new Set(this.bilder.filter(b => b.aktiv && b.festerName).map(b => b.festerName));
    let laufendeNummer = 0;
    this.bilder.forEach(b => {
      if (!b.aktiv) {
        // Deselected images are neither saved nor linked; a distinct name keeps
        // them from colliding with the running numbers of active images.
        b.exportname = stamm + "_deselected_" + b.id + endungVon(b);
      } else if (b.festerName) {
        b.exportname = b.festerName;
      } else {
        let name: string;
        do {
          laufendeNummer++;
          name = stamm + "_" + String(laufendeNummer).padStart(stellen, "0") + endungVon(b);
        } while (belegt.has(name));
        b.exportname = name;
      }
    });
  }

  praefixSetzen(wert: string): void { this.festeNamenLoesen(); this.exportOptionen.praefix = wert; this.schmutzig = true; this.aendern(); }
  // Changing prefix / custom name is an explicit request to rename.
  private festeNamenLoesen(): void { this.bilder.forEach(b => { delete b.festerName; }); }

  notizTitelSetzen(wert: string): void { this.exportOptionen.notizTitel = wert; this.schmutzig = true; this.aendern(); }
  eigenerNameSetzen(wert: string): void { this.festeNamenLoesen(); this.exportOptionen.eigenerName = wert; this.schmutzig = true; this.aendern(); }

  sortierModusSetzen(modus: SortierModus): void {
    this.sortierModus = modus;
    this.sortierenAnwenden();
    this.schmutzig = true;
    this.einstellungenSpeichern();
    this.aendern();
  }

  sortierenAnwenden(): void {
    const vergleich: Record<SortierModus, (a: Bild, b: Bild) => number> = {
      exif: (a, b) => this.vergleichAufnahmezeit(a, b),
      dateiname: (a, b) => vergleichDateinameNatuerlich(a.dateiname, b.dateiname),
      dateidatum: (a, b) => (a.lastModifiedMs || 0) - (b.lastModifiedMs || 0),
      unsortiert: (a, b) => a.importReihenfolge - b.importReihenfolge,
    };
    const fn = vergleich[this.sortierModus];
    if (fn) this.bilder.sort(fn);
  }

  private vergleichAufnahmezeit(a: Bild, b: Bild): number {
    if (a.aufnahmezeit && b.aufnahmezeit) return a.aufnahmezeit.localeCompare(b.aufnahmezeit);
    if (a.aufnahmezeit && !b.aufnahmezeit) return -1;
    if (!a.aufnahmezeit && b.aufnahmezeit) return 1;
    return vergleichDateinameNatuerlich(a.dateiname, b.dateiname);
  }

  bildAuswaehlen(id: string): void {
    this.aktivesBildId = id;
    this.auswahlAnnotationId = null;
    this.aendern();
  }

  bildVerschieben(vonIndex: number, nachIndex: number): void {
    if (vonIndex === nachIndex) return;
    const [b] = this.bilder.splice(vonIndex, 1);
    this.bilder.splice(nachIndex, 0, b);
    this.schmutzig = true;
    this.aendern();
  }

  bildAktivToggeln(id: string): void {
    const b = this.bilder.find(x => x.id === id);
    if (!b) return;
    b.aktiv = !b.aktiv;
    this.schmutzig = true;
    this.aendern();
  }

  werkzeugSetzen(w: Werkzeug): void {
    this.werkzeug = w;
    this.auswahlAnnotationId = null;
    this.einstellungenSpeichern();
    this.aendern();
  }

  farbeSetzen(f: string): void {
    this.farbe = f;
    const ann = this.aktiveAnnotation();
    if (ann) {
      this.snapshot();
      ann.farbe = f;
      this.schmutzig = true;
    }
    this.einstellungenSpeichern();
    this.aendern();
  }

  // Ohne Auswahl Vorgabe fuer neue Annotationen, mit Auswahl skaliert es
  // die ausgewaehlte (Pfeil ueber "staerke", sonst "groesse").
  groesseSetzen(g: number): void {
    this.neueGroesse = g;
    const ann = this.aktiveAnnotation();
    if (ann) {
      this.snapshot();
      if (ann.typ === "pfeil") ann.staerke = g; else ann.groesse = g;
      this.schmutzig = true;
    }
    this.einstellungenSpeichern();
    this.aendern();
  }

  // Like size: without a selection the default for new annotations, with a
  // selection it changes that annotation's opacity.
  deckkraftSetzen(d: number): void {
    this.neueDeckkraft = d;
    const ann = this.aktiveAnnotation();
    if (ann) {
      this.snapshot();
      ann.deckkraft = d;
      this.schmutzig = true;
    }
    this.einstellungenSpeichern();
    this.aendern();
  }

  editorBreiteSetzen(breite: number): void {
    this.editorBreite = breite;
    this.einstellungenSpeichern();
    this.aendern();
  }

  aktiveAnnotation(): Annotation | null {
    const b = this.aktivesBild();
    if (!b || !this.auswahlAnnotationId) return null;
    return b.annotationen.find(a => a.id === this.auswahlAnnotationId) || null;
  }

  annotationAuswaehlen(id: string | null): void {
    this.auswahlAnnotationId = id;
    this.aendern();
  }

  private kopieZustand(): UndoZustand {
    return this.bilder.map(b => ({ id: b.id, annotationen: structuredClone(b.annotationen), zuschnitt: b.zuschnitt ? { ...b.zuschnitt } : undefined }));
  }

  snapshot(): void {
    this.undoStack.push(this.kopieZustand());
    if (this.undoStack.length > UNDO_TIEFE) this.undoStack.shift();
    this.redoStack = [];
  }

  // mitSnapshot = false joins the previous undo step (label of a fresh arrow:
  // one undo removes arrow and label together).
  annotationHinzufuegen(bildId: string, annotation: Annotation, mitSnapshot = true): void {
    if (mitSnapshot) this.snapshot();
    const b = this.bilder.find(x => x.id === bildId);
    if (!b) return;
    b.annotationen.push(annotation);
    this.auswahlAnnotationId = annotation.id;
    this.schmutzig = true;
    this.aendern();
  }

  // Waehrend des Ziehens wiederholt aufgerufen; Snapshot einmal pro Geste
  // ueber beginneZiehGeste().
  annotationAktualisieren(bildId: string, annotationId: string, aktualisierung: Partial<Annotation>): void {
    const b = this.bilder.find(x => x.id === bildId);
    const a = b?.annotationen.find(x => x.id === annotationId);
    if (!a) return;
    Object.assign(a, aktualisierung);
    this.schmutzig = true;
    this.aendern();
  }

  beginneZiehGeste(): void { this.snapshot(); }

  annotationLoeschen(bildId: string, annotationId: string): void {
    this.snapshot();
    const b = this.bilder.find(x => x.id === bildId);
    if (!b) return;
    b.annotationen = b.annotationen.filter(a => a.id !== annotationId);
    if (this.auswahlAnnotationId === annotationId) this.auswahlAnnotationId = null;
    this.schmutzig = true;
    this.aendern();
  }

  undo(): void {
    const zustand = this.undoStack.pop();
    if (!zustand) return;
    this.redoStack.push(this.kopieZustand());
    this.zustandAnwenden(zustand);
    this.aendern();
  }

  redo(): void {
    const zustand = this.redoStack.pop();
    if (!zustand) return;
    this.undoStack.push(this.kopieZustand());
    this.zustandAnwenden(zustand);
    this.aendern();
  }

  private zustandAnwenden(zustand: UndoZustand): void {
    zustand.forEach(eintrag => {
      const b = this.bilder.find(x => x.id === eintrag.id);
      if (!b) return;
      b.annotationen = eintrag.annotationen;
      if (eintrag.zuschnitt) b.zuschnitt = eintrag.zuschnitt; else delete b.zuschnitt;
    });
    this.auswahlAnnotationId = null;
    this.schmutzig = true;
  }

  // Crop to r (relative to the currently visible frame). Annotations move
  // along; those whose anchor lies outside are dropped (undo restores them).
  // Returns the number of dropped annotations, null if nothing happened.
  zuschnittAnwenden(bildId: string, r: Zuschnitt): number | null {
    const b = this.bilder.find(x => x.id === bildId);
    if (!b) return null;
    this.snapshot();
    const { behalten, entfernt } = annotationenZuschneiden(b.annotationen, r);
    b.annotationen = behalten;
    b.zuschnitt = zuschnittKombinieren(b.zuschnitt, r);
    if (this.auswahlAnnotationId && !behalten.some(a => a.id === this.auswahlAnnotationId)) this.auswahlAnnotationId = null;
    this.schmutzig = true;
    this.aendern();
    return entfernt;
  }

  // Back to the whole loaded image (annotations keep their place on it).
  zuschnittZuruecksetzen(bildId: string): void {
    const b = this.bilder.find(x => x.id === bildId);
    if (!b?.zuschnitt) return;
    this.snapshot();
    b.annotationen = annotationenOhneZuschnitt(b.annotationen, b.zuschnitt);
    delete b.zuschnitt;
    this.schmutzig = true;
    this.aendern();
  }

  titelSetzen(bildId: string, wert: string): void {
    const b = this.bilder.find(x => x.id === bildId);
    if (!b) return;
    b.titel = wert;
    this.schmutzig = true;
    this.aendern();
  }

  notizSetzen(bildId: string, wert: string): void {
    const b = this.bilder.find(x => x.id === bildId);
    if (!b) return;
    b.notiz = wert;
    this.schmutzig = true;
    this.aendern();
  }
}

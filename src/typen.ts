// Datenmodell (portiert aus index.html v0.1.7, SPEZIFIKATION.md Abschnitt 4).
// Koordinaten sind IMMER relativ (0-1) zur Bildbreite/-hoehe - wichtigste
// Einzelregel des Projekts: Ansichtsbreite, Export-Aufloesung und Miniatur
// haengen davon ab.

export type Punkt = [number, number];

export type Werkzeug = "auswahl" | "pfeil" | "stern" | "asterisk" | "nummer" | "text";
export type SortierModus = "exif" | "dateiname" | "dateidatum" | "unsortiert";

export interface PfeilAnnotation { typ: "pfeil"; id: string; von: Punkt; nach: Punkt; farbe: string; staerke: number; deckkraft?: number; }
export interface PunktAnnotation { typ: "stern" | "asterisk"; id: string; pos: Punkt; farbe: string; groesse: number; deckkraft?: number; }
export interface NummerAnnotation { typ: "nummer"; id: string; pos: Punkt; nummer: number; text: string; farbe: string; groesse: number; deckkraft?: number; }
export interface TextAnnotation { typ: "text"; id: string; pos: Punkt; text: string; farbe: string; groesse: number; deckkraft?: number; }
// Crop rectangle relative (0-1) to the loaded image: x/y top left, b/h width/height.
export interface Zuschnitt { x: number; y: number; b: number; h: number; }

export type Annotation = PfeilAnnotation | PunktAnnotation | NummerAnnotation | TextAnnotation;

export interface Bild {
  id: string;
  dateiname: string;          // Originalname der Quelldatei
  exportBasisname: string;    // Originalname ohne Endung, kollisionsfrei im Projekt
  exportname: string;         // finaler Dateiname (State.exportnamenAktualisieren)
  format: "jpeg" | "png";
  aufnahmezeit: string | null;
  hatExif: boolean;
  aktiv: boolean;
  titel: string;
  notiz: string;
  annotationen: Annotation[];
  img: HTMLImageElement;
  breite: number;
  hoehe: number;
  lastModifiedMs: number;
  importReihenfolge: number;
  // Seit dem Plugin: Pfad der zuletzt gespeicherten Datei im Vault (fuer
  // erneutes Speichern = Ueberschreiben statt Duplikat).
  vaultPfad: string | null;
  // Footnote texts of markers that are already burned into the saved vault
  // image (reopened notes). Empty for freshly loaded images.
  fussnoten: string[];
  // true = img is the saved (burned-in) vault file of a reopened note: there is
  // no original any more, new annotations are drawn on top of it.
  ausVault?: boolean;
  // Set when reopening a note: keeps the file name the image has in the vault
  // (e.g. renamed by hand) until prefix / custom name are changed.
  festerName?: string;
  // Crop (not destructive until saving). Annotations are relative to the
  // cropped frame. breite/hoehe stay the size of img.
  zuschnitt?: Zuschnitt;
}

export interface ExportOptionen {
  maxKante: number;   // 0 = Original
  qualitaet: number;  // JPEG 0.7-1.0
  praefix: string;    // zusaetzlicher Praefix hinter dem Datum
  eigenerName: string; // ersetzt Datum + Praefix komplett (Name + laufende Nummer)
  notizTitel?: string; // Dateiname (= Titel) einer NEUEN Notiz; leer = Namensmuster aus den Einstellungen
}

export const FARBPALETTE = ["#5A5A5A", "#FFFFFF", "#FFB067", "#4EA1FF"]; // Dunkelgrau, Weiss, Orange (pastell), Blau
export const FARBNAMEN: Record<string, string> = {
  "#5A5A5A": "Dark grey", "#FFFFFF": "White", "#FFB067": "Orange", "#4EA1FF": "Blue",
};
export const DECKKRAFT_STANDARD = 0.5; // opacity of annotations (missing value = default)
export const EDITOR_BREITE_STANDARD = 700; // Obsidian-Standardbreite fuer Notizen

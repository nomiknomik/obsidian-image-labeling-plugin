// Datenmodell (portiert aus index.html v0.1.7, SPEZIFIKATION.md Abschnitt 4).
// Koordinaten sind IMMER relativ (0-1) zur Bildbreite/-hoehe - wichtigste
// Einzelregel des Projekts: Ansichtsbreite, Export-Aufloesung und Miniatur
// haengen davon ab.

export type Punkt = [number, number];

export type Werkzeug = "auswahl" | "pfeil" | "stern" | "asterisk" | "nummer" | "text";
export type SortierModus = "exif" | "dateiname" | "dateidatum" | "unsortiert";

export interface PfeilAnnotation { typ: "pfeil"; id: string; von: Punkt; nach: Punkt; farbe: string; staerke: number; }
export interface PunktAnnotation { typ: "stern" | "asterisk"; id: string; pos: Punkt; farbe: string; groesse: number; }
export interface NummerAnnotation { typ: "nummer"; id: string; pos: Punkt; nummer: number; text: string; farbe: string; groesse: number; }
export interface TextAnnotation { typ: "text"; id: string; pos: Punkt; text: string; farbe: string; groesse: number; }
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
  // true, wenn das Original beim Wiederoeffnen nicht gefunden wurde - dann
  // zeigt img die bereits gespeicherte (eingebrannte) Vault-Datei, Annotationen
  // sind gesperrt und die Datei wird beim Speichern nicht neu geschrieben.
  originalFehlt: boolean;
}

export interface ExportOptionen {
  maxKante: number;   // 0 = Original
  qualitaet: number;  // JPEG 0.7-1.0
  praefix: string;    // zusaetzlicher Praefix hinter dem Datum
  eigenerName: string; // ersetzt Datum + Praefix komplett (Name + laufende Nummer)
  svg?: boolean;      // experimental: save SVG (clean original embedded + vector annotations on top)
  notizTitel?: string; // Dateiname (= Titel) einer NEUEN Notiz; leer = Namensmuster aus den Einstellungen
}

export const FARBPALETTE = ["#5A5A5A", "#FFFFFF", "#FFB067", "#4EA1FF"]; // Dunkelgrau, Weiss, Orange (pastell), Blau
export const FARBNAMEN: Record<string, string> = {
  "#5A5A5A": "Dark grey", "#FFFFFF": "White", "#FFB067": "Orange", "#4EA1FF": "Blue",
};
export const EDITOR_BREITE_STANDARD = 700; // Obsidian-Standardbreite fuer Notizen

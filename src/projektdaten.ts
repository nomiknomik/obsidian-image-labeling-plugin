// Projektdaten in der Notiz: der erzeugte Markdown-Block wird von zwei
// Obsidian-Kommentaren (%%...%%) eingerahmt. Der Startkommentar traegt die
// komplett serialisierten Projektdaten (Annotationen als Vektoren, Titel,
// Notizen, Reihenfolge, Original-Pfade, Export-Optionen), mit deflate-raw
// komprimiert und base64-kodiert. In der Leseansicht sind %%-Kommentare
// unsichtbar; im Bearbeitungsmodus erscheinen sie als eine unscheinbare Zeile.
//
//   %%op-bild-labeling v1 <projektId> <base64>%%
//   ##### Titel
//   ![[2026-11-30_IMG_4821.jpg]]
//   ...
//   %%/op-bild-labeling <projektId>%%
//
// Damit kann das Plugin die Notiz spaeter wieder oeffnen, die Originale
// (ausserhalb des Vaults) neu laden und beim erneuten Speichern genau diesen
// Block ersetzen statt einen zweiten anzuhaengen.

import type { Annotation, ExportOptionen, SortierModus } from "./typen";

export const DATEN_VERSION = 1;

export interface GespeichertesBild {
  id: string;
  dateiname: string;
  /** nur in Daten aus 0.1.0 vorhanden, wird ignoriert und nicht mehr geschrieben */
  originalPfad?: string | null;
  exportBasisname: string;
  format: "jpeg" | "png";
  aufnahmezeit: string | null;
  hatExif: boolean;
  lastModifiedMs: number;
  importReihenfolge: number;
  aktiv: boolean;
  titel: string;
  notiz: string;
  annotationen: Annotation[];
  vaultPfad: string | null;
  /** Pixelmasse des Originals (fuer Platzhalter ohne Vault-Datei), ab 0.1.1 */
  breite?: number;
  hoehe?: number;
}

export interface Projektdaten {
  v: number;
  projektId: string;
  datum: string | null;
  sortierModus: SortierModus;
  export: ExportOptionen;
  bilder: GespeichertesBild[];
}

export interface GefundenerBlock {
  projektId: string;
  start: number;      // Offset des Startkommentars
  ende: number;       // Offset hinter dem Endkommentar
  daten: Projektdaten | null; // null = Daten defekt/unlesbar
  rohDaten: string;
}

const START_RE = /%%op-bild-labeling v(\d+) ([a-z0-9]+) ([A-Za-z0-9+/=]+)%%/g;

// ---------- base64 + Kompression (ohne Node-Abhaengigkeit, auch im Test) ----------

function bytesZuBase64(bytes: Uint8Array): string {
  let bin = "";
  const stueck = 0x8000;
  for (let i = 0; i < bytes.length; i += stueck) {
    bin += String.fromCharCode(...bytes.subarray(i, i + stueck));
  }
  return btoa(bin);
}

function base64ZuBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function durchStream(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const antwort = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await antwort.arrayBuffer());
}

export async function kodieren(daten: Projektdaten): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(daten));
  return bytesZuBase64(await durchStream(json, new CompressionStream("deflate-raw")));
}

export async function dekodieren(b64: string): Promise<Projektdaten> {
  const bytes = await durchStream(base64ZuBytes(b64), new DecompressionStream("deflate-raw"));
  const daten = JSON.parse(new TextDecoder().decode(bytes)) as Partial<Projektdaten> | null;
  if (!daten || !Array.isArray(daten.bilder) || typeof daten.projektId !== "string") {
    throw new Error("Ungueltige Projektdaten");
  }
  return daten as Projektdaten;
}

// ---------- Block erzeugen / finden / ersetzen ----------

export async function blockErzeugen(daten: Projektdaten, markdown: string): Promise<string> {
  const b64 = await kodieren(daten);
  return `%%op-bild-labeling v${DATEN_VERSION} ${daten.projektId} ${b64}%%\n${markdown.trim()}\n%%/op-bild-labeling ${daten.projektId}%%`;
}

export async function bloeckeFinden(text: string): Promise<GefundenerBlock[]> {
  const gefunden: GefundenerBlock[] = [];
  START_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = START_RE.exec(text))) {
    const projektId = m[2];
    const endMarke = `%%/op-bild-labeling ${projektId}%%`;
    const endIndex = text.indexOf(endMarke, m.index);
    const ende = endIndex === -1 ? m.index + m[0].length : endIndex + endMarke.length;
    let daten: Projektdaten | null;
    try { daten = await dekodieren(m[3]); } catch { daten = null; }
    gefunden.push({ projektId, start: m.index, ende, daten, rohDaten: m[3] });
  }
  return gefunden;
}

// Ersetzt den Block mit gleicher projektId; gibt null zurueck, wenn keiner
// existiert (dann muss der Aufrufer neu einfuegen).
export function blockErsetzen(text: string, projektId: string, neuerBlock: string): string | null {
  START_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = START_RE.exec(text))) {
    if (m[2] !== projektId) continue;
    const endMarke = `%%/op-bild-labeling ${projektId}%%`;
    const endIndex = text.indexOf(endMarke, m.index);
    const ende = endIndex === -1 ? m.index + m[0].length : endIndex + endMarke.length;
    return text.slice(0, m.index) + neuerBlock + text.slice(ende);
  }
  return null;
}

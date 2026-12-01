// Projektdaten in der Notiz: der erzeugte Markdown-Block wird von zwei kurzen
// Obsidian-Kommentaren (%%...%%) eingerahmt. Die komplett serialisierten
// Projektdaten (Annotationen als Vektoren, Titel, Notizen, Reihenfolge,
// Export-Optionen; deflate-raw komprimiert, base64-kodiert) stehen seit
// Format v2 GANZ UNTEN im Block in einem eingeklappten <details>-Element - der grosse
// Text stoert so weder beim Lesen noch beim Bearbeiten.
//
//   %%op-bild-labeling v2 <projektId>%%
//   ##### Titel
//   ![[2026-11-30_01.jpg]]
//   ...
//   %%/op-bild-labeling <projektId>%%
//
//   <details><summary>Project data (Image Labeling)</summary>op-bild-labeling-daten <projektId> <base64></details>
//
// Format v1 (alles im Startkommentar) wird weiter gelesen und beim naechsten
// Speichern in v2 umgeschrieben.
//
// Damit kann das Plugin die Notiz spaeter wieder oeffnen, die Originale
// (ausserhalb des Vaults) neu laden und beim erneuten Speichern genau diesen
// Block ersetzen statt einen zweiten anzuhaengen.

import type { Annotation, ExportOptionen, SortierModus } from "./typen";

export const DATEN_VERSION = 2;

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

const DATEN_TITEL = "Project data (Image Labeling)";
// Beide Formate: v1 traegt die Daten im Startkommentar, v2 nur die Projekt-ID.
const START_RE = /%%op-bild-labeling v(\d+) ([a-z0-9]+)(?: ([A-Za-z0-9+/=]+))?%%/g;
// <details> element (current) or the callout of 0.2.0 (still read).
const DATEN_ZEILE_RE = /(?:\r?\n)*(?:<details>\s*<summary>[^<]*<\/summary>\s*op-bild-labeling-daten (?:[a-z0-9]{8} )?([A-Za-z0-9+/=]+)\s*<\/details>|> \[!info\]-[^\n]*\r?\n> op-bild-labeling-daten (?:[a-z0-9]{8} )?([A-Za-z0-9+/=]+))/y;

interface Fundstelle { projektId: string; start: number; ende: number; b64: string | null }

function fundstellen(text: string): Fundstelle[] {
  const out: Fundstelle[] = [];
  START_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = START_RE.exec(text))) {
    const projektId = m[2];
    const endMarke = `%%/op-bild-labeling ${projektId}%%`;
    const endIndex = text.indexOf(endMarke, m.index);
    let ende = endIndex === -1 ? m.index + m[0].length : endIndex + endMarke.length;
    let b64: string | null = m[3] ?? null;
    if (!b64 && endIndex !== -1) {
      DATEN_ZEILE_RE.lastIndex = ende;
      const d = DATEN_ZEILE_RE.exec(text);
      if (d) { b64 = d[1] ?? d[2]; ende = DATEN_ZEILE_RE.lastIndex; }
    }
    out.push({ projektId, start: m.index, ende, b64 });
  }
  return out;
}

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
    throw new Error("Invalid project data");
  }
  return daten as Projektdaten;
}

// ---------- Block erzeugen / finden / ersetzen ----------

export async function blockErzeugen(daten: Projektdaten, markdown: string): Promise<string> {
  const b64 = await kodieren(daten);
  const id = daten.projektId;
  return `%%op-bild-labeling v${DATEN_VERSION} ${id}%%\n${markdown.trim()}\n%%/op-bild-labeling ${id}%%\n\n`
    + `<details><summary>${DATEN_TITEL}</summary>op-bild-labeling-daten ${id} ${b64}</details>`;
}

export async function bloeckeFinden(text: string): Promise<GefundenerBlock[]> {
  const gefunden: GefundenerBlock[] = [];
  for (const f of fundstellen(text)) {
    let daten: Projektdaten | null = null;
    if (f.b64) { try { daten = await dekodieren(f.b64); } catch { daten = null; } }
    gefunden.push({ projektId: f.projektId, start: f.start, ende: f.ende, daten, rohDaten: f.b64 ?? "" });
  }
  return gefunden;
}

// Ersetzt den Block mit gleicher projektId; gibt null zurueck, wenn keiner
// existiert (dann muss der Aufrufer neu einfuegen).
export function blockErsetzen(text: string, projektId: string, neuerBlock: string): string | null {
  const f = fundstellen(text).find(x => x.projektId === projektId);
  if (!f) return null;
  // The block ends in a callout: text directly after it would be swallowed by
  // the (collapsed) details element, so make sure a blank line follows.
  let rest = text.slice(f.ende);
  if (rest.trim() && !/^\r?\n[ \t]*\r?\n/.test(rest)) rest = "\n\n" + rest.replace(/^\r?\n/, "");
  return text.slice(0, f.start) + neuerBlock + rest;
}

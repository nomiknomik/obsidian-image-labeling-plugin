// Bildquelle AUSSERHALB des Vaults. Obsidian (Desktop) laeuft in Electron:
// ein <input type="file"> oeffnet den nativen System-Dateidialog, der auf
// jeden Ordner zeigen kann - nicht nur auf den Vault. Den absoluten Pfad der
// gewaehlten Datei liefert Electron ueber webUtils.getPathForFile (neu) bzw.
// File.path (alt); er wird nur fuer das spaetere Wiederoeffnen gespeichert.
// Gelesen wird ausschliesslich lokal (File-API bzw. Node-fs), nie ueber das Netz.

import { liesAufnahmezeit } from "./exif";
import type { Bild } from "./typen";

// Nur Desktop (manifest: isDesktopOnly) - Node- und Electron-Module stehen
// dort zur Verfuegung und werden von esbuild als extern behandelt.
import { promises as fsPromises } from "fs";
import * as path from "path";
import * as electron from "electron";

export function pfadVonDatei(file: File): string | null {
  try {
    const p = electron.webUtils?.getPathForFile(file);
    if (p) return p;
  } catch { /* aeltere Electron-Version */ }
  const alt = (file as File & { path?: string }).path;
  return alt || null;
}

export function istBildDatei(f: { name: string; type?: string }): boolean {
  return /^image\/(jpe?g|png)$/.test(f.type || "") || /\.(jpe?g|png)$/i.test(f.name);
}

export function formatErkennen(f: { name: string; type?: string }): "jpeg" | "png" {
  return /^image\/png$/.test(f.type || "") || /\.png$/i.test(f.name) ? "png" : "jpeg";
}

// Liest eine Datei ueber ihren absoluten Pfad (Wiederoeffnen aus der Notiz).
export async function dateiVonPfad(pfad: string): Promise<File | null> {
  try {
    const [inhalt, stat] = await Promise.all([fsPromises.readFile(pfad), fsPromises.stat(pfad)]);
    const name = path.basename(pfad);
    const type = formatErkennen({ name }) === "png" ? "image/png" : "image/jpeg";
    const bytes = new Uint8Array(inhalt.buffer, inhalt.byteOffset, inhalt.byteLength);
    return new File([bytes], name, { type, lastModified: stat.mtimeMs });
  } catch {
    return null;
  }
}

export function ordnerVonPfad(pfad: string): string {
  return path.dirname(pfad);
}

function zeitAusLastModified(ms: number): string | null {
  if (!ms) return null;
  const d = new Date(ms);
  if (isNaN(d.getTime())) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function bildElementLaden(blob: Blob, urls: Set<string>): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    urls.add(url); // wird beim Schliessen des Tabs bzw. Zuruecksetzen freigegeben
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => { URL.revokeObjectURL(url); urls.delete(url); reject(new Error("Bild konnte nicht geladen werden")); };
    img.src = url;
  });
}

export function basisname(dateiname: string): string {
  const i = dateiname.lastIndexOf(".");
  return i > -1 ? dateiname.slice(0, i) : dateiname;
}

// Erzeugt ein neues Bild-Objekt aus einer Datei (Fallback-Kette fuer die
// Aufnahmezeit: EXIF -> Dateidatum).
export async function bildAusDatei(file: File, id: string, urls: Set<string>, pfad: string | null): Promise<Bild> {
  const format = formatErkennen(file);
  const exifZeit = format === "jpeg" ? await liesAufnahmezeit(file) : null;
  const img = await bildElementLaden(file, urls);
  const basis = basisname(file.name);
  return {
    id,
    dateiname: file.name,
    originalPfad: pfad,
    exportBasisname: basis,
    exportname: basis,
    format,
    aufnahmezeit: exifZeit || zeitAusLastModified(file.lastModified),
    hatExif: !!exifZeit,
    aktiv: true,
    titel: "",
    notiz: "",
    annotationen: [],
    img,
    breite: img.naturalWidth,
    hoehe: img.naturalHeight,
    lastModifiedMs: file.lastModified || 0,
    importReihenfolge: 0,
    vaultPfad: null,
    originalFehlt: false,
  };
}

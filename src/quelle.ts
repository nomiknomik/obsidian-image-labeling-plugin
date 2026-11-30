// Bildquelle AUSSERHALB des Vaults. Obsidian laeuft in Electron: ein
// <input type="file"> oeffnet den nativen System-Dateidialog, der auf jeden
// Ordner zeigen kann - nicht nur auf den Vault. Zusaetzlich Drag&Drop aus
// Explorer/Finder. Beides liefert File-Objekte des Browsers; das Plugin
// greift nie selbst auf das Dateisystem zu (kein Node-fs) und speichert
// keine lokalen Pfade.

import { liesAufnahmezeit } from "./exif";
import type { Bild } from "./typen";

export function istBildDatei(f: { name: string; type?: string }): boolean {
  return /^image\/(jpe?g|png)$/.test(f.type || "") || /\.(jpe?g|png)$/i.test(f.name);
}

export function formatErkennen(f: { name: string; type?: string }): "jpeg" | "png" {
  return /^image\/png$/.test(f.type || "") || /\.png$/i.test(f.name) ? "png" : "jpeg";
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

// Grauer Platzhalter fuer Bilder ohne Vault-Datei (z. B. abgewaehlt und nie
// gespeichert), bis das Original per Drag&Drop/Dialog zugeordnet wird.
export function platzhalterBild(breite: number, hoehe: number, dateiname: string, urls: Set<string>): Promise<HTMLImageElement> {
  const b = Math.max(40, Math.round(breite)), h = Math.max(30, Math.round(hoehe));
  const canvas = createEl("canvas");
  canvas.width = b;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#6b6b6b";
    ctx.fillRect(0, 0, b, h);
    ctx.fillStyle = "#f0f0f0";
    ctx.font = `${Math.max(10, Math.round(b / 22))}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(dateiname, b / 2, h / 2 - b / 30);
    ctx.fillText("Original zuordnen", b / 2, h / 2 + b / 30);
  }
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (blob) resolve(bildElementLaden(blob, urls));
    else reject(new Error("Platzhalter konnte nicht erzeugt werden"));
  }));
}

export function basisname(dateiname: string): string {
  const i = dateiname.lastIndexOf(".");
  return i > -1 ? dateiname.slice(0, i) : dateiname;
}

// Erzeugt ein neues Bild-Objekt aus einer Datei (Fallback-Kette fuer die
// Aufnahmezeit: EXIF -> Dateidatum).
export async function bildAusDatei(file: File, id: string, urls: Set<string>): Promise<Bild> {
  const format = formatErkennen(file);
  const exifZeit = format === "jpeg" ? await liesAufnahmezeit(file) : null;
  const img = await bildElementLaden(file, urls);
  const basis = basisname(file.name);
  return {
    id,
    dateiname: file.name,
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

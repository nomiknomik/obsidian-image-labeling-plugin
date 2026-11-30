// Ersetzt den ZipWriter des Browser-Tools: schreibt die annotierten Bilder
// ueber die Vault-API in den Anhangsordner und fuegt den Markdown-Block
// direkt in eine Notiz ein (neu aus Vorlage, aktuelle Notiz an der
// Cursorposition, frei gewaehlte Notiz oder die Ursprungsnotiz).

import { App, MarkdownView, normalizePath, TFile, TFolder } from "obsidian";
import { bildAlsBytes } from "./renderer";
import { heutigesDatum, ProjektState } from "./state";
import { blockErsetzen, blockErzeugen, Projektdaten } from "./projektdaten";
import type { PluginEinstellungen } from "./einstellungen";
import type { Bild } from "./typen";

export type Ziel =
  | { art: "neu" }
  | { art: "notiz"; datei: TFile; editor?: MarkdownView | null };

export interface SpeicherErgebnis {
  notiz: TFile;
  bilderGeschrieben: number;
  bilderUebersprungen: number;
  markdownFeld: string;
}

export function projektdatenAusState(state: ProjektState): Projektdaten {
  return {
    v: 1,
    projektId: state.projektId,
    datum: state.datum,
    sortierModus: state.sortierModus,
    export: { ...state.exportOptionen },
    bilder: state.bilder.map(b => ({
      id: b.id,
      dateiname: b.dateiname,
      exportBasisname: b.exportBasisname,
      format: b.format,
      aufnahmezeit: b.aufnahmezeit,
      hatExif: b.hatExif,
      lastModifiedMs: b.lastModifiedMs,
      importReihenfolge: b.importReihenfolge,
      aktiv: b.aktiv,
      titel: b.titel,
      notiz: b.notiz,
      annotationen: b.annotationen,
      vaultPfad: b.vaultPfad,
      breite: b.breite,
      hoehe: b.hoehe,
    })),
  };
}

function ordnerVon(pfad: string): string {
  const i = pfad.lastIndexOf("/");
  return i > -1 ? pfad.slice(0, i) : "";
}

async function ordnerSicherstellen(app: App, ordner: string): Promise<void> {
  if (!ordner) return;
  const vorhanden = app.vault.getAbstractFileByPath(ordner);
  if (vorhanden instanceof TFolder) return;
  if (vorhanden) throw new Error(`„${ordner}“ ist eine Datei, kein Ordner.`);
  await app.vault.createFolder(ordner);
}

// Freier Pfad "<ordner>/<name>", bei Belegung "<name> 1", "<name> 2" ...
function freierPfad(app: App, ordner: string, name: string): string {
  const punkt = name.lastIndexOf(".");
  const stamm = punkt > -1 ? name.slice(0, punkt) : name;
  const endung = punkt > -1 ? name.slice(punkt) : "";
  let kandidat = normalizePath(ordner ? `${ordner}/${name}` : name);
  let n = 1;
  while (app.vault.getAbstractFileByPath(kandidat)) {
    kandidat = normalizePath(ordner ? `${ordner}/${stamm} ${n}${endung}` : `${stamm} ${n}${endung}`);
    n++;
  }
  return kandidat;
}

async function zielPfadFuerBild(app: App, einst: PluginEinstellungen, name: string, notizPfad: string): Promise<string> {
  if (einst.bildOrdner) {
    await ordnerSicherstellen(app, normalizePath(einst.bildOrdner));
    return freierPfad(app, normalizePath(einst.bildOrdner), name);
  }
  // Obsidians Anhangsordner (beruecksichtigt "gleicher Ordner wie Notiz",
  // Unterordner usw.) und haengt bei Belegung selbst eine Nummer an.
  const p = await app.fileManager.getAvailablePathForAttachment(name, notizPfad);
  await ordnerSicherstellen(app, ordnerVon(p));
  return p;
}

function eigeneDatei(app: App, b: Bild): TFile | null {
  if (!b.vaultPfad) return null;
  const f = app.vault.getAbstractFileByPath(b.vaultPfad);
  return f instanceof TFile ? f : null;
}

// Schreibt alle aktiven Bilder. Bereits gespeicherte Bilder (vaultPfad) werden
// ueberschrieben statt dupliziert; hat sich der Exportname geaendert (z.B.
// Reihenfolge im "Eigener Name"-Modus), wird die Datei per fileManager
// umbenannt - Obsidian passt dabei Links in anderen Notizen an. Zwei Phasen
// (erst auf Zwischennamen, dann auf Zielnamen), damit Vertauschungen wie
// _01 <-> _02 nicht kollidieren.
async function bilderSchreiben(app: App, state: ProjektState, einst: PluginEinstellungen, notizPfad: string,
  fortschritt: (t: string) => void): Promise<{ geschrieben: number; uebersprungen: number; umbenannt: [string, string][] }> {
  const aktive = state.bilder.filter(b => b.aktiv);

  const umbenennen: { b: Bild; datei: TFile; alterName: string }[] = [];
  for (const b of aktive) {
    const datei = eigeneDatei(app, b);
    if (!datei) { b.vaultPfad = null; continue; }
    if (datei.name !== b.exportname) umbenennen.push({ b, datei, alterName: datei.name });
  }
  for (const { b, datei } of umbenennen) {
    const zwischen = freierPfad(app, datei.parent?.path === "/" ? "" : (datei.parent?.path || ""), `__opbl_${state.projektId}_${b.id}.${datei.extension}`);
    await app.fileManager.renameFile(datei, zwischen);
    b.vaultPfad = zwischen;
  }
  for (const { b } of umbenennen) {
    const datei = eigeneDatei(app, b);
    if (!datei) continue;
    const ziel = freierPfad(app, ordnerVon(datei.path), b.exportname);
    await app.fileManager.renameFile(datei, ziel);
    b.vaultPfad = ziel;
  }

  let geschrieben = 0, uebersprungen = 0, i = 0;
  for (const b of aktive) {
    i++;
    if (b.originalFehlt) {
      // Ohne Original kann nicht neu gerendert werden - die vorhandene
      // (bereits eingebrannte) Datei bleibt unveraendert.
      if (!eigeneDatei(app, b)) b.vaultPfad = null;
      uebersprungen++;
      continue;
    }
    fortschritt(`Speichere Bild ${i}/${aktive.length}…`);
    const bytes = await bildAlsBytes(b, state.exportOptionen.maxKante, state.exportOptionen.qualitaet);
    const vorhanden = eigeneDatei(app, b);
    if (vorhanden) {
      await app.vault.modifyBinary(vorhanden, bytes);
    } else {
      const pfad = await zielPfadFuerBild(app, einst, b.exportname, notizPfad);
      const neu = await app.vault.createBinary(pfad, bytes);
      b.vaultPfad = neu.path;
    }
    geschrieben++;
  }
  return { geschrieben, uebersprungen, umbenannt: umbenennen.map(u => [u.alterName, u.b.exportname] as [string, string]) };
}

// Ersetzt im (ggf. von Hand bearbeiteten) Markdown jedes ![[exportname]] durch
// den Link auf die tatsaechlich gespeicherte Datei - so, wie Obsidian ihn
// gemaess "Dateien & Links" selbst erzeugen wuerde.
function linksAufloesen(app: App, state: ProjektState, markdown: string, notizPfad: string): string {
  let text = markdown;
  for (const b of state.bilder) {
    const datei = eigeneDatei(app, b);
    if (!datei) continue;
    let link = app.fileManager.generateMarkdownLink(datei, notizPfad);
    if (!link.startsWith("!")) link = "!" + link;
    text = text.split(`![[${b.exportname}]]`).join(link);
  }
  return text;
}

function namePlatzhalter(state: ProjektState): string {
  return (state.exportOptionen.eigenerName || "").trim() || (state.exportOptionen.praefix || "").trim() || "OP-Bilder";
}

function platzhalterErsetzen(vorlage: string, werte: Record<string, string>): string {
  return vorlage.replace(/\{\{(\w+)\}\}/g, (ganz, schluessel: string) => (schluessel in werte ? werte[schluessel] : ganz));
}

async function neueNotizPfad(app: App, einst: PluginEinstellungen, state: ProjektState): Promise<string> {
  const datum = state.datum || heutigesDatum();
  const roh = platzhalterErsetzen(einst.neueNotizName, { datum, name: namePlatzhalter(state) });
  const name = roh.replace(/[\\/:*?"<>|#^[\]]/g, "-").trim() || `${datum} OP-Bilder`;
  let ordner = einst.neueNotizOrdner ? normalizePath(einst.neueNotizOrdner) : app.fileManager.getNewFileParent("").path;
  if (ordner === "/") ordner = "";
  await ordnerSicherstellen(app, ordner);
  return freierPfad(app, ordner, name + ".md");
}

async function vorlageLesen(app: App, einst: PluginEinstellungen): Promise<string | null> {
  if (!einst.vorlagePfad) return null;
  let pfad = normalizePath(einst.vorlagePfad);
  if (!pfad.endsWith(".md")) pfad += ".md";
  const f = app.vault.getAbstractFileByPath(pfad);
  if (!(f instanceof TFile)) throw new Error(`Vorlage „${einst.vorlagePfad}“ nicht gefunden.`);
  return app.vault.read(f);
}

export async function speichern(
  app: App, state: ProjektState, einst: PluginEinstellungen, markdownFeld: string, ziel: Ziel,
  fortschritt: (t: string) => void = () => {},
): Promise<SpeicherErgebnis> {
  if (!state.bilder.some(b => b.aktiv)) throw new Error("Kein aktives Bild.");

  // Datum beim ersten Speichern festschreiben (Kollisionsschutz bleibt, aber
  // erneutes Speichern an einem anderen Tag benennt nicht alles um).
  if (!state.datum) {
    state.datum = heutigesDatum();
    state.exportnamenAktualisieren();
  }

  const notizPfad = ziel.art === "neu" ? await neueNotizPfad(app, einst, state) : ziel.datei.path;

  const { geschrieben, uebersprungen, umbenannt } = await bilderSchreiben(app, state, einst, notizPfad, fortschritt);

  // Von Hand bearbeiteter Markdown (z.B. aus der Notiz uebernommen) kann noch
  // alte Dateinamen enthalten - auf die neuen Exportnamen nachziehen.
  let markdownNeu = markdownFeld;
  for (const [alt, neu] of umbenannt) markdownNeu = markdownNeu.split(`![[${alt}]]`).join(`![[${neu}]]`);

  const markdown = linksAufloesen(app, state, markdownNeu, notizPfad);
  const block = einst.projektdatenInNotiz ? await blockErzeugen(projektdatenAusState(state), markdown) : markdown.trim();

  let notiz: TFile;
  if (ziel.art === "neu") {
    const vorlage = await vorlageLesen(app, einst);
    const werte = { datum: state.datum, name: namePlatzhalter(state), bilder: block };
    let inhalt: string;
    if (vorlage === null) inhalt = block + "\n";
    else if (vorlage.includes("{{bilder}}")) inhalt = platzhalterErsetzen(vorlage, werte);
    else inhalt = platzhalterErsetzen(vorlage, werte).replace(/\s*$/, "") + "\n\n" + block + "\n";
    notiz = await app.vault.create(notizPfad, inhalt);
  } else {
    notiz = ziel.datei;
    let ersetzt = false;
    await app.vault.process(notiz, text => {
      const neu = blockErsetzen(text, state.projektId, block);
      if (neu !== null) { ersetzt = true; return neu; }
      return text;
    });
    if (!ersetzt) {
      const editor = ziel.editor && ziel.editor.file?.path === notiz.path ? ziel.editor.editor : null;
      if (editor) {
        // An der Cursorposition der Notiz einfuegen, mit Leerzeilen abgesetzt.
        const cursor = editor.getCursor();
        const zeile = editor.getLine(cursor.line);
        const vorText = cursor.line > 0 || zeile.length > 0 ? "\n\n" : "";
        editor.replaceRange(vorText + block + "\n", cursor);
      } else {
        await app.vault.process(notiz, text => (text.replace(/\s*$/, "") ? text.replace(/\s*$/, "") + "\n\n" : "") + block + "\n");
      }
    }
  }

  state.zielNotizPfad = notiz.path;
  state.schmutzig = false;
  state.aendern();
  return { notiz, bilderGeschrieben: geschrieben, bilderUebersprungen: uebersprungen, markdownFeld: markdownNeu };
}


// Writes the annotated images through the vault API into the attachment
// folder and inserts the Markdown block into a note (new from template,
// current note at the cursor, any chosen note, or the note it came from).

import { App, MarkdownView, normalizePath, TFile, TFolder } from "obsidian";
import { bildAlsBytes } from "./renderer";
import { heutigesDatum, ProjektState } from "./state";
import { blockErsetzen, blockErzeugen, DATEN_VERSION, Projektdaten } from "./projektdaten";
import type { PluginEinstellungen } from "./einstellungen";
import { textBereichSchreiben } from "./nativ";
import type { Annotation, Bild } from "./typen";

export type Ziel =
  | { art: "neu" }
  | { art: "notiz"; datei: TFile; editor?: MarkdownView | null };

export interface SpeicherErgebnis {
  notiz: TFile;
  bilderGeschrieben: number;
  bilderUebersprungen: number;
  markdownFeld: string;
  // Reopened images that got new annotations burned in by this save.
  neuEingebrannt: { bild: Bild; annotationen: Annotation[] }[];
}

export function projektdatenAusState(state: ProjektState): Projektdaten {
  return {
    v: DATEN_VERSION,
    projektId: state.projektId,
    datum: state.datum,
    sortierModus: state.sortierModus,
    export: { ...state.exportOptionen },
    // Only SAVED images, identified by their vault file name - no original
    // names, paths or annotation vectors (the saved file is the image).
    bilder: state.bilder.filter(b => b.aktiv).map(b => ({
      name: (b.vaultPfad ? b.vaultPfad.split("/").pop() : null) || b.exportname,
      titel: b.titel,
      notiz: b.notiz,
      fussnoten: [...b.fussnoten, ...b.annotationen.filter(a => a.typ === "nummer").map(a => a.text)],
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
  if (vorhanden) throw new Error(`"${ordner}" is a file, not a folder.`);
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

// Replaces a vault image with new content without destroying the original:
// the old file goes to the system trash (macOS Trash / Windows Recycle Bin);
// where that is not available (e.g. mobile) Obsidian falls back to the vault's
// .trash folder. Then the new image is created under the same path, so all
// links stay valid. If the write fails after trashing, the original can still
// be restored. Deliberately independent of the "Deleted files" setting, which
// may be "permanently delete".
export async function ersetzenMitPapierkorb(app: App, datei: TFile, bytes: ArrayBuffer): Promise<TFile> {
  const pfad = datei.path;
  // eslint-disable-next-line obsidianmd/prefer-file-manager-trash-file -- originals must stay restorable even if "Deleted files" is set to permanently delete
  await app.vault.trash(datei, true);
  return app.vault.createBinary(pfad, bytes);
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
  fortschritt: (t: string) => void): Promise<{ geschrieben: number; uebersprungen: number; neuEingebrannt: { bild: Bild; annotationen: Annotation[] }[]; umbenannt: [string, string][] }> {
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
  const neuEingebrannt: { bild: Bild; annotationen: Annotation[] }[] = [];
  for (const b of aktive) {
    i++;
    if (b.ausVault && !b.annotationen.length && eigeneDatei(app, b)) {
      // Reopened image without new annotations: the saved file already is the
      // result - leave it untouched (no extra JPEG generation loss).
      uebersprungen++;
      continue;
    }
    fortschritt(`Saving image ${i}/${aktive.length}…`);
    const eingebrannt = [...b.annotationen]; // exactly what gets rendered (edits during the save are not part of it)
    const bytes = await bildAlsBytes(b, state.exportOptionen.maxKante, state.exportOptionen.qualitaet);
    const vorhanden = eigeneDatei(app, b);
    if (vorhanden) {
      b.vaultPfad = (await ersetzenMitPapierkorb(app, vorhanden, bytes)).path;
    } else {
      const pfad = await zielPfadFuerBild(app, einst, b.exportname, notizPfad);
      const neu = await app.vault.createBinary(pfad, bytes);
      b.vaultPfad = neu.path;
    }
    geschrieben++;
    if (b.ausVault) neuEingebrannt.push({ bild: b, annotationen: eingebrannt });
  }
  return { geschrieben, uebersprungen, neuEingebrannt, umbenannt: umbenennen.map(u => [u.alterName, u.b.exportname] as [string, string]) };
}

// Ersetzt im (ggf. von Hand bearbeiteten) Markdown jedes ![[exportname]] durch
// den Link auf die tatsaechlich gespeicherte Datei - so, wie Obsidian ihn
// gemaess "Dateien & Links" selbst erzeugen wuerde.
function linksAufloesen(app: App, state: ProjektState, markdown: string, notizPfad: string): string {
  let text = markdown;
  for (const b of state.bilder.filter(x => x.aktiv)) { // deselected images may share a name
    const datei = eigeneDatei(app, b);
    if (!datei) continue;
    let link = app.fileManager.generateMarkdownLink(datei, notizPfad);
    if (!link.startsWith("!")) link = "!" + link;
    text = text.split(`![[${b.exportname}]]`).join(link);
  }
  return text;
}

function namePlatzhalter(state: ProjektState): string {
  return (state.exportOptionen.eigenerName || "").trim() || (state.exportOptionen.praefix || "").trim() || "Images";
}

// Placeholders {{date}}, {{name}}, {{title}}, {{images}}; the German names
// {{datum}} and {{bilder}} from earlier versions still work.
function platzhalterErsetzen(vorlage: string, werte: Record<string, string>): string {
  const alias: Record<string, string> = { datum: "date", bilder: "images" };
  return vorlage.replace(/\{\{(\w+)\}\}/g, (ganz, schluessel: string) => {
    const k = alias[schluessel] ?? schluessel;
    return k in werte ? werte[k] : ganz;
  });
}

async function neueNotizPfad(app: App, einst: PluginEinstellungen, state: ProjektState): Promise<string> {
  const datum = state.datum || heutigesDatum();
  // A note title entered in the editor wins over the name pattern.
  const titel = (state.exportOptionen.notizTitel || "").trim();
  const roh = titel || platzhalterErsetzen(einst.neueNotizName, { date: datum, name: namePlatzhalter(state), title: "" });
  const name = roh.replace(/[\\/:*?"<>|#^[\]]/g, "-").trim() || `${datum} Images`;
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
  if (!(f instanceof TFile)) throw new Error(`Template "${einst.vorlagePfad}" not found.`);
  return app.vault.read(f);
}

export async function speichern(
  app: App, state: ProjektState, einst: PluginEinstellungen, markdownFeld: string, ziel: Ziel,
  fortschritt: (t: string) => void = () => {},
): Promise<SpeicherErgebnis> {
  if (!state.bilder.some(b => b.aktiv)) throw new Error("No active image.");

  // Fix the date on first save so saving again on a later day does not rename everything.
  if (!state.datum) {
    state.datum = heutigesDatum();
    state.exportnamenAktualisieren();
  }

  const notizPfad = ziel.art === "neu" ? await neueNotizPfad(app, einst, state) : ziel.datei.path;

  const { geschrieben, uebersprungen, neuEingebrannt, umbenannt } = await bilderSchreiben(app, state, einst, notizPfad, fortschritt);

  // Hand-edited Markdown (e.g. taken over from the note) may still contain old
  // file names - bring it up to date with the new export names.
  let markdownNeu = markdownFeld;
  for (const [alt, neu] of umbenannt) markdownNeu = markdownNeu.split(`![[${alt}]]`).join(`![[${neu}]]`);

  const markdown = linksAufloesen(app, state, markdownNeu, notizPfad);
  const block = einst.projektdatenInNotiz ? await blockErzeugen(projektdatenAusState(state), markdown) : markdown.trim();

  let notiz: TFile;
  if (ziel.art === "neu") {
    const vorlage = await vorlageLesen(app, einst);
    const werte = { date: state.datum, name: namePlatzhalter(state), title: (state.exportOptionen.notizTitel || "").trim(), images: block };
    let inhalt: string;
    if (vorlage === null) inhalt = block + "\n";
    else if (/\{\{(images|bilder)\}\}/.test(vorlage)) inhalt = platzhalterErsetzen(vorlage, werte);
    else inhalt = platzhalterErsetzen(vorlage, werte).replace(/\s*$/, "") + "\n\n" + block + "\n";
    // The data element is an HTML block: text right after it would be swallowed.
    inhalt = inhalt.replace(/(op-bild-labeling-daten [^<]*<\/details>)[ \t]*\r?\n(?=[^\r\n])/, "$1\n\n");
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
        editor.replaceRange(vorText + block + "\n\n", cursor); // blank line: text after the callout must not be swallowed by the details element
      } else {
        await app.vault.process(notiz, text => (text.replace(/\s*$/, "") ? text.replace(/\s*$/, "") + "\n\n" : "") + block + "\n");
      }
    }
  }

  state.zielNotizPfad = notiz.path;
  state.schmutzig = false;
  state.aendern();
  return { notiz, bilderGeschrieben: geschrieben, bilderUebersprungen: uebersprungen, markdownFeld: markdownNeu, neuEingebrannt };
}


// Native-note mode: only edited images are replaced (original to the trash,
// new image under the same name, links stay valid). The note is not touched unless `textSchreiben`
// is on - then title, footnotes and note of the edited images are written
// below their embeds (idempotent region, see nativ.ts).
export async function speichernNativ(
  app: App, state: ProjektState, notiz: TFile, textSchreiben: boolean,
  fortschritt: (t: string) => void = () => {},
): Promise<SpeicherErgebnis> {
  const aktive = state.bilder.filter(b => b.aktiv);
  const bearbeitet = aktive.filter(b => b.annotationen.length || (textSchreiben && (b.titel.trim() || b.notiz.trim())));
  if (!bearbeitet.length) throw new Error("No edited image to save.");

  const neuEingebrannt: { bild: Bild; annotationen: Annotation[] }[] = [];
  let geschrieben = 0, i = 0;
  for (const b of bearbeitet) {
    i++;
    const datei = eigeneDatei(app, b);
    if (!datei) throw new Error(`"${b.exportname}" no longer exists in the vault.`);
    if (b.annotationen.length) {
      fortschritt(`Saving image ${i}/${bearbeitet.length}…`);
      const eingebrannt = [...b.annotationen];
      const bytes = await bildAlsBytes(b, state.exportOptionen.maxKante, state.exportOptionen.qualitaet);
      b.vaultPfad = (await ersetzenMitPapierkorb(app, datei, bytes)).path;
      geschrieben++;
      neuEingebrannt.push({ bild: b, annotationen: eingebrannt });
    }
  }

  if (textSchreiben) {
    const texte = bearbeitet.map(b => ({
      name: (b.vaultPfad ?? b.exportname).split("/").pop() as string,
      titel: b.titel,
      fussnoten: [...b.fussnoten, ...b.annotationen.filter(a => a.typ === "nummer").map(a => a.text)],
      notiz: b.notiz,
    }));
    await app.vault.process(notiz, text => {
      let neu = text;
      for (const t of texte) neu = textBereichSchreiben(neu, t.name, t) ?? neu;
      return neu;
    });
  }

  state.schmutzig = false;
  state.aendern();
  return { notiz, bilderGeschrieben: geschrieben, bilderUebersprungen: aktive.length - bearbeitet.length, markdownFeld: "", neuEingebrannt };
}

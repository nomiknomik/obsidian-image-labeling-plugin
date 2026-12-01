// Markdown writer. Per active image, in export order, separated by a blank
// line. The block layout comes from an editable template (settings):
//   {{title}}     image title (empty if none)
//   {{file}}      export file name
//   {{footnotes}} numbered list from the number markers (per image from 1)
//   {{note}}      free note
// Lines whose placeholders are all empty are dropped; runs of blank lines are
// collapsed.

export interface MarkdownBild {
  aktiv: boolean;
  titel: string;
  notiz: string;
  exportname: string;
  annotationen: { typ: string; text?: string }[];
  fussnoten?: string[]; // texts of markers already burned into the saved image
}

export const BILD_VORLAGE_STANDARD = "##### {{title}}\n![[{{file}}]]\n{{footnotes}}\n\n{{note}}";

export function erzeugeMarkdown(bilder: MarkdownBild[], vorlage: string = BILD_VORLAGE_STANDARD): string {
  const v = vorlage.trim() ? vorlage : BILD_VORLAGE_STANDARD;
  return bilder.filter(b => b.aktiv).map(b => bildBlock(b, v)).join("\n\n");
}

function bildBlock(b: MarkdownBild, vorlage: string): string {
  const texte = [...(b.fussnoten ?? []), ...b.annotationen.filter(a => a.typ === "nummer").map(a => a.text || "")];
  const footnotes = texte.map((t, i) => `${i + 1}. ${t}`).join("\n");
  return fuelleVorlage(vorlage, {
    title: (b.titel || "").trim(),
    file: b.exportname,
    footnotes,
    note: (b.notiz || "").trim(),
  });
}

export function fuelleVorlage(vorlage: string, werte: Record<string, string>): string {
  const zeilen = vorlage.split("\n").map(zeile => {
    const namen = [...zeile.matchAll(/\{\{(\w+)\}\}/g)].map(m => m[1]).filter(n => n in werte);
    if (namen.length > 0 && namen.every(n => !werte[n])) return null;
    return zeile.replace(/\{\{(\w+)\}\}/g, (ganz, n: string) => (n in werte ? werte[n] : ganz));
  }).filter((z): z is string => z !== null);
  return zeilen.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

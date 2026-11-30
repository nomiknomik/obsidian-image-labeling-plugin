// MarkdownWriter - portiert aus index.html v0.1.7 (SPEZIFIKATION.md 7.3).
// Pro aktivem Bild, in Exportreihenfolge, getrennt durch eine Leerzeile:
// Titel als #####-Ueberschrift UEBER dem Bild, Embed, Fussnotenliste (nur bei
// Nummern-Markern, pro Bild ab 1), Notiz als eigener Absatz. Fehlende Felder
// ersatzlos weglassen.

export interface MarkdownBild {
  aktiv: boolean;
  titel: string;
  notiz: string;
  exportname: string;
  annotationen: { typ: string; text?: string }[];
}

export function erzeugeMarkdown(bilder: MarkdownBild[]): string {
  return bilder.filter(b => b.aktiv).map(bildBlock).join("\n\n");
}

function bildBlock(b: MarkdownBild): string {
  const zeilen: string[] = [];
  if (b.titel && b.titel.trim()) zeilen.push(`##### ${b.titel.trim()}`);
  zeilen.push(`![[${b.exportname}]]`);
  b.annotationen.filter(a => a.typ === "nummer").forEach((a, i) => zeilen.push(`${i + 1}. ${a.text || ""}`));
  let block = zeilen.join("\n");
  if (b.notiz && b.notiz.trim()) block += "\n\n" + b.notiz.trim();
  return block;
}

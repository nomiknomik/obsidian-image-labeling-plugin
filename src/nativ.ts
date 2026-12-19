// Native-note mode: a plain note with image embeds, no plugin block. All
// embedded png/jpg files are loaded, only edited ones are written back (in
// place), the note itself stays untouched unless the optional text insertion
// is switched on. No Obsidian import - testable in Node.

export interface NativText { titel: string; fussnoten: string[]; notiz: string }

// Link targets of all image embeds in reading order, unique:
// ![[a.jpg]], ![[a.jpg|400]], ![[a.jpg#x]], ![](a.jpg), ![](<my pic.png>), ![alt](a%20b.png)
export function bildLinksFinden(text: string): string[] {
  const treffer: { pos: number; ziel: string }[] = [];
  for (const m of text.matchAll(/!\[\[([^\]|#]+)[^\]]*\]\]/g)) treffer.push({ pos: m.index ?? 0, ziel: m[1].trim() });
  for (const m of text.matchAll(/!\[[^\]]*\]\((?:<([^>]+)>|([^)\s]+))(?:\s+"[^"]*")?\)/g)) {
    const roh = m[1] ?? m[2];
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(roh)) continue; // external URL - never fetched
    let ziel = roh;
    try { ziel = decodeURIComponent(roh); } catch { /* keep raw */ }
    treffer.push({ pos: m.index ?? 0, ziel });
  }
  treffer.sort((a, b) => a.pos - b.pos);
  const out: string[] = [];
  for (const t of treffer) if (/\.(png|jpe?g)$/i.test(t.ziel) && !out.includes(t.ziel)) out.push(t.ziel);
  return out;
}

const START = (name: string) => `%%opbl-text ${name}%%`;
const ENDE = "%%/opbl-text%%";

function textZuMarkdown(t: NativText): string {
  const teile: string[] = [];
  if (t.titel.trim()) teile.push(`##### ${t.titel.trim()}`);
  if (t.fussnoten.length) teile.push(t.fussnoten.map((f, i) => `${i + 1}. ${f}`).join("\n"));
  if (t.notiz.trim()) teile.push(t.notiz.trim());
  return teile.join("\n\n");
}

// Reads back the text region written earlier for this file (null = none).
export function textBereichLesen(text: string, name: string): NativText | null {
  const s = text.indexOf(START(name));
  if (s === -1) return null;
  const e = text.indexOf(ENDE, s);
  if (e === -1) return null;
  const innen = text.slice(s + START(name).length, e).trim();
  const t: NativText = { titel: "", fussnoten: [], notiz: "" };
  const rest: string[] = [];
  for (const z of innen.split(/\r?\n/)) {
    const h = /^#{1,6}\s+(.*)$/.exec(z), n = /^\d+\.\s(.*)$/.exec(z);
    if (h && !t.titel) t.titel = h[1];
    else if (n) t.fussnoten.push(n[1]);
    else rest.push(z);
  }
  t.notiz = rest.join("\n").trim();
  return t;
}

// Writes (or replaces) the text region directly after the line holding the
// embed of `name`. Returns null if the embed is not found. Idempotent.
export function textBereichSchreiben(text: string, name: string, t: NativText): string | null {
  const inhalt = textZuMarkdown(t);
  let ohne = text;
  const s = ohne.indexOf(START(name));
  if (s !== -1) {
    const e = ohne.indexOf(ENDE, s);
    if (e !== -1) {
      let ende = e + ENDE.length;
      let start = s;
      if (ohne[ende] === "\r") ende++;
      if (ohne[ende] === "\n") ende++;
      else { // region at the very end: drop the newline that precedes it instead
        if (ohne.slice(0, start).endsWith("\n")) start--;
        if (ohne.slice(0, start).endsWith("\r")) start--;
      }
      ohne = ohne.slice(0, start) + ohne.slice(ende);
    }
  }
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`!\\[\\[\\s*(?:[^\\]|#]*/)?${esc}\\s*[^\\]]*\\]\\]|!\\[[^\\]]*\\]\\((?:<)?(?:[^)>]*[/])?${esc.replace(/ /g, "(?: |%20)")}(?:>)?[^)]*\\)`);
  const m = re.exec(ohne);
  if (!m) return null;
  let zeilenEnde = ohne.indexOf("\n", m.index + m[0].length);
  if (zeilenEnde === -1) zeilenEnde = ohne.length;
  if (!inhalt) return ohne; // nothing to write; region (if any) was removed
  const region = `${START(name)}\n${inhalt}\n${ENDE}`;
  return ohne.slice(0, zeilenEnde) + "\n" + region + ohne.slice(zeilenEnde);
}

// Renderer - portiert aus index.html v0.1.7. Derselbe Code fuer Bildschirm-
// ansicht und Export, nur mit anderer Zielgroesse. Jede Form wird zweimal
// gezeichnet: Kontur (dunkel), dann Farbe. Massstaebe leiten sich aus der
// Zielbreite ab (basis = zielbreite / 250).

import type { Annotation, Bild, Punkt } from "./typen";

type Ctx = CanvasRenderingContext2D;

export function zeichneBild(ctx: Ctx, bild: Bild, zielBreite: number, zielHoehe: number, mitAnnotationen = true): void {
  ctx.clearRect(0, 0, zielBreite, zielHoehe);
  ctx.drawImage(bild.img, 0, 0, zielBreite, zielHoehe);
  if (!mitAnnotationen) return;
  const basis = zielBreite / 250;
  bild.annotationen.forEach(a => zeichneAnnotation(ctx, a, basis, zielBreite, zielHoehe));
}

export function zeichneAnnotation(ctx: Ctx, a: Annotation, basis: number, zielBreite: number, zielHoehe: number): void {
  const px = (p: Punkt): Punkt => [p[0] * zielBreite, p[1] * zielHoehe];
  if (a.typ === "pfeil") zeichnePfeil(ctx, px(a.von), px(a.nach), basis, a.farbe, a.staerke || 1);
  else if (a.typ === "stern") zeichneStern(ctx, px(a.pos), basis, a.farbe, a.groesse || 1);
  else if (a.typ === "asterisk") zeichneAsterisk(ctx, px(a.pos), basis, a.farbe, a.groesse || 1);
  else if (a.typ === "nummer") zeichneNummer(ctx, px(a.pos), basis, a.farbe, a.nummer, a.groesse || 1);
  else if (a.typ === "text") zeichneText(ctx, px(a.pos), basis * (a.groesse || 1), a.farbe, a.text);
}

// Kontur dunkelgrau statt reinschwarz, aber bewusst nicht heller: einzige
// Instanz, die "Weiss auf Kompressen" lesbar haelt.
function doppelZeichnen(ctx: Ctx, farbe: string, malFn: (c: Ctx, f: string, istKontur: boolean) => void): void {
  ctx.save();
  malFn(ctx, "rgba(35,35,35,0.78)", true);
  ctx.restore();
  ctx.save();
  malFn(ctx, farbe, false);
  ctx.restore();
}

// Thin arrow with rounded ends and tip, slightly transparent. Drawn opaque
// onto a helper canvas first and then blended with alpha, so shaft, head and
// outline do not lighten each other where they overlap.
function zeichnePfeil(ctx: Ctx, von: Punkt, nach: Punkt, basis: number, farbe: string, staerke: number): void {
  const linienbreite = basis * 0.55 * staerke;
  const laenge = Math.hypot(nach[0] - von[0], nach[1] - von[1]);
  const kopfLaenge = Math.min(basis * 4.2 * staerke, laenge); // short arrows: head only
  const kopfHalbwinkel = 0.42;
  const rundung = basis * 0.7 * staerke; // corner rounding of the head
  const winkel = Math.atan2(nach[1] - von[1], nach[0] - von[0]);
  const senkrecht = winkel + Math.PI / 2;
  const basisMitte: Punkt = [nach[0] - kopfLaenge * Math.cos(winkel), nach[1] - kopfLaenge * Math.sin(winkel)];
  const halbBreite = kopfLaenge * Math.tan(kopfHalbwinkel);
  const p1: Punkt = [basisMitte[0] + halbBreite * Math.cos(senkrecht), basisMitte[1] + halbBreite * Math.sin(senkrecht)];
  const p2: Punkt = [basisMitte[0] - halbBreite * Math.cos(senkrecht), basisMitte[1] - halbBreite * Math.sin(senkrecht)];
  // Helper canvas only as large as the arrow (bounding box + outline margin).
  const rand = basis * 3 * staerke + 4;
  const xs = [von[0], nach[0], p1[0], p2[0]], ys = [von[1], nach[1], p1[1], p2[1]];
  const ox = Math.floor(Math.min(...xs) - rand), oy = Math.floor(Math.min(...ys) - rand);
  const hilf = createEl("canvas");
  hilf.width = Math.max(1, Math.ceil(Math.max(...xs) + rand) - ox);
  hilf.height = Math.max(1, Math.ceil(Math.max(...ys) + rand) - oy);
  const c = hilf.getContext("2d");
  if (!c) return;
  c.translate(-ox, -oy);
  c.lineCap = "round";
  c.lineJoin = "round";
  const malen = (f: string, zuschlag: number) => {
    c.strokeStyle = f;
    c.fillStyle = f;
    c.lineWidth = linienbreite + zuschlag;
    c.beginPath();
    c.moveTo(von[0], von[1]);
    c.lineTo(basisMitte[0], basisMitte[1]);
    c.stroke();
    c.lineWidth = rundung + zuschlag;
    c.beginPath();
    c.moveTo(nach[0], nach[1]);
    c.lineTo(p1[0], p1[1]);
    c.lineTo(p2[0], p2[1]);
    c.closePath();
    c.fill();
    c.stroke();
  };
  malen("rgb(35,35,35)", basis * 0.9 * staerke); // outline
  malen(farbe, 0);
  ctx.save();
  ctx.globalAlpha = 0.82;
  ctx.drawImage(hilf, ox, oy);
  ctx.restore();
}

function sternPunkte(mitte: Punkt, radius: number): Punkt[] {
  const punkte: Punkt[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? radius : radius * 0.42;
    const winkel = (Math.PI / 5) * i - Math.PI / 2;
    punkte.push([mitte[0] + r * Math.cos(winkel), mitte[1] + r * Math.sin(winkel)]);
  }
  return punkte;
}

function zeichneStern(ctx: Ctx, mitte: Punkt, basis: number, farbe: string, groesse: number): void {
  const radius = basis * 6 * groesse;
  doppelZeichnen(ctx, farbe, (c, f, istKontur) => {
    c.fillStyle = f;
    const punkte = sternPunkte(mitte, istKontur ? radius + basis * 1.2 : radius);
    c.beginPath();
    punkte.forEach((p, i) => (i === 0 ? c.moveTo(p[0], p[1]) : c.lineTo(p[0], p[1])));
    c.closePath();
    c.fill();
  });
}

function zeichneAsterisk(ctx: Ctx, mitte: Punkt, basis: number, farbe: string, groesse: number): void {
  const schriftgroesse = Math.round(basis * 11 * groesse);
  doppelZeichnen(ctx, farbe, (c, f, istKontur) => {
    c.font = `bold ${schriftgroesse}px sans-serif`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    if (istKontur) {
      c.strokeStyle = f;
      c.lineWidth = basis * 1.4;
      c.lineJoin = "round";
      c.strokeText("*", mitte[0], mitte[1]);
    } else {
      c.fillStyle = f;
      c.fillText("*", mitte[0], mitte[1]);
    }
  });
}

export function kontrastfarbe(farbe: string): string {
  const r = parseInt(farbe.slice(1, 3), 16);
  const g = parseInt(farbe.slice(3, 5), 16);
  const b = parseInt(farbe.slice(5, 7), 16);
  const helligkeit = (r * 299 + g * 587 + b * 114) / 1000;
  return helligkeit > 150 ? "#111111" : "#FFFFFF";
}

function zeichneNummer(ctx: Ctx, mitte: Punkt, basis: number, farbe: string, nummer: number, groesse: number): void {
  const radius = basis * 6 * groesse;
  doppelZeichnen(ctx, farbe, (c, f, istKontur) => {
    c.fillStyle = f;
    c.beginPath();
    c.arc(mitte[0], mitte[1], istKontur ? radius + basis * 1.2 : radius, 0, Math.PI * 2);
    c.fill();
  });
  ctx.save();
  ctx.fillStyle = kontrastfarbe(farbe);
  ctx.font = `bold ${Math.round(basis * 6.6 * groesse)}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(nummer), mitte[0], mitte[1] + basis * 0.3 * groesse);
  ctx.restore();
}

function zeichneText(ctx: Ctx, pos: Punkt, basis: number, farbe: string, text: string): void {
  const groesse = Math.round(basis * 7);
  doppelZeichnen(ctx, farbe, (c, f, istKontur) => {
    c.font = `${groesse}px sans-serif`;
    c.textBaseline = "top";
    if (istKontur) {
      c.strokeStyle = f;
      c.lineWidth = basis * 1.4;
      c.lineJoin = "round";
      c.strokeText(text, pos[0], pos[1]);
    } else {
      c.fillStyle = f;
      c.fillText(text, pos[0], pos[1]);
    }
  });
}

// Trefferpruefung fuer die Auswahl im Editor (0-1-relativ).
export function trefferAnnotation(a: Annotation, relPos: Punkt): boolean {
  const naeheSchwelle = 0.025;
  if (a.typ === "pfeil") return abstandZuStrecke(relPos, a.von, a.nach) < naeheSchwelle * (a.staerke || 1);
  const dx = relPos[0] - a.pos[0], dy = relPos[1] - a.pos[1];
  return Math.sqrt(dx * dx + dy * dy) < naeheSchwelle * 1.6 * (a.groesse || 1);
}

// Prueft, ob relPos nahe an "von" oder "nach" eines Pfeils liegt - so laesst
// sich ein einzelnes Ende greifen und die Pfeilrichtung aendern.
export function trefferPfeilEndpunkt(a: Annotation, relPos: Punkt): "von" | "nach" | null {
  if (a.typ !== "pfeil") return null;
  const schwelle = 0.035 * (a.staerke || 1);
  if (Math.hypot(relPos[0] - a.von[0], relPos[1] - a.von[1]) < schwelle) return "von";
  if (Math.hypot(relPos[0] - a.nach[0], relPos[1] - a.nach[1]) < schwelle) return "nach";
  return null;
}

export function abstandZuStrecke(p: Punkt, a: Punkt, b: Punkt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const laenge2 = dx * dx + dy * dy;
  if (laenge2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / laenge2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

// Export: rendert in Zielaufloesung neu (Annotationen eingebrannt, EXIF weg).
export async function bildAlsBytes(b: Bild, maxKante: number, qualitaet: number): Promise<ArrayBuffer> {
  let zielBreite = b.breite, zielHoehe = b.hoehe;
  if (maxKante > 0) {
    const laengsteKante = Math.max(b.breite, b.hoehe);
    if (laengsteKante > maxKante) {
      const faktor = maxKante / laengsteKante;
      zielBreite = Math.round(b.breite * faktor);
      zielHoehe = Math.round(b.hoehe * faktor);
    }
  }
  const canvas = createEl("canvas");
  canvas.width = zielBreite;
  canvas.height = zielHoehe;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not available");
  zeichneBild(ctx, b, zielBreite, zielHoehe);
  // PNG bleibt verlustfrei, JPEG nutzt den Qualitaetsregler.
  const mime = b.format === "png" ? "image/png" : "image/jpeg";
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, mime, qualitaet));
  if (!blob) throw new Error("Image could not be encoded");
  return blob.arrayBuffer();
}


// ---------------------------------------------------------------------------
// SVG export (experimental): the clean original (re-encoded, EXIF removed) is
// embedded as a data URI, the annotations lie on top as separate vector
// elements (one <g data-opbl="<id>"> each) - so they can be removed or edited
// later in any SVG editor and the raw pixels are never covered.

function esc(t: string): string {
  return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
const n2 = (v: number) => String(Math.round(v * 100) / 100);
const KONTUR = "rgb(35,35,35)";

function svgPfeil(von: Punkt, nach: Punkt, basis: number, farbe: string, staerke: number): string {
  const linienbreite = basis * 0.55 * staerke;
  const laenge = Math.hypot(nach[0] - von[0], nach[1] - von[1]);
  const kopfLaenge = Math.min(basis * 4.2 * staerke, laenge);
  const rundung = basis * 0.7 * staerke;
  const winkel = Math.atan2(nach[1] - von[1], nach[0] - von[0]);
  const senkrecht = winkel + Math.PI / 2;
  const bm: Punkt = [nach[0] - kopfLaenge * Math.cos(winkel), nach[1] - kopfLaenge * Math.sin(winkel)];
  const hb = kopfLaenge * Math.tan(0.42);
  const p1: Punkt = [bm[0] + hb * Math.cos(senkrecht), bm[1] + hb * Math.sin(senkrecht)];
  const p2: Punkt = [bm[0] - hb * Math.cos(senkrecht), bm[1] - hb * Math.sin(senkrecht)];
  const teil = (f: string, zuschlag: number) =>
    `<path d="M${n2(von[0])} ${n2(von[1])}L${n2(bm[0])} ${n2(bm[1])}" fill="none" stroke="${f}" stroke-width="${n2(linienbreite + zuschlag)}" stroke-linecap="round"/>`
    + `<path d="M${n2(nach[0])} ${n2(nach[1])}L${n2(p1[0])} ${n2(p1[1])}L${n2(p2[0])} ${n2(p2[1])}Z" fill="${f}" stroke="${f}" stroke-width="${n2(rundung + zuschlag)}" stroke-linejoin="round"/>`;
  return `<g opacity="0.82">${teil(KONTUR, basis * 0.9 * staerke)}${teil(farbe, 0)}</g>`;
}

function svgAnnotation(a: Annotation, basis: number, w: number, h: number): string {
  const px = (p: Punkt): Punkt => [p[0] * w, p[1] * h];
  const rahmen = (inhalt: string) => `<g data-opbl="${esc(a.id)}">${inhalt}</g>`;
  if (a.typ === "pfeil") return rahmen(svgPfeil(px(a.von), px(a.nach), basis, a.farbe, a.staerke || 1));
  const m = px(a.pos);
  const g = a.groesse || 1;
  const kontur = "rgba(35,35,35,0.78)";
  if (a.typ === "stern") {
    const r = basis * 6 * g;
    const pts = (rad: number) => sternPunkte(m, rad).map(p => `${n2(p[0])},${n2(p[1])}`).join(" ");
    return rahmen(`<polygon points="${pts(r + basis * 1.2)}" fill="${kontur}"/><polygon points="${pts(r)}" fill="${a.farbe}"/>`);
  }
  if (a.typ === "asterisk") {
    const fs = Math.round(basis * 11 * g);
    const t = (extra: string) => `<text x="${n2(m[0])}" y="${n2(m[1])}" font-family="sans-serif" font-weight="bold" font-size="${fs}" text-anchor="middle" dominant-baseline="central" ${extra}>*</text>`;
    return rahmen(t(`fill="none" stroke="${kontur}" stroke-width="${n2(basis * 1.4)}" stroke-linejoin="round"`) + t(`fill="${a.farbe}"`));
  }
  if (a.typ === "nummer") {
    const r = basis * 6 * g;
    return rahmen(`<circle cx="${n2(m[0])}" cy="${n2(m[1])}" r="${n2(r + basis * 1.2)}" fill="${kontur}"/>`
      + `<circle cx="${n2(m[0])}" cy="${n2(m[1])}" r="${n2(r)}" fill="${a.farbe}"/>`
      + `<text x="${n2(m[0])}" y="${n2(m[1] + basis * 0.3 * g)}" font-family="sans-serif" font-weight="bold" font-size="${Math.round(basis * 6.6 * g)}" text-anchor="middle" dominant-baseline="central" fill="${kontrastfarbe(a.farbe)}">${a.nummer}</text>`);
  }
  if (a.typ !== "text") return "";
  const fs = Math.round(basis * (a.groesse || 1) * 7);
  const t = (extra: string) => `<text x="${n2(m[0])}" y="${n2(m[1])}" font-family="sans-serif" font-size="${fs}" dominant-baseline="hanging" ${extra}>${esc(a.text)}</text>`;
  return rahmen(t(`fill="none" stroke="${kontur}" stroke-width="${n2(basis * (a.groesse || 1) * 1.4)}" stroke-linejoin="round"`) + t(`fill="${a.farbe}"`));
}

function zielMasse(b: Bild, maxKante: number): [number, number] {
  let w = b.breite, h = b.hoehe;
  if (maxKante > 0 && Math.max(w, h) > maxKante) {
    const f = maxKante / Math.max(w, h);
    w = Math.round(w * f); h = Math.round(h * f);
  }
  return [w, h];
}

function base64VonBuffer(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export async function bildAlsSvg(b: Bild, maxKante: number, qualitaet: number): Promise<ArrayBuffer> {
  const [w, h] = zielMasse(b, maxKante);
  const canvas = createEl("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not available");
  zeichneBild(ctx, b, w, h, false); // clean pixels, no annotations
  const mime = b.format === "png" ? "image/png" : "image/jpeg";
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, mime, qualitaet));
  if (!blob) throw new Error("Image could not be encoded");
  const basis = w / 250;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`
    + `<image width="${w}" height="${h}" href="data:${mime};base64,${base64VonBuffer(await blob.arrayBuffer())}"/>`
    + b.annotationen.map(a => svgAnnotation(a, basis, w, h)).join("")
    + `</svg>`;
  return new TextEncoder().encode(svg).buffer as ArrayBuffer;
}

// Reads the embedded original back out of an SVG written by bildAlsSvg.
export function svgEingebettetesBild(svg: string): Blob | null {
  const m = /<image[^>]*href="data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)"/.exec(svg);
  if (!m) return null;
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: m[1] });
}

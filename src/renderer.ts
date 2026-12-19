// Renderer - portiert aus index.html v0.1.7. Derselbe Code fuer Bildschirm-
// ansicht und Export, nur mit anderer Zielgroesse. Jede Form wird zweimal
// gezeichnet: Kontur (dunkel), dann Farbe. Massstaebe leiten sich aus der
// Zielbreite ab (basis = zielbreite / 250).

import type { Annotation, Bild, Punkt } from "./typen";
import { quellRechteck, sichtbareGroesse } from "./zuschnitt";

type Ctx = CanvasRenderingContext2D;

export function zeichneBild(ctx: Ctx, bild: Bild, zielBreite: number, zielHoehe: number): void {
  ctx.clearRect(0, 0, zielBreite, zielHoehe);
  const q = quellRechteck(bild); // crop: only the visible part is drawn
  ctx.drawImage(bild.img, q.sx, q.sy, q.sb, q.sh, 0, 0, zielBreite, zielHoehe);
  const basis = zielBreite / 250;
  bild.annotationen.forEach(a => zeichneAnnotation(ctx, a, basis, zielBreite, zielHoehe));
}

// Each annotation is drawn opaque onto a shared layer canvas and then blended
// with its own opacity, so outline and fill do not lighten each other.
let schicht: HTMLCanvasElement | null = null;

// Annotations from before opacity existed have no value: they were drawn
// opaque (arrows at 0.82) and must keep looking the same.
export function deckkraftAlt(a: Annotation): number { return a.typ === "pfeil" ? 0.82 : 1; }

// Release the (possibly huge) layer canvas after an export.
export function schichtFreigeben(): void { if (schicht) { schicht.width = 0; schicht.height = 0; } }

export function zeichneAnnotation(ctx: Ctx, a: Annotation, basis: number, zielBreite: number, zielHoehe: number): void {
  const deckkraft = Math.min(1, Math.max(0.05, a.deckkraft ?? deckkraftAlt(a)));
  if (deckkraft >= 0.999) { zeichneAnnotationDirekt(ctx, a, basis, zielBreite, zielHoehe); return; }
  if (!schicht) schicht = createEl("canvas");
  if (schicht.width !== zielBreite || schicht.height !== zielHoehe) { schicht.width = zielBreite; schicht.height = zielHoehe; }
  const sctx = schicht.getContext("2d");
  if (!sctx) return;
  sctx.clearRect(0, 0, zielBreite, zielHoehe);
  zeichneAnnotationDirekt(sctx, a, basis, zielBreite, zielHoehe);
  ctx.save();
  ctx.globalAlpha = deckkraft;
  ctx.drawImage(schicht, 0, 0);
  ctx.restore();
}

function zeichneAnnotationDirekt(ctx: Ctx, a: Annotation, basis: number, zielBreite: number, zielHoehe: number): void {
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

// Thin arrow with rounded ends and tip (opacity is applied by zeichneAnnotation).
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
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const malen = (f: string, zuschlag: number) => {
    ctx.strokeStyle = f;
    ctx.fillStyle = f;
    ctx.lineWidth = linienbreite + zuschlag;
    ctx.beginPath();
    ctx.moveTo(von[0], von[1]);
    ctx.lineTo(basisMitte[0], basisMitte[1]);
    ctx.stroke();
    ctx.lineWidth = rundung + zuschlag;
    ctx.beginPath();
    ctx.moveTo(nach[0], nach[1]);
    ctx.lineTo(p1[0], p1[1]);
    ctx.lineTo(p2[0], p2[1]);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };
  malen("rgb(35,35,35)", basis * 0.9 * staerke); // outline
  malen(farbe, 0);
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
  const groesse = textSchriftPx(basis, 1);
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

// Font size in pixels of a text annotation (basis = target width / 250).
export function textSchriftPx(basis: number, groesse: number): number { return Math.round(basis * groesse * 7); }

// Top-left position (0-1) of an arrow label: just beyond the tail ("von"),
// on the side facing away from the tip, kept inside the image. breite/hoehe =
// text box size, abstand = gap, all relative to image width/height.
export function textPositionAmPfeil(von: Punkt, nach: Punkt, breite: number, hoehe: number, abstand: Punkt): Punkt {
  const dx = von[0] - nach[0], dy = von[1] - nach[1];
  const laenge = Math.hypot(dx, dy);
  const ux = laenge ? dx / laenge : 0, uy = laenge ? dy / laenge : 1;
  const x = von[0] + ux * abstand[0], y = von[1] + uy * abstand[1];
  const links = ux > 0.35 ? x : ux < -0.35 ? x - breite : x - breite / 2;
  const oben = uy > 0.35 ? y : uy < -0.35 ? y - hoehe : y - hoehe / 2;
  const klemmen = (v: number, max: number) => Math.min(Math.max(0, max), Math.max(0, v));
  return [klemmen(links, 1 - breite), klemmen(oben, 1 - hoehe)];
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
  const g = sichtbareGroesse(b); // cropped size
  let zielBreite = g.breite, zielHoehe = g.hoehe;
  if (maxKante > 0) {
    const laengsteKante = Math.max(g.breite, g.hoehe);
    if (laengsteKante > maxKante) {
      const faktor = maxKante / laengsteKante;
      zielBreite = Math.max(1, Math.round(g.breite * faktor));
      zielHoehe = Math.max(1, Math.round(g.hoehe * faktor));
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
  schichtFreigeben();
  if (!blob) throw new Error("Image could not be encoded");
  return blob.arrayBuffer();
}

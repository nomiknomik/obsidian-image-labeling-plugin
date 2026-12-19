// Crop: pure helpers (no Obsidian, unit-tested).
// A crop is a rectangle relative (0-1) to the loaded image (Bild.img). It is
// not destructive until saving: rendering draws only that part, annotations
// are always relative to the visible (cropped) frame.

import type { Annotation, Bild, Punkt, Zuschnitt } from "./typen";

// Smallest crop edge relative to the current frame (avoids accidental clicks).
export const ZUSCHNITT_MIN = 0.02;

const begrenzen = (v: number) => Math.min(1, Math.max(0, v));

// Rectangle from two drag points, clamped to the frame. null = too small.
export function rechteckAusPunkten(a: Punkt, b: Punkt): Zuschnitt | null {
  const x1 = begrenzen(Math.min(a[0], b[0])), x2 = begrenzen(Math.max(a[0], b[0]));
  const y1 = begrenzen(Math.min(a[1], b[1])), y2 = begrenzen(Math.max(a[1], b[1]));
  if (x2 - x1 < ZUSCHNITT_MIN || y2 - y1 < ZUSCHNITT_MIN) return null;
  return { x: x1, y: y1, b: x2 - x1, h: y2 - y1 };
}

// A rectangle chosen inside an already cropped frame, expressed relative to
// the whole image.
export function zuschnittKombinieren(alt: Zuschnitt | undefined, neu: Zuschnitt): Zuschnitt {
  if (!alt) return { ...neu };
  return { x: alt.x + neu.x * alt.b, y: alt.y + neu.y * alt.h, b: neu.b * alt.b, h: neu.h * alt.h };
}

// Source rectangle in whole pixels of the loaded image.
export function quellRechteck(b: Pick<Bild, "breite" | "hoehe" | "zuschnitt">): { sx: number; sy: number; sb: number; sh: number } {
  const z = b.zuschnitt;
  if (!z) return { sx: 0, sy: 0, sb: b.breite, sh: b.hoehe };
  const sx = Math.min(b.breite - 1, Math.max(0, Math.round(z.x * b.breite)));
  const sy = Math.min(b.hoehe - 1, Math.max(0, Math.round(z.y * b.hoehe)));
  const sb = Math.max(1, Math.min(b.breite - sx, Math.round(z.b * b.breite)));
  const sh = Math.max(1, Math.min(b.hoehe - sy, Math.round(z.h * b.hoehe)));
  return { sx, sy, sb, sh };
}

// Pixel size of what is visible (and saved).
export function sichtbareGroesse(b: Pick<Bild, "breite" | "hoehe" | "zuschnitt">): { breite: number; hoehe: number } {
  const q = quellRechteck(b);
  return { breite: q.sb, hoehe: q.sh };
}

function annotationAbbilden(a: Annotation, f: (p: Punkt) => Punkt): Annotation {
  const k = structuredClone(a);
  if (k.typ === "pfeil") { k.von = f(k.von); k.nach = f(k.nach); }
  else k.pos = f(k.pos);
  return k;
}

// Anchor that decides whether an annotation stays: arrow tip, otherwise its position.
function anker(a: Annotation): Punkt { return a.typ === "pfeil" ? a.nach : a.pos; }

// Moves annotations into the new frame r (relative to the current frame).
// Annotations whose anchor lies outside the crop are dropped.
export function annotationenZuschneiden(annotationen: Annotation[], r: Zuschnitt): { behalten: Annotation[]; entfernt: number } {
  const f = (p: Punkt): Punkt => [(p[0] - r.x) / r.b, (p[1] - r.y) / r.h];
  const eps = 1e-9;
  const behalten: Annotation[] = [];
  let entfernt = 0;
  for (const a of annotationen) {
    const [ax, ay] = f(anker(a));
    if (ax < -eps || ax > 1 + eps || ay < -eps || ay > 1 + eps) { entfernt++; continue; }
    behalten.push(annotationAbbilden(a, f));
  }
  return { behalten, entfernt };
}

// Inverse: annotations of the cropped frame z back onto the whole image.
export function annotationenOhneZuschnitt(annotationen: Annotation[], z: Zuschnitt): Annotation[] {
  const f = (p: Punkt): Punkt => [z.x + p[0] * z.b, z.y + p[1] * z.h];
  return annotationen.map(a => annotationAbbilden(a, f));
}

// ---------------------------------------------------------------- Crop handles
// Corners (dots) and edge middles (small rectangles) of the crop rectangle;
// "innen" = inside the rectangle (moves it).
export type ZuschnittGriff = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "innen";

export const ZUSCHNITT_VOLL: Zuschnitt = { x: 0, y: 0, b: 1, h: 1 };

// Is r (practically) the whole frame?
export function istVollbild(r: Zuschnitt): boolean {
  const e = 1e-6;
  return r.x <= e && r.y <= e && r.x + r.b >= 1 - e && r.y + r.h >= 1 - e;
}

// Centre points of the eight handles (relative to the frame).
export function griffPositionen(r: Zuschnitt): Record<Exclude<ZuschnittGriff, "innen">, Punkt> {
  const x1 = r.x, x2 = r.x + r.b, xm = r.x + r.b / 2;
  const y1 = r.y, y2 = r.y + r.h, ym = r.y + r.h / 2;
  return { nw: [x1, y1], n: [xm, y1], ne: [x2, y1], e: [x2, ym], se: [x2, y2], s: [xm, y2], sw: [x1, y2], w: [x1, ym] };
}

// Which handle lies under pos? tx/ty = grab tolerance relative to the frame
// (pixels / canvas size). Corners win over edges, edges over the inside.
// Whole edges are grabbable, not only the small rectangle in the middle.
export function griffTreffer(r: Zuschnitt, pos: Punkt, tx: number, ty: number): ZuschnittGriff | null {
  const [px, py] = pos;
  const x1 = r.x, x2 = r.x + r.b, y1 = r.y, y2 = r.y + r.h;
  const nahX1 = Math.abs(px - x1) <= tx, nahX2 = Math.abs(px - x2) <= tx;
  const nahY1 = Math.abs(py - y1) <= ty, nahY2 = Math.abs(py - y2) <= ty;
  const imX = px >= x1 - tx && px <= x2 + tx, imY = py >= y1 - ty && py <= y2 + ty;
  // On a tiny rectangle both edges are near: take the closer one.
  const links = nahX1 && (!nahX2 || Math.abs(px - x1) <= Math.abs(px - x2));
  const rechts = nahX2 && !links;
  const oben = nahY1 && (!nahY2 || Math.abs(py - y1) <= Math.abs(py - y2));
  const unten = nahY2 && !oben;
  if (oben && links) return "nw";
  if (oben && rechts) return "ne";
  if (unten && links) return "sw";
  if (unten && rechts) return "se";
  if (oben && imX) return "n";
  if (unten && imX) return "s";
  if (links && imY) return "w";
  if (rechts && imY) return "e";
  if (px > x1 && px < x2 && py > y1 && py < y2) return "innen";
  return null;
}

// New rectangle after dragging handle g by (dx, dy) from the rectangle o at
// drag start. Edges stay inside the frame, the opposite edge stays put and
// the size never drops below ZUSCHNITT_MIN. "innen" moves without resizing.
export function rechteckZiehen(o: Zuschnitt, g: ZuschnittGriff, dx: number, dy: number): Zuschnitt {
  if (g === "innen") {
    const x = Math.min(1 - o.b, Math.max(0, o.x + dx));
    const y = Math.min(1 - o.h, Math.max(0, o.y + dy));
    return { x, y, b: o.b, h: o.h };
  }
  let x1 = o.x, x2 = o.x + o.b, y1 = o.y, y2 = o.y + o.h;
  if (g.includes("w")) x1 = Math.min(x2 - ZUSCHNITT_MIN, Math.max(0, x1 + dx));
  if (g.includes("e")) x2 = Math.max(x1 + ZUSCHNITT_MIN, Math.min(1, x2 + dx));
  if (g.includes("n")) y1 = Math.min(y2 - ZUSCHNITT_MIN, Math.max(0, y1 + dy));
  if (g.includes("s")) y2 = Math.max(y1 + ZUSCHNITT_MIN, Math.min(1, y2 + dy));
  return { x: x1, y: y1, b: x2 - x1, h: y2 - y1 };
}

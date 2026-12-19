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

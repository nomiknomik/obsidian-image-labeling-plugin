// ExifReader - 1:1 portiert aus index.html v0.1.7.
// Liest ausschliesslich DateTimeOriginal (Tag 0x9003) aus dem APP1/TIFF-Block,
// beide Byte-Ordnungen. Kein vollstaendiger EXIF-Parser. Fallback-Kette liegt
// beim Aufrufer: EXIF -> Dateidatum -> Dateiname.

export async function liesAufnahmezeit(blob: Blob): Promise<string | null> {
  try {
    const kopf = await blob.slice(0, 131072).arrayBuffer();
    return liesAufnahmezeitAusPuffer(kopf);
  } catch (e) {
    return null;
  }
}

export function liesAufnahmezeitAusPuffer(kopf: ArrayBuffer): string | null {
  try {
    const view = new DataView(kopf);
    if (view.getUint16(0, false) !== 0xffd8) return null;
    let offset = 2;
    while (offset < view.byteLength - 4) {
      const marker = view.getUint16(offset, false);
      if ((marker & 0xff00) !== 0xff00) break;
      const laenge = view.getUint16(offset + 2, false);
      if (marker === 0xffe1) {
        const t = leseApp1(view, offset + 4);
        if (t) return t;
      }
      if (marker === 0xffda) break; // Bilddaten beginnen
      offset += 2 + laenge;
    }
  } catch (e) {
    // Datei zu kurz, kein gueltiges JPEG o.ae. -> Fallback beim Aufrufer
  }
  return null;
}

function leseApp1(view: DataView, start: number): string | null {
  if (view.getUint32(start, false) !== 0x45786966) return null; // "Exif"
  const tiffStart = start + 6;
  const byteOrderMarke = view.getUint16(tiffStart, false);
  let little: boolean;
  if (byteOrderMarke === 0x4949) little = true;
  else if (byteOrderMarke === 0x4d4d) little = false;
  else return null;

  const ifd0Offset = view.getUint32(tiffStart + 4, little);
  const ifd0 = leseIfd(view, tiffStart, tiffStart + ifd0Offset, little);
  if (!ifd0) return null;

  const subIfdOffset = ifd0.tags[0x8769]; // ExifIFD-Zeiger
  if (subIfdOffset != null) {
    const subIfd = leseIfd(view, tiffStart, tiffStart + subIfdOffset, little);
    if (subIfd && subIfd.rohText[0x9003]) return parseDatum(subIfd.rohText[0x9003]);
  }
  if (ifd0.rohText[0x9003]) return parseDatum(ifd0.rohText[0x9003]);
  return null;
}

function leseIfd(view: DataView, tiffStart: number, ifdOffset: number, little: boolean) {
  if (ifdOffset + 2 > view.byteLength) return null;
  const anzahl = view.getUint16(ifdOffset, little);
  const tags: Record<number, number> = {};
  const rohText: Record<number, string> = {};
  for (let i = 0; i < anzahl; i++) {
    const eintragOffset = ifdOffset + 2 + i * 12;
    if (eintragOffset + 12 > view.byteLength) break;
    const tag = view.getUint16(eintragOffset, little);
    const typ = view.getUint16(eintragOffset + 2, little);
    const anzahlWerte = view.getUint32(eintragOffset + 4, little);
    if (tag === 0x9003 && typ === 2) {
      let datenOffset = eintragOffset + 8;
      if (anzahlWerte > 4) datenOffset = tiffStart + view.getUint32(eintragOffset + 8, little);
      if (datenOffset + anzahlWerte <= view.byteLength) {
        let text = "";
        for (let k = 0; k < anzahlWerte; k++) {
          const code = view.getUint8(datenOffset + k);
          if (code === 0) break;
          text += String.fromCharCode(code);
        }
        rohText[tag] = text;
      }
    } else if (tag === 0x8769) {
      tags[tag] = view.getUint32(eintragOffset + 8, little);
    }
  }
  return { tags, rohText };
}

export function parseDatum(text: string): string | null {
  // "YYYY:MM:DD HH:MM:SS" -> "YYYY-MM-DDTHH:MM:SS"
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(text.trim());
  if (!m) return null;
  const [, j, mo, t, h, mi, s] = m;
  return `${j}-${mo}-${t}T${h}:${mi}:${s}`;
}

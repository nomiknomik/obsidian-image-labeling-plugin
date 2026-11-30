// Reorder des Filmstreifens ueber Pointer-Events, NICHT ueber die HTML5-Drag-
// API (portiert aus index.html). Die Miniatur-<img> braucht draggable=false
// und der Container einen dragstart-Preventer - sonst kapert der native
// Bild-Drag von Chromium/Electron die Pointer-Sequenz und das Reordern bricht
// lautlos ab.

export function sortierbarMachen(
  container: HTMLElement,
  elemente: () => HTMLElement[],
  beiReorder: (von: number, nach: number) => void,
): void {
  container.addEventListener("dragstart", ev => ev.preventDefault());

  container.addEventListener("pointerdown", (ev: PointerEvent) => {
    const ziel = ev.target as HTMLElement;
    const item = ziel.closest(".opbl-miniatur") as HTMLElement | null;
    if (!item || ziel.closest("input") || ev.button !== 0) return;
    const quelle = elemente().indexOf(item);
    if (quelle === -1) return;
    let zielIndex: number | null = null;
    let bewegt = false;
    const startY = ev.clientY;
    const doc = container.ownerDocument;

    const aufBewegung = (mev: PointerEvent) => {
      if (!bewegt && Math.abs(mev.clientY - startY) < 4) return; // Klick ≠ Ziehen
      if (!bewegt) {
        bewegt = true;
        item.addClass("opbl-wird-gezogen");
      }
      const els = elemente();
      let idx = els.length;
      for (let i = 0; i < els.length; i++) {
        const rect = els[i].getBoundingClientRect();
        if (mev.clientY < rect.top + rect.height / 2) { idx = i; break; }
      }
      zielIndex = idx;
      lueckeMarkieren(els, idx);
    };
    const aufLoslassen = () => {
      item.removeClass("opbl-wird-gezogen");
      lueckeEntfernen();
      doc.removeEventListener("pointermove", aufBewegung);
      doc.removeEventListener("pointerup", aufLoslassen);
      if (bewegt && zielIndex !== null && zielIndex !== quelle) {
        let z = zielIndex;
        if (z > quelle) z -= 1;
        if (z !== quelle) beiReorder(quelle, z);
      }
    };
    doc.addEventListener("pointermove", aufBewegung);
    doc.addEventListener("pointerup", aufLoslassen);
  });

  function lueckeMarkieren(els: HTMLElement[], idx: number) {
    lueckeEntfernen();
    const luecke = container.ownerDocument.createElement("div");
    luecke.className = "opbl-einfuege-luecke";
    if (idx >= els.length) container.appendChild(luecke);
    else container.insertBefore(luecke, els[idx]);
  }
  function lueckeEntfernen() {
    container.querySelectorAll(".opbl-einfuege-luecke").forEach(el => el.remove());
  }
}

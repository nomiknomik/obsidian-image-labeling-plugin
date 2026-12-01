// Replacement for window.prompt/confirm (prompt() is not available in
// Electron) and pickers for the target note / image block.

import { App, FuzzySuggestModal, Modal, Setting, SuggestModal, TFile } from "obsidian";
import type { GefundenerBlock } from "./projektdaten";

export function textAbfragen(app: App, titel: string, vorgabe = ""): Promise<string | null> {
  return new Promise(resolve => {
    let ergebnis: string | null = null;
    const modal = new (class extends Modal {
      onOpen() {
        this.titleEl.setText(titel);
        const input = this.contentEl.createEl("input", { type: "text", cls: "opbl-dialog-eingabe" });
        input.value = vorgabe;
        const bestaetigen = () => { ergebnis = input.value; this.close(); };
        input.addEventListener("keydown", ev => {
          if (ev.key === "Enter" && !ev.isComposing) { ev.preventDefault(); bestaetigen(); }
        });
        new Setting(this.contentEl)
          .addButton(b => b.setButtonText("Cancel").onClick(() => this.close()))
          .addButton(b => b.setButtonText("OK").setCta().onClick(bestaetigen));
        window.setTimeout(() => { input.focus(); input.select(); }, 0);
      }
      onClose() { this.contentEl.empty(); resolve(ergebnis); }
    })(app);
    modal.open();
  });
}

export function bestaetigen(app: App, titel: string, text: string, knopf = "OK"): Promise<boolean> {
  return new Promise(resolve => {
    let ok = false;
    const modal = new (class extends Modal {
      onOpen() {
        this.titleEl.setText(titel);
        this.contentEl.createEl("p", { text });
        new Setting(this.contentEl)
          .addButton(b => b.setButtonText("Cancel").onClick(() => this.close()))
          .addButton(b => b.setButtonText(knopf).then(btn => btn.buttonEl.addClass("mod-warning")).onClick(() => { ok = true; this.close(); }));
      }
      onClose() { this.contentEl.empty(); resolve(ok); }
    })(app);
    modal.open();
  });
}

export function notizWaehlen(app: App): Promise<TFile | null> {
  return new Promise(resolve => {
    let gewaehlt: TFile | null = null;
    const modal = new (class extends FuzzySuggestModal<TFile> {
      getItems() { return app.vault.getMarkdownFiles(); }
      getItemText(f: TFile) { return f.path; }
      onChooseItem(f: TFile) { gewaehlt = f; }
      onClose() {
        // onChooseItem runs after onClose - hence resolve with a delay.
        window.setTimeout(() => resolve(gewaehlt), 0);
      }
    })(app);
    modal.setPlaceholder("Choose the note to insert the image block into…");
    modal.open();
  });
}

export function blockWaehlen(app: App, bloecke: GefundenerBlock[]): Promise<GefundenerBlock | null> {
  return new Promise(resolve => {
    let gewaehlt: GefundenerBlock | null = null;
    const modal = new (class extends SuggestModal<GefundenerBlock> {
      getSuggestions(q: string) {
        return bloecke.filter(b => beschreibung(b).toLowerCase().includes(q.toLowerCase()));
      }
      renderSuggestion(b: GefundenerBlock, el: HTMLElement) { el.setText(beschreibung(b)); }
      onChooseSuggestion(b: GefundenerBlock) { gewaehlt = b; }
      onClose() { window.setTimeout(() => resolve(gewaehlt), 0); }
    })(app);
    modal.setPlaceholder("Several image blocks in this note - which one to edit?");
    modal.open();
  });
}

function beschreibung(b: GefundenerBlock): string {
  if (!b.daten) return `${b.projektId} (data unreadable)`;
  const n = b.daten.bilder.length;
  const ersterTitel = b.daten.bilder.find(x => x.titel)?.titel;
  return `${b.daten.datum || "?"} · ${n} image${n === 1 ? "" : "s"}${ersterTitel ? " · " + ersterTitel : ""}`;
}

// Ersatz fuer window.prompt/confirm (unter Electron ist prompt() nicht
// verfuegbar) und Auswahl-Dialoge fuer Zielnotiz/Bilderblock.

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
          .addButton(b => b.setButtonText("Abbrechen").onClick(() => this.close()))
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
          .addButton(b => b.setButtonText("Abbrechen").onClick(() => this.close()))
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
        // onChooseItem laeuft erst nach onClose - deshalb verzoegert aufloesen.
        window.setTimeout(() => resolve(gewaehlt), 0);
      }
    })(app);
    modal.setPlaceholder("Notiz wählen, in die der Bilderblock eingefügt wird…");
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
    modal.setPlaceholder("Mehrere Bilderblöcke in dieser Notiz – welchen bearbeiten?");
    modal.open();
  });
}

function beschreibung(b: GefundenerBlock): string {
  if (!b.daten) return `${b.projektId} (Daten unlesbar)`;
  const n = b.daten.bilder.length;
  const ersterTitel = b.daten.bilder.find(x => x.titel)?.titel;
  return `${b.daten.datum || "?"} · ${n} Bild${n === 1 ? "" : "er"}${ersterTitel ? " · " + ersterTitel : ""}`;
}

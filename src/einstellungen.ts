import { App, PluginSettingTab, Setting } from "obsidian";
import type OpBildLabelingPlugin from "./main";
import { UI_EINSTELLUNGEN_STANDARD, UiEinstellungen } from "./state";

export interface PluginEinstellungen {
  // Leer = Obsidians eigener Anhangsordner (Einstellungen > Dateien & Links).
  bildOrdner: string;
  // Leer = Obsidians Ort fuer neue Notizen.
  neueNotizOrdner: string;
  neueNotizName: string;
  vorlagePfad: string;
  projektdatenInNotiz: boolean;
  maxKante: number;
  qualitaet: number;
  letzterQuellordner: string;
  ui: UiEinstellungen;
}

export const STANDARD_EINSTELLUNGEN: PluginEinstellungen = {
  bildOrdner: "",
  neueNotizOrdner: "",
  neueNotizName: "{{datum}} {{name}}",
  vorlagePfad: "",
  projektdatenInNotiz: true,
  maxKante: 0,
  qualitaet: 0.92,
  letzterQuellordner: "",
  ui: { ...UI_EINSTELLUNGEN_STANDARD },
};

export class EinstellungenTab extends PluginSettingTab {
  constructor(app: App, private plugin: OpBildLabelingPlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    const e = this.plugin.einstellungen;
    const speichern = () => this.plugin.einstellungenSpeichern();

    new Setting(containerEl)
      .setName("Bildordner")
      .setDesc("Vault-Ordner für die annotierten Bilder. Leer = Obsidians Anhangsordner (Einstellungen → Dateien & Links).")
      .addText(t => t.setPlaceholder("z. B. Anhänge/OP-Bilder").setValue(e.bildOrdner)
        .onChange(async v => { e.bildOrdner = v.trim().replace(/^\/+|\/+$/g, ""); await speichern(); }));

    new Setting(containerEl)
      .setName("Ordner für neue Notizen")
      .setDesc("Leer = Obsidians Ort für neue Notizen.")
      .addText(t => t.setPlaceholder("z. B. OP-Dokumentation").setValue(e.neueNotizOrdner)
        .onChange(async v => { e.neueNotizOrdner = v.trim().replace(/^\/+|\/+$/g, ""); await speichern(); }));

    new Setting(containerEl)
      .setName("Name neuer Notizen")
      .setDesc("Platzhalter: {{datum}} (Datum im Dateinamen der Bilder), {{name}} (eigener Dateiname bzw. Präfix, sonst „OP-Bilder“).")
      .addText(t => t.setValue(e.neueNotizName)
        .onChange(async v => { e.neueNotizName = v || STANDARD_EINSTELLUNGEN.neueNotizName; await speichern(); }));

    new Setting(containerEl)
      .setName("Vorlage für neue Notizen")
      .setDesc("Pfad einer Markdown-Datei im Vault. {{bilder}} wird durch den Bilderblock ersetzt (fehlt der Platzhalter, wird der Block angehängt), außerdem {{datum}} und {{name}}. Leer = Notiz enthält nur den Bilderblock.")
      .addText(t => t.setPlaceholder("Vorlagen/OP-Bilder.md").setValue(e.vorlagePfad)
        .onChange(async v => { e.vorlagePfad = v.trim(); await speichern(); }));

    new Setting(containerEl)
      .setName("Projektdaten in der Notiz speichern")
      .setDesc("Speichert Annotationen, Titel, Notizen und die Pfade der Originalbilder komprimiert in einem unsichtbaren Kommentar (%%…%%) um den Bilderblock. Damit lässt sich die Notiz später mit dem Plugin wieder öffnen und weiterbearbeiten.")
      .addToggle(t => t.setValue(e.projektdatenInNotiz)
        .onChange(async v => { e.projektdatenInNotiz = v; await speichern(); }));

    new Setting(containerEl).setName("Export").setHeading();

    new Setting(containerEl)
      .setName("Lange Kante")
      .setDesc("Vorgabe für neue Projekte.")
      .addDropdown(d => d
        .addOptions({ "0": "Original", "3000": "3000 px", "2000": "2000 px", "1600": "1600 px" })
        .setValue(String(e.maxKante))
        .onChange(async v => { e.maxKante = Number(v); await speichern(); }));

    new Setting(containerEl)
      .setName("JPEG-Qualität")
      .addSlider(s => s.setLimits(0.7, 1, 0.01).setValue(e.qualitaet).setDynamicTooltip()
        .onChange(async v => { e.qualitaet = v; await speichern(); }));

    containerEl.createEl("p", {
      cls: "setting-item-description",
      text: "Datenschutz: Das Plugin greift nie auf das Netzwerk zu. Bilder werden nur lokal gelesen und neu kodiert (EXIF/GPS entfernt).",
    });
  }
}

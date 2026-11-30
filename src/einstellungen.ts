import { App, PluginSettingTab, Setting, SettingDefinitionItem } from "obsidian";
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

// Texte und Werte an einer Stelle, damit deklarative Definition (ab
// Obsidian 1.13, durchsuchbar) und imperatives display() (aeltere Versionen)
// nicht auseinanderlaufen.
const TEXTE = {
  bildOrdner: ["Bildordner", "Vault-Ordner für die annotierten Bilder. Leer = Obsidians Anhangsordner (Einstellungen → Dateien & Links)."],
  neueNotizOrdner: ["Ordner für neue Notizen", "Leer = Obsidians Ort für neue Notizen."],
  neueNotizName: ["Name neuer Notizen", "Platzhalter: {{datum}} (Datum im Dateinamen der Bilder), {{name}} (eigener Dateiname bzw. Präfix, sonst „OP-Bilder“)."],
  vorlagePfad: ["Vorlage für neue Notizen", "Markdown-Datei im Vault. {{bilder}} wird durch den Bilderblock ersetzt (fehlt der Platzhalter, wird der Block angehängt), außerdem {{datum}} und {{name}}. Leer = Notiz enthält nur den Bilderblock."],
  projektdatenInNotiz: ["Projektdaten in der Notiz speichern", "Speichert Annotationen, Titel, Notizen und die Pfade der Originalbilder komprimiert in einem unsichtbaren Kommentar (%%…%%) um den Bilderblock. Damit lässt sich die Notiz später wieder öffnen und weiterbearbeiten."],
  maxKante: ["Lange Kante", "Vorgabe für neue Projekte."],
  qualitaet: ["JPEG-Qualität", "Vorgabe für neue Projekte."],
} as const;

const KANTEN: Record<string, string> = { "0": "Original", "3000": "3000 px", "2000": "2000 px", "1600": "1600 px" };

type Schluessel = "bildOrdner" | "neueNotizOrdner" | "neueNotizName" | "vorlagePfad" | "projektdatenInNotiz" | "maxKante" | "qualitaet";

function ordnerBereinigen(v: string): string {
  return v.trim().replace(/^\/+|\/+$/g, "");
}

export class EinstellungenTab extends PluginSettingTab {
  constructor(app: App, private plugin: OpBildLabelingPlugin) {
    super(app, plugin);
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    const name = (k: Schluessel) => TEXTE[k][0];
    const desc = (k: Schluessel) => TEXTE[k][1];
    return [
      { name: name("bildOrdner"), desc: desc("bildOrdner"), control: { type: "folder", key: "bildOrdner", placeholder: "z. B. Anhänge/OP-Bilder" } },
      { name: name("neueNotizOrdner"), desc: desc("neueNotizOrdner"), control: { type: "folder", key: "neueNotizOrdner" } },
      { name: name("neueNotizName"), desc: desc("neueNotizName"), control: { type: "text", key: "neueNotizName", defaultValue: STANDARD_EINSTELLUNGEN.neueNotizName } },
      { name: name("vorlagePfad"), desc: desc("vorlagePfad"), control: { type: "file", key: "vorlagePfad", filter: f => f.extension === "md" } },
      { name: name("projektdatenInNotiz"), desc: desc("projektdatenInNotiz"), control: { type: "toggle", key: "projektdatenInNotiz" } },
      {
        type: "group", heading: "Export", items: [
          { name: name("maxKante"), desc: desc("maxKante"), control: { type: "dropdown", key: "maxKante", options: KANTEN } },
          { name: name("qualitaet"), desc: desc("qualitaet"), control: { type: "slider", key: "qualitaet", min: 0.7, max: 1, step: 0.01 } },
        ],
      },
    ];
  }

  getControlValue(key: string): unknown {
    const e = this.plugin.einstellungen;
    if (key === "maxKante") return String(e.maxKante);
    return (e as unknown as Record<string, unknown>)[key];
  }

  async setControlValue(key: string, roh: unknown): Promise<void> {
    const e = this.plugin.einstellungen;
    const wert = typeof roh === "string" ? roh : roh == null ? "" : typeof roh === "number" || typeof roh === "boolean" ? roh : "";
    switch (key as Schluessel) {
      case "bildOrdner": e.bildOrdner = ordnerBereinigen(String(wert)); break;
      case "neueNotizOrdner": e.neueNotizOrdner = ordnerBereinigen(String(wert)); break;
      case "neueNotizName": e.neueNotizName = String(wert) || STANDARD_EINSTELLUNGEN.neueNotizName; break;
      case "vorlagePfad": e.vorlagePfad = String(wert).trim(); break;
      case "projektdatenInNotiz": e.projektdatenInNotiz = wert === true; break;
      case "maxKante": e.maxKante = Number(wert) || 0; break;
      case "qualitaet": e.qualitaet = Number(wert) || STANDARD_EINSTELLUNGEN.qualitaet; break;
      default: return;
    }
    await this.plugin.einstellungenSpeichern();
  }

  // Rueckfall fuer Obsidian < 1.13 (dort gibt es getSettingDefinitions nicht).
  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    const e = this.plugin.einstellungen;
    const text = (k: Schluessel, platzhalter = "") => new Setting(containerEl).setName(TEXTE[k][0]).setDesc(TEXTE[k][1])
      .addText(t => t.setPlaceholder(platzhalter).setValue(String(e[k]))
        .onChange(v => this.setControlValue(k, v)));
    text("bildOrdner", "z. B. Anhänge/OP-Bilder");
    text("neueNotizOrdner");
    text("neueNotizName");
    text("vorlagePfad", "Vorlagen/OP-Bilder.md");
    new Setting(containerEl).setName(TEXTE.projektdatenInNotiz[0]).setDesc(TEXTE.projektdatenInNotiz[1])
      .addToggle(t => t.setValue(e.projektdatenInNotiz).onChange(v => this.setControlValue("projektdatenInNotiz", v)));
    new Setting(containerEl).setName("Export").setHeading();
    new Setting(containerEl).setName(TEXTE.maxKante[0]).setDesc(TEXTE.maxKante[1])
      .addDropdown(d => d.addOptions(KANTEN).setValue(String(e.maxKante)).onChange(v => this.setControlValue("maxKante", v)));
    new Setting(containerEl).setName(TEXTE.qualitaet[0]).setDesc(TEXTE.qualitaet[1])
      .addSlider(sl => sl.setLimits(0.7, 1, 0.01).setValue(e.qualitaet).onChange(v => this.setControlValue("qualitaet", v)));
  }
}

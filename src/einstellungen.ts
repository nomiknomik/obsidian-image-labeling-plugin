import { App, PluginSettingTab, Setting, SettingDefinitionItem } from "obsidian";
import type OpBildLabelingPlugin from "./main";
import { UI_EINSTELLUNGEN_STANDARD, UiEinstellungen } from "./state";
import { BILD_VORLAGE_STANDARD } from "./markdown";

export interface PluginEinstellungen {
  // Empty = Obsidian's own attachment folder (Settings > Files & links).
  bildOrdner: string;
  // Empty = Obsidian's location for new notes.
  neueNotizOrdner: string;
  neueNotizName: string;
  vorlagePfad: string;
  // Template for the generated Markdown block of each image.
  markdownVorlage: string;
  // Experimental: save SVG (clean original + vector annotations) instead of JPG/PNG.
  svgFormat: boolean;
  projektdatenInNotiz: boolean;
  maxKante: number;
  qualitaet: number;
  ui: UiEinstellungen;
}

export const STANDARD_EINSTELLUNGEN: PluginEinstellungen = {
  bildOrdner: "",
  neueNotizOrdner: "",
  neueNotizName: "{{date}} {{name}}",
  vorlagePfad: "",
  markdownVorlage: BILD_VORLAGE_STANDARD,
  svgFormat: false,
  projektdatenInNotiz: true,
  maxKante: 0,
  qualitaet: 0.92,
  ui: { ...UI_EINSTELLUNGEN_STANDARD },
};

// Texts and values in one place so the declarative definition (Obsidian 1.13+,
// searchable) and the imperative display() (older versions) stay in sync.
const TEXTE = {
  bildOrdner: ["Image folder", "Vault folder for the annotated images. Empty = Obsidian's attachment folder (Settings → Files & links)."],
  neueNotizOrdner: ["Folder for new notes", "Empty = Obsidian's location for new notes."],
  neueNotizName: ["Name of new notes", "Used when no note title is entered in the editor. Placeholders: {{date}} (date in the image file names), {{name}} (custom file name or prefix, otherwise \"Images\")."],
  vorlagePfad: ["Template for new notes", "Markdown file in the vault. {{images}} is replaced by the image block (if the placeholder is missing, the block is appended); also {{date}}, {{name}} and {{title}} (note title). Empty = the note contains only the image block."],
  markdownVorlage: ["Markdown template per image", "Layout of the generated Markdown for each image. Placeholders: {{title}}, {{file}}, {{footnotes}} (numbered list from the number markers), {{note}}. Lines whose placeholders are all empty are dropped."],
  svgFormat: ["Save images as SVG (experimental)", "Default for new projects. Embeds the clean original and draws the annotations as separate vector elements on top, so the raw image is never covered and the annotations stay editable. Larger files; other apps may show SVG differently. Can also be switched in the editor."],
  projektdatenInNotiz: ["Save project data in the note", "Stores annotations, titles and notes compressed in a collapsed callout at the very bottom of the image block. This lets you reopen and keep editing the note later."],
  maxKante: ["Long edge", "Default for new projects."],
  qualitaet: ["JPEG quality", "Default for new projects."],
} as const;

const KANTEN: Record<string, string> = { "0": "Original", "3000": "3000 px", "2000": "2000 px", "1600": "1600 px" };

type Schluessel = "bildOrdner" | "neueNotizOrdner" | "neueNotizName" | "vorlagePfad" | "markdownVorlage" | "svgFormat" | "projektdatenInNotiz" | "maxKante" | "qualitaet";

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
      { name: name("bildOrdner"), desc: desc("bildOrdner"), control: { type: "folder", key: "bildOrdner", placeholder: "e.g. Attachments/Surgery" } },
      { name: name("neueNotizOrdner"), desc: desc("neueNotizOrdner"), control: { type: "folder", key: "neueNotizOrdner" } },
      { name: name("neueNotizName"), desc: desc("neueNotizName"), control: { type: "text", key: "neueNotizName", defaultValue: STANDARD_EINSTELLUNGEN.neueNotizName } },
      { name: name("vorlagePfad"), desc: desc("vorlagePfad"), control: { type: "file", key: "vorlagePfad", filter: f => f.extension === "md" } },
      { name: name("markdownVorlage"), desc: desc("markdownVorlage"), control: { type: "textarea", key: "markdownVorlage", rows: 6 } },
      { name: name("svgFormat"), desc: desc("svgFormat"), control: { type: "toggle", key: "svgFormat" } },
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
      case "markdownVorlage": e.markdownVorlage = String(wert).trim() ? String(wert) : BILD_VORLAGE_STANDARD; break;
      case "svgFormat": e.svgFormat = wert === true; break;
      case "projektdatenInNotiz": e.projektdatenInNotiz = wert === true; break;
      case "maxKante": e.maxKante = Number(wert) || 0; break;
      case "qualitaet": e.qualitaet = Number(wert) || STANDARD_EINSTELLUNGEN.qualitaet; break;
      default: return;
    }
    await this.plugin.einstellungenSpeichern();
  }

  // Fallback for Obsidian < 1.13 (no getSettingDefinitions there).
  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    const e = this.plugin.einstellungen;
    const text = (k: Schluessel, platzhalter = "") => new Setting(containerEl).setName(TEXTE[k][0]).setDesc(TEXTE[k][1])
      .addText(t => t.setPlaceholder(platzhalter).setValue(String(e[k]))
        .onChange(v => this.setControlValue(k, v)));
    text("bildOrdner", "e.g. Attachments/Surgery");
    text("neueNotizOrdner");
    text("neueNotizName");
    text("vorlagePfad", "Templates/Images.md");
    new Setting(containerEl).setName(TEXTE.markdownVorlage[0]).setDesc(TEXTE.markdownVorlage[1])
      .addTextArea(t => t.setValue(e.markdownVorlage).onChange(v => this.setControlValue("markdownVorlage", v)));
    new Setting(containerEl).setName(TEXTE.svgFormat[0]).setDesc(TEXTE.svgFormat[1])
      .addToggle(t => t.setValue(e.svgFormat).onChange(v => this.setControlValue("svgFormat", v)));
    new Setting(containerEl).setName(TEXTE.projektdatenInNotiz[0]).setDesc(TEXTE.projektdatenInNotiz[1])
      .addToggle(t => t.setValue(e.projektdatenInNotiz).onChange(v => this.setControlValue("projektdatenInNotiz", v)));
    new Setting(containerEl).setName("Export").setHeading();
    new Setting(containerEl).setName(TEXTE.maxKante[0]).setDesc(TEXTE.maxKante[1])
      .addDropdown(d => d.addOptions(KANTEN).setValue(String(e.maxKante)).onChange(v => this.setControlValue("maxKante", v)));
    new Setting(containerEl).setName(TEXTE.qualitaet[0]).setDesc(TEXTE.qualitaet[1])
      .addSlider(sl => sl.setLimits(0.7, 1, 0.01).setValue(e.qualitaet).onChange(v => this.setControlValue("qualitaet", v)));
  }
}

// Image Labeling - Obsidian-Plugin. Nur Desktop (Electron).
// Keine Netzwerkzugriffe, keine Telemetrie.

import { addIcon, MarkdownView, Notice, Plugin, TFile, WorkspaceLeaf } from "obsidian";
import { EinstellungenTab, PluginEinstellungen, STANDARD_EINSTELLUNGEN } from "./einstellungen";
import { OpBildView, VIEW_TYP } from "./view";
import { UI_EINSTELLUNGEN_STANDARD } from "./state";
import { bloeckeFinden } from "./projektdaten";
import { bildLinksFinden } from "./nativ";

// Symbol fuer Ribbon und Tab (100x100, currentColor wie Obsidians Lucide-Icons).
const ICON_ID = "image-labeling";
const ICON_SVG = `<g fill="none" stroke="currentColor" stroke-width="8" stroke-linecap="round" stroke-linejoin="round">
<rect x="8" y="18" width="78" height="62" rx="8"/><path d="M24 34 L50 58"/><path d="M52 44 L52 60 L36 60"/>
<circle cx="78" cy="78" r="15" fill="currentColor"/></g>`;

export default class OpBildLabelingPlugin extends Plugin {
  einstellungen: PluginEinstellungen = { ...STANDARD_EINSTELLUNGEN };
  // Zuletzt aktive Notiz - wenn der Editor-Tab den Fokus hat, ist die
  // "aktuelle Notiz" die, die vorher aktiv war.
  private letzteNotiz: TFile | null = null;

  async onload(): Promise<void> {
    await this.einstellungenLaden();
    addIcon(ICON_ID, ICON_SVG);
    this.registerView(VIEW_TYP, leaf => new OpBildView(leaf, this));

    this.addRibbonIcon(ICON_ID, "Open Image Labeling", () => void this.editorOeffnen());

    this.addCommand({
      id: "editor-oeffnen",
      name: "Open editor",
      callback: () => void this.editorOeffnen(),
    });

    this.addCommand({
      id: "aus-notiz-bearbeiten",
      name: "Edit images of the current note",
      checkCallback: (pruefen: boolean) => {
        const datei = this.letzteMarkdownDatei();
        if (!datei) return false;
        if (!pruefen) void this.ausNotizOeffnen(datei);
        return true;
      },
    });

    this.registerEvent(this.app.workspace.on("file-menu", (menu, datei) => {
      if (!(datei instanceof TFile) || datei.extension !== "md") return;
      menu.addItem(item => item.setTitle("Edit images of this note (Image Labeling)").setIcon(ICON_ID)
        .onClick(() => void this.ausNotizOeffnen(datei)));
    }));

    this.registerEvent(this.app.workspace.on("active-leaf-change", (leaf: WorkspaceLeaf | null) => {
      if (leaf?.view instanceof MarkdownView && leaf.view.file) this.letzteNotiz = leaf.view.file;
    }));
    this.app.workspace.onLayoutReady(() => {
      const v = this.app.workspace.getActiveViewOfType(MarkdownView);
      if (v?.file) this.letzteNotiz = v.file;
    });
    this.registerEvent(this.app.vault.on("delete", f => { if (f === this.letzteNotiz) this.letzteNotiz = null; }));

    this.addSettingTab(new EinstellungenTab(this.app, this));
  }

  async einstellungenLaden(): Promise<void> {
    const gespeichert = ((await this.loadData()) ?? {}) as Partial<PluginEinstellungen>;
    // "letzterQuellordner" stammt aus 0.1.0 und wird nicht mehr gespeichert.
    const { letzterQuellordner: _alt, ...rest } = gespeichert as Partial<PluginEinstellungen> & { letzterQuellordner?: string };
    this.einstellungen = {
      ...STANDARD_EINSTELLUNGEN,
      ...rest,
      ui: { ...UI_EINSTELLUNGEN_STANDARD, ...(gespeichert.ui ?? {}) },
    };
  }

  async einstellungenSpeichern(): Promise<void> {
    await this.saveData(this.einstellungen);
  }

  letzteMarkdownDatei(): TFile | null {
    const aktiv = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (aktiv?.file) return aktiv.file;
    if (this.letzteNotiz && this.app.vault.getAbstractFileByPath(this.letzteNotiz.path)) return this.letzteNotiz;
    return null;
  }

  offeneMarkdownView(datei: TFile): MarkdownView | null {
    let gefunden: MarkdownView | null = null;
    this.app.workspace.getLeavesOfType("markdown").forEach(l => {
      if (!gefunden && l.view instanceof MarkdownView && l.view.file?.path === datei.path) gefunden = l.view;
    });
    return gefunden;
  }

  async editorOeffnen(): Promise<OpBildView> {
    const vorhanden = this.app.workspace.getLeavesOfType(VIEW_TYP)[0];
    const leaf = vorhanden || this.app.workspace.getLeaf("tab");
    if (!vorhanden) await leaf.setViewState({ type: VIEW_TYP, active: true });
    await this.app.workspace.revealLeaf(leaf);
    return leaf.view as OpBildView;
  }

  async ausNotizOeffnen(datei: TFile): Promise<void> {
    const text = await this.app.vault.read(datei);
    if (!(await bloeckeFinden(text)).length && !bildLinksFinden(text).length) {
      new Notice(`No images found in "${datei.basename}".`);
      return;
    }
    this.letzteNotiz = datei;
    const view = await this.editorOeffnen();
    await view.notizOeffnen(datei);
  }
}

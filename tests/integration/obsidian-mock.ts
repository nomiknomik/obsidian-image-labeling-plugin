// Minimaler Nachbau der Obsidian-API (nur das, was das Plugin nutzt) fuer den
// Integrationstest in Chromium. In-Memory-Vault; window.__notices sammelt
// Hinweise, window.__vault erlaubt Pruefungen von aussen.

/* eslint-disable @typescript-eslint/no-explicit-any */
const P = HTMLElement.prototype as any;
function opts(el: HTMLElement, o: any) {
  if (typeof o === "string") { el.className = o; return el; }
  if (!o) return el;
  if (o.cls) el.className = o.cls;
  if (o.text != null) el.textContent = o.text;
  if (o.type) (el as any).type = o.type;
  if (o.value != null) (el as any).value = o.value;
  if (o.attr) for (const k in o.attr) el.setAttribute(k, o.attr[k]);
  return el;
}
P.createEl = function (tag: string, o?: any) { const el = document.createElement(tag); opts(el, o); this.appendChild(el); return el; };
P.createDiv = function (o?: any) { return this.createEl("div", o); };
P.createSpan = function (o?: any) { return this.createEl("span", o); };
P.empty = function () { this.innerHTML = ""; };
P.setText = function (t: string) { this.textContent = t; };
P.addClass = function (...c: string[]) { this.classList.add(...c); };
P.removeClass = function (...c: string[]) { this.classList.remove(...c); };
P.toggleClass = function (c: string, v: boolean) { this.classList.toggle(c, v); };
P.hide = function () { this.style.display = "none"; };
P.show = function () { this.style.display = ""; };
P.toggle = function (v: boolean) { this.style.display = v ? "" : "none"; };

const w = window as any;
// Obsidian-Globals
w.activeDocument = document;
w.createEl = (tag: string, o?: any) => opts(document.createElement(tag), o);
w.__notices = [] as string[];

export function addIcon() {}
export class Notice { constructor(t: string) { w.__notices.push(t); } }
export function normalizePath(p: string) { return p.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/|\/$/g, ""); }

export class TAbstractFile { path = ""; name = ""; parent: TFolder | null = null; }
export class TFolder extends TAbstractFile {}
export class TFile extends TAbstractFile {
  stat = { mtime: 0, ctime: 0, size: 0 };
  get basename() { return this.name.replace(/\.[^.]+$/, ""); }
  get extension() { return this.name.split(".").pop() || ""; }
}

class Vault {
  dateien = new Map<string, { datei: TAbstractFile; inhalt: string | ArrayBuffer }>();
  private eintragen(pfad: string, d: TAbstractFile) {
    d.path = pfad; d.name = pfad.split("/").pop() || "";
    const o = pfad.includes("/") ? pfad.slice(0, pfad.lastIndexOf("/")) : "";
    const parent = new TFolder(); parent.path = o || "/"; d.parent = parent;
  }
  getAbstractFileByPath(p: string) {
    if (p === "" || p === "/") { const f = new TFolder(); f.path = "/"; return f; }
    return this.dateien.get(p)?.datei ?? null;
  }
  async createFolder(p: string) { const f = new TFolder(); this.eintragen(p, f); this.dateien.set(p, { datei: f, inhalt: "" }); }
  private neu(p: string, inhalt: string | ArrayBuffer) {
    if (this.dateien.has(p)) throw new Error("File already exists: " + p);
    const o = p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "";
    if (o && !this.dateien.has(o)) throw new Error("Folder does not exist: " + o);
    const f = new TFile(); this.eintragen(p, f); this.dateien.set(p, { datei: f, inhalt }); return f;
  }
  async create(p: string, t: string) { return this.neu(p, t); }
  async createBinary(p: string, b: ArrayBuffer) { return this.neu(p, b); }
  async modifyBinary(f: TFile, b: ArrayBuffer) { this.dateien.get(f.path)!.inhalt = b; }
  async read(f: TFile) { return this.dateien.get(f.path)!.inhalt as string; }
  async cachedRead(f: TFile) { return this.read(f); }
  async readBinary(f: TFile) { return this.dateien.get(f.path)!.inhalt as ArrayBuffer; }
  async process(f: TFile, fn: (t: string) => string) { const e = this.dateien.get(f.path)!; e.inhalt = fn(e.inhalt as string); return e.inhalt; }
  getMarkdownFiles() { return [...this.dateien.values()].map(e => e.datei).filter(d => d instanceof TFile && d.name.endsWith(".md")) as TFile[]; }
  on() { return {}; }
  // Like vault.trash(f, true) when the system trash is not reachable: falls back to .trash.
  async trash(f: TFile, system: boolean) {
    w.__systemTrash = system;
    const v = this, stamm = f.basename, end = f.name.slice(stamm.length);
    let p = ".trash/" + f.name, n = 1;
    while (v.dateien.has(p)) p = `.trash/${stamm} ${n++}${end}`;
    const e = v.dateien.get(f.path)!; v.dateien.delete(f.path); v.dateien.set(p, e);
  }
  umbenennen(f: TFile, neu: string) {
    const e = this.dateien.get(f.path)!; this.dateien.delete(f.path); this.eintragen(neu, f); this.dateien.set(neu, e);
  }
}

class FileManager {
  constructor(private app: App) {}
  async getAvailablePathForAttachment(name: string) {
    const stamm = name.replace(/\.[^.]+$/, ""), end = name.slice(stamm.length);
    let p = "Attachments/" + name, n = 1;
    while (this.app.vault.getAbstractFileByPath(p)) p = `Attachments/${stamm} ${n++}${end}`;
    return p;
  }
  async renameFile(f: TFile, neu: string) { this.app.vault.umbenennen(f, neu); }

  generateMarkdownLink(f: TFile) { return `![[${f.name}]]`; }
  getNewFileParent() { const f = new TFolder(); f.path = "/"; return f; }
}

export class WorkspaceLeaf { view: any = null; constructor(public app: App) {}
  async setViewState(s: { type: string }) { this.view = this.app.workspace.fabriken[s.type](this); document.body.appendChild(this.view.containerEl); await this.view.onOpen(); }
  async openFile(f: TFile) { const v = new MarkdownView(this); v.file = f; this.view = v; this.app.workspace.aktiv = v; }
}

class Workspace {
  fabriken: Record<string, (l: WorkspaceLeaf) => any> = {};
  blaetter: WorkspaceLeaf[] = [];
  aktiv: any = null;
  constructor(private app: App) {}
  on() { return {}; }
  onLayoutReady(fn: () => void) { fn(); }
  getActiveViewOfType(t: any) { return this.aktiv instanceof t ? this.aktiv : null; }
  getLeavesOfType(t: string) { return this.blaetter.filter(l => (t === "markdown" ? l.view instanceof MarkdownView : l.view?.getViewType?.() === t)); }
  getLeaf() { const l = new WorkspaceLeaf(this.app); this.blaetter.push(l); return l; }
  async revealLeaf() {}
}

export class App {
  vault = new Vault(); workspace = new Workspace(this); fileManager = new FileManager(this);
  metadataCache = {
    getFirstLinkpathDest: (n: string) => {
      for (const [p, e] of this.vault.dateien) if (p === n || p.endsWith("/" + n)) return e.datei;
      return null;
    },
  };
}

class Komponente {
  registerEvent() {}
  registerDomEvent(el: EventTarget, typ: string, fn: any) { el.addEventListener(typ, fn); }
}

export class ItemView extends Komponente {
  app: App; containerEl = document.createElement("div"); contentEl: HTMLElement;
  constructor(public leaf: WorkspaceLeaf) { super(); this.app = leaf.app; this.contentEl = (this.containerEl as any).createDiv("view-content"); }
}
export class MarkdownView extends ItemView {
  file: TFile | null = null;
  editor = { getCursor: () => ({ line: 0, ch: 0 }), getLine: () => "", replaceRange: (t: string) => { w.__editorEinfuegungen = (w.__editorEinfuegungen || []).concat(t); } };
}

export class Plugin extends Komponente {
  manifest = { version: "0.1.0-test" };
  private daten: any = null;
  constructor(public app: App) { super(); }
  async loadData() { return this.daten; }
  async saveData(d: any) { this.daten = JSON.parse(JSON.stringify(d)); }
  registerView(t: string, f: any) { this.app.workspace.fabriken[t] = f; }
  addRibbonIcon() {}
  addCommand(c: any) { w.__befehle = { ...(w.__befehle || {}), [c.id]: c }; }
  addSettingTab() {}
}
export class PluginSettingTab { containerEl = document.createElement("div"); constructor(public app: App, public plugin: any) {} }

// ---- Modals: im DOM sichtbar, damit der Test klicken/tippen kann ----
export class Modal {
  modalEl = document.createElement("div"); titleEl: HTMLElement; contentEl: HTMLElement;
  constructor(public app: App) {
    this.modalEl.className = "modal";
    this.titleEl = (this.modalEl as any).createDiv("modal-title");
    this.contentEl = (this.modalEl as any).createDiv("modal-content");
  }
  // Esc closes like in Obsidian
  private esc = (ev: KeyboardEvent) => { if (ev.key === "Escape") this.close(); };
  open() { document.body.appendChild(this.modalEl); document.addEventListener("keydown", this.esc); (this as any).onOpen?.(); }
  close() { document.removeEventListener("keydown", this.esc); this.modalEl.remove(); (this as any).onClose?.(); }
}
export class Setting {
  settingEl: HTMLElement;
  constructor(container: HTMLElement) { this.settingEl = (container as any).createDiv("setting-item"); }
  addButton(cb: (b: any) => void) {
    const el = (this.settingEl as any).createEl("button");
    const b: any = { buttonEl: el, setButtonText: (t: string) => { el.textContent = t; return b; }, setCta: () => b, then: (f: any) => { f(b); return b; }, onClick: (f: any) => { el.onclick = f; return b; } };
    cb(b); return this;
  }
  setName() { return this; } setDesc() { return this; } setHeading() { return this; }
  addText() { return this; } addToggle() { return this; } addDropdown() { return this; } addSlider() { return this; }
}
export class SuggestModal<T> extends Modal {
  setPlaceholder() {}
  open() { super.open(); w.__suggest = { liste: (this as any).getSuggestions?.("") ?? (this as any).getItems(), waehle: (i: number) => { const l = w.__suggest.liste; this.close(); ((this as any).onChooseSuggestion || (this as any).onChooseItem).call(this, l[i]); } }; }
}
export class FuzzySuggestModal<T> extends SuggestModal<T> {}

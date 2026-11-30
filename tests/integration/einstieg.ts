// Startet das echte Plugin (src/main.ts) gegen den Obsidian-Nachbau.
import { App } from "obsidian";
import OpBildLabelingPlugin from "../../src/main";

const w = window as any;

(async () => {
  const app = new App();
  const plugin = new OpBildLabelingPlugin(app as any, { version: "0.1.0" } as any);
  await plugin.onload();
  w.__app = app; w.__plugin = plugin; w.__bereit = true;
})();

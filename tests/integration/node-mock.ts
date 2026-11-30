// Ersatz fuer fs/path/electron im Integrationstest (Chromium). Dateien
// "ausserhalb des Vaults" liegen in window.__externeDateien unter /extern/kamera/.
const w = window as any;
w.__externeDateien = w.__externeDateien || {};

function eintrag(p: string) {
  const e = w.__externeDateien[p];
  if (!e) throw new Error("ENOENT " + p);
  return e;
}

export const promises = {
  async readFile(p: string) {
    const bin = atob(eintrag(p).b64);
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  },
  async stat(p: string) { return { mtimeMs: eintrag(p).mtime }; },
};
export const basename = (p: string) => p.split(/[\\/]/).pop() || "";
export const dirname = (p: string) => p.replace(/[\\/][^\\/]*$/, "");
export const webUtils = { getPathForFile: (f: File) => "/extern/kamera/" + f.name };

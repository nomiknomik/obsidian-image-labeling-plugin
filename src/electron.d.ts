// Minimale Typen fuer das, was das Plugin aus Electron nutzt (kein
// @types/electron noetig). webUtils gibt es ab Electron 29.
declare module "electron" {
  export const webUtils: { getPathForFile(file: File): string } | undefined;
}

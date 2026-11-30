# Changelog

## 0.1.1 – 2026-11-30

Hinweise aus dem automatischen Review des Community-Verzeichnisses umgesetzt:
- Einstellungen über die deklarative Settings-API (ab Obsidian 1.13 in der Einstellungssuche,
  mit Ordner- und Dateiauswahl); ältere Versionen nutzen weiter die bisherige Ansicht.
- Typsicherheit (keine `any`-Zuweisungen), Popout-Fenster-Kompatibilität, Obsidian-Helfer statt
  `document.createElement`, CSS ohne `!important`.
- `builtin-modules` durch `node:module` ersetzt; Mindestversion Obsidian 1.5.7.
- Releases enthalten Release-Notizen aus diesem Changelog.

## 0.1.0 – 2026-11-30

Erste Version, übernommen aus `nomiknomik/op-bild-labeling` (Browser-Tool v0.1.7).
Bildquelle außerhalb des Vaults, Speichern direkt in den Vault (neue/aktuelle/gewählte Notiz),
Wiederöffnen über komprimierte Projektdaten in der Notiz.

# Changelog

## 0.1.2 – 2026-11-30

Restliche Review-Hinweise behoben: Mindestversion Obsidian 1.7.2 (`revealLeaf` mit Promise),
Einfüge-Markierung im Filmstreifen über Obsidians `createDiv`.

## 0.1.1 – 2026-11-30

Hinweise aus dem automatischen Review des Community-Verzeichnisses umgesetzt:
- Einstellungen über die deklarative Settings-API (ab Obsidian 1.13 in der Einstellungssuche,
  mit Ordner- und Dateiauswahl); ältere Versionen nutzen weiter die bisherige Ansicht.
- Typsicherheit (keine `any`-Zuweisungen), Popout-Fenster-Kompatibilität, Obsidian-Helfer statt
  `document.createElement`, CSS ohne `!important`.
- `builtin-modules` durch `node:module` ersetzt; Mindestversion Obsidian 1.5.7.
- Releases enthalten Release-Notizen aus diesem Changelog.
- Kein direkter Dateisystem-Zugriff mehr (kein Node-`fs`, kein Electron): Bilder kommen nur über
  Dateidialog oder Drag&Drop. In der Notiz werden keine lokalen Pfade mehr gespeichert. Beim
  Wiederöffnen werden die Originale per Drag&Drop oder „Originale suchen…“ über den Dateinamen
  zugeordnet; bis dahin zeigt der Editor die gespeicherten Bilder (Annotationen gesperrt).
  Abgewählte, nie gespeicherte Bilder bleiben als Platzhalter erhalten.

## 0.1.0 – 2026-11-30

Erste Version, übernommen aus `nomiknomik/op-bild-labeling` (Browser-Tool v0.1.7).
Bildquelle außerhalb des Vaults, Speichern direkt in den Vault (neue/aktuelle/gewählte Notiz),
Wiederöffnen über komprimierte Projektdaten in der Notiz.

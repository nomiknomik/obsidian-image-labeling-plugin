# Regeln für dieses Repo

**Öffentliches Repo – keine Patientendaten.**
- Niemals echte Fotos (OP-Bilder, Kamera-/Handyfotos), Screenshots echter Notizen,
  Patientennamen, Fallnummern oder Befundtexte committen – auch nicht in Tests, Issues,
  Commit-Messages oder Beispielen.
- Bilder nur: synthetische Fixtures in `tests/fixtures/` (≤ 20 kB, ohne Kamera-EXIF) und
  Doku-Screenshots in `docs/screenshots/` (PNG, nur mit synthetischen Testbildern).
- `.gitignore` blockt Bildformate außerhalb dieser Ordner; `npm run datenschutz` und die CI
  prüfen das zusätzlich. Vor jedem Commit `npm run datenschutz` ausführen.

**Plugin-Regeln (Obsidian Plugin guidelines):** kein `innerHTML`, keine Inline-Styles per JS,
`this.app` statt globalem `app`, kein unnötiges `console.log`, Sentence case in der UI,
keine Netzwerkzugriffe (Datenschutz-Prämisse des Plugins).

**Release:** Version mit `npm version patch|minor|major --no-git-tag-version` erhöhen
(aktualisiert manifest.json + versions.json), Abschnitt in `CHANGELOG.md` ergänzen, nach `main`
bringen. Die GitHub Action baut, prüft und veröffentlicht das Release automatisch (Tag = Version,
ohne `v`). Danach auf community.obsidian.md „Check for new releases“.

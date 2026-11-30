<p align="center"><img src="docs/logo.png" width="120" alt="Image Labeling logo"></p>

# Image Labeling

Annotate photos with arrows, stars, numbered markers and text, then save the images and a
Markdown block directly into your vault. Built for labeling anatomical structures in surgical
photos, usable for any images.

> The user interface is currently German.

## Features

- Load JPG/PNG from **any folder, including outside the vault** (file dialog or drag and drop).
- Sort by EXIF capture time, file name (natural order), file date or manually.
- Tools: arrow (direction adjustable), star, asterisk, numbered marker, text. Each mark is drawn
  with a dark outline for readability on red backgrounds.
- Per image: title, note, footnotes from numbered markers, undo/redo, include/exclude.
- File names always start with the date, plus optional prefix — or a custom name with a running
  number.
- Save to the attachment folder and insert the Markdown block into a new note (optional
  template), the current note (at the cursor) or any chosen note.
- Re-open a saved block later and keep editing: annotation data is stored compressed in a
  hidden `%%…%%` comment around the block. To edit annotations again, drop the original
  photos onto the editor (matched by file name).

Output per image:

```markdown
##### Situs after mobilization
![[2026-11-30_IMG_4821.jpg]]
1. Inferior mesenteric artery
2. Left ureter

Free note.
```

## Privacy and disclosures

- **No network access**, no telemetry.
- **Files outside the vault:** the plugin reads only the images you pick in the file dialog or
  drag into it. It does not access the file system directly and stores no local file paths.
- Saved images are re-encoded: annotations are burned in, EXIF data (camera, time, GPS) is
  removed. Originals are never modified.
- Desktop only.

## Installation

Community plugins → search “Image Labeling” (after approval). Manual: copy `main.js`,
`manifest.json` and `styles.css` from the latest
[release](https://github.com/nomiknomik/obsidian-image-labeling-plugin/releases) into
`<vault>/.obsidian/plugins/image-labeling/`.

## Kurzbeschreibung (Deutsch)

Fotos (z. B. OP-Bilder) aus beliebigen Ordnern – auch außerhalb des Vaults – mit Pfeilen,
Sternen, Nummern und Text beschriften und als Bilder + Markdown-Block direkt im Vault speichern.
Gespeicherte Blöcke lassen sich später wieder öffnen und weiterbearbeiten. Kein Netzwerkzugriff.

## Development

```bash
npm install
npm run build              # type check + main.js
npm test                   # unit tests
npm run test:integration   # plugin against an Obsidian API mock in Chromium (Playwright)
npm run datenschutz        # privacy check: no real photos in the repo
npm version patch          # bump manifest.json + versions.json, then push the tag
```

Pushing a tag equal to the manifest version (e.g. `0.1.1`, no `v`), or running the “Release
Obsidian plugin” workflow manually, creates a draft release via GitHub Actions.

## License

[MIT](LICENSE)

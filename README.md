<p align="center"><img src="docs/logo.png" width="120" alt="Image Labeling logo"></p>

# Image Labeling

Annotate photos with arrows, stars, numbered markers and text, then save the images and a
Markdown block directly into your vault. Built for labeling anatomical structures in surgical
photos, usable for any images.

> The user interface is in English.

## Features

- Load JPG/PNG from **any folder, including outside the vault** (file dialog or drag and drop).
- Sort by EXIF capture time, file name (natural order), file date or manually.
- Tools: arrow (direction adjustable), star, asterisk, numbered marker, text. Each mark is drawn
  with a dark outline for readability on red backgrounds.
- **Crop** per image: click "Crop" – the whole image is preselected. Drag the dots at the corners
  or the small rectangles at the edges to adjust it (drag inside to move it, outside to draw a new
  one), then "Apply crop" (Enter; Esc cancels).
  Annotations move with the image; those outside the crop are removed (undo brings them back).
  The crop is applied when saving – in native note mode the cropped image replaces the file (original to the system trash).
  Until then "Remove crop" shows the whole image again.
- After drawing an arrow you are asked for an optional label (Esc = arrow only); 3 seconds
  after the last arrow the tool switches back to Select.
- Per image: title, note, footnotes from numbered markers, undo/redo, include/exclude.
- File names are today's date + optional prefix + running number (`2026-12-01_OP1_01.jpg`);
  original names are always replaced. Alternatively a custom name with a running number.
- Title field for new notes (becomes the note's file name) and an editable Markdown template
  per image in the settings (`{{title}}`, `{{file}}`, `{{footnotes}}`, `{{note}}`).
- Adjustable opacity per annotation (default 50 %).
- Hold **Space** to drag elements regardless of the active tool (the cursor turns into a hand).
- Save to the attachment folder and insert the Markdown block into a new note (optional
  template), the current note (at the cursor) or any chosen note.
- **Plain notes:** run "Edit images of the current note" in any note with image embeds; all
  embedded images load, only edited ones are replaced under the same name, the note stays
  untouched (optional: write title/footnotes/note below the images).
- **Originals are never overwritten directly.** Before an image file is replaced, the old file is
  moved to the **system trash** (macOS Trash, Windows Recycle Bin); where there is none (e.g. on
  mobile), Obsidian uses the vault's `.trash` folder instead. This does not depend on the
  "Deleted files" setting, so it also works with "Permanently delete". Then the new image is
  saved under the same name and path, so all links stay valid. To get an original back, restore
  it from the trash.
- Re-open a saved block later and keep editing: the saved, annotated images are loaded straight
  from the vault (no originals needed). Only the vault file names, titles, notes and footnote
  texts are stored, compressed in a collapsed `<details>` element at the very bottom of the block.
  Existing annotations are part of the image; new ones are drawn on top.

Output per image:

```markdown
##### Situs after mobilization
![[2026-11-30_01.jpg]]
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

## Design notes

See [docs/DESIGN.md](docs/DESIGN.md) for the design decisions, data format and open items.

## Development

```bash
npm install
npm run build              # type check + main.js
npm test                   # unit tests
npm run test:integration   # plugin against an Obsidian API mock in Chromium (Playwright)
npm run datenschutz        # privacy check: no real photos in the repo
npm version patch --no-git-tag-version   # bump manifest.json + versions.json
```

When a new version in `manifest.json` reaches `main`, GitHub Actions builds, checks and publishes
the release automatically (tag = version, no `v`; notes from `CHANGELOG.md`).

## License

[MIT](LICENSE)

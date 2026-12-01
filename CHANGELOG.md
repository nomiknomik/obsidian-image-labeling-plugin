# Changelog

## Unreleased

- **SVG format (experimental):** new setting and editor dropdown "Image format". In SVG mode the
  clean original (re-encoded, EXIF removed) is embedded and the annotations are written as
  separate vector elements on top, so the raw image is never covered and annotations stay
  editable. Reopening a note recovers the original from the SVG - no drag and drop needed.
  Larger files; re-saving re-encodes the embedded image once more.

## 0.2.0 – 2026-12-01

- **Note title:** new field "Note title (new note)". It becomes the file name of a newly created
  note and is available as `{{title}}` in the note template; empty = name pattern from the settings.
- **File names:** today's date + optional prefix + running number
  (`2026-12-01_OP1_01.jpg`). Original names are always replaced. "Custom file name" stays and
  replaces date and prefix.
- **Markdown template** per image is editable in the settings (`{{title}}`, `{{file}}`,
  `{{footnotes}}`, `{{note}}`; lines whose placeholders are all empty are dropped).
- **Project data** (format v2) now sits in a collapsed callout at the very bottom of the image
  block instead of a huge comment at the top. Notes saved with 0.1.x are still read and are
  rewritten to the new format on the next save.
- **Space held:** elements can be dragged regardless of the tool; the cursor turns into a hand.
- **Arrow:** thinner, rounded ends and tip, slightly transparent. While drawing, the tip sits at
  the first click and dragging pulls out the tail.
- **Save area** scrolls instead of cutting off the lowest button on small windows.
- The whole user interface, messages, documentation and tests are now in English.
- Updating an older note renames its image files to the new scheme (links are updated by Obsidian).
- Placeholders in note name / note template: `{{date}}`, `{{name}}`, `{{title}}`, `{{images}}`
  (the German `{{datum}}` and `{{bilder}}` keep working).

## 0.1.2 – 2026-11-30

Remaining review notes addressed: minimum Obsidian version 1.7.2 (`revealLeaf` with promise),
insertion marker in the film strip via Obsidian's `createDiv`.

## 0.1.1 – 2026-11-30

Notes from the automatic review of the community directory addressed:
- Settings via the declarative settings API (searchable from Obsidian 1.13, with folder and file
  pickers); older versions keep using the previous view.
- Type safety (no `any` assignments), popout window compatibility, Obsidian helpers instead of
  `document.createElement`, CSS without `!important`.
- `builtin-modules` replaced by `node:module`; minimum Obsidian version 1.5.7.
- Releases contain release notes from this changelog.
- No direct file system access any more (no Node `fs`, no Electron): images only come in via file
  dialog or drag and drop. No local paths are stored in the note any more. When reopening, the
  originals are matched by file name via drag and drop or "Find originals…"; until then the
  editor shows the saved images (annotations locked). Deselected, never-saved images are kept as
  placeholders.

## 0.1.0 – 2026-11-30

First version, taken over from `nomiknomik/op-bild-labeling` (browser tool v0.1.7).
Image source outside the vault, saving straight into the vault (new/current/chosen note),
reopening via compressed project data in the note.

# Changelog

## 0.6.0 – 2026-12-19

- **Crop with handles.** Clicking "Crop" now preselects the whole image. Dots at the corners and
  small rectangles at the edges can be dragged with the mouse to adjust the crop (the whole edge
  is grabbable); dragging inside the rectangle moves it, dragging outside draws a new one. The
  cursor shows what a drag will do. Applying an unchanged (whole-image) selection crops nothing.
  "Apply crop" / Enter, Esc and the saving behaviour are unchanged.

## 0.5.0 – 2026-12-19

- **Crop.** New toolbar buttons "Crop" / "Apply crop" / "Cancel" / "Remove crop": drag a
  rectangle over the image, apply with the button or Enter (Esc cancels). Can be repeated to
  crop further. Annotations keep their place on the image; annotations whose anchor (position,
  arrow tip) lies outside the crop are removed – undo restores crop and annotations together.
- The crop is burned in when saving: "Save edited images" (native note mode) replaces the file
  with the cropped image even without annotations; the other save buttons write the cropped
  image as well. Long-edge limit applies to the cropped size.
- **Originals go to the trash instead of being overwritten.** Whenever a saved or embedded image
  is replaced (native note mode and re-saving a block), the old file is first moved to the
  **system trash** (fallback: the vault's `.trash` folder, e.g. on mobile), independent of the
  "Deleted files" setting. The new image is then created under the same name and path, so links
  stay valid and the original can be restored.
- **Arrow label.** After drawing an arrow a prompt asks for a label; the text is placed just
  beyond the tail in the arrow's colour (a normal text annotation: movable, double-click to
  edit). Esc or an empty entry keeps the arrow alone. One undo removes arrow and label.
- **Arrow tool switches back to Select** 3 seconds after the last arrow (counted from closing
  the prompt). Starting the next arrow within that time keeps the tool; choosing another tool
  by hand is never overridden.

## 0.4.0 – 2026-12-19

- **Native note mode.** Start the plugin from any plain note ("Edit images of the current note",
  file menu, or "Load from note…"): all png/jpg files embedded in the note (`![[…]]` and
  `![](…)`) are loaded automatically. "Save edited images" overwrites **only the edited images**
  in place (same file, same name, links stay valid); the note itself is not changed.
- Optional checkbox "Also write title, footnotes and note below the images": inserts a small
  `%%opbl-text …%%` region under each edited image (idempotent, read back when reopened).
- Notes with a saved image block keep working as before.

## 0.3.0 – 2026-12-01

- **The saved image is the image.** Reopening a note loads the annotated images straight from
  the vault by their current file names. Originals are no longer needed: "Find originals…",
  drag-and-drop matching by the old camera names and grey placeholders are gone.
- **Project data (format v3)** now lists only the images that were actually saved, each with its
  vault file name, title, note and footnote texts. No original names, paths, ids, annotation
  vectors or deselected images. Notes saved by older versions are still read (deselected images
  are dropped) and rewritten on the next save.
- Annotations of reopened images are part of the pixels (not editable one by one); new
  annotations can be drawn on top. Footnotes of earlier number markers are kept as text and the
  numbering continues. Reopened images without new annotations are not rewritten.

## 0.2.1 – 2026-12-01

- **Opacity** of annotations is adjustable (toolbar slider, per element like colour and size);
  default 50 %.
- **Reopening a note** now uses the image file names as they are in the vault right now (found via
  the embeds in the note), so files you renamed by hand keep their names. Changing prefix or
  custom file name renames them again, as before.
- **Deselected images are discarded:** they are no longer stored in the project data and do not
  reappear when a note is reopened (older notes: they are dropped on load).
- Older annotations (made before opacity existed) keep their previous look when a note is reopened.
- **Project data** is now stored in a collapsed `<details>` element instead of a callout (which
  some themes colour strongly). Notes with the 0.2.0 callout are still read.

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

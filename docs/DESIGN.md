# Design notes and status

Handoff document: what the plugin does, why, and what is still open. Current version: **0.3.0**.

## Repositories

- **This repo** (`obsidian-image-labeling-plugin`): the maintained Obsidian plugin.
- `nomiknomik/op-bild-labeling`: the original browser tool. **Archived / frozen** (README banner,
  last state v0.1.6 on `main`). Its v0.2.0 attempt was reverted there. No further work.

## Core principle (since 0.3.0)

**The saved, annotated image in the vault is the image.** Originals are never stored.

- Images are loaded from anywhere (file dialog / drag and drop), annotated in memory, and saved
  re-encoded (annotations burned in, EXIF removed) into the vault under a new, unique name.
- Reopening a note loads those saved images straight from the vault via the `![[…]]` embeds in the
  note's block. Old camera names play no role. Existing annotations are part of the pixels; new
  ones are drawn on top and burned in on the next save (`ausVault` images; untouched ones are not
  rewritten).

## File names

`<today's date>[_<prefix>]_<NN>.jpg|png`, running number over **active** images only, at least two
digits. Original names are always replaced. "Custom file name" replaces date + prefix.
Deselected images get a distinct dummy name (`…_deselected_<id>`) so they never collide.
After reopening a note, `Bild.festerName` keeps the file's current vault name (even if renamed by
hand) until prefix/custom name are changed (`ProjektState.festeNamenLoesen`). Names kept this way
are never handed out again to new images.

## Markdown output

Per active image, from an editable template (settings): `{{title}}`, `{{file}}`, `{{footnotes}}`,
`{{note}}`; lines whose placeholders are all empty are dropped. Default:

```
##### {{title}}
![[{{file}}]]
{{footnotes}}

{{note}}
```

Footnotes = texts of markers already burned in (`Bild.fussnoten`) followed by new markers
(numbering continues). New-note name: "Note title" field → `{{date}} {{name}}` pattern from settings;
`{{date}}`, `{{name}}`, `{{title}}`, `{{images}}` work in the note template (German `{{datum}}`,
`{{bilder}}` still accepted).

## Project data in the note (format v3)

At the very end of the block, collapsed (a `<details>` element, not a callout - some themes colour
callouts strongly):

```
%%op-bild-labeling v3 <projectId>%%
…markdown…
%%/op-bild-labeling <projectId>%%

<details><summary>Project data (Image Labeling)</summary>op-bild-labeling-daten <projectId> <base64></details>
```

Payload (deflate-raw + base64): `{ v:3, projektId, datum, sortierModus, export, bilder:[{ name, titel,
notiz, fussnoten[] }] }` - **only saved images**, identified by vault file name; no original names,
paths, ids or annotation vectors. Older formats (v1 comment, v2 data with originals, 0.2.0 callout)
are still read (`eintraegeNormalisieren`; deselected entries dropped) and rewritten as v3 on save.
A blank line always follows the data element (an HTML block swallows following text).

Reopening (`view.ts ausNotizLaden`): images = png/jpg files embedded in the block (in order, unique);
data is matched by file name, otherwise by order if the counts agree; no embeds → stored names.

## Editor features

Tools: select, arrow, star, asterisk, number, text; colour, size, **opacity** (default 50 %, per
element; annotations without a value keep their legacy look: arrows 0.82, others opaque). Arrow:
thin, rounded, tip at the first click, drag pulls out the tail. **Space held**: drag elements
regardless of the tool (grab cursor). Save area scrolls instead of clipping buttons.

## Decisions worth remembering

- **SVG variant (original + vector overlay) was tried and discarded** at the user's request.
  Remote branch `svg-experiment` may still exist - delete it on GitHub.
- PDF overlay was considered and rejected (viewer-style embeds, EXIF, effort).
- Overlay-only labels (raw files never covered) would need a plugin post-processor and are invisible
  without the plugin; not built. Alternative if wanted: also save an unannotated copy.
- Releases are automatic when `manifest.json` gets a new version on `main` (see `CLAUDE.md`).

## Process used

Every change was reviewed by a read-only Opus subagent before pushing to `main`; its must-fix
findings were fixed first (name collisions, link resolution, blank line after the data element,
only png/jpg embeds adopted, no lost annotations during save, …). Checks: `npm run build`,
`npm test`, `npm run lint`, `npm run datenschutz`, `npm run test:integration` (set
`CHROMIUM_PATH=/opt/pw-browsers/chromium` when Playwright's own browser is not installed).

## Open / ideas

- Deselecting an already saved image leaves its vault file orphaned (no notice, no delete option).
- Markdown-style links `![](…)` (Wikilinks off) are not recognised when reopening; the stored names
  are used as fallback. `![[x.jpg|400]]` aliases are not rewritten on rename.
- Every save with new annotations re-encodes the JPEG once more (small quality loss).
- Undo steps flood on slider drags (size, opacity).
- Not verified in a real Obsidian: how `<details>` renders in Live Preview / on mobile.
- Code identifiers and older comments are still German; UI, messages, docs and tests are English.

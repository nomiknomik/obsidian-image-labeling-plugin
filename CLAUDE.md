# Rules for this repo

**Public repo – no patient data.**
- Never commit real photos (surgical images, camera/phone photos), screenshots of real notes,
  patient names, case numbers or findings – not in tests, issues, commit messages or examples.
- Images only: synthetic fixtures in `tests/fixtures/` (≤ 20 kB, no camera EXIF) and
  documentation screenshots in `docs/screenshots/` (PNG, synthetic test images only).
- `.gitignore` blocks image formats outside these folders; `npm run datenschutz` and CI check
  this as well. Run `npm run datenschutz` before every commit.

**Plugin rules (Obsidian plugin guidelines):** no `innerHTML`, no inline styles via JS,
`this.app` instead of the global `app`, no needless `console.log`, sentence case in the UI,
no network access (privacy premise of the plugin).

**Release:** bump the version with `npm version patch|minor|major --no-git-tag-version`
(updates manifest.json + versions.json), add a section to `CHANGELOG.md`, bring it to `main`.
The GitHub Action builds, checks and publishes the release automatically (tag = version,
without `v`). Afterwards click "Check for new releases" on community.obsidian.md.

# GelFigure — Developer & Agent Handover

> Concise engineering invariants for coding agents. See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution workflow and [docs/handover-archive.md](docs/handover-archive.md) for historical release logs (`v0.6.16–v0.6.20`). `CLAUDE.md` imports this file (`@AGENTS.md`).

## Snapshot — 2027-01-02

- **Live `main` / `dev`**: `v0.6.20` + bilingual sponsor dialog (`74496ad`: English coffee icon → `https://figures.biocite.org/#support`, Chinese Alipay QR) + CI/Windows Agent stability fixes (`8d181d5`). Previous release backup: `release/0.6.19` (never overwrite).
- **Verified**: 3-browser Playwright CI (Chromium/Firefox/WebKit) + 3-OS `agent/` suite (macOS/Ubuntu/Windows). Native Safari.app, real iPhone touch, desktop PowerPoint, and real-gel 180 kDa samples remain manual spot-checks.
- **Setup**: Node ≥ 22, `npm ci`, `npx playwright install chromium firefox webkit`. Never edit built `dist/GelFigure.html` as source.

## Hard Product & Engineering Boundaries

- **Zero runtime deps & offline-first**: Plain IIFE `<script>` files on `window` (`index.html` + `css/style.css` + `js/`). Must run from `file://` and single-file `dist/GelFigure.html` with zero automatic external requests. Only explicit feedback POSTs to `GelFigureSupport.feedbackEndpoint` (CSP allowlist; never attach image/project data); support/star links open only on click (`intlSupport` strictly locked to `origin === 'https://figures.biocite.org'`).
- **Script load order**: `index.html` and `scripts/bundle-onefile.mjs` MUST stay identical (`name-text.js` before `render.js`, or bundle build fails).
- **Branch & identity lock**: Develop on `dev` only; **never update `main` or create/move `v*` tags without explicit maintainer release approval**. Every commit & tag MUST use `poplarity <145547323+poplarity@users.noreply.github.com>` (explicitly pass `GIT_AUTHOR_*`/`GIT_COMMITTER_*` if relay env overrides). Never commit real user gels, payment photos/EXIF, private paths, or secrets.
- **Science & privacy**: Linear whole-image adjustments by default; spliced lanes get explicit marks & log entries; report gel effective DPI separately from export DPI; sizes outside ladder carry `≈`. Bilingual UI (`zh ↔ en` live same-session switching, never cache initial language), English figures/exports.

## Architecture & State Invariants

- **Data flow**: File → `TIFF.decodeBuffer` → `App.readInput` → `App.autoAll` → `App.buildFigure` → `Render.build` → SVG / `Export` / `PPTX`.
- **State & undo**: `App.commit()` pushes undo snapshot & emits `'change'`; `App.refresh()` repaints without snapshot (use during drags, `commit()` once on release). Never store pixel buffers, DOM nodes, or drag UI state in `App.S`.
- **Coordinates & crop**: Lane `x`, band `y`, annotations live in **rotated-image pixels (absolute)** so cropping never shifts annotations. `S.orient` (D4) applies to source pixels (`App.ensureSrc()`). Dragging crop preserves outside lanes; only explicit `setCropLaneCount` or `redetectCrop()` prunes outside lanes atomically.
- **Display mode**: New imports default to `gray`; `colour` buffer (`colour.js`) never alters grayscale `data`, detection, or inversion.
- **Phone sync**: Media query `(max-width: 900px), (max-height: 520px) and (pointer: coarse)` MUST match in both `css/style.css` and `phoneMq` in `js/ui.js`. `mobile.js` must never alter desktop behavior.
- **Separate `agent/` package**: Offline local CLI/MCP (`npm test --prefix agent`; read `agent/CONTRACT.md` before changing; zero deps added to web runtime).

## High-Value Pitfalls (Do Not Regress)

1. **`label.at` null trap**: Check `!= null`, NOT `Number.isFinite(+v)` (`+null === 0` pins centered side labels to top).
2. **Safari inline SVG glow**: Safari drops CSS `drop-shadow()` on inline SVG; use `GLOW_DEFS` `<feDropShadow>` (`js/ui.js`) in preview ONLY — never in `App.buildFigure(false)`.
3. **Safari `<select>` padding**: Uses `appearance: none` + SVG chevron; keep `padding-right >= 20px` and preserve chevron `url()` in any `background` shorthand.
4. **iOS 16.7 MP canvas limit**: Keep canvas guard scoped to `mobile.js` / phone warnings only (desktop WebKit handles 192 MP).
5. **Native DrawingML PPTX**: Never rasterize to screenshot; preserve editable text/shapes, `data-pptx-lines`, and uncropped PNG + `a:srcRect`. New SVG primitives require updating `pptx.js` + `tests/pptx.mjs`.
6. **Export `viewBox` independence**: Call `grow()` with measured bounds (never rely on preview placeholders); verify decoded raster pixels.
7. **Per-item weight & red color**: Legacy `style.fontWeight` is ignored (`curWeight = 400`); explicitly forward per-item `weight` and `color:'red'` in `App.renderState` and templates.
8. **Topbar alignment**: `.topbar-right` keeps `margin-left: auto; flex-shrink: 0` (let filename chip shrink at 1250 px).
9. **Windows UTF-8 & tar**: Always edit UTF-8 via Node `fs` (never PowerShell 5.1); `agent/scripts/node-runtime.mjs` uses native `tar -xf` on Windows (PowerShell `Expand-Archive` silently exited 0 on `windows-2025`).
10. **Faint protein marker recovery**: Keep `prepLane` global threshold at 12%; only final protein assignment recovers 5% peaks when ≥4 and ≥60% ladder bands already match unambiguously.
11. **45° label renderer & Linux WebKit SVG**: Keep start-anchored 45° label renderer intact; in Playwright Linux WebKit tests, fall back from SVG `<g>` `boundingBox()` to child `<text>` / `getBoundingClientRect()`.

## Testing & Release

- **Fast check**: `node scripts/check-updates.mjs && node scripts/bundle-onefile.mjs` + `node tests/run.mjs --suite=<name> --browser=chromium` (add `webkit` for UI/layout edits).
- **Pre-release gate (maintainer approval required)**: Sync versions (`js/app.js`, `package.json`/`lock`, `CITATION.cff`, READMEs, `index.html`, `docs/getting-started*.md`, `CHANGELOG.md` 中文摘要 first, `js/releases.js`) → `node scripts/release-notes.mjs vX.Y.Z` → full 3-engine `npm test` + `npm test --prefix agent` → preserve `release/<prev>`, FF `main`, annotated `poplarity` tag `vX.Y.Z`, verify CI / Pages / Release assets.

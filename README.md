<div align="center">

# GelFigure

**Turn a raw DNA (agarose) or protein (SDS-PAGE) gel image into a publication-ready figure — in your browser, offline.**

[**Download single HTML (v0.6.20)**](https://github.com/poplarity/GelFigure/releases/download/v0.6.20/GelFigure-v0.6.20.html) · [**Use online**](https://poplarity.github.io/GelFigure/) · [中文说明](README.zh-CN.md) · [BlotFigure (Western blot)](https://github.com/poplarity/BlotFigure)

[![CI](https://github.com/poplarity/GelFigure/actions/workflows/ci.yml/badge.svg)](https://github.com/poplarity/GelFigure/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![No install](https://img.shields.io/badge/install-none-brightgreen)
![Images stay local](https://img.shields.io/badge/images-never%20uploaded-brightgreen)

</div>

Drop in a raw gel image from your imager or scanner. GelFigure detects whether it is a DNA or protein gel, straightens and crops it, locates the lanes, identifies the ladder and places bp or kDa labels. You edit the lane names and annotations directly on the figure and export to PNG, TIFF, SVG or editable PowerPoint. All image processing runs inside your browser — **nothing is installed and no gel image is uploaded**.

<p align="center">
  <img src="docs/screenshot-en.png" alt="GelFigure desktop interface showing a synthetic SDS-PAGE purification gel on the left and the annotated figure on the right" width="900">
</p>

## Workflow preview

<p align="center">
  <img src="docs/demo.gif" alt="GelFigure workflow: load a tilted synthetic gel, auto-detect lanes and ladder, add lane names, group lines, conditions and a target-band arrow, then export" width="880">
</p>

<details>
<summary>Example exported DNA gel figure (300 dpi PNG, synthetic data)</summary>
<p align="center">
  <img src="docs/example-figure.png" alt="Exported synthetic agarose gel figure with group lines, EcoRI condition row, italic lane names and a 1.5 kb target arrow" width="560">
</p>
</details>

## Contents

- [Quick start](#quick-start)
- [What GelFigure does](#what-gelfigure-does)
- [Exports](#exports)
- [Image integrity](#image-integrity)
- [Supported input and automatic detection](#supported-input-and-automatic-detection)
- [Built-in ladders](#built-in-ladders)
- [Phone and tablet use](#phone-and-tablet-use)
- [Local Agent CLI and MCP](#local-agent-cli-and-mcp)
- [Privacy and offline storage](#privacy-and-offline-storage)
- [Recent versions](#recent-versions)
- [Browser support and known limitations](#browser-support-and-known-limitations)
- [Development](#development)
- [Support](#support) · [Contributing](#contributing) · [Citing](#citing) · [License](#license)

## Quick start

No installation, archive extraction or GitHub account is required.

1. **[Download GelFigure-v0.6.20.html](https://github.com/poplarity/GelFigure/releases/download/v0.6.20/GelFigure-v0.6.20.html)** (about 1 MB) and save it anywhere on your computer.
2. **Double-click the file** to open it in Chrome, Edge, Firefox or Safari. If a text editor opens instead, right-click → **Open with** → your browser.
3. **Drop in your gel image** (or click **Choose file**), review the detected lanes and ladder, click lane numbers on the figure to type names, and click **Export PNG** (or **▾** for PPTX, TIFF, SVG and supplement files).

> **Download the right asset:** choose **`GelFigure-v0.6.20.html`** from the [Releases](https://github.com/poplarity/GelFigure/releases/latest) page (expand **Assets**). Do not download the repository's `index.html` by itself or `Source code (zip)` unless you plan to edit the source.

- **Prefer not to download?** Open [GelFigure online](https://poplarity.github.io/GelFigure/) directly (recommended on phones and tablets, where messaging apps often block local HTML attachments).
- **Continue later:** use **File → Save project** (on phones: **⋯** or **Export → Save project**) to save a `.gelfig` file containing the source image and all annotations.
- **Step-by-step guide:** see [docs/getting-started.md](docs/getting-started.md) or press **?** inside the app.

## What GelFigure does

### Automatic first draft & image controls
- **DNA and protein gels**: detects gel type from colour, band width, band count and migration curve, switching the ladder library, matching tolerances and units (`bp` / `kDa`). You can override the guess in one click without losing labels.
- **Straightening, orientation & multiple exposures**: automatically corrects tilt within ±15° (manual fine-tuning up to ±45° with a reference grid), flips horizontally/vertically, or rotates 90° while carrying annotations along. Drop multiple exposures of one gel together to pick the least saturated, cleanest exposure automatically and switch between them at any time.
- **Grayscale by default, original colour when needed**: starts in grayscale for clean linear contrast (black/white points and one-click invert), or switch to **Original colour** for Coomassie gels and prestained markers. Switching display mode leaves detection and annotations untouched.

### Direct lane & marker editing
- **Crop & lane grid**: drag the red crop box to choose which wells appear; cropping alone never erases lane names or groups. Set the lane count in the left panel (include marker and empty lanes) and drag the `↔` end guides so middle lanes space evenly, or run **Re-detect lanes + markers in crop**.
- **Searchable ladders & visual band review**: click any ladder name to search by brand, catalogue number or band size, preview before applying, and star your lab's usual ladders so they are prioritised. Use **Review bands** to click any band onto its exact position on the gel, or build custom ladders in **Manage marker library** (cached locally with JSON backup/import).
- **Splice marks for removed lanes**: press `H` on a selected lane to cut it out with a visible splice gap or divider line (logged automatically). Empty lanes are flagged as suggestions and never removed silently.

### Direct figure editing & reuse
- **Click and type on the figure**: click lane names to edit (`Enter` jumps to the next lane; IME-safe for CJK input), choose any label angle (`0–90°` or **Auto**), set per-lane font size/angle, and apply upright, italic, superscript (`x²`), subscript (`x₂`), weight (`400–700`) or **Red** colour to a selection or whole label.
- **Paper-ready annotations**: drag across lane names for group lines (auto-wrap, shrink or single-line so labels do not collide), add `+`/`−` condition rows with inline custom values such as `5×` or `24 h` (double-click or `Shift+click` a cell), snap target-band arrows with size estimates (`≈` when extrapolated or when two markers disagree by >10%), add side brackets, freely placed side text, free text boxes, `*`/`#`/`†` marks, and dockable/draggable `×2 / ×3 / ×4` zoom insets.
- **Fast reuse across gels**: recent lane names appear as suggestions while typing; **Paste names** pre-fills one lane per line and accepts Excel rows; **Replace image (keep labels)** and **Reuse recent** carry labels, groups, conditions and styles onto a new exposure or re-run gel; **Lab presets** apply your default markers and style to every new gel.
- **System fonts & bilingual UI**: choose Arial, Times New Roman, Helvetica, Calibri or Cambria (no font files are downloaded or embedded). Switch the interface between English and Chinese at any time; exported figures follow English journal convention.

## Exports

| Export | What you get |
|---|---|
| **PNG** | 300 / 600 / 1200 dpi raster image with `pHYs` resolution, `sRGB` profile and an embedded UTF-8 processing summary (`iTXt`). |
| **TIFF (LZW)** | Lossless LZW with resolution tags and processing summary — 8-bit grayscale for monochrome figures, 8-bit RGB when original colour or red annotations are present. |
| **SVG** | Vector text, ticks and lines ready for Illustrator or Inkscape. |
| **PowerPoint (`.pptx`)** | Native editable text boxes, shapes, arrows and brackets; embeds the full processed PNG with native `a:srcRect` crops so images can be recropped inside PowerPoint. See [docs/pptx.md](docs/pptx.md). |
| **Uncropped image** | Full gel with the same rotation and contrast as the figure, marking the crop box, well numbers and removed lanes for supplementary information. |
| **Original data** | Byte-identical copy of your source file with its SHA-256 hash in the filename. |
| **Processing log (JSON)** | Source SHA-256, rotation, linear levels, saturation/clipping stats, effective DPI, removed lanes, ladder fit scores and arrow size estimates. |

The **Layout** panel reports the **effective resolution** of the gel pixels at the chosen printed width (with presets for 85 / 120 / 180 mm journal columns). Before raster export, **Check before export** flags camera saturation, contrast clipping, low effective DPI, tiny text and extrapolated sizes, offering one-click fixes or a switch to editable PPTX.

## Image integrity

GelFigure is designed around common journal image guidelines (e.g. Nature, PLOS, JBC; Rossner & Yamada, *J Cell Biol* 2004):

- **Linear, whole-image contrast** by default. Gamma is locked at `1.0` unless explicitly unlocked, and any nonlinear adjustment is flagged in the legend notes.
- **Camera saturation** (clipped in raw capture) is reported separately from **contrast clipping** (fixable display settings).
- **Removed lanes** always receive an explicit splice gap or divider line and a log entry. Do not splice lanes from separate gels into one panel.
- Every export carries a processing summary, and uncropped / original files are one click away for supplementary material.

GelFigure helps document your workflow, but **compliance with your target journal's policy remains the author's responsibility**.

## Supported input and automatic detection

| Format | Notes |
|---|---|
| **TIFF** (8 / 16 / 32-bit grayscale, RGB, palette) | Recommended. Supports uncompressed, LZW, Deflate and PackBits (little- and big-endian). Analysis runs on grayscale; RGB/palette data is kept for **Original colour** mode (treated as sRGB; embedded ICC profiles trigger a notice). |
| **PNG / JPG / BMP** | Read as 8-bit by browsers; the app suggests using raw 16-bit TIFF when available. Paste directly from the clipboard on the start page. |
| **`.gelfig`** | GelFigure project file containing the source image and all settings. |

Both bright-bands-on-dark (EtBr, SYBR, fluorescence) and dark-bands-on-light (Coomassie, scanned films) gels are supported.

| Automatic stage | How it works |
|---|---|
| Straightening | Searches ±15° for horizontal wells and bands (perspective/keystone distortion is not corrected). |
| Crop & lanes | Finds the gel slab and combines band signal, gel edges and well-shape matching; crowded protein gels use the upper gel region to refine spacing. |
| Gel type | Scores colour (e.g. Coomassie blue), band width, band count and migration curvature; reasons are shown under the DNA/Protein switch. |
| Marker & sizes | Identifies lanes explained cleanly by a built-in ladder (preferring starred favourites), shares one migration curve across multiple markers on the same gel, and fits band sizes with robust RANSAC + polynomial matching. |

## Built-in ladders

- **23 DNA ladders** (`bp` / `kb`): Thermo Scientific GeneRuler (1 kb, 1 kb Plus, 100 bp, 100 bp Plus, 50 bp, DNA Ladder Mix, Low Range, Ultra Low Range, Express), NEB (1 kb, 100 bp, 1 kb Plus), Takara (DL2000, DL5000, DL15000), TransGen (Trans2K, Trans2K Plus, Trans2K Plus II, Trans5K, Trans15K), Tiangen (Marker D2000), Yeasen (GoldBand 1 kb, GoldBand 100 bp Plus).
- **42 protein ladders** (`kDa`, apparent molecular weights): Bio-Rad Precision Plus (Dual Color, All Blue, Kaleidoscope, Unstained, Dual Xtra), Thermo / Invitrogen (PageRuler, PageRuler Plus, Unstained, Spectra Multicolor, Novex Sharp, SeeBlue Plus2), NEB, Abcam, GenScript, Yeasen, Epizyme, Beyotime, TransGen, Solarbio and Sangon.

Full catalogue numbers, band counts and identical-size pairs are listed in [docs/ladders.md](docs/ladders.md). Prestained protein sizes are calibrated in Tris-glycine gels and shift with gel percentage and buffer; pre-flight checks remind you to note *apparent molecular weight* in the legend. Custom ladders can be created in **Marker → Manage marker library**.

## Phone and tablet use

On narrow screens, a bottom bar switches between **Image**, **Figure**, **Settings** and **Export** (all formats and resolutions). Pinch to zoom, tap a lane to nudge, cut or delete it, and long-press an exported PNG to save it to Photos (which also works inside WeChat).

<p align="center">
  <img src="docs/mobile-preview.png" alt="GelFigure mobile interface showing the Image lane-alignment tab on the left and the annotated Figure tab on the right" width="620">
</p>

## Local Agent CLI and MCP

The `agent/` package provides a local CLI, an MCP server and a portable agent skill (`skills/gelfigure`) that run the same analysis and export engine in a managed headless Chromium runtime — no system Chrome required and no gel images uploaded by GelFigure itself. The workflow reads your experiment notes, analyses the image, asks for unresolved details and prepares a validated plan before exporting PNG, TIFF, SVG, editable PPTX, `.gelfig` and processing logs.

See [docs/agent-interface.md](docs/agent-interface.md) ([中文说明](docs/agent-interface.zh-CN.md)) for setup, MCP configuration and platform notes. The web app continues to work independently without Node or MCP.

## Privacy and offline storage

GelFigure is a static web page with zero backend and zero automatic network calls.

- The [Content Security Policy](index.html) restricts connections to the app's own files and one explicit text-feedback endpoint (FormSubmit), contacted **only** when you click **Send feedback** (submitting only your text, optional reply email and app version — never images, filenames, lane names or projects).
- Support and GitHub Star links open only when clicked.
- Preferences, custom ladders, lab presets and recent projects (including cached exposures) live in your browser's local storage/IndexedDB and are never written into the downloaded HTML file. Delete individual entries in **Recent projects** or clear browser site data at any time.

## Recent versions

Current release: **v0.6.20**.

- **v0.6.20**: inline custom values in condition rows (`5×`, `24 h`), collision-free desktop overlays, darker-gel size-arrow contrast, and custom-ladder undo / TIFF decoding / WebKit editing fixes.
- **v0.6.19**: **Replace image (keep labels)** and **Reuse recent** annotation transfer, recent lane-name suggestions, pre-filled bulk paste, direct custom-ladder deletion, dockable/draggable zoom insets and clearer effective-DPI guidance.
- **v0.6.18**: direct canvas raster compositing for PNG/TIFF exports, fixing Safari blank-gel exports and large-image stalls in Firefox/WebKit.
- **v0.6.17**: first-time lab presets, visual custom-ladder builder, manual lane-name line breaks, starred-marker priority with 2-point quick align, and local Agent CLI/MCP tools.

Full history: [CHANGELOG.md](CHANGELOG.md) · [GitHub Releases](https://github.com/poplarity/GelFigure/releases) (previous release branch kept at [`release/0.6.19`](https://github.com/poplarity/GelFigure/tree/release/0.6.19)).

## Browser support and known limitations

- **Browsers**: current Chrome, Edge, Firefox and Safari 16.4+ on Windows, macOS and Linux. Automated tests run in Chromium, Firefox and WebKit on every commit. When opening the downloaded HTML directly from disk (`file://`), some browsers disable IndexedDB — editing and export work normally, but use **Save project** or the online URL if you need local project history.
- **Crowded protein gels**: lanes that touch across a whole-cell lysate can occasionally merge; set the lane count in step 2 and align the two end guides.
- **Densitometry**: GelFigure is for gel figure layout and annotation, not band quantification. For Western blot figures and fixed-ROI quantification, see [BlotFigure](https://github.com/poplarity/BlotFigure).
- **File formats**: proprietary imager files (e.g. Bio-Rad `.scn` / `.1sc`) must be exported to TIFF first. BigTIFF is not supported, and browsers decode 16-bit PNGs as 8-bit.
- **Unstyled page?** If a local checkout renders as plain text, reload with `Ctrl+Shift+R` (`Cmd+Shift+R` on macOS) and verify `css/` and `js/` sit beside `index.html`, or download the standalone single-file HTML from [Releases](https://github.com/poplarity/GelFigure/releases/latest).

## Development

Plain HTML, CSS and IIFE JavaScript loaded via `<script>` tags — zero runtime dependencies and no bundler needed for local runs (`file://` compatible).

```text
index.html            page shell and CSP
css/style.css         desktop and mobile layout styles
js/storage.js         preference storage with in-memory fallback
js/i18n.js            bilingual UI strings (L('中文', 'English'))
js/tiff.js            8/16/32-bit TIFF decoder      js/colour.js          RGB / palette colour display buffer
js/ladder-cache.js    IndexedDB marker cache        js/ladders.js         built-in & custom ladder library
js/engine.js          straighten, crop, lane & band analysis
js/name-text.js       formatted lane-name runs      js/render.js          SVG figure layout
js/export.js          PNG / TIFF / SVG / logs       js/pptx.js            native DrawingML PPTX exporter
js/demo.js            synthetic DNA & protein gels  js/app.js             state, undo, pipeline, projects
js/library.js         IndexedDB project history     js/editor.js          raw-image canvas
js/ui.js              panels, menus, presets        js/figedit.js         direct figure editing
js/mobile.js          phone layout & touch bar      js/marker-ui.js       ladder search & band review
js/history-ui.js      recent projects dialog        js/support-config.js  feedback & support links
js/feedback.js        in-app text feedback          js/export-support.js  post-export feedback / sponsor dialog
js/releases.js        embedded bilingual highlights js/updates.js         version notice & release history
agent/                local CLI, MCP server and portable skill
scripts/              single-file bundle build, update checks, release notes
tests/                Playwright suite across Chromium, Firefox and WebKit
```

```bash
npm ci
npx playwright install chromium firefox webkit
npm test                         # all three browser engines
npm test -- --browser=chromium   # quick local run
npm run build                    # builds dist/GelFigure.html
npm test --prefix agent          # local Agent CLI/MCP tests
```

## Support

GelFigure is free and open source under the MIT licence. If it saves you time preparing figures:

- Star the repository on GitHub so more researchers can find it.
- Optional voluntary support: [Support GelFigure & BlotFigure](https://figures.biocite.org/#support) (or open **Feedback / support** inside the app).

## Contributing

Bug reports, synthetic or shareable gel images that break detection, manufacturer-verified ladders, translations and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Citing

If GelFigure helped with a publication, please cite it using [CITATION.cff](CITATION.cff) or GitHub's **Cite this repository** button.

## Acknowledgements

GelFigure is designed and maintained by [poplarity](https://github.com/poplarity). Development is supported by API credits provided by **Zhao Bowen** ([@zhober](https://github.com/zhober)).

## License

[MIT](LICENSE)

# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [semantic versioning](https://semver.org/).

## [Unreleased]

## [0.6.20] - 2026-12-26

Inline custom condition-row values, collision-free desktop overlays, touch/bilingual polish, and robustness fixes across undo, dragging, exports, and TIFF decoding.

**中文摘要**
- **条件行支持自定义文字（`5×`、`50×`、`24 h` 等）**：保留单击空格瞬间循环 `+ / − / 空` 的肌肉记忆，新增双击、`Shift+单击` 或点击已有自定义格直接内联编辑；点「+ 条件行」自动进入行名，按 `Tab` 直跳第 1 道，用 `Enter / Tab / Shift+Tab` 连续录入整行（手机端编辑条同步提供「填写各道值 →」与 `+ / − / 清空` 快捷按钮），同时保持同级分组横线严格水平对齐并保护外侧宽值不裁切 `viewBox`，四格式导出（含可编辑 PPTX）与项目/模板往返完整保留。
- **桌面与手机端交互与视觉精修**：`1280×800` 及常规桌面下动态排布选中条、Toast、警告条与右下角导出提示卡（彻底消除重叠及遮挡成图工具栏）；「核对条带」提示横幅移至左侧原图区并以圆角两行显示，手机端全量改用「点按 / Tap」文案与卡片内滚边；提高暗色胶图上分子量箭头标签对比度；曝光缩略图条支持键盘操作；修复中英切换时输入框占位符和两步校准提示残留。
- **稳健性与科学诚信加固**：重写自定义 Marker 删除的累积撤销状态机（多步编辑后撤销不再复活已删型号，未用型号删除亦可撤销）；精简项目结构校验以拦截损坏文件并保持旧版与未来版本兼容；修复 90° 旋转锁定未确认胶型及 `agent/` 契约兼容、侧边文字/文本框拖拽中断、WebKit `Enter → Esc` 快速输入竞态、模板越界泳道/分组与隐藏泳道披露、`kb` 单位小数舍入失真、截断 TIFF 拒绝、PNG/JPEG 源密度读取及完整 `processingLog` 记录。

### Added
- Inline custom text editing for **condition-row cells** (`5×`, `50×`, `24 h`, italic markup) using the existing `#floatEd` editor with zero extra dialogs: plain click on empty / `+` / `−` cells keeps instant cycling; double-click (without leaving a stray undo entry even at the 100-step ring cap), `Shift+click`, or clicking an existing custom value opens inline editing; `+ Condition row` focuses the row name directly, `Tab` advances straight to Lane 1, `Enter` / `Tab` / `Shift+Tab` step cell-by-cell, and `#fedBar` provides `Lane values →` and `+` / `−` / `Clear` quick buttons for touch users; wide outer-lane values expand SVG `viewBox` bounds and round-trip through SVG, PNG, TIFF, PPTX, `.gelfig` projects and templates.
- `tests/layout-conditions.mjs` and `tests/robustness-audit.mjs` covering condition custom text, uniform peer-group alignment, multi-step custom-ladder undo, legacy/forward project compatibility, orientation contracts, dragging, TIFF/density bounds, narrow-desktop overlay layout and mobile flows.

### Changed
- Dynamically coordinated bottom desktop overlays (`#selBar`, `#toasts`, `#warnings` and bottom-right `#exportThanks`) so they never collide with each other or occlude `#figureTools` at `1280×800` or `1440×900`.
- Anchored `#modeBanner` over `#editorBox` for raw-image modes with clean multi-line pill corners, improved dark-gel size-arrow badge legibility in `js/editor.js`, converted `#expoStrip` thumbnails to keyboard-accessible `<button>` elements, made `Review bands` touch wording (`Tap`) and inner scroll clean on phones, and refreshed `#floatEd.placeholder` and 2-point guide banners on live `zh ↔ en` switching.
- Improved scientific accuracy and reporting: adaptive decimals in `kb` ladder formatting (`0.075 kb`, `0.75 kb`, `1.25 kb`), honest `App.composedWidthPx()` effective DPI when lanes are cut, PNG `pHYs` / JPEG JFIF density parsing so uncropped exports never fabricate `300 dpi`, condition-cell overlap warnings, in-range spliced-lane/box disclosure, and complete `processingLog` metadata including `notes` and effective width.

### Fixed
- Fixed custom-ladder deletion undo so subsequent unrelated edits + `Ctrl/⌘+Z` never resurrect deleted custom ladders and deleting an unused custom ladder pushes a real undo entry.
- Fixed WebKit/Safari rapid `Enter → Escape` / click race when stepping across lane names or condition cells by cancelling queued `requestAnimationFrame` editor opens cleanly.
- Fixed side-label and in-gel note dragging surviving `App.refresh()` DOM rebuilds, immediate `Ctrl/⌘+Z` on untouched inline editors, `removeLane` group-endpoint shrinking, hidden-lane ghost groups and collapsed region boxes, arrowhead-wing viewBox clipping, template overflow/rollback, `applyReusableAnnotations` unconfirmed marker cleanup, `setOrient` preserving manual-only gel types for `agent/` compatibility, truncated/corrupt TIFF rejection with sloppy uncompressed last-strip tolerance, and malformed project/history error handling while keeping legacy and forward compatibility.

## [0.6.19] - 2026-12-14

Unified annotation reuse across replacement exposures and recent projects, recent lane-name suggestions with prefilled 1-lane-per-line bulk editing, direct custom Marker deletion, flexible zoom-inset placement, and plain-language effective-DPI guidance.

**中文摘要**
- 新增统一标注复用：已有标注时导入新图或点击“文件 → 保留标注，更换底图”（手机端 `⋯`），同尺寸图片原位并入曝光切换条并 100% 保留泳道名、分组、条件、Marker 校准与箭头/放大框；不同尺寸重跑胶自动检测新裁切与泳道后套用名称（含斜体/上下标/颜色）、分组、条件、匹配胶型的 Marker 型号与版式，不强贴旧像素框，一键可撤销。
- 成图工具栏新增“沿用最近项目”：直接只读本地历史项目元数据（不解码历史大图），一键将以往实验的泳道名、分组、条件和同胶型 Marker 型号套用到当前胶图，不改动当前裁切与泳道线，支持撤销。
- 泳道名输入顺手化：单道编辑自动记忆填过的常用泳道名（支持点击/键盘填入、单条删除与清空，保留字面星号且不干扰中文输入法与 `Tab`/`Enter` 跳道）；“批量粘贴”打开即按一行一道预填当前名称并提供一键复制，微调时保留未改动泳道的斜体/上下标与单独字号角度，同时完整兼容带尾换行的 Excel 制表符与逗号粘贴。
- 局部放大框（`×2 / ×3 / ×4`）支持停靠在成图右侧、下方或左侧并可直接在成图上拖动微调位置（附一键复位），同步重写低有效分辨率（DPI）的通俗科研提示并在导出前检查提供一键改导可编辑 PPTX；Marker 型号选择弹窗与库管理区均支持直接删除自定义型号（正在使用时自动回退默认/星标型号并清理预设残留，可撤销）。

### Added
- Unified **Replace image (keep labels)** workflow (`File → Replace image (keep labels)`, mobile `⋯`, and an automatic two-choice prompt when dropping/opening/pasting a new image onto an already-annotated gel while keeping silent direct load on untouched gels): same-dimension images merge into `#expoStrip` preserving 100 % of lanes, formatted names, groups, conditions, Marker anchors and pixel annotations; different-dimension re-run gels run fresh auto-crop/lane detection and map lane names (`nameRuns`, `nameStyle`, `weight`), groups, conditions, compatible Marker ladder and layout style without pasting stale pixel-bound arrows or boxes, all undoable in one step.
- **Reuse recent** toolbar menu (`#reuseRecentMenu`) reading IndexedDB project history metadata without decoding historical source images, applying lane names, groups, conditions and same-kind Marker ladder onto the current gel without altering its crop or lane lines (clearing extra trailing sample names when reusing a shorter project, never resurrecting deleted custom ladders across gel types, and guarding async state identity).
- Persistent **recent lane-name suggestions** (`PrefStorage`, up to 50 deduplicated entries with graceful memory fallback when storage is blocked) inside `#fedBar` during single-lane editing: supports prefix/substring filtering, click or `↑`/`↓` + `Enter` selection, per-item `×` removal and `Clear all`, IME-safe composition handling, literal asterisk preservation (`2*3*4`), and touch-optimised mobile layout.
- Prefilled 1-lane-per-line **Paste names** (`#figureNames`) editor with a **Copy names** button: preserves `nameRuns` and `nameStyle` on untouched lanes during in-place tweaks while retaining full priority for Excel tab-separated (single/multi-row with trailing newline) and comma/semicolon lists.
- Direct **Delete custom Marker** buttons in both the searchable ladder chooser (`#markerModelDlg` row `×` and preview `Delete ladder`) and Marker library / preset lists (built-in ladders never show delete controls); deleting an in-use custom ladder automatically switches affected Marker lanes to a starred or default built-in ladder, cleans starred/preset references, and restores both the custom definition and lane assignment on Undo.
- Flexible zoom-inset placement for region boxes (`×2 / ×3 / ×4`): dock enlarged insets on the **right** (default, compatible with existing projects), **below** or on the **left** of the figure with automatic clearance of markers, arrows, brackets, condition names, side labels and custom-size (`pt`) stacked inset headings, drag enlarged insets directly on the figure preview to fine-tune their offset (`insetDx`, `insetDy` in `pt`, one undo step per drag) with a **Reset position** button, and preserve exact positions and Z-order across `.gelfig` projects, SVG, PNG, TIFF (via document-ordered raster/pure-vector layered compositing with zero `<image>` tags in rasterised SVG blobs) and editable PowerPoint (`.pptx`).
- **Export editable PPTX** one-click shortcut inside the pre-flight check dialog (`#preflightDlg`) for raster exports (`PNG` / `TIFF`) whenever effective gel resolution is below 300 dpi, alongside the existing one-click safe-width button.

### Changed
- Rewrote bilingual effective-DPI hints in the Layout panel (`#dpiLine`), figure warnings, format-aware `App.preflight(targetKind)` (`png` / `tiff` / `svg` / `pptx`) and post-export notices in plain researcher language explaining why stretched source pixels look soft at wide physical widths and when to shrink gel width vs export vector-text PPTX / SVG (avoiding duplicate PPTX shortcuts or raster-only wording when already exporting PPTX or SVG).
- Refined visual hierarchy and responsive layout of the region-box popover, Layout effective-DPI card, pre-flight check dialog, preview rescaling when toggling `#figureNames`, red danger button styling (`.btn.danger`), and preview clearance (desktop bottom-warning clearance and phone `#modeBanner` top clearance) across wide desktop, 1280 px narrow desktop and phone viewports.

### Fixed
- Refreshed manual contrast histogram (`#histo`) and clipping statistics (`App.clipStats`) cache keys with `file.sha256` and `orient` so same-size image replacements immediately display the new exposure's intensity distribution.

## [0.6.18] - 2026-12-08

Direct canvas raster compositing for PNG and TIFF exports, fixing missing gel images in Safari and stalls/failures on large JPEG photos in Firefox and WebKit.

**中文摘要**
- 修复 macOS / iOS Safari 导出 PNG 和 TIFF 时可能缺失胶图、只剩下后加图注的问题（此前 PPTX 正常，仅 PNG/TIFF 受 SVG 内嵌位图异步解码竞态影响）。
- 改写 `svgToCanvas` 导出管线：直接将内存胶图与局部放大框绘制到导出画布，再叠画剔除 `<image>` 的纯矢量图注 SVG，同时根治 Firefox 导出高分辨率噪点 JPEG 卡死以及 WebKit 超大图报 `SVG 栅格化失败` 的问题。

### Fixed
- Fixed macOS and iOS Safari exporting PNG and TIFF figures with only vector annotations and a blank white gel area: `Export.svgToCanvas` now strips `<image>` payloads before XML parsing, composites `App._lastGel.canvas` (and any enlarged region insets, or standalone decoded rasters for detached SVGs) directly onto the export canvas, and overlays only the lightweight pure-vector annotation SVG.
- Eliminated Firefox quadratic stalls and WebKit multipart-buffer rasterisation failures (`SVG 栅格化失败`) when exporting high-resolution noisy JPEG/colour images to PNG or TIFF.
- Added cross-browser regression tests in `tests/dev-audit.mjs` verifying zero `<image>` tags in rasterisation SVG blobs, intact gel/inset/annotation pixels across PNG and TIFF exports, 1-channel grayscale TIFF preservation, detached-SVG fallback compositing, and fast export on large noisy colour JPEGs.

## [0.6.17] - 2026-12-07

First-time lab default presets with a visual custom Marker builder, manual lane-name line breaks, improved overexposed-gel segmentation and DNA/protein detection, and local Agent CLI/MCP tools.

**中文摘要**
- 新增首次使用「实验室常用预设」引导：可一次选定常用绘图样式与 DNA / 蛋白常用 Marker，并提供可视化自定义 Marker 构建器（一键基于相近型号微调、点击常见条带快速增删、实时预览），缓存在本机浏览器，后续导入胶图自动生效。
- 改进 Marker 与过曝胶图识别：优先识别收藏的常用 Marker，新增核对条带 2 点快速校准；优化过曝条带、胶边反光、空胶灰尘及弱拖尾泳道的自动裁切与分道，并修正真实 UV 荧光 DNA 胶的胶种识别。
- 泳道名支持手动换行（`Shift+Enter` / 换行按钮），同步支持 SVG、可编辑 PPT 和样式模板；新增红框顶部“✥ 移动框”抓手、侧栏“＋ 自定义型号”直达按钮及“样品从 1 编号（跳过 Marker）”选项。
- 修复分组横线拖拽在最末泳道和斜排文字下受阻、成图上目标条带箭头点击被重叠标注拦截、窄桌面上方提示不可见及部分场景 PNG 导出异常等问题；同时在独立 `agent/` 目录新增本地 Agent CLI、MCP 与配套 skill。

### Added
- Non-blocking first-time **Lab default presets** onboarding card and wizard (`#presetDlg`, also reachable from `File`, Mobile `More`, and the Marker sidebar): pick starred DNA/protein markers or build a custom marker visually (1-click `Customise` from any close model, clickable common band-size pills, single-number add, live miniature ladder preview, and auto-expansion when a search finds no match) alongside default font, size, DPI, per-gel-type units, lane angle/numbering, width, splice style and frame — persisted durably in browser storage and automatically applied to every future gel import.
- Manual line breaks (`Shift+Enter` / `↵ New line`) for lane names across horizontal and rotated layouts, preserving inline formatting in SVG, editable PowerPoint and templates.
- Visible `✥ Move box` crop-translation handle on the red crop box (alongside `Shift+drag inside`) for shifting fixed-size crops between upper and lower gel rows.
- Direct `+ Custom ladder` entry in the Marker sidebar and a `Samples from 1 (skip markers)` option in Layout → Numbering.
- Prominent starred-ladder summary and quick access (`Star common…` / `Re-detect with starred`) in the Marker sidebar, direct 1-click star toggles in the searchable ladder chooser, and 1-click starred ladder pill chips + merged-band hint on each Marker card.
- Guided 2-point quick alignment (`2-point quick align`) in `Review bands` with Step 1/2 prompts, on-canvas target snap hints, and automatic alignment of all intermediate bands after marking top and bottom ends.
- Font weight control in Target band arrow popovers (reflected in SVG, editable PowerPoint, and style templates), draggable `#popover` handles on desktop, and contextual `#selBar` lane/arrow actions on desktop raw-image selections.
- Local Agent tools in a separate `agent/` package: strict, versioned analysis/prepare/render/revise/validate contracts, CLI and stdio MCP using the same web engine, with isolated offline browser execution and immutable run directories.
- Pre-render questions for missing/conflicting experimental information, explicit warning acceptance, source/project/custom-ladder revision and plan integrity checks, compact results and bounded diagnostic/preview MCP resources.
- A portable `gelfigure` skill that reads authorized experimental records, preserves evidence and sample identities, asks unresolved questions before export and supports continued project edits.
- Portable-bundle assembly with official checksum-verified Node, matched managed Chromium, launchers, licenses and platform CI; ordinary web/offline HTML remains independent of Node/MCP.

### Changed
- Agent projects persist explicit Marker calibration participation for stable size labels in the bundled/dev web editor; legacy projects retain their prior behavior.
- Starred common ladders now take priority when identifying Marker lanes (not only when naming already-picked lanes), while keeping a clean fallback to the full library when none fits.
- Generalized dense/compressed Marker detection: wider morphological baseline subtraction preserves dense 50/100 bp clusters, resolution-aware effective band coverage avoids penalizing merged high-MW bands, multi-ladder joint matching re-scores top combinations with full smooth-chain alignment, and companion marker lanes follow a calibrated multi-marker check.
- Re-matching a marker after placing manual calibration anchors now automatically reveals newly matched bands while keeping explicitly hidden labels hidden, and `Re-detect with starred` re-evaluates non-manually-pinned markers.
- Improved automatic cropping and lane segmentation on gels with overexposed/saturated bands, bright gel cut-edge glare, empty-gel dust specks, or faint smear lanes: detects the gel slab to exclude exterior glare and cut-edge refraction rims, applies dynamic-range soft compression and flat-top peak centering in lane profiling, excludes empty-well double walls from band-region pitch voting, rejects narrow dust/bubble peaks by lane-width consistency, guards `dividedPitch` against splitting well-separated lanes, and preserves faint smear lanes in `loadedLaneRange`.

### Fixed
- Fixed section-progress step indicators (`Marker` step no longer stays highlighted when lanes are unnamed), kept the sub-topbar coach visible at 901–1250 px desktop widths, clarified `Size arrow` vs `In-gel text box` tool names and `Save style` (no-image) descriptions, and streamlined Start Screen and re-detect helper copy.
- Fixed group-line dragging stopping short of the last lane (and failing on rotated lane labels) by adding column-wide preview hit areas and horizontal lane-column tracking during drags.
- Fixed target-band placement clicks being intercepted by overlapping annotations in figure view, added out-of-crop click guidance on the raw image, and hardened PNG raster export with `img.decode()` and explicit oversized-canvas error handling.
- Fixed DNA vs. protein gel-type detection on real UV fluorescence gels with non-zero gel-slab background: measures band thickness at half-height above the gel baseline (`p.sig`) instead of raw `v/2`, requires band-rich lanes to span a meaningful share of the gel before voting `richLanes` for protein (so 3-marker DNA gels are not misclassified), calibrates the log-linear curve residual for real agarose Ferguson curvature, and prevents interior replicate lysate lanes on protein purification gels from outvoting a higher-quality outer Marker lane.


## [0.6.16] - 2026-11-16

Simpler image and Marker workflows, with crop-based lane corrections and consistent numbering.

**中文摘要**
- 精简图像设置：转正、旋转翻转、显示与自动对比度直接可用，精确角度、手动调节、直方图和 Gamma 按需展开，过曝信息仍清晰可见。
- Marker 侧栏聚焦泳道、型号、单位和核对条带。统一型号搜索与预览，明确应用到当前泳道；常用、自定义和备份集中到库管理，保存自定义型号不再误改第一个 Marker。
- 修改框内泳道数（或按回车确认）及成功的框内重识别，会清理框外旧泳道并从 1 编号，保留框内名称、Marker 和条件对应关系，可撤销。单纯裁切和识别失败仍保留原状态。
- 修复最右侧 Marker 因浮点误差被误删，以及切换项目后自动转正和编辑面板的状态问题。泳道名称的原文字排版保持不变。

### Changed
- Simplified the Image step: gel type, direction, automatic straighten, appearance and automatic contrast stay directly available; fine angles, manual contrast/histogram, detection reasons and Gamma expand on demand. Grayscale-only sources omit the unavailable colour toggle; active nonlinear Gamma and clipping evidence stay visible.
- Simplified each Marker card to lane, ladder, units and Review bands. Label style and band details are folded, with contextual re-detection and removal.
- A single searchable ladder chooser previews model names, catalogue numbers, sizes and reference bands without changing the figure. Apply and detect updates only the named lane. Calibration uses this same chooser and has a visible Done action.
- Moved favourites and custom ladder creation into library management alongside backup/import. Custom saves default to library-only; using a new model on a figure requires an explicit target Marker.

### Fixed
- Grid resizing preserves exact crop endpoints so floating-point rounding cannot drop an edge Marker.
- Explicit in-crop lane-count correction and successful combined re-detection clear stale outside guides, remap retained annotations and restart working-gel numbering at 1. Plain crop moves and failed detection keep prior state; corrections remain undoable.
- A delayed automatic-straighten request no longer edits a replacement project. Closing fine-angle controls or loading a project clears the transient reference grid.
- Saving a custom ladder no longer silently replaces the first Marker. A save completing after project replacement only adds the model to the library.
- Sidebar controls preserve folded-section state, scroll and keyboard focus across edits. No-unit display is available consistently in the card and contextual label editor.
- Closing or replacing projects dismisses stale model/library editors; changing a model clears a pending size from the previous model. Reference/library action labels stay readable on white backgrounds.

## [0.6.15] - 2026-11-11

Desktop Safari compatibility, flexible text annotations and dependable lane-number exports.

**中文摘要**
- 修复桌面 Safari 的泳道名称等标注高亮和控件显示，统一逐项字重菜单并显示当前选项；支持直接粘贴胶图。
- Marker 单位设置移至 Marker 面板，支持 `5000 bp` 等逐条单位；导入和备份收进库管理窗口，侧边文字可自由旋转。
- 新增可拖动的多行自定义文本框，支持背景、边框、对齐和引导箭头；文字与标注随胶图方向调整。
- 修复泳道编号在导出时消失，以及可靠匹配后遗漏淡蛋白 Marker 条带的问题。淡条带修复已通过合成图回归，原反馈的真实胶图和 Marker 型号尚未核验。

### Added
- Paste a gel image straight from the clipboard with ⌘V / Ctrl+V; it is loaded like a dropped file, and an unnamed clipboard image becomes `pasted_gel_<date>.png`.
- The custom-ladder size field accepts units written next to each number (`5000bp, 3000bp`, `5 kb`, `100kDa`), with a live preview and the same validation before saving. Bare numbers still follow the current gel type.
- Marker labels can show the unit inline (`5000 bp`) instead of a single `(bp)` heading, or omit the unit entirely (`不显示单位`). The old global header switch is gone; each marker lane chooses its own style.
- Every text item has its own weight control (Regular / Medium / Semibold / Bold) in the same panel as colour and italic: lane names, marker labels, groups, condition rows, side text, boxes, brackets and in-gel notes. PPTX maps ≥600 to native bold.
- Side text accepts any rotation angle (−180° to 180°), not only the three default directions, and keeps its rotated bounds clear of the gel and figure edge.
- A single free text box replaces the separate in-gel text and arrow tools. It supports multiple lines, free rotation, left/centre/right alignment, transparent or white background, an optional border and an optional leader arrow; it can be dragged anywhere on the raw image or the figure, and it is stored with the project and templates.
- The marker-library backup and import actions live in a dedicated “Marker 库管理…” dialog instead of the first-level marker panel.

### Fixed
- Font-weight menus now share the same labelled 400/500/600/700 choices. The dark inline toolbar no longer renders white text on a white menu, and its text editor immediately previews the selected weight.
- Region-box and side-bracket labels now apply their own weight in previews and exports, with weighted text bounds; bracket weights also survive style-template round trips.
- Style templates preserve the automatic left/right side-text angle instead of turning an explicit `null` into 0°.
- The lane/condition row-order switch now names the ordering it actually enables, in both languages.
- Free text boxes and their arrow targets follow deskew, mirrors and quarter turns; quarter turns retain their text and per-item weights. Applying a second mirror now restores lane order and annotation coordinates, including the deskew direction.
- White-background text boxes use black text by default on dark gels, while explicit red and the gel-facing leader arrow retain their colours. Multiline text boxes export as one editable PowerPoint text shape.
- Lane numbering reserves its own text bounds in the exported figure. Numbers no longer disappear above the crop when lane names are empty; SVG, PNG, TIFF and editable PPTX retain the number row, including after lanes are cut.
- Faint protein-marker bands (including 180 kDa) detected below the ladder fitter's initial strength threshold can be recovered after a reliable strong-band match. Recovery requires a single detected peak near the predicted position; it never invents absent bands, shifts strong/manual matches or changes DNA matching and initial ladder-model selection.
- The custom-ladder field rejects explicit DNA/protein unit conflicts in both gel modes, converts Da to kDa, and accepts whitespace-separated entries such as `5000 bp 3000 bp`; bare numbers still follow the current gel type.
- The blue highlight that marks an editable or selected item on the figure now appears in Safari. WebKit draws nothing at all for a CSS `drop-shadow()` on an inline SVG group, so lane names, condition cells, group labels, arrows and brackets gave no hover or edit feedback there; the highlight is now an SVG filter (hover and active variants) that every engine renders, kept in the preview only so exported figures are unchanged.
- Drop-down menus are the same height as the text fields beside them in Safari. WebKit draws a native `<select>` that ignores padding (21 px against a 31.5 px input on the same row); the control now uses its own box model with a drawn chevron, in both the light panels and the dark top bar.
- Opening a compressed `.gelfig` project in a browser without `DecompressionStream` (Safari before 16.4) now says so instead of failing with a parse error; saving still falls back to plain JSON.
- Safari's "ResizeObserver loop completed with undelivered notifications" no longer appears in the console. Observer callbacks are coalesced to the next frame and skip writes that would not change the box.

### Changed
- Font weight is no longer a figure-wide setting; it sits with each item's colour and italic controls, so a single lane, group or condition can be emphasised without changing the rest of the figure.
- The page declares `color-scheme: light`, so native menus, checkboxes and scrollbars stay light when macOS is in dark mode, and `text-size-adjust: 100%` keeps text from being rescaled.
- Local project history asks for persistent storage once, so Safari's seven-day eviction of script-written storage does not silently drop saved projects.
- Text selection uses the interface accent colour instead of each engine's default.

## [0.6.14] - 2026-10-28

Whole-image orientation, gel-hugging lane names and freely placed side text.

**中文摘要**
- 新增整图方向调整：水平/垂直翻转、顺时针/逆时针 90°。图像在导入后即可摆正，不必先到别的软件里旋转再导入。
- 泳道名现在紧贴胶图，条件行堆叠在泳道名**上方**；增加条件行不再把 Marker 泳道名推离图像。需要旧版排法（条件行贴胶、泳道名在其上）可在“版式”里打开开关。
- 侧边文字不再只有三个固定位置：左右竖排与胶图下方均可沿胶边自由移动，也可在图上直接拖动。
- 新增 Pierce™ Unstained Protein MW Marker（26610）蛋白 Ladder（14.4–116 kDa，7 条带）。
- 修复：Safari 下导出的 PNG 与 PowerPoint 不再夹带浏览器写入的图片元数据；手机上刚切换视图就打开的字号/角度面板不再跑到屏幕外。

### Added
- Whole-image orientation: horizontal/vertical mirror and 90° turns in either direction, applied to the source pixels before detection, so an image photographed sideways can be squared up without another application. Mirroring and 180° carry every annotation across exactly; a quarter turn re-detects the (now horizontal) lanes and keeps the typed names in order. Stored as `orient` in project state, recorded in the processing log, undone like any other change.
- Side text can be placed anywhere along its gel edge (`at`, 0–1) instead of only centred, by slider or by dragging it on the figure. Left/right text moves vertically, the line below the gel moves across it; the label is kept on the gel. Older projects and templates without the field stay centred.
- Pierce Unstained Protein MW Marker (26610), 116 / 66.2 / 45 / 35 / 25 / 18.4 / 14.4 kDa, from MAN0011769.

### Changed
- Lane names now sit directly above the gel with the condition rows stacked above them, so adding a condition row no longer pushes the lane names (and a marker lane's label) away from the image. The previous order — conditions nearest the gel — remains available as `style.laneNamesAboveConditions`.

### Fixed
- Exported PNG and PowerPoint media no longer carry the browser's own metadata blocks. Safari/WebKit stamps every canvas with an `eXIf` block; it is stripped along with any encoder text, so only GelFigure's own `Software`/`Description` reach a figure.
- The angle menu on a phone no longer opens partly off-screen after the viewport has just changed (for example a rotation straight into the figure view). It is re-placed once the new layout is live.

## [0.6.13] - 2026-10-27

Red annotations, discoverable layout settings and an offline release-history window.

**中文摘要**
- 左侧“版式”改为与图像、泳道、标注同级的常驻设置区，默认展示图宽、分组换行、单位与编号；手机设置页及离线版一致，不再需要发现并点开隐藏的折叠菜单。
- 新版首次打开显示简短更新卡片，同一版本只提示一次；导入图片后自动收起。开始页、桌面“文件”、使用说明及手机“更多”都有固定更新日志入口，按版本查看中英文简要记录，并标出当前运行版本；离线版也能查看。
- 箭头及符号、区域框（含放大框与标签）、侧边括号、侧边文字、分组横线及条件行支持“默认／红色”。泳道名可选中部分文字标红，兼容斜体和上下标；Marker 可标红单个大小或整组标签、刻度和单位。
- 颜色随项目、历史和适用的样式字段保存，可撤销并恢复默认。图片、SVG 和可编辑 PowerPoint 保留红色；灰度胶图含彩色标注时自动使用 RGB TIFF，纯灰度图继续导出灰度 TIFF。

### Added
- Make Layout a normal, always-expanded sidebar section alongside Image, Lanes and Annotations, including phone Settings and the offline HTML. Clarify where figure typography lives; keep the existing layout controls and their behaviour.
- A non-modal startup notice appears once per new version; permanent start-page, File, Help and phone More entries reopen a bilingual release-history window with the running version marked. All summaries are local and available offline; version comparison avoids repeated/downgrade notices. Development builds are explicitly labelled. Build validation requires matching versioned bilingual summaries and covers every release in the changelog.
- Compact red/default controls in existing annotation and marker popovers and the inline text toolbar. Lane-name selections preserve colour alongside italic/superscript/subscript runs; group lines, condition rows, boxes and their enlarged copies colour consistently. Marker colour may apply to one size or its whole ladder, survives band re-matching, and does not change calibration or source pixels.
- Project/history persistence, applicable template fields, processing-log colour tokens, SVG/raster output and editable DrawingML colours. Imported colours use a fixed safe token, with the existing black/white defaults preserved for older projects.

### Fixed
- Export a grayscale gel with red annotations as RGB TIFF so the annotation colour is retained; wholly grayscale figures continue to use the grayscale writer.

## [0.6.12] - 2026-10-26

Individual lane-name formatting, accessible feedback and support, and compact arrow spacing.

**中文摘要**
- 泳道名默认继续使用统一字号、角度和字形；编辑某个名称时可开启“此泳道单独设置”，例如只让 M 水平显示，随时取消恢复统一设置。
- 名称工具条新增正体、斜体、上标、下标；对选中文字生效，未选中时作用于整个名称。使用普通文本编辑，不必输入格式标记；兼容已有 `*斜体*` 名称，泳道名中的孤立星号不再丢失。
- “清除格式”恢复统一字形；名称编辑内支持 Ctrl/⌘+Z 撤销和重做，格式、文字与单独设置一起恢复。
- 名称格式随项目、历史和样式保存，导出 SVG、PNG、TIFF、PPTX 时保留；PowerPoint 中仍为可编辑文字，保留上下标基线和字号。
- 电脑顶栏和手机“更多”新增固定的反馈 / 支持入口，无需先导出；关闭导出提示后，下次导出仍会出现。支付宝码、保存码、收款链接与 GitHub Star 都可随时找到；赞助文案说明 Token 成本，所有支持均自愿。
- 网页内直接填写反馈，无需 GitHub 账号；通过 FormSubmit 转发到作者明确同意公开的接收邮箱。只提交所填文字、可选回复邮箱和版本号，不自动附带胶图、文件名、泳道名或项目。失败保留草稿；离线文件提供复制内容、打开网页版的替代入口。

- 修复隐藏或裁切掉全部 Marker 标签后，箭头与胶图之间仍留出大块空白的问题；不改变 Marker 校准数据。
- 修复手机窗口变化时，字体和角度浮层可能超出屏幕的问题。

### Added
- Per-lane name size/angle overrides are opt-in; shared defaults remain the normal workflow. Lane-name runs support selection-based upright/italic and superscript/subscript formatting without a rich-text dependency.
- SVG/raster measurement, bounds, minimum-font checks, templates/projects/logs and editable DrawingML runs preserve name formatting and per-lane layout. Existing italic-markup names remain supported.
- Persistent desktop/phone community entry and reminders after each successful figure export. Optional Alipay support explains maintenance/token costs and includes a voluntary GitHub Star link. No payment SDK, tracking, forced payment or automatic starring.
- In-app text feedback with email forwarding via the configured FormSubmit endpoint, drafts, duplicate-send protection and explicit success/error states. CSP permits only that exact endpoint in addition to app resources. No image/project information is added. Local-file users can copy feedback and open the online form. The maintainer explicitly approved the public recipient address.

### Fixed
- Hidden or vertically cropped-out marker labels no longer reserve empty side columns that push arrows far away from the gel. Visible labels still keep their spacing; marker calibration data is unchanged.
- Re-clamp floating font/angle menus against the current viewport when a phone is resized, including frames where visualViewport still reports its previous width.

## [0.6.11] - 2026-10-24

Right-aligned desktop exports and adjustable lane-name angles with the same automatic default.

**中文摘要**
- 修复较窄电脑窗口隐藏引导文字后，顶部导出按钮向中间偏移的问题；导出区始终靠右，长文件名会收缩显示。
- 成图上方新增「泳道名角度」入口：默认沿用原有自动规则，可选预设或通过滑块、数值输入调节 0–90°；角度跟随项目、样式和导出保存，支持撤销及恢复自动。

### Fixed
- Keep desktop export controls aligned to the upper-right edge when the coach line is hidden, including long filenames and cache-status messages.

### Added
- Figure-side lane-name rotation controls with presets and a 0–90° slider/numeric input. The existing automatic angle selection remains the default. Manual angles persist in projects/styles and SVG, raster and editable PowerPoint exports; dragging the slider produces one undo step. Figure font/angle menus stay inside the visible viewport on small screens.

## [0.6.10] - 2026-10-23

Simpler lane and marker editing, persistent custom marker libraries, and grayscale imports.

**中文摘要**
- 新导入图片默认灰度处理，仍可手动切换「保留原色」；项目、历史记录和样式恢复其已保存的显示模式。
- 自定义 Marker 独立本地缓存：手动新增及从项目、模板导入的型号和常用收藏，下次打开可继续使用；旧缓存自动迁移。常规存储失败时使用 IndexedDB 备用缓存，真实显示保存状态；支持备份、导入整个 Marker 库，不含胶图。同名 DNA 与蛋白型号不再互相覆盖，导入冲突保留两份定义。
- Marker 标签面板和条带大小面板可拖动标题移开，兼容鼠标和触屏；同一项目内再次打开保留位置，窗口变化时自动保持在屏幕内，也可聚焦标题后用方向键移动。
- 原图双击仅打开已有 Marker 泳道的编辑面板；普通泳道和空白处双击不再新增。电脑、手机均有“＋ 泳道”入口，单击放置；校准模式仍可单击条带选大小。
- 参考 BlotFigure 重做泳道操作：默认等距联动，拖首尾实时均分，拖中间整体平移；左侧改条数立即生效，支持 1–60 条，手机在“设置”页。出图范围直接拖红框，移除左侧孔号范围选择。保留关闭联动 / Alt 单独微调，旧项目打开时不重新排布。
- “框内重新识别泳道和 Marker”直接展示，一次完成泳道和 Marker 识别；统一名称、分组、条件及 Marker 的对应关系，不再识别后强制重排位置。保留手动确认的型号和定位点，不重新添加已取消的 Marker。第一个候选也检查匹配覆盖率，未匹配到的预测条带默认不显示。
- 名称编辑、批量粘贴、字体与字号集中到成图；直接点击 Marker 数字可改字号、单位、标签位置、显示/隐藏、删除标记或取消 Marker。隐藏保留校准；删除移除定位点，可撤销或重新定位。
- Marker 改为引导点选泳道；“识别此泳道”只对齐当前所选型号，不影响其他 Marker。参考卡留在原图旁，不再打开大对话框；型号先预览再应用，选大小后点实际条带补标，也可先点实际条带再选大小。图例明确为示意，参考带颜色不冒充真实染料颜色。

### Changed
- New image imports and exposure sets start in grayscale. Original-colour display remains available; projects, history and templates retain their saved display mode.
- Custom marker definitions and favourites now use an independent local library with an IndexedDB fallback, legacy migration and explicit save status. Detection waits for restored models. Portable JSON backup/import carries the whole custom catalogue and favourite IDs without images; import validates and merges without overwriting existing definitions. Same-name DNA/protein models coexist and changed definitions get distinct IDs.
- Draggable marker-label and band-size panels: move the title with a mouse or touch, or focus it and use arrow keys. Positions persist while editing the same project, stay within the visible viewport on resize/keyboard changes, and never enter figure state or exports.
- Double-click/double-tap an existing marker lane on the raw image to open its editor. Samples and gaps no longer add lanes; the explicit + Lane tool is available on desktop and phones. Single-band clicks open size controls only in calibration mode, leaving the image stable for double-clicking elsewhere.
- Linked lane guides with immediate count changes, live end-handle alignment, group translation and optional independent adjustment. Resizing preserves retained lane identities, conditions and marker anchors; alignment does not rediscover removed markers. Existing projects keep saved geometry.
- Crop directly with the red frame; lane count and combined lane/marker re-detection are visible in the left panel (Settings on phones). Re-detection uses a single mapping for names, conditions, groups and marker roles, keeps confirmed image-coordinate anchors and does not force an additional grid redistribution. Moving the crop alone does not reclassify lanes.
- Figure-side naming, bulk paste and typography, with compact marker popovers for font, units, persistent visibility, deleting a band mark and removing a marker role. Hidden labels keep calibration; deleted marks no longer supply anchors. Explicit removals survive subsequent crop detection.
- Guided marker-lane picking, selected-lane detection and a non-modal reference card beside the raw image. Catalogue previews are separate from applying a ladder; calibration uses actual source pixels. The card avoids phone instruction/selection bars. Reference diagrams use catalogue data and never appear in exports.

### Fixed
- Apply coverage checks to the first automatic marker candidate as well as additional candidates, including the final joint model choice. Unobserved predicted bands are hidden initially; automatic identification still needs visual review.
- Prevent names and marker roles from drifting onto different lanes during crop re-detection, and cancel canvas gestures when the current project is replaced.

### Validation
- Interaction coverage includes linked dragging, count/annotation identity, combined re-detection, negative marker choices, weak-candidate rejection, undo, IME, direct typography, non-modal references and manual anchors, phone layout and offline operation. Private DNA/protein regression images are checked separately from the public synthetic fixtures.

## [0.6.9] - 2026-10-23

Local project history with automatic caching and safe recovery.

**中文摘要**
- 参考 BlotFigure 增加本机历史项目：自动缓存原图、全部标注和多张曝光，切换胶图时保留上一个项目；支持列表恢复、改名、删除和缓存状态提示。
- 旧版单份草稿自动迁移，相同原图按 SHA-256 去重；缓存失败会提示保存项目文件，取消切换可继续编辑。桌面、手机和单文件离线版共用同一套实现。

### Added
- Local project history, adapted from BlotFigure, with autosave status, rename/delete, desktop/start-screen/phone entry points, and restoration without re-detection. The cache preserves all exposures, source bytes, custom ladders, annotations, colours, fonts and reset state.
- Atomic migration of the previous single draft, content-addressed source deduplication and reference-aware deletion. Failed writes keep the previous saved copy; switching with unsaved work asks before discarding it. No runtime dependencies or network requests.

### Validation
- Browser tests cover reload/restore, migration before a new import, shared-source deletion, exposure switching, queued writes, rename/IME, storage failure, responsive layout and the offline single HTML.

## [0.6.8] - 2026-10-22

Original-colour gels, system fonts and compact marker-unit headings.

**中文摘要**
- **保留原色／灰度**：彩色胶图默认保留原色，蓝色染色胶和红绿 Marker 不再强制转为黑白。切换不重跑识别、不移动泳道或标注；原色模式不套用灰度的对比度、反色或 Gamma。PNG、彩色 TIFF、SVG、PPTX、未裁切图均保留颜色；旧项目维持原先外观。
- **五种系统字体**：Arial、新罗马（Times New Roman）、Helvetica、Calibri、Cambria。排版、换行和导出同步使用所选字体，项目和样式保存选择；不下载或内嵌字体文件，缺少字体时由系统替代。
- **Marker 单位标题更紧凑**：bp／kb／kDa 放在胶图侧边上沿稍下方，不再跟着条件行上移，也不预留整行空白。按字体边界处理大小字号和浏览器差异，左右单位保持同一基线。
- 保持零运行依赖、单文件离线使用。原色显示和导出使用 8 位 RGB，原始文件字节不变；TIFF 内嵌 ICC 配置暂不处理，检测到会提示。

### Added
- Original-colour/grayscale display choice. A separate 8-bit RGB display buffer keeps the existing high-precision grayscale detection data unchanged. RGB/palette TIFF input supports planar/endian variants and white-composited alpha; RGB TIFF values assume sRGB, with a notice for unapplied ICC profiles.
- Colour rotation, crop, splices, zoom insets, exposure thumbnails and native-crop PPTX share the same geometry. PNG, SVG, uncropped images and lossless LZW RGB TIFF retain colour. Projects, templates and undo preserve display mode; legacy projects remain grayscale. Logs distinguish active display processing from saved grayscale settings.
- Arial, Times New Roman, Helvetica, Calibri and Cambria use one shared system-font allowlist for canvas measurement, SVG, PowerPoint text/themes and imported styles. Font files are neither downloaded nor embedded; old or invalid selections fall back to Arial.

### Fixed
- Unit headings stay beside the gel rather than above the condition matrix. Font metrics and a small size-dependent gap handle Firefox font substitution and mixed 4–14 pt labels while retaining compact normal spacing.

### Validation
- Browser coverage includes colour TIFF fixtures, pixel/geometry agreement, colour exports, mode persistence, offline phone usage, five-font layout/export checks and 120 unit-heading layouts per engine. Independent Pillow/libtiff and Windows PowerPoint checks use synthetic data only.

## [0.6.7] - 2026-10-22

Editable PowerPoint figures with adjustable native image crops.

**中文摘要**
- **可编辑 PPTX 导出。** 电脑和手机导出菜单新增 PowerPoint。打开即保持成图排版；泳道名、分组、Marker、箭头、框和括号等均为可编辑文字或图形；图片保存原生裁切范围，可在 PPT 中调整。拼接和放大图使用独立可裁切片段。文件内部包含完整的已处理图像，字体未嵌入，PPT 内调整裁切不会自动移动标注。

### Added
- A dependency-free DrawingML/ZIP exporter reuses the SVG layout, keeps multiline group labels in one editable text box, embeds one full processed PNG shared by native crop objects, and works in the offline single HTML. Detection code is unchanged.
- PPTX checks inspect ZIP checksums, XML relationships, lossless full-image storage, editable objects, multiline/italic/rotated text, crop coordinates, spliced insets, desktop/phone delivery and offline exports. Optional native PowerPoint validation: `scripts/check-pptx.ps1`.

### Documentation
- `AGENTS.md` (also loaded through `CLAUDE.md`): architecture, data flow, rules, pitfalls, tests, release steps and open issues for developers and coding agents.

## [0.6.6] - 2026-10-22

Palette TIFFs load.

**中文摘要**
- **支持调色板（索引色）TIFF**：以前会提示"暂不支持调色板 TIFF"。现在灰度颜色表、反相颜色表、伪彩色颜色表（按序号还原原始信号）和彩色扫描（如考马斯亮蓝）都能读，1 / 2 / 4 位的压缩存储也支持；导入时会提示做了什么转换。

### Fixed
- **Palette (indexed) TIFFs load** instead of failing with "Palette TIFFs are not supported yet". The colour map decides the intensity: a grey map (also inverted) gives its own values; a false-colour map whose brightness rises or falls steadily with the index is read back as the index, i.e. the original signal; any other map is a colour picture (e.g. a scanned Coomassie gel) and gives its brightness plus the colour statistics used to recognise protein gels. 1-, 2- and 4-bit packed data are read too. A note on import says which conversion was used.
- TIFF load notes now reach the screen (they were dropped for TIFF files).
- Engine self-test: palette TIFFs (grey + LZW, inverted, false-colour, true-colour, 4-bit) and 1-bit data decoded pixel-exact.

## [0.6.5] - 2026-10-22

Labels that never collide: wrapping, line breaks and a font size per item.

**中文摘要**
- **分组文字不再重叠**：排布分组横线时按文字的实际宽度计算，放不下会自动错开到上一行。
- **放不下时可选处理方式**（版式 → 分组文字放不下时）：自动换行（默认，保持字号，各行长度均衡）、缩小字号（不低于设定的最小字号）、保持一行。
- **手动换行**：编辑分组文字时 Shift+Enter 换行，手机上点“↵ 换行”。
- **每个字段可单独设字号**：编辑文字时下方出现字号条（A− / A+ / 默认）；箭头、区域框、侧边括号、侧边文字在设置框里填字号；泳道名、Marker 标签可在版式里统一设置。
- 导出前检查改为看成图里实际最小的字号；样式模板会带上各项的字号和换行。

### Added
- **Group labels never overlap.** Group lines are stacked by the real width of their text, not only by the lanes they span, so a label that would run into its neighbour moves up a tier.
- **What to do with a group label wider than its line** (Layout → "Group text too wide"): wrap it to the line (default; size kept, lines balanced, Chinese breaks between characters, other text after spaces, "-" or "/", *italic* kept across lines), shrink it down to a minimum size (default 5 pt), or keep one line.
- **Typed line breaks in group labels**: Shift+Enter in the editor, or "↵ New line" in the bar below it (phones). In the annotation list a break shows as ↵.
- **Font size per item**: a bar under the text editor sets the size of a group label or a +/− row (A− / A+ / Default); arrows, region boxes, side brackets and side text have a size field in their popover; lane names and marker labels each have one size under Layout. Empty = the figure font size.
- Pre-flight checks the smallest text actually printed (per-item sizes, shrunk labels) and can raise everything to 6 pt. Style templates and the processing log carry per-item sizes and line breaks.

## [0.6.4] - 2026-10-22

The phone layout, reworked for real use; plus resilient startup and the one-file download guide.

**中文摘要**
- **手机端完整可用**：底部导航切换原图 / 成图 / 设置，右下角「导出」提供 PNG、TIFF、SVG、未裁切图、原始数据、处理日志和保存项目，可选 300 / 600 / 1200 dpi 并提示像素尺寸。顶部恢复撤销 / 重做，⋯ 里有打开、样式、说明和语言。
- **导出后长按保存**：手机上导出的 PNG 直接显示成图片，长按即可存到相册或发给朋友（微信内也可用）；支持系统分享时可存到「文件」。
- **原图手势**：双指缩放、拖动；点泳道线或泳道号选中后，底部按钮可微调（按住连续移动）、剪除、删除；双击或「＋ 泳道」加泳道。
- **成图**：泳道名输入框固定在顶部，键盘「下一项」跳到下一条；「放大」看清小字；分组横线改为依次点首尾泳道名。
- 横屏、刘海屏安全区、键盘遮挡都做了适配；桌面版不变。

### Added
- **Phone layout, reworked.** A bottom bar switches between Image, Figure and Settings, with **Export** at the bottom right; a one-line coach under the top bar names the next step; undo / redo are back on the top bar and a **⋯** sheet holds open image / project, save project, styles, help, language and reset. Landscape phones get compact bars; safe-area insets are respected.
- **Export sheet on phones** with every format (PNG, TIFF, SVG, uncropped image, original data, processing log, project), the resolution, the resulting pixel size and a warning when a phone browser could not draw the canvas.
- **Exported files on phones** open in a sheet instead of a silent download: a PNG is shown as a picture that can be long-pressed into Photos (a `data:` URL, so it also works inside WeChat, where downloads do not), plus the system share sheet where available and a plain download. Inside WeChat the sheet explains how to open the page in a browser for other formats.
- **Touch editing on the image**: pinch to zoom and pan; finger-sized hit areas; the lane number chips select (and drag) their lane; a selection bar nudges (hold to repeat), cuts / restores or deletes a lane, or edits / deletes a target-band arrow — what Delete, `H` and the arrow keys do on a computer. Double-tap or **+ Lane** adds a lane. One-tap tools act on a clean tap, so the image can still be panned and zoomed first.
- **Touch editing on the figure**: the lane-name editor is docked at the top with a **Next** key on the on-screen keyboard; popovers sit above the bottom bar and the keyboard and no longer pop the keyboard up by themselves; **Zoom in** enlarges the figure for small labels; group lines are made by tapping the first and the last lane name.
- **Phone wording** for the start screen, coach line, hints and help (no "drag here", "on the left" or keyboard shortcuts on a phone), and photo / camera input on the file picker.
- `tests/mobile.mjs`: phone checks in every engine (emulated Pixel / iPhone), a WeChat check, and a desktop check that exports still download directly.

### Documentation
- Put the single-file HTML download first in both READMEs, add illustrated English/Chinese opening guides, and explain how to save and reopen a project. The start screen, help dialog and future release notes also explain the one-file workflow. ZIP/source instructions are reserved for source users.

### Fixed
- **Startup with browser storage blocked.** Reading a language preference no longer stops the whole interface when Firefox blocks cookies/site data or disables DOM storage. Preferences, favourites and custom ladders use temporary memory if storage is unavailable or full; the interface explains that these will not survive closing the page. Editing, image export and saving/opening project files remain available.
- Added cross-browser startup checks for blocked storage, a full quota, an offline folder and the single-file HTML without network access.

## [0.6.3] - 2026-10-21

Mobile polish and a one-file offline build.

**中文摘要**
- **手机顶栏显示完整**：撤销 / 重做、导出 PNG 等按钮收进设置抽屉；顶部只留品牌、打开图片、设置和语言。
- **新增单文件离线版**：`GelFigure-v0.6.3.html` 可直接下载并双击打开，约 380 KB，不用解压。

### Added
- **Single-file offline version.** scripts/bundle-onefile.mjs inlines css/ and js/ in load order into `dist/GelFigure.html` (~380 KB). Release now attaches `GelFigure-<tag>.html` next to the zip, so users can download one file that runs by double-click.
- **Release zip and notes** mention the offline build; the workflow is compatible with future tags.

### Fixed
- **Top bar on phones** no longer overflows: undo / redo, the file menu, export resolution and the split export button are hidden on narrow screens and their functions live in the settings drawer.
- **Single-file bundle** loads cleanly from file:// after inlining tiff.js and relaxing the script-src restriction only for that bundle.
## [0.6.2] - 2026-10-21

Mobile layout and touch support; same features as 0.6.1.

**中文摘要**
- **手机上也能用**：窄屏改为单列布局，原图 / 成图 / 设置三个页签切换，设置面板变成全屏抽屉。
- **支持手势操作**：手指可以移动泳道线、拖裁切框、画区域框，在成图上点泳道名、加 +/−。
- 桌面版界面和功能完全不变；三浏览器自测全过。

### Added
- **Responsive layout for phones (≤ 900 px).** Settings panel becomes a full-screen drawer; raw image and figure share the work area through three tabs. Loading a gel on a phone lands on the figure so you see what was detected. "Start over" and image-fit shortcuts live in the panel. The top bar keeps only essentials.
- **Touch interactions**: crop edges, lane lines, region boxes and brackets can be moved with a finger; lane-name input, +/− cells and arrow taps work on the figure. Slider thumbs and text inputs use phone-friendly sizes; iOS no longer zooms when focusing a field.
- Window uses 100dvh with `viewport-fit=cover` so the bottom of the page is not hidden behind the browser chrome.
- Tests confirm Pointer Events work identically to mouse events on desktop; the full 49-check suite still passes in Chromium, Firefox and WebKit.
## [0.6.1] - 2026-10-20

Marker detection on purification gels, and a review of the whole interface.

**中文摘要**
- **纯化胶上不再把裂解液认成 Marker**：多道图案相同的裂解液，以前会被额外当成 Marker；同一块胶上跑两个 Marker（如 1 kb + DL2000）仍然都能认出。
- **撤销 / 重做更可靠**：撤销后再按 H 或方向键不会报错；弹窗里的"删除"只删它自己那一项。
- **导出更准确**：图注提示只写成图上真的有的内容，放大倍数按实际渲染计算，蛋白胶写 molecular-weight markers；处理日志补全标记符号、括号范围等；TIFF 兼容更严格的读取器。
- 其他界面细节：按 Esc 取消画框不会误生成括号；空格不再拦截按钮；跨过剪除泳道的区域框不再变窄。

### Fixed
- **Marker lanes on purification gels.** Several lysate lanes with the same pattern merge into about a dozen peaks, and some protein ladder fits that subset about as well as it fits the real marker lane on its own, so lysate lanes could be taken for extra markers. Marker lanes are now grown from the best lane: each further lane is matched together with the lanes already kept, their ladders held fixed, and stays only if most of its own bands and most of its ladder's bands on the gel are explained on that shared curve. A real second ladder (e.g. 1 kb + DL2000 on one gel) passes; a lysate lane does not. On a tie the outermost lane wins.
- The gel-type check after the markers are matched measured band count and width on the lane with the most bands, which on a protein gel is a lysate; it now uses the marker lane.
- Lanes cut out of the figure are never taken for markers.
- A lane named "M" by a first, discarded marker guess (before the gel type was settled) kept the name.
- After undo or redo, the selected lane or arrow could point past the end, so `H` or the arrow keys threw an error; open popovers kept editing the pre-undo state. Undo and redo now drop the selection and close open editors; so does loading an image.
- Deleting from an arrow or annotation popover removed the item at its old position, i.e. the wrong one if another had been deleted meanwhile.
- Pressing Esc while dragging a region box created a side bracket.
- Space no longer swallows key presses on buttons and other controls (it pans the image elsewhere).
- A region box starting inside a cut-out lane collapsed to a sliver; a box label at the top edge of the gel overlapped the lane names or the +/− rows.
- A style template from a protein gel left existing DNA markers labelled in kDa.
- Custom ladders accepted the same size twice.
- Opening a project or draft could show the previous image's notices.
- Legend hints described annotations outside the crop and markers on cut lanes, gave the requested rather than the rendered zoom of an enlarged box, called protein markers "DNA ladders" when there were two, could stop the export with an error when a marker's ladder no longer existed, and did not explain `≈` when two markers disagree.
- The processing log now records the arrow symbol and side, the bracket side and its size range, and whether a box is dashed; `estimatedBp` is left out on protein gels (`estimatedSize` and `sizeUnit` carry the value).
- TIFF export: the LZW end code takes the width the reader expects at a code-width boundary (as libtiff writes it), and the description field is 7-bit ASCII with `\u` escapes instead of `?` for γ, ≈ or Chinese file names.
- Unlabelled buttons (export menu, help close, delete in the annotation list) have accessible names; the popover is announced as a dialog.

### Added
- A synthetic purification gel (`Demo.makeProteinGel({ purification: true })`) and interface checks for it, for undo with a selection, popover delete, and boxes over cut lanes (49 checks in total).

## [0.6.0] - 2026-10-20

Protein gels, annotations from real figures, and much sturdier lane and marker detection.

**中文摘要**
- **蛋白胶模式**：导入时自动判断 DNA 胶还是蛋白胶，自动切到对应的 Ladder 库、匹配容差和单位（bp / kDa）；判断错了可一键切换，泳道名和标注都保留。
- **41 种蛋白 Marker**：Bio-Rad、Thermo/Invitrogen、NEB、Abcam、GenScript、翌圣、雅酶、碧云天、全式金、索莱宝、生工，每一种都对照厂家资料核对过。
- **新标注**：区域框（可在成图旁放大展示）、侧边括号（拖尾、(Ub)n）、侧边文字（染色、抗体、曝光时间）、非特异条带 `*` / `#` 标记。
- **泳道**：首尾两条泳道拖到位、填泳道数，中间自动等间距；Mac 上 `⌫` 可删除选中泳道；挤在一起的蛋白胶泳道识别更准。
- **Marker 识别**：按"Ladder 能否完整解释这条泳道"判断，不再把裂解液泳道误认成 Marker。
- **界面**：单个"反色"勾选框；出图范围、拼接设置、常用型号重新设计；勾选框对齐；导入速度约快一倍。

### Added
- **Protein gel mode.** The gel type (`dna` / `protein`) drives the ladder library, matching tolerances, band detection and the size unit: `(kDa)` header, kDa labels and kDa arrow estimates. Protein bands use broader smoothing, a wider assignment window and tolerance, and prestained markers are accepted from 4 bands.
- **Automatic gel-type detection** from explainable votes — Coomassie colour, band width against the lane spacing, ladder band count, how many lanes are full of bands, and the curvature of the matched marker's migration curve. The reasons are shown under a DNA / protein switch at the top of the Image panel; switching keeps lane names, groups, conditions and arrows. A notice on import says which type was recognised and how sure it is.
- **41 protein ladders** (apparent kDa, Tris-glycine values unless the name says otherwise), each checked against the vendor's own product page or manual: Bio-Rad Precision Plus (Dual Color, All Blue, Kaleidoscope, Unstained, Dual Xtra), Thermo / Invitrogen (PageRuler Prestained, Plus, Unstained, Unstained Low Range; Spectra Multicolor Broad / High / Low Range; Novex Sharp; SeeBlue Plus2), NEB, Abcam, GenScript, Yeasen, Epizyme, Beyotime, TransGen, Solarbio and Sangon. Bio-Rad Precision Plus Dual Color is the default.
- Two Yeasen DNA ladders: GoldBand 1 kb (10510ES) and GoldBand 100 bp Plus (10516ES).
- `docs/ladders.md`: every built-in ladder with catalogue number, bands, range, reference bands and sources, and the groups of products with identical size lists, which no algorithm can tell apart.
- **Annotations** that gel figures in papers carry:
  - **Region box** — drag a rectangle to frame bands, dashed or solid, with a label; optionally shown enlarged ×2–×4 beside the figure from the same raster.
  - **Side bracket** — over a size range: a smear, an (Ub)n ladder, oligomers, IgG chains.
  - **Side text** — the stain, antibody or exposure, vertical beside the gel or below it.
  - **Band marks** — `*` (non-specific), `#` or `†` instead of an arrowhead.
  - The legend hints explain `*` and the enlarged region; boxes and brackets rotate with the gel; brackets and side text travel in style templates; everything is in the processing log.
- **Equal spacing between the end lanes**: drag the leftmost and rightmost lane lines onto their lanes, enter the lane count and click "Align"; the lanes in between are spaced evenly (lanes from one comb have constant spacing).
- Pre-flight note on protein gels that prestained sizes are apparent molecular weights.
- Gel type and detection confidence in the processing log and in style templates.
- A synthetic protein gel, including a crowded lysate gel (`?demo=protein`), and 16 new interface checks (45 in total, run in Chromium, Firefox and WebKit).

### Changed
- **Marker lanes** are the lanes a ladder explains completely, not the lanes with the most bands: a whole-cell lysate lane has more bands than any ladder, and some ladder always fits a subset of them. Neighbouring hits collapse into one.
- **Lane detection** recognises when neighbouring lanes run together and the measured spacing comes out a whole multiple of the real one; the top of the gel, where samples have not spread yet, corrects it, with a notice.
- Gel-type detection takes its curvature vote from the marker bands actually matched instead of ranking every ladder of both libraries, so import is about twice as fast.
- **Polarity** is one **Invert** checkbox instead of two buttons that assumed the image was always white-bands-on-black; the panel states what the figure looks like now.
- **Lanes in figure**: "Lane lines wrong?" offers two labelled methods — A, equal spacing between the end lanes; B, detect again inside the box. The splice settings appear only once a lane is cut, with a sentence on why journals require the mark.
- `Delete` / `⌫` deletes the selected lane on the image (`⌫` is the delete key on a Mac) and a lane picked by its number in the lane list. Typing never deletes a lane.
- **Favourite ladders** are a tick list grouped by vendor ("Ladders we use"); the half-lit star gave no way to see which ones were chosen. The marker menu is grouped by vendor too, the lab's own ladders first.
- A marker's band list stays open while bands are ticked.
- Wording no longer names one vendor's imager; the start screen mentions both DNA and protein gels.

### Fixed
- Removing a wrongly detected marker and then re-spacing the lanes brought the marker back.
- The splice line was drawn white unless the image was inverted, so it was invisible on dark-bands-on-white figures.
- The `(kDa)` unit header was clipped: its width was measured as `(bp)`.
- The `*` band mark was swallowed by the `*italic*` markup.
- Side-panel checkboxes were not aligned with their labels (`.field > label` overrode the switch layout).
- The favourite-ladder list showed DNA ladders on a protein gel until something was clicked.
- A loaded outer lane could be taken for the gel edge and trimmed from the lane list.
- A band width wider than the lane spacing (merged bands) could vote in gel-type detection.
- Colour statistics were dropped for PNG / JPG input.

### Upgrading
Projects and drafts from 0.5 open unchanged and are treated as DNA gels unless their marker is a protein ladder. Version 0.5 stays available as tag `v0.5.0` and branch `release/0.5`.

## [0.5.0] - 2026-10-19

First public release.

### Added
- Automatic straightening (±15°), crop, lane detection, ladder identification and band-size labels for DNA agarose gels.
- Editing directly on the figure: lane names (IME-safe), group lines by dragging, `+`/`−` condition rows, target-band arrows with estimated sizes (`≈` when extrapolated or when markers disagree).
- 21 built-in ladders (Thermo GeneRuler, NEB, Takara, TransGen, Tiangen), custom ladders and favourites.
- Several exposures of one gel can be loaded together; the best is chosen and switching keeps annotations.
- Rotation keeps lanes, bands, arrows and the crop box aligned with the gel; reference grid.
- Lane removal with splice gaps or lines (`H` key), empty-lane suggestions, marker-lane confirmation.
- Pre-flight check before export: camera saturation vs. contrast clipping, effective resolution, font size, extrapolated sizes.
- Exports: PNG with resolution, sRGB and embedded processing summary; LZW TIFF; SVG; uncropped image with the same processing; original file with SHA-256; JSON processing log.
- Project files (`.gelfig`), style templates (carrying custom ladders), autosaved drafts, per-section and full resets.
- English and Chinese interface.
- Content Security Policy that blocks all network access.
- Engine and interaction self-tests, run in Chromium, Firefox and WebKit.

[Unreleased]: https://github.com/poplarity/GelFigure/compare/v0.6.20...HEAD
[0.6.20]: https://github.com/poplarity/GelFigure/compare/v0.6.19...v0.6.20
[0.6.19]: https://github.com/poplarity/GelFigure/compare/v0.6.18...v0.6.19
[0.6.18]: https://github.com/poplarity/GelFigure/compare/v0.6.17...v0.6.18
[0.6.17]: https://github.com/poplarity/GelFigure/compare/v0.6.16...v0.6.17
[0.6.16]: https://github.com/poplarity/GelFigure/compare/v0.6.15...v0.6.16
[0.6.15]: https://github.com/poplarity/GelFigure/compare/v0.6.14...v0.6.15
[0.6.14]: https://github.com/poplarity/GelFigure/compare/v0.6.13...v0.6.14
[0.6.13]: https://github.com/poplarity/GelFigure/compare/v0.6.12...v0.6.13
[0.6.12]: https://github.com/poplarity/GelFigure/compare/v0.6.11...v0.6.12
[0.6.11]: https://github.com/poplarity/GelFigure/compare/v0.6.10...v0.6.11
[0.6.10]: https://github.com/poplarity/GelFigure/compare/v0.6.9...v0.6.10
[0.6.9]: https://github.com/poplarity/GelFigure/compare/v0.6.8...v0.6.9
[0.6.8]: https://github.com/poplarity/GelFigure/compare/v0.6.7...v0.6.8
[0.6.7]: https://github.com/poplarity/GelFigure/compare/v0.6.6...v0.6.7
[0.6.6]: https://github.com/poplarity/GelFigure/compare/v0.6.5...v0.6.6
[0.6.5]: https://github.com/poplarity/GelFigure/compare/v0.6.4...v0.6.5
[0.6.4]: https://github.com/poplarity/GelFigure/compare/v0.6.3...v0.6.4
[0.6.3]: https://github.com/poplarity/GelFigure/compare/v0.6.2...v0.6.3
[0.6.2]: https://github.com/poplarity/GelFigure/compare/v0.6.1...v0.6.2
[0.6.1]: https://github.com/poplarity/GelFigure/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/poplarity/GelFigure/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/poplarity/GelFigure/releases/tag/v0.5.0

/* Short bilingual release summaries, newest first. Keep the first version equal to App.VERSION.
 * Detailed history lives in CHANGELOG.md; this small local catalogue also works in offline HTML. */
window.GelFigureReleases = Object.freeze([
  {version:'0.6.20',date:'2026-12-26',zh:[
    '条件行支持直接输入自定义文字（如 5×、50×、24 h）：单击仍秒切 + / − / 空，双击或 Shift+单击可直接编辑，按 Tab/Enter 连续填整行，手机端提供快捷按钮。',
    '优化窄桌面浮层排布（导出提示、警告条、Toast 与选中条零重叠）、核对条带横幅位置与手机端触控提示，提升暗色胶图分子量箭头对比度。',
    '修复自定义 Marker 多步撤销、侧边文字/文本框拖拽、多行编辑、截断 TIFF/损坏项目拦截、kb 小数精度与 WebKit 连续输入竞态等细节问题。'
  ],en:[
    'Condition rows now support custom text (e.g. 5×, 50×, 24 h): single-click still cycles + / − / blank, while double-click, Shift+click or Tab/Enter edits cells inline on desktop and phone.',
    'Prevented overlay collisions between export reminders, warnings, toasts and selection bars on narrow desktops; moved Review-bands banner over the raw image and improved dark-gel arrow legibility.',
    'Hardened custom-ladder multi-step undo, label/note dragging, truncated TIFF and malformed project handling, honest kb formatting and WebKit rapid keyboard editing.'
  ]},
  {version:'0.6.19',date:'2026-12-14',zh:[
    '新增“保留标注，更换底图”（同尺寸原位并入曝光条，异尺寸新胶自动映射名称、分组、条件与 Marker 型号）及成图“沿用最近项目”一键套用。',
    '单道输入自动记忆常用泳道名供点选/联想填入；“批量粘贴”打开即按一行一道预填当前名称，保留未改动泳道格式且兼容 Excel/逗号粘贴。',
    '支持局部放大框放置于右侧/下方/左侧并在成图直接拖动微调，优化低有效分辨率通俗引导与一键导出 PPTX，支持在型号弹窗直接删除自定义 Marker。'
  ],en:[
    'Added “Replace image (keep labels)” (merges same-size exposures in place or maps labels onto a re-run gel) and one-click “Reuse recent” annotations.',
    'Single-lane editing remembers recent lane names for tap/keyboard fill, and “Paste names” prefills current names one per line while keeping Excel/comma paste.',
    'Enlarged region insets can dock right, below or left and be dragged on the figure; added plain-language DPI guidance and direct custom Marker deletion.'
  ]},
  {version:'0.6.18',date:'2026-12-08',zh:[
    '修复 macOS / iOS Safari 导出 PNG 与 TIFF 时胶图丢失、仅保留矢量图注的问题。',
    '导出 PNG / TIFF 改为直接合成内存胶图画布与局部放大框，不再经由 SVG 内嵌位图二次解码。',
    '同步修复 Firefox 导出高分辨率噪点 JPEG 卡死以及 WebKit 超大图导出失败的问题。'
  ],en:[
    'Fixed missing gel images (only vector annotations shown) when exporting PNG and TIFF in macOS/iOS Safari.',
    'PNG and TIFF export now composites the gel canvas and enlarged insets directly onto the output canvas without nested SVG image decoding.',
    'Also eliminated Firefox stalls and WebKit failures when exporting high-resolution noisy JPEG photos.'
  ]},
  {version:'0.6.17',date:'2026-12-07',zh:[
    '新增首次使用“实验室常用预设”与可视化自定义 Marker 构建器，常用参数和 Marker 长期缓存在浏览器并自动生效。',
    '改进过曝条带、胶边反光、空胶灰尘及真实 UV 胶的自动裁切、分道与胶种识别；优先识别收藏 Marker，新增 2 点快速校准。',
    '泳道名支持手动换行，新增红框平移抓手与跳过 Marker 编号，修复分组拖拽/箭头点击及 PNG 导出问题，并加入本地 Agent CLI/MCP 工具。'
  ],en:[
    'Added first-time Lab default presets with a visual custom Marker builder, saved locally and auto-applied on future gel imports.',
    'Improved auto-crop, lane segmentation and UV DNA gel-type detection on overexposed/glare gels, plus starred-marker priority and 2-point quick align.',
    'Added manual lane-name line breaks, a visible crop-move handle, skip-marker numbering, drag/arrow/PNG export fixes, and local Agent CLI/MCP tools.'
  ]},
  {version:'0.6.16',date:'2026-11-16',zh:[
    '图像与 Marker 侧栏精简：常用操作直达，角度微调、手动对比度、样式与明细按需展开。',
    '统一型号搜索与预览，明确应用到当前泳道；参考卡提供清晰的定位与完成操作。',
    '框内重识别或修改条数会清理框外旧泳道并从 1 编号；保留框内标注并支持撤销。'
  ],en:[
    'Image and Marker controls focus on common actions, with folded fine angles, manual contrast, styles and band details.',
    'One searchable ladder preview applies explicitly to the current lane; calibration has a clear finish action.',
    'Crop corrections clear stale outside lanes and restart numbering at 1, preserving in-crop annotations and undo.'
  ]},
  {version:'0.6.15',date:'2026-11-11',zh:[
    '改进桌面 Safari 的编辑高亮和控件显示，统一逐项字重菜单；支持直接粘贴胶图。',
    'Marker 面板可选逐条单位；新增可拖动的多行文本框、引导箭头和侧边文字自由旋转。',
    '修复泳道编号导出缺失，并改进可靠匹配后淡蛋白 Marker 条带的恢复。'
  ],en:[
    'Desktop Safari editing highlights and controls, consistent per-item font weights, and clipboard image paste.',
    'Inline marker units, draggable multiline text boxes with leader arrows, and freely rotated side text.',
    'Lane numbers survive export; faint protein-marker peaks can be recovered after a reliable ladder match.'
  ]},
  {version:'0.6.14',date:'2026-10-28',zh:[
    '新增整图方向：水平/垂直翻转、顺时针/逆时针 90°，导入后直接摆正。',
    '泳道名紧贴胶图，条件行在其上方；增加条件行不再把 Marker 名称推离图片。',
    '侧边文字可沿胶边任意移动；新增 Pierce 26610 蛋白 Ladder。'
  ],en:[
    'Whole-image orientation: mirror horizontally or vertically, turn 90° either way, right after import.',
    'Lane names now sit against the gel with condition rows above them, so a new row no longer pushes a marker label away.',
    'Side text can be placed anywhere along the gel edge; added the Pierce 26610 protein ladder.'
  ]},
  {version:'0.6.13',date:'2026-10-27',zh:[
    '文字、箭头、区域框和 Marker 支持标红，图片及可编辑 PPT 导出保留颜色。',
    '左侧“版式”与其他设置同级，图宽、换行和编号默认展开。',
    '新版首次打开提示本次更新，可随时查看历次更新日志。'
  ],en:[
    'Red text, arrows, region boxes and marker labels, preserved in image and editable PowerPoint exports.',
    'Layout is an expanded sidebar section with figure width, wrapping and numbering directly available.',
    'A one-time notice introduces each new version; release history is always available.'
  ]},
  {version:'0.6.12',date:'2026-10-26',zh:[
    '泳道名支持单独字号、角度，以及局部斜体、上标、下标。',
    '反馈与赞助有固定入口；可在工具内填写反馈，无需 GitHub 账号。',
    '修复隐藏 Marker 标签后箭头旁出现大间隙的问题。'
  ],en:[
    'Individual lane-name sizes and angles, plus selected-text italic, superscript and subscript.',
    'Permanent feedback and support entries, with an in-app feedback form requiring no GitHub account.',
    'Hidden marker labels no longer leave a large blank gap beside arrows.'
  ]},
  {version:'0.6.11',date:'2026-10-24',zh:[
    '修复较窄电脑窗口中顶部导出按钮偏移，始终靠右显示。',
    '泳道名可选自动角度，或通过预设、滑块和数字调节 0–90°。'
  ],en:[
    'Desktop export controls stay at the upper right in narrower windows.',
    'Lane-name angles support automatic layout, presets and a 0–90° slider or numeric input.'
  ]},
  {version:'0.6.10',date:'2026-10-23',zh:[
    '泳道默认等距联动，拖首尾线即可对齐；裁切框内可一起重新识别泳道和 Marker。',
    'Marker 图例与编辑面板更紧凑，可拖动移开；双击已有 Marker 泳道即可编辑。',
    '自定义 Marker 和收藏独立缓存，可备份迁移；新图默认灰度，仍可切换原色。'
  ],en:[
    'Linked lane spacing, endpoint alignment and combined lane/marker re-detection inside the crop.',
    'Compact, movable marker references and editors; double-click an existing marker lane to edit.',
    'Persistent custom-marker libraries with backup/import; grayscale imports with optional original colour.'
  ]},
  {version:'0.6.9',date:'2026-10-23',zh:[
    '新增本机历史项目，自动保存原图、标注和全部曝光。',
    '可恢复、改名或删除历史；缓存失败时提示另存项目文件。'
  ],en:[
    'Local project history automatically caches original images, annotations and all exposures.',
    'Restore, rename or delete projects; storage failures prompt a project-file backup.'
  ]},
  {version:'0.6.8',date:'2026-10-22',zh:[
    '支持保留蛋白胶和彩色 Marker 的原色，彩色图片和 PPT 同步导出。',
    '新增 Arial、新罗马等五种系统字体，无需下载字体文件。',
    'bp／kDa 单位固定在胶图侧边上沿，条件行布局更紧凑。'
  ],en:[
    'Original-colour gels and markers, retained in image and PowerPoint exports.',
    'Five system fonts including Arial and Times New Roman, with no font downloads.',
    'Compact bp/kDa headings stay beside the gel instead of moving above condition rows.'
  ]},
  {version:'0.6.7',date:'2026-10-22',zh:[
    '新增 PowerPoint 导出，文字、箭头、方框等保持可编辑。',
    '打开即呈现当前成图，并保留可在 PPT 内重新调整的图片裁切。'
  ],en:[
    'PowerPoint export keeps text, arrows and other annotations editable.',
    'Slides open as the finished figure while preserving adjustable native image crops.'
  ]},
  {version:'0.6.6',date:'2026-10-22',zh:[
    '支持调色板 TIFF，兼容索引灰度、伪彩色和染色胶扫描图。',
    '支持 1／2／4 位存储，导入时说明所做的转换。'
  ],en:[
    'Palette TIFF support covers indexed grayscale, false-colour and stained-gel scans.',
    'Packed 1/2/4-bit input is supported, with conversion notes shown on import.'
  ]},
  {version:'0.6.5',date:'2026-10-22',zh:[
    '分组文字自动换行或错层，也可选择缩小字号、保持一行。',
    '支持手动换行，每条标注可单独设字号；导出前检查实际最小字号。'
  ],en:[
    'Group labels wrap or move up a tier to avoid overlap, with shrink and single-line options.',
    'Manual line breaks, per-annotation sizes and minimum-font checks before export.'
  ]},
  {version:'0.6.4',date:'2026-10-22',zh:[
    '重做手机操作：底部切换原图、成图、设置，导出提供全部格式和分辨率。',
    '支持长按存图、系统分享和触屏编辑，并改进离线版下载指引。'
  ],en:[
    'Reworked phone navigation, with Image/Figure/Settings tabs and all export formats/resolutions.',
    'Long-press image saving, system sharing, touch editing and clearer offline-download guidance.'
  ]},
  {version:'0.6.3',date:'2026-10-21',zh:[
    '新增单文件 HTML 离线版，下载后双击即可使用。',
    '修复手机顶栏内容显示不全的问题。'
  ],en:[
    'A single HTML download runs offline by double-clicking, with no installation or extraction.',
    'Phone top-bar controls no longer overflow the screen.'
  ]},
  {version:'0.6.2',date:'2026-10-21',zh:[
    '新增手机单列布局，原图、成图和设置分为三个页签。',
    '支持触屏裁切、泳道调整和标注编辑。'
  ],en:[
    'Responsive single-column phone layout with separate Image, Figure and Settings tabs.',
    'Touch controls for cropping, lane alignment and annotations.'
  ]},
  {version:'0.6.1',date:'2026-10-20',zh:[
    '改进纯化胶、裂解液胶上的 Marker 判断，减少额外误识别。',
    '修复撤销、图注提示、处理记录和 TIFF 兼容性问题。'
  ],en:[
    'Improved marker identification on purification and lysate gels reduces false extra markers.',
    'Fixes for undo, legend hints, processing logs and TIFF compatibility.'
  ]},
  {version:'0.6.0',date:'2026-10-20',zh:[
    '新增独立蛋白胶模式，自动判断胶种并切换 bp／kDa，可手动纠正。',
    '内置 41 种蛋白 Marker，新增区域框、放大图、括号与侧边文字。',
    '改进泳道对齐、反色和 Marker 收藏、显示操作。'
  ],en:[
    'Protein-gel mode with automatic gel-type and bp/kDa selection, plus a manual override.',
    '41 protein ladders, region boxes, zoom insets, side brackets and side text.',
    'Improved lane alignment, inversion and marker favourites/visibility controls.'
  ]},
  {version:'0.5.0',date:'2026-10-19',zh:[
    '首个开源版本：DNA 胶自动转正、裁切、识别泳道和 Marker。',
    '支持直接编辑标注及图片、矢量图导出；图像全程本地处理。'
  ],en:[
    'First public release: automatic DNA-gel straightening, cropping, lanes and ladder labels.',
    'Direct annotation editing and image/vector exports, with local image processing.'
  ]}
]);

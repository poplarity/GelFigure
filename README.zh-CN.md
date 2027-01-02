<div align="center">

# GelFigure

**把原始 DNA（琼脂糖）胶或蛋白（SDS-PAGE）胶图做成可投稿的成图 —— 在浏览器里完成，离线可用。**

[**下载单文件 HTML（v0.6.20）**](https://github.com/poplarity/GelFigure/releases/download/v0.6.20/GelFigure-v0.6.20.html) · [**在线使用**](https://poplarity.github.io/GelFigure/) · [English](README.md) · [BlotFigure（Western blot 工具）](https://github.com/poplarity/BlotFigure)

[![CI](https://github.com/poplarity/GelFigure/actions/workflows/ci.yml/badge.svg)](https://github.com/poplarity/GelFigure/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![免安装](https://img.shields.io/badge/安装-不需要-brightgreen)
![图片不上传](https://img.shields.io/badge/图片-不上传-brightgreen)

</div>

把成像仪或扫描仪导出的原图拖进浏览器：GelFigure 会自动判断是 DNA 胶还是蛋白胶，完成转正、裁切、泳道识别、Ladder 型号匹配以及 `bp` / `kDa` 标注。你可以直接在成图上修改泳道名和各类标注，再导出 PNG、TIFF、SVG 或可编辑 PowerPoint。所有图像处理都在本机浏览器里完成，**不用安装，胶图也不会上传**。

<p align="center">
  <img src="docs/screenshot-zh.png" alt="GelFigure 桌面界面：左侧为合成 SDS-PAGE 蛋白纯化胶原图，右侧为带标注的成图" width="900">
</p>

## 操作流程演示

<p align="center">
  <img src="docs/demo.gif" alt="GelFigure 流程演示：导入倾斜的合成胶图，自动转正、分道并标出 Marker，填写泳道名、分组线、条件行与目标条带箭头并导出" width="880">
</p>

<details>
<summary>查看导出的 DNA 胶示例图（300 dpi PNG，合成数据）</summary>
<p align="center">
  <img src="docs/example-figure.png" alt="合成琼脂糖胶导出成图：带分组线、EcoRI 条件行、斜体泳道名和 1.5 kb 目标条带箭头" width="560">
</p>
</details>

## 目录

- [快速开始](#快速开始)
- [核心功能](#核心功能)
- [导出格式](#导出格式)
- [图像规范](#图像规范)
- [支持的输入与自动识别](#支持的输入与自动识别)
- [内置 Ladder](#内置-ladder)
- [手机与平板使用](#手机与平板使用)
- [本地 Agent 工具](#本地-agent-工具)
- [隐私与本地缓存](#隐私与本地缓存)
- [近期版本](#近期版本)
- [浏览器支持与已知局限](#浏览器支持与已知局限)
- [开发与测试](#开发与测试)
- [支持作者](#支持作者) · [参与贡献](#参与贡献) · [引用](#引用) · [许可证](#许可证)

## 快速开始

不用安装软件、不用解压压缩包，也不用注册 GitHub 账号。

1. **[下载 GelFigure-v0.6.20.html](https://github.com/poplarity/GelFigure/releases/download/v0.6.20/GelFigure-v0.6.20.html)**（约 1 MB），保存到桌面或“下载”文件夹。
2. **双击该文件**，在 Chrome、Edge、Firefox 或 Safari 中打开。如果默认用记事本打开，右键文件 → **打开方式** → 选择浏览器。
3. **拖入胶图**（或点 **选择文件**），核对自动识别出的泳道和 Marker，直接在右侧成图上点击泳道编号填写名称，最后点右上角 **导出 PNG**（点旁边的 **▾** 可选 PPTX、TIFF、SVG 和补充材料文件）。

> **认准文件名**：请下载 [Releases](https://github.com/poplarity/GelFigure/releases/latest) 页面 **Assets（附件）** 中的 **`GelFigure-v0.6.20.html`**。不要单独下载仓库里的 `index.html`，日常使用也不需要下载 `Source code (zip)`。

- **不想下载文件？** 直接打开 [GelFigure 在线版](https://poplarity.github.io/GelFigure/)。手机和平板推荐直接用系统浏览器访问此网址（微信等应用内预览本地 HTML 附件通常无法正常运行）。
- **下次接着做**：关闭前点 **文件 → 保存项目**（手机端在右上角 **⋯** 或 **导出 → 保存项目**）。生成的 `.gelfig` 文件包含原图和全部标注，换电脑也能打开继续编辑。
- **图文入门**：见 [docs/getting-started.zh-CN.md](docs/getting-started.zh-CN.md)，或在工具内点 **?** 查看帮助。

## 核心功能

### 自动出初稿与图像控制
- **DNA 胶与蛋白胶自动区分**：根据颜色、条带宽度、条带数量和迁移曲线自动判断胶种，同步切换 Ladder 库、匹配容差和单位（`bp` / `kDa`）；需要时在左侧一键切换，已填的名称、分组和箭头都会保留。
- **转正、翻转与多曝光挑选**：自动校正 ±15° 以内的倾斜（手动微调支持 ±45° 并附参考网格），支持水平/垂直镜像和 90° 旋转且标注随图联动。一次拖入同一块胶的多张曝光图，自动挑选过曝最少、信噪比最好的一张，并可随时切换曝光。
- **默认灰度，按需保留原色**：新图默认以灰度处理，提供线性色阶调整与一键黑白反转；考马斯亮蓝染色胶或彩色预染 Marker 可切到 **保留原色**。切换显示方式不改变泳道识别与标注。

### 泳道与 Marker 编辑
- **裁切框与等距泳道线**：拖动红框选择要显示的加样孔，单纯改裁切不会清空泳道名或分组。在左侧设置框内泳道数（含 Marker 和空道），拖动 `↔` 首尾泳道线即可让中间泳道均匀对齐，也可点击 **框内重新识别泳道和 Marker**。
- **型号检索、核对条带与本机库**：点击 Marker 型号可按品牌、货号或条带大小搜索并先预览再应用，把常用型号标星后会优先匹配。点 **核对条带** 可在原图旁对照参考条带手动点击定位；自定义的 Marker 型号保存在本机 **Marker 库管理** 中，支持导出/导入 JSON 备份。
- **剪除泳道自动加拼接标记**：选中泳道按 `H` 可剪除并自动加入拼接间隙或分隔线，原因会写入处理日志。空泳道只会给出建议，绝不会悄悄删掉。

### 直接在成图上标注与复用
- **就地编辑与局部格式**：点击泳道名即可输入（按回车跳下一道，兼容中文输入法），支持 `0–90°` 或 **自动** 泳道名角度，并可对单条泳道单独设置字号/角度；选中部分文字可设正体、斜体、上标（`x²`）、下标（`x₂`）、字重（`400–700`）或 **红色**。
- **论文常用标注**：跨泳道名拖动即可画分组横线（超宽时可自动换行、缩小或单行显示，避免文字相撞）；条件行支持单击循环 `+`/`−`/空，双击或 `Shift+单击` 可输入 `5×`、`24 h` 等自定义文字；点击条带吸附目标箭头并估算大小（外推或双 Marker 偏差 >10% 时标 `≈`）；支持侧边括号、自由定位侧边文字、自由文本框、`*`/`#`/`†` 标记以及可停靠/拖动的 `×2 / ×3 / ×4` 局部放大框。
- **跨胶快速复用**：编辑泳道名时自动联想常用名称；**批量粘贴** 默认按一行一道预填当前名称，也兼容直接粘贴 Excel 行；**保留标注，更换底图** 和 **沿用最近项目** 可把已有泳道名、分组、条件和版式快速套用到新曝光或新胶上；**实验室预设** 可为每次新图自动套用常用 Marker 和默认风格。
- **系统字体与双语界面**：成图字体可选 Arial、Times New Roman、Helvetica、Calibri 或 Cambria（不下载或内嵌字体文件）。界面可随时在中英文间切换，成图保持英文期刊惯例。

## 导出格式

| 格式 | 内容说明 |
|---|---|
| **PNG** | 按 300 / 600 / 1200 dpi 渲染，写入 `pHYs` 分辨率、`sRGB` 色彩配置及 UTF-8 处理摘要（`iTXt`）。 |
| **TIFF（LZW）** | 无损 LZW 压缩，含分辨率标签与处理摘要；纯灰度成图导 8 位灰度，含原图颜色或红色标注时自动导 8 位 RGB。 |
| **SVG** | 矢量文字、刻度和线条，可在 Illustrator 或 Inkscape 中继续修改。 |
| **PowerPoint（`.pptx`）** | 原生可编辑文本框、线条、箭头与括号；内部保留一份未裁切的已处理 PNG 并通过原生 `a:srcRect` 裁切，可在 PowerPoint 中直接恢复或重调裁切。详见 [docs/pptx.md](docs/pptx.md)。 |
| **未裁切图** | 与成图相同的旋转与对比度，标出裁切框、孔号和剪除泳道，用于论文补充材料。 |
| **原始数据** | 与导入源文件逐字节一致的原始文件，文件名附带 SHA-256 指纹。 |
| **处理日志（JSON）** | 源文件 SHA-256、旋转角度、线性色阶、过曝/削顶统计、有效分辨率、剪除泳道原因、Ladder 拟合分数和箭头大小估算依据。 |

**版式** 面板会实时显示胶图在所选印刷宽度下的 **有效分辨率**（支持一键按 85 / 120 / 180 mm 期刊栏宽排版）。导出栅格图前，**导出前检查** 会排查相机过曝、色阶削顶、低于 300 dpi、字号过小和外推大小，并提供一键修正或一键改导可编辑 PPTX。

## 图像规范

GelFigure 参照 Nature、PLOS、JBC 等期刊常见的图像处理规范（参见 Rossner & Yamada, *J Cell Biol* 2004）：

- 默认只做 **线性、全图** 对比度调整；Gamma 锁定为 `1.0`，主动解锁后会在图注提示中注明。
- 区分 **相机过曝**（原始数据已饱和，需重新拍摄）与 **色阶削顶**（显示设置导致，可调回）。
- 剪除泳道一律保留可见的 **拼接间隙或分隔线** 并记录日志；不同凝胶的泳道不应拼入同一面板。
- 每次导出均附带处理摘要，并可一键导出未裁切图和原始数据作为补充材料。

工具用于协助记录和合规检查，**最终是否满足投稿期刊要求仍由作者自行核实负责**。

## 支持的输入与自动识别

| 输入格式 | 说明 |
|---|---|
| **TIFF**（8 / 16 / 32 位灰度、RGB、调色板） | 推荐格式。支持未压缩、LZW、Deflate、PackBits（大端/小端）。分析使用灰度，另保留 RGB/调色板数据用于 **保留原色** 模式（按 sRGB 显示，检测到内嵌 ICC 会提示）。 |
| **PNG / JPG / BMP** | 浏览器按 8 位读取，工具会提示优先使用原始 16 位 TIFF。在开始页可直接从剪贴板粘贴图片。 |
| **`.gelfig`** | GelFigure 项目文件，包含原图与全部编辑状态。 |

亮带暗底（EtBr、SYBR、荧光）与暗带亮底（考马斯亮蓝、扫描胶片）均可自动处理。

| 自动识别步骤 | 实现方式 |
|---|---|
| 转正 | 在 ±15° 内搜索使加样孔和条带水平的旋转角度（不校正透视/梯形畸变）。 |
| 裁切与泳道 | 定位胶块并综合条带信号、胶边和加样孔模板匹配；泳道拥挤的蛋白胶会结合胶顶部未扩散区修正间距。 |
| 胶的类型 | 综合颜色特征（如考马斯蓝）、条带宽度、条带数量和迁移曲线曲率判断，判断依据显示在切换按钮下方。 |
| Marker 与大小 | 挑选能被内置 Ladder 完整解释的泳道（标星型号优先），同胶多条 Marker 共享迁移曲线，用稳健 RANSAC + 多项式拟合条带大小。 |

## 内置 Ladder

- **23 种 DNA Ladder**（`bp` / `kb`）：Thermo Scientific GeneRuler（1 kb、1 kb Plus、100 bp、100 bp Plus、50 bp、DNA Ladder Mix、Low Range、Ultra Low Range、Express）、NEB（1 kb、100 bp、1 kb Plus）、Takara（DL2000、DL5000、DL15000）、全式金 TransGen（Trans2K、Trans2K Plus、Trans2K Plus II、Trans5K、Trans15K）、天根 Tiangen（Marker D2000）、翌圣 Yeasen（GoldBand 1 kb、GoldBand 100 bp Plus）。
- **42 种蛋白 Ladder**（`kDa`，表观分子量）：Bio-Rad Precision Plus（Dual Color、All Blue、Kaleidoscope、Unstained、Dual Xtra）、Thermo / Invitrogen（PageRuler、PageRuler Plus、Unstained、Spectra Multicolor、Novex Sharp、SeeBlue Plus2）、NEB、Abcam、GenScript、翌圣、雅酶、碧云天、全式金、索莱宝、生工。

完整货号、条带数以及条带完全相同而无法自动区分的型号对见 [docs/ladders.md](docs/ladders.md)。预染蛋白 Marker 的标称大小基于 Tris-glycine 体系，换胶浓度或缓冲液会产生偏移，导出前检查会提醒在图注写明 *apparent molecular weight*。其他型号可在 **Marker → Marker 库管理** 中自行添加。

## 手机与平板使用

在手机端，底部导航栏可切换 **原图**、**成图**、**设置** 和 **导出**（支持全部格式和分辨率）。支持双指缩放、点选泳道微调/剪除/删除，导出的 PNG 直接以图片展示，长按即可存到相册（在微信内无法下载文件时也能保存）。

<p align="center">
  <img src="docs/mobile-preview.png" alt="GelFigure 手机端界面：左图为原图泳道对齐页，右图为标注后的成图页" width="620">
</p>

## 本地 Agent 工具

`agent/` 目录提供本地命令行（CLI）、MCP 服务以及可移植的 Agent Skill（`skills/gelfigure`），通过托管的无界面 Chromium 运行时复用网页版同一套分析与导出引擎，不要求本机另装 Chrome，GelFigure 自身也不会上传图片。工作流会先读取实验记录并分析胶图，集中确认缺失信息、生成校验方案后再导出 PNG、TIFF、SVG、可编辑 PPTX、`.gelfig` 与处理日志。

安装、MCP 配置与平台说明见 [docs/agent-interface.zh-CN.md](docs/agent-interface.zh-CN.md)（[English](docs/agent-interface.md)）。网页版仍可完全独立运行，不依赖 Node 或 MCP。

## 隐私与本地缓存

GelFigure 是纯静态网页，没有后端服务，不会自动发起任何外联请求。

- 页面[内容安全策略（CSP）](index.html)只允许加载自身资源和一个显式配置的文字反馈接口（FormSubmit），**仅在**你主动点击 **发送反馈** 时提交所填文字、可选回复邮箱与版本号，绝不附带图片、文件名、泳道名或项目。
- 赞助页和 GitHub Star 链接只在点击后打开。
- 偏好设置、自定义 Marker、实验室预设和历史项目（含缓存曝光）都存在当前浏览器的本地存储 / IndexedDB 中，不会写入下载的 HTML 文件；随时可在 **历史项目** 中逐条删除或清理浏览器站点数据。

## 近期版本

当前版本：**v0.6.20**。

- **v0.6.20**：条件行支持内联自定义文字（`5×`、`24 h`），优化桌面浮层零遮挡与暗色胶图箭头对比度，加固自定义 Marker 撤销、TIFF 解码与 WebKit 连续编辑。
- **v0.6.19**：新增 **保留标注，更换底图** 与 **沿用最近项目** 标注复用、常用泳道名联想、预填式批量粘贴、自定义 Marker 直接删除、可停靠/拖动局部放大框与更直白的有效分辨率提示。
- **v0.6.18**：PNG/TIFF 导出改为内存画布直接分层合成，修复 Safari 导出缺胶图及 Firefox/WebKit 大图卡死问题。
- **v0.6.17**：新增首次使用实验室预设、可视化自定义 Marker 构建器、泳道名手动换行、标星 Marker 优先匹配与两点快速校准，以及本地 Agent CLI/MCP 工具。

完整记录见 [CHANGELOG.md](CHANGELOG.md) 与 [GitHub Releases](https://github.com/poplarity/GelFigure/releases)（上一正式版保留在分支 [`release/0.6.19`](https://github.com/poplarity/GelFigure/tree/release/0.6.19)）。

## 浏览器支持与已知局限

- **浏览器**：Windows、macOS、Linux 上较新的 Chrome、Edge、Firefox 以及 Safari 16.4+。每次提交均在 Chromium、Firefox 和 WebKit 三内核自动跑测试。直接从硬盘双击打开离线 HTML（`file://`）时，部分浏览器会禁用 IndexedDB；此时编辑和导出均正常，如需历史草稿请用在线版或主动 **保存项目**。
- **泳道拥挤的蛋白胶**：全细胞裂解液等相邻泳道紧贴的胶图偶尔会把邻道合并，可在第 2 步手动设定泳道数后拖动首尾线对齐。
- **条带定量**：GelFigure 专注电泳图排版与标注，不提供灰度定量；Western blot 制图与固定 ROI 定量请使用姊妹工具 [BlotFigure](https://github.com/poplarity/BlotFigure)。
- **输入格式**：Bio-Rad `.scn` / `.1sc` 等专有成像仪格式需先导出为 TIFF；暂不支持 BigTIFF，浏览器会将 16 位 PNG 按 8 位读取。
- **页面样式丢失？** 如果源码版打开后只显示纯文字，按 `Ctrl+Shift+R`（macOS 为 `Cmd+Shift+R`）强制刷新，并确认 `css/` 和 `js/` 与 `index.html` 在同一目录；日常使用建议直接下载 [Releases](https://github.com/poplarity/GelFigure/releases/latest) 中的单文件 HTML。

## 开发与测试

纯 HTML、CSS 与普通 `<script>` 加载的 JavaScript，零运行依赖、无需构建即可本地打开（兼容 `file://`）。完整模块列表见 [英文 README 的 Development 部分](README.md#development)。

```bash
npm ci
npx playwright install chromium firefox webkit
npm test                         # 三内核全量回归
npm test -- --browser=chromium   # 单内核快速测试
npm run build                    # 打包单文件 dist/GelFigure.html
npm test --prefix agent          # 本地 Agent CLI/MCP 测试
```

## 支持作者

GelFigure 以 MIT 协议完全免费开源。如果它帮你省下了做图的时间：

- 欢迎给仓库点一个 **GitHub Star**，让更多科研同行看到它。
- 自愿赞助：可在工具内点击 **反馈 / 支持** 扫码通过支付宝支持作者，海外用户也可访问 [支持页面](https://figures.biocite.org/#support)。

## 参与贡献

欢迎提交 Bug 反馈、可公开分享的难识别胶图、带厂商货号出处的 Ladder 型号、翻译改进与代码 PR，详见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 引用

如果 GelFigure 对你的论文有帮助，欢迎按 [CITATION.cff](CITATION.cff) 引用，或直接点击 GitHub 页面右侧的 **Cite this repository**。

## 致谢

GelFigure 由 [poplarity](https://github.com/poplarity) 设计与维护。开发使用的 API 额度由 **Zhao Bowen**（[@zhober](https://github.com/zhober)）提供。

## 许可证

[MIT](LICENSE)

/* UI: panel sections, top bar, coach line, live preview. Direct editing on the figure lives in figedit.js. */
(function (G) {
  'use strict';
  const App = G.App, E = G.Engine, L = G.L;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const toSlider = v => Math.round(Math.sqrt(Math.max(0, Math.min(1, v))) * 1000);
  const fromSlider = s => (s / 1000) ** 2;
  const pct = v => (v * 100).toFixed(v < 0.1 ? 3 : 2) + '%';
  const S = () => App.S;
  const live = fn => e => { if (!S()) return; fn(e); App.refresh(); };
  const done = fn => e => { if (!S()) return; if (fn) fn(e); App.commit(); };
  const list = a => a.join(L('、', ', '));
  // phone layout (tabs instead of side-by-side panes; mobile.js). Must match the @media rule in style.css
  const phoneMq = matchMedia('(max-width: 900px), (max-height: 520px) and (pointer: coarse)');
  const isPhone = () => phoneMq.matches;
  // where things are, in words that fit the layout on screen
  const P = (desk, ph) => (isPhone() ? ph : desk);

  /* Dialogs and sheets: a backdrop click closes only when the press started on the backdrop
   * (so selecting text in an input and releasing outside never dismisses the dialog). */
  let backdropDown = null;
  document.addEventListener('pointerdown', e => {
    const t = e.target;
    backdropDown = t && t.classList && (t.classList.contains('dlg') || t.classList.contains('sheet-wrap')) ? t : null;
  }, true);
  document.addEventListener('click', () => { setTimeout(() => { backdropDown = null; }, 0); }, true);
  function backdropClick(e) {
    const t = e.target;
    if (!t || !t.classList || !(t.classList.contains('dlg') || t.classList.contains('sheet-wrap'))) return false;
    return e.detail === 0 || backdropDown === t;
  }
  const modalOpen = () => !!document.querySelector('.dlg:not(.hidden), .sheet-wrap:not(.hidden)');
  // Deterministic keyboard trap for modal dialogs. Moving focus ourselves keeps links reachable in
  // Safari/WebKit (where Tab skips <a href> by default) and never lets focus fall through to the page.
  function trapTab(e, container) {
    if (!e || e.key !== 'Tab') return;
    const sel = 'button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],summary,[tabindex]:not([tabindex="-1"])';
    const els = [...container.querySelectorAll(sel)].filter(el => {
      if (el.disabled || el.tabIndex < 0 || el.hidden || el.type === 'hidden') return false;
      if (!el.getClientRects().length) return false;
      const cs = getComputedStyle(el);
      return cs.visibility !== 'hidden' && cs.display !== 'none';
    });
    e.preventDefault();
    if (!els.length) return;
    const active = document.activeElement;
    let idx = els.indexOf(active);
    if (idx < 0) idx = els.findIndex(el => el.contains(active));
    let next;
    if (idx < 0) next = e.shiftKey ? els.length - 1 : 0;
    else if (e.shiftKey) next = idx <= 0 ? els.length - 1 : idx - 1;
    else next = idx === els.length - 1 ? 0 : idx + 1;
    els[next].focus({ preventScroll: true });
  }

  function storageNotice() {
    document.querySelectorAll('.storage-note').forEach(el => el.classList.toggle('hidden', G.PrefStorage.persistent));
  }
  window.addEventListener('gelfigure-storage-unavailable', storageNotice);
  storageNotice();
  if (location.protocol === 'file:') $('offlineDownload').hidden = true;

  /* ---------- toasts / warnings / desktop overlay stacking ---------- */
  let overlayFrame = 0;
  const OVERLAY_VARS = ['--toast-bottom', '--toast-left', '--toast-tx', '--warn-bottom', '--thanks-bottom'];
  function setRootVar(name, val) {
    const root = document.documentElement.style;
    if (val == null) { if (root.getPropertyValue(name)) root.removeProperty(name); }
    else if (root.getPropertyValue(name) !== val) root.setProperty(name, val);
  }
  function layoutOverlays() {
    if (isPhone()) {
      OVERLAY_VARS.forEach(k => setRootVar(k, null));
      return;
    }
    const vh = window.innerHeight, vw = window.innerWidth, GAP = 10;
    const boxOf = (el, requireChildren) => {
      if (!el || el.classList.contains('hidden')) return null;
      if (requireChildren && !el.children.length) return null;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? r : null;
    };
    const overlapX = (a, b, pad = 8) => a.left < b.right + pad && a.right > b.left - pad;

    const sr = boxOf($('selBar'), false);
    const tr = boxOf($('toasts'), true);
    const wr = boxOf($('warnings'), true);
    const xr = boxOf($('exportThanks'), false);

    const selClear = sr ? Math.ceil(vh - sr.top) + GAP : 0;
    const centeredT = tr ? { left: (vw - tr.width) / 2, right: (vw + tr.width) / 2, width: tr.width, height: tr.height } : null;

    const computeVertical = tRect => {
      let toastBottom = 24;
      if (tRect && sr && overlapX(tRect, sr)) toastBottom = Math.max(toastBottom, selClear);
      const toastClear = tRect ? toastBottom + Math.ceil(tRect.height) + GAP : 0;

      let warnBottom = 16;
      if (wr) {
        if (sr && overlapX(wr, sr)) warnBottom = Math.max(warnBottom, selClear);
        if (tRect && overlapX(wr, tRect)) warnBottom = Math.max(warnBottom, toastClear);
      }
      const warnClear = wr ? warnBottom + Math.ceil(wr.height) + GAP : 0;

      let thanksBottom = 18;
      if (xr) {
        if (sr && overlapX(xr, sr)) thanksBottom = Math.max(thanksBottom, selClear);
        if (tRect && overlapX(xr, tRect)) thanksBottom = Math.max(thanksBottom, toastClear);
        if (wr && overlapX(xr, wr)) thanksBottom = Math.max(thanksBottom, warnClear);
      }
      return { toastBottom, warnBottom, thanksBottom };
    };

    let pos = computeVertical(centeredT);
    let toastLeft = null, toastTx = null;

    const ft = boxOf($('figureTools'), false);
    const minTop = ft ? Math.ceil(ft.bottom) + 8 : 64;
    if (centeredT && xr && (vh - pos.thanksBottom - xr.height < minTop)) {
      const rightEdge = Math.min(xr.left, wr ? wr.left : Infinity);
      if (rightEdge - GAP - 18 >= centeredT.width) {
        const left = Math.max(18, Math.floor((rightEdge - GAP - centeredT.width) / 2));
        toastLeft = left + 'px';
        toastTx = '0px';
        pos = computeVertical({ left, right: left + centeredT.width, width: centeredT.width, height: centeredT.height });
      }
    }

    setRootVar('--toast-left', toastLeft);
    setRootVar('--toast-tx', toastTx);
    setRootVar('--toast-bottom', pos.toastBottom + 'px');
    setRootVar('--warn-bottom', pos.warnBottom + 'px');
    setRootVar('--thanks-bottom', pos.thanksBottom + 'px');
  }
  function scheduleOverlayLayout() {
    if (overlayFrame) return;
    overlayFrame = requestAnimationFrame(() => { overlayFrame = 0; layoutOverlays(); });
  }
  const overlayRO = typeof ResizeObserver === 'function' ? new ResizeObserver(scheduleOverlayLayout) : null;
  const overlayMO = typeof MutationObserver === 'function' ? new MutationObserver(scheduleOverlayLayout) : null;
  function observeOverlay(el) {
    if (!el) return;
    overlayRO?.observe(el);
    overlayMO?.observe(el, { childList: true, attributes: true, attributeFilter: ['class'] });
  }
  observeOverlay($('selBar'));
  observeOverlay($('toasts'));
  observeOverlay($('warnings'));
  window.addEventListener('resize', scheduleOverlayLayout);

  function toast(msg, ms) {
    const el = document.createElement('div');
    el.className = 'toast'; el.textContent = msg;
    // newest at the bottom; cap the stack so a burst of messages never covers the figure
    const box = $('toasts');
    box.appendChild(el);
    while (box.children.length > 3) box.removeChild(box.firstElementChild);
    layoutOverlays();
    setTimeout(() => { el.style.transition = '.25s'; el.style.opacity = '0'; setTimeout(() => { el.remove(); layoutOverlays(); }, 260); }, ms || 2400);
  }
  const dismissed = new Set();
  function showWarnings(items) {
    const box = $('warnings');
    box.innerHTML = '';
    (items || []).filter(w => !dismissed.has(w)).slice(0, 3).forEach(w => {
      const d = document.createElement('div');
      d.innerHTML = `<span>⚠ ${esc(w)}</span>`;
      const x = document.createElement('button'); x.textContent = '×'; x.title = L('不再提示', 'Dismiss'); x.setAttribute('aria-label', L('不再提示', 'Dismiss'));
      x.onclick = () => { dismissed.add(w); d.remove(); layoutOverlays(); if (S()) updatePreview(); };
      d.appendChild(x); box.appendChild(d);
    });
    layoutOverlays();
  }

  /* ---------- helpers ---------- */
  const range = () => (S() && App.laneRange()) || null;
  // lanes that appear in the figure, left to right
  const figLanes = () => { const r = range(); if (!r) return []; const out = []; for (let i = r[0]; i <= r[1]; i++) if (!S().lanes[i].hidden) out.push(i); return out; };
  const isMarkerLane = i => S().markers.some(m => m.lane === i);
  App.afterRangeChange = function () {
    // Cropping only changes what is displayed. Re-detection is an explicit action below.
    App.refresh();
  };

  // Finish inline/side-panel edits before capturing a project or switching pictures.
  function flushPending() {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    if (G.FigEdit) G.FigEdit.flush();
  }
  async function archiveCurrent() {
    if (!S()) return true;
    flushPending();
    if (await App.saveDraft()) return true;
    return confirm(L('当前进度未能缓存（浏览器存储不可用或空间不足）。建议先用“保存项目”留一份。仍要切换并放弃未保存的更改吗？',
      'The current work could not be cached (storage is unavailable or full). Save a project file first. Switch anyway and discard unsaved changes?'));
  }

  /* ---------- loading & replace-image confirmation ---------- */
  let rcSession = null;
  function renderReplaceChoiceLead() {
    if (!rcSession) return;
    const files = rcSession.files, first = files[0]?.name || L('新图片', 'new image');
    const moreZh = files.length > 1 ? ` 等 ${files.length} 张图片` : '';
    const moreEn = files.length > 1 ? ` (+${files.length - 1} more)` : '';
    $('rcLead').textContent = L(
      `即将打开「${first}」${moreZh}。当前胶图已有编辑好的泳道名或标注，请选择打开方式：`,
      `Opening “${first}”${moreEn}. The current gel already has lane names or annotations — how would you like to open it?`
    );
  }
  function askReplaceChoice(files) {
    return new Promise(resolve => {
      if (rcSession) rcSession.close(null);
      const trigger = document.activeElement;
      const close = choice => {
        if (!rcSession) return;
        rcSession = null;
        $('replaceChoiceDlg').classList.add('hidden');
        if (!choice && trigger && trigger.isConnected && trigger.focus) trigger.focus({ preventScroll: true });
        resolve(choice);
      };
      rcSession = { files, close };
      renderReplaceChoiceLead();
      $('replaceChoiceDlg').classList.remove('hidden');
      $('rcKeep').onclick = () => close('keep');
      $('rcNew').onclick = () => close('new');
      $('rcCancel').onclick = () => close(null);
      $('rcClose').onclick = () => close(null);
      $('rcKeep').focus({ preventScroll: true });
    });
  }
  $('replaceChoiceDlg').addEventListener('click', e => { if (e.target === $('replaceChoiceDlg') && rcSession && backdropClick(e)) rcSession.close(null); });
  $('replaceChoiceDlg').addEventListener('keydown', e => {
    if (e.isComposing) return;
    e.stopPropagation();
    if (e.key === 'Escape' && rcSession) { e.preventDefault(); rcSession.close(null); return; }
    if (e.key === 'Tab') trapTab(e, $('replaceChoiceDlg'));
  });

  async function replaceWithAnnotations(files) {
    files = [...(files.length != null ? files : [files])];
    if (!files.length) return;
    flushPending();
    if (G.Mobile && G.Mobile.fitPhotos) files = await G.Mobile.fitPhotos(files);
    const r = await App.replaceImageKeepAnnotations(files);
    if (!r || !r.ok) return;
    renderExposures();
    if (r.freshLoad) return;
    if (r.sameSize) {
      toast(L(
        `已切换到底图「${r.fileName}」，全部泳道名、校准点与标注 100% 保留（顶部曝光条可随时切回，Ctrl+Z 可撤销）`,
        `Switched to “${r.fileName}” with 100% of lane names, calibration & annotations kept (use the exposure bar above to switch back; Ctrl+Z undoes)`
      ), 4600);
    } else {
      const keptPartsZh = [], keptPartsEn = [];
      if (r.groups) { keptPartsZh.push(`${r.groups} 个分组`); keptPartsEn.push(`${r.groups} group${r.groups > 1 ? 's' : ''}`); }
      if (r.conditions) { keptPartsZh.push(`${r.conditions} 行条件`); keptPartsEn.push(`${r.conditions} condition row${r.conditions > 1 ? 's' : ''}`); }
      if (r.labels) { keptPartsZh.push(`${r.labels} 条侧边文字`); keptPartsEn.push(`${r.labels} side label${r.labels > 1 ? 's' : ''}`); }
      if (r.markerApplied) { keptPartsZh.push('同类型 Marker 型号'); keptPartsEn.push('matching marker ladder'); }
      if (r.ignoredGroups) { keptPartsZh.push(`${r.ignoredGroups} 个超出泳道的分组未套用`); keptPartsEn.push(`${r.ignoredGroups} group${r.ignoredGroups > 1 ? 's' : ''} outside the lanes not applied`); }
      const extraZh = keptPartsZh.length ? '、' + keptPartsZh.join('、') : '';
      const extraEn = keptPartsEn.length ? ', ' + keptPartsEn.join(', ') : '';
      const SKIP_ZH = { arrows: '目标条带箭头', boxes: '区域放大框', brackets: '侧边括号', notes: '胶内文本框' };
      const SKIP_EN = { arrows: 'band arrows', boxes: 'region boxes', brackets: 'side brackets', notes: 'in-gel notes' };
      const sk = r.skippedPixelAnnos || [];
      if (sk.length) {
        toast(L(
          `新胶尺寸不同，已自动识别泳道并套用 ${r.appliedNames} 个泳道名${extraZh}；原图的${sk.map(k => SKIP_ZH[k]).join('、')}因位置不同未硬贴（Ctrl+Z 可撤销回原图）`,
          `New gel has different dimensions: auto-detected lanes and applied ${r.appliedNames} lane name${r.appliedNames === 1 ? '' : 's'}${extraEn}; pixel-bound ${sk.map(k => SKIP_EN[k]).join(', ')} were not copied (Ctrl+Z restores the previous gel)`
        ), 5600);
      } else {
        toast(L(
          `新胶尺寸不同，已自动识别泳道并套用 ${r.appliedNames} 个泳道名${extraZh}（Ctrl+Z 可撤销回原图）`,
          `New gel has different dimensions: auto-detected lanes and applied ${r.appliedNames} lane name${r.appliedNames === 1 ? '' : 's'}${extraEn} (Ctrl+Z restores the previous gel)`
        ), 4800);
      }
    }
    if (r.missingMarkerNames && r.missingMarkerNames.length) toast(L(`已删除的自定义 Marker 未套用：${r.missingMarkerNames.join('、')}`, `Deleted custom marker(s) not applied: ${r.missingMarkerNames.join(', ')}`), 5200);
    (App.loadWarnings || []).forEach(w => toast(w, 5200));
  }

  // files: FileList / array. A .gelfig opens a project; several images = several exposures.
  // Interactive UI entries (file pickers, window drop, trusted clipboard paste) pass mode = 'prompt'
  // so an already-annotated gel offers "Keep annotations & replace image" vs "Open as new gel", while
  // programmatic UI.load(files) calls default to 'new' without blocking headless automation.
  async function load(files, mode = 'new') {
    files = [...(files.length != null ? files : [files])];
    if (!files.length) return;
    const proj = files.find(f => /\.gelfig$/i.test(f.name));
    if (proj) return openProject(proj);
    if (mode === 'keep') return replaceWithAnnotations(files);
    if (mode === 'prompt' && S() && App.hasUserAnnotations()) {
      flushPending();
      const choice = await askReplaceChoice(files);
      if (!choice) return;
      if (choice === 'keep') return replaceWithAnnotations(files);
    }
    if (!await archiveCurrent()) return;
    // phones: very large camera photos are scaled to what a phone browser can draw (mobile.js)
    if (G.Mobile && G.Mobile.fitPhotos) files = await G.Mobile.fitPhotos(files);
    await App.load(files.length > 1 ? files : files[0]);
    if (!S()) return;
    const r = range(), n = r ? r[1] - r[0] + 1 : 0, nw = S().lanes.length, nm = S().markers.length;
    let msg = L(`识别完成：${nw} 个加样孔，出图 ${n} 条泳道` + (nm ? `，${nm} 个 Marker` : '，未找到 Marker'),
      `Detected ${nw} wells, ${n} lanes in the figure` + (nm ? `, ${nm} marker${nm > 1 ? 's' : ''}` : ', no marker found'));
    if (App.exposures) {
      const e = App.exposures[App.expIdx], c = (e.clipFrac * 100).toFixed(2);
      msg = L(`${App.exposures.length} 张曝光中自动选了 ${e.name}（过曝 ${c}%）。`, `Picked ${e.name} of ${App.exposures.length} exposures (${c}% saturated). `) + msg;
    }
    toast(msg, 4200);
    (App.loadWarnings || []).forEach(w => toast(w, 5200));
    if (App.ladderNotice) toast(App.ladderNotice, 5200);
    if (Math.abs(S().rotation) >= App.AUTO_ROT_LIMIT - 0.3) toast(L(`自动转正达到上限 ±${App.AUTO_ROT_LIMIT}°，请人工确认角度`, `Auto-straightening reached its ±${App.AUTO_ROT_LIMIT}° limit; please check the angle`), 5200);
  }
  async function openProject(f) {
    if (!await archiveCurrent()) return;
    try { App.busy(true, L('正在打开项目…', 'Opening project…')); await App.openProject(await f.arrayBuffer()); toast(L('项目已打开', 'Project opened')); }
    catch (e) { alert(L('打开项目失败：', 'Could not open the project: ') + e.message); } finally { App.busy(false); }
  }
  App.onDropFile = f => load([f], 'prompt');
  function bindFile(id, mode = 'prompt') { $(id).addEventListener('change', e => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) load(fs, mode); }); }
  bindFile('fileInput', 'prompt'); bindFile('fileInput2', 'new'); bindFile('fileInput3', 'prompt');
  bindFile('replaceImgInput', 'keep');
  $('projInput').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) openProject(f); });
  $('imgChip').onclick = () => $('fileInput').click();
  const demoFile = () => new File([G.Demo.encodeTiff16(G.Demo.makeGel())], 'demo_gel.tif', { type: 'image/tiff' });
  const demoProteinFile = () => new File([G.Demo.encodeTiff16(G.Demo.makeProteinGel())], 'demo_protein_gel.tif', { type: 'image/tiff' });
  $('btnDemo').onclick = () => load([demoFile()], 'new');
  // drop anywhere in the window
  let dragDepth = 0;
  window.addEventListener('dragenter', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { dragDepth++; document.body.classList.add('dragging'); } });
  window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) document.body.classList.remove('dragging'); });
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => {
    e.preventDefault(); dragDepth = 0; document.body.classList.remove('dragging');
    if (e.dataTransfer.files.length) load(e.dataTransfer.files, 'prompt');
  });
  // Paste an image straight into the drop zone (⌘V / Ctrl+V after a screenshot or "Copy image").
  // Text fields keep their normal paste; a copied project or plain text is left alone.
  function pasteName(f, i) {
    const ext = (f.type.split('/')[1] || 'png').replace('svg+xml', 'svg').replace('jpeg', 'jpg').replace('tiff', 'tif');
    const d = new Date(), p = n => String(n).padStart(2, '0');
    return `pasted_gel_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}${i ? '_' + (i + 1) : ''}.${ext}`;
  }
  window.addEventListener('paste', e => {
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    const dt = e.clipboardData;
    if (!dt) return;
    let files = [];
    for (const it of dt.items || []) {
      if (it.kind !== 'file' || !/^image\//.test(it.type)) continue;
      const f = it.getAsFile(); if (f) files.push(f);
    }
    // Safari exposes copied images only through files, and always with an empty type in some versions
    if (!files.length) files = [...(dt.files || [])].filter(f => /^(image\/|$)/.test(f.type));
    if (!files.length) return;
    e.preventDefault();
    load(files.map((f, i) => f.name ? f : new File([f], pasteName(f, i), { type: f.type || 'image/png' })), e.isTrusted ? 'prompt' : 'new');
    toast(L('已粘贴图片', 'Image pasted'));
  });

  /* ---------- draft restore (offered on the start screen) ---------- */
  async function offerDraft() {
    const d = await App.peekDraft();
    if (!d || S()) { $('draftBox').classList.add('hidden'); return; }
    $('draftName').textContent = d.projectName || d.name;
    $('draftTime').textContent = L('保存于 ', 'Saved ') + new Date(d.savedAt).toLocaleString(G.I18N.lang === 'en' ? 'en' : 'zh-CN');
    $('draftBox').classList.remove('hidden');
  }
  $('btnDraftRestore').onclick = async () => {
    try { App.busy(true, L('正在恢复…', 'Restoring…')); await App.restoreDraft(); toast(L('已恢复上次的进度', 'Restored your last session')); }
    catch (e) { alert(L('恢复失败：', 'Could not restore: ') + e.message); } finally { App.busy(false); }
  };
  $('btnDraftDrop').onclick = async () => {
    if (!confirm(L('删除这份本地缓存？已下载的项目文件不会删除。', 'Delete this local cache? Downloaded project files are kept.'))) return;
    try { await App.dropDraft(); $('draftBox').classList.add('hidden'); await offerDraft(); }
    catch (e) { toast(L('删除失败：', 'Could not delete: ') + e.message); }
  };

  /* ---------- exposures strip ---------- */
  function renderExposures() {
    const ex = App.exposures, box = $('expoStrip');
    if (!ex || ex.length < 2) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    const best = Math.max(...ex.map(e => e.score));
    box.innerHTML = ex.map((e, k) => {
      const sc = (e.score * 100).toFixed(0), c = (e.clipFrac * 100).toFixed(2);
      return `<button type="button" class="expo-item${k === App.expIdx ? ' on' : ''}" data-k="${k}" aria-pressed="${k === App.expIdx}" title="${esc(e.name)}\n${L(`评分 ${sc} · 信噪比 ${e.snr.toFixed(0)} · 过曝 ${c}%`, `score ${sc} · SNR ${e.snr.toFixed(0)} · saturated ${c}%`)}">
      <img src="${e.thumb}" alt="">
      ${e.score === best ? `<span class="best">${L('推荐', 'Best')}</span> · ` : ''}${L(`${sc} 分`, `score ${sc}`)}<br>
      <span class="${e.clipFrac > 0.0005 ? 'clip' : ''}">${L('过曝', 'sat.')} ${c}%</span></button>`;
    }).join('');
    box.querySelectorAll('.expo-item').forEach(el => el.onclick = async () => {
      const r = await App.switchExposure(+el.dataset.k);
      if (r.kept) toast(L(`已切换到 ${S().file.name}，标注全部保留`, `Switched to ${S().file.name}; all annotations kept`));
      else if (r.namesCarried) toast(L('这张尺寸不同，已重新识别；泳道名按顺序沿用，请核对', 'This image has a different size and was re-detected; lane names were carried over in order — please check'));
      else if (r.kept === false) toast(L('这张的构图与之前不同，已重新识别，标注未沿用', 'This image is framed differently and was re-detected; annotations were not carried over'), 4200);
    });
  }

  /* ---------- top bar ---------- */
  const flushEditors = () => { if (G.FigEdit) G.FigEdit.flush(); };
  function undoNow() { flushEditors(); App.undo(); }
  function redoNow() { flushEditors(); App.redo(); }
  let helpOpener = null;
  const visibleEl = el => !!el && el.isConnected && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  function restoresFocus(preferred, ids = []) {
    const cands = [preferred, ...ids.map(id => $(id)), isPhone() ? $('btnMore') : null];
    const t = cands.find(visibleEl) || null;
    if (t) t.focus({ preventScroll: true });
    return t;
  }
  function openHelp(trigger) {
    const active = document.activeElement;
    helpOpener = trigger || (active && active !== document.body ? active : $('btnHelp'));
    const dlg = $('helpDlg'), body = dlg.querySelector('.dlg-body');
    if (body) { body.setAttribute('role', 'dialog'); body.setAttribute('aria-modal', 'true'); body.setAttribute('aria-label', L('使用说明', 'Help')); }
    dlg.classList.remove('hidden');
    const first = dlg.querySelector('button'); if (first) first.focus({ preventScroll: true });
  }
  function closeHelp() {
    const dlg = $('helpDlg');
    if (dlg.classList.contains('hidden')) return;
    dlg.classList.add('hidden');
    restoresFocus(helpOpener, ['btnHelp', 'btnMore']);
    helpOpener = null;
  }
  $('btnUndo').onclick = undoNow;
  $('btnRedo').onclick = redoNow;
  $('btnHelp').onclick = () => openHelp($('btnHelp'));
  $('btnHelpClose').onclick = closeHelp;
  $('helpDlg').addEventListener('click', e => { if (e.target === $('helpDlg') && backdropClick(e)) closeHelp(); });
  $('helpDlg').addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === 'Escape') { e.preventDefault(); closeHelp(); return; }
    if (e.key === 'Tab') trapTab(e, $('helpDlg'));
  });
  // an open popover is built in the old language: finish it first
  $('btnLang').onclick = () => { if (G.FigEdit) G.FigEdit.closePop(); G.I18N.set(G.I18N.lang === 'en' ? 'zh' : 'en'); };
  G.I18N.onChange(() => {
    // toasts and open popovers are built in the previous language; never leave stale-language text around
    $('toasts').innerHTML = '';
    layoutOverlays();
    renderFavs(); renderExposures(); ladderStatus(); renderPresetCard();
    if (!$('presetDlg').classList.contains('hidden')) renderPresetLadders();
    if (pfSession && !$('preflightDlg').classList.contains('hidden')) renderPreflightSession();
    if (rcSession && !$('replaceChoiceDlg').classList.contains('hidden')) renderReplaceChoiceLead();
    if ($('reuseRecentMenu').open) renderReuseRecentMenu();
    if (S()) App.emit('change');
    else offerDraft();
  });
  const menuPairs = [];
  function syncMenus() {
    menuPairs.forEach(([btn, m]) => { $(btn).setAttribute('aria-expanded', $(m).classList.contains('hidden') ? 'false' : 'true'); });
  }
  function closeAllMenus(except) {
    document.querySelectorAll('.menu').forEach(x => { if (x.id !== except) x.classList.add('hidden'); });
    syncMenus();
  }
  function menu(btn, m) {
    menuPairs.push([btn, m]);
    $(btn).setAttribute('aria-haspopup', 'menu'); $(btn).setAttribute('aria-expanded', 'false');
    $(m).setAttribute('role', 'menu');
    $(btn).onclick = e => {
      e.stopPropagation();
      const willOpen = $(m).classList.contains('hidden');
      closeAllMenus(willOpen ? m : null);
      $(m).classList.toggle('hidden', !willOpen);
      syncMenus();
    };
  }
  menu('btnTplMenu', 'tplMenu'); menu('btnExportMenu', 'exportMenu');
  document.addEventListener('click', () => closeAllMenus());
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.isComposing) return;
    const open = [...document.querySelectorAll('.menu')].filter(x => !x.classList.contains('hidden'));
    if (!open.length) return;
    e.preventDefault(); e.stopPropagation();
    const pair = menuPairs.find(([, m]) => open.includes($(m)));
    closeAllMenus();
    if (pair) $(pair[0]).focus({ preventScroll: true });
  }, true);
  // File labels look like buttons; Enter / Space must open the picker just like a click.
  document.addEventListener('keydown', e => {
    if (e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const t = e.target;
    if (!t || !t.matches || !t.matches('label[role="button"], label[role="menuitem"]')) return;
    e.preventDefault();
    t.click();
  });
  let listPick = false;
  document.addEventListener('mousedown', e => { if (!(e.target.closest && e.target.closest('[data-pick]'))) listPick = false; }, true);
  window.addEventListener('keydown', e => {
    // a modal dialog or phone sheet owns the keyboard: never undo/edit the figure behind it.
    // The marker library, presets and marker chooser promise Ctrl/⌘+Z undo in their toasts, so undo
    // shortcuts still reach the figure there; every other shortcut and shortcut in other modals stays blocked.
    if (modalOpen() && e.key !== 'Escape') {
      const undoKey = (e.ctrlKey || e.metaKey) && /^(z|y)$/i.test(e.key || '');
      const okDialog = undoKey && e.target && e.target.closest && e.target.closest('#markerLibDlg, #presetDlg, #markerModelDlg');
      if (!okDialog) return;
    }
    const t = e.target, tag = (t.tagName || '').toLowerCase(), type = ((t.getAttribute && t.getAttribute('type')) || '').toLowerCase();
    const key = (e.key || '').toLowerCase();
    if ((e.ctrlKey || e.metaKey) && (key === 'z' || key === 'y')) {
      // Text fields keep their own undo; checkboxes, selects, sliders and empty search boxes use app undo.
      const typing = t.isContentEditable || tag === 'textarea'
        || (tag === 'input' && !/^(checkbox|radio|range|button|submit|file|search)$/.test(type))
        || (tag === 'input' && type === 'search' && t.value !== '');
      if (typing) return;
      e.preventDefault();
      if (key === 'y' || e.shiftKey) redoNow(); else undoNow();
      return;
    }
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || t.isContentEditable) return;
    // a lane picked by its number in the side list: Delete / ⌫ removes it, as on the image. Only that
    // explicit pick arms it — typing a lane name also selects the lane, and a stray ⌫ after finishing
    // the name must never delete it
    if ((e.key === 'Delete' || e.key === 'Backspace') && listPick && S() && App.selLane >= 0 && e.target !== $('editorBox')) {
      e.preventDefault();
      listPick = false;
      App.removeLane(App.selLane); App.selLane = -1; App.commit();
      toast(L('已删除泳道（Ctrl/⌘+Z 可撤销）', 'Lane deleted (Ctrl/⌘+Z to undo)'));
    }
    if (e.key === 'Escape') {
      if (pfSession && !$('preflightDlg').classList.contains('hidden')) { e.preventDefault(); pfSession.close(false); return; }
      if (!$('helpDlg').classList.contains('hidden')) { e.preventDefault(); closeHelp(); return; }
    }
  });
  const baseName = () => (S() ? S().file.name.replace(/\.[^.]+$/, '') : 'gel');
  $('dpiTop').addEventListener('change', done(e => { S().style.dpi = +e.target.value; }));
  const needImage = () => { if (S()) return false; toast(L('先打开一张凝胶图', 'Open a gel image first')); return true; };

  /* ---------- export (with pre-flight) ---------- */
  $('preflightOn').checked = App.prefs().preflight !== false;
  $('preflightOn').addEventListener('change', e => App.setPref('preflight', e.target.checked));
  async function runExportPPTX() {
    App.busy(true, L('正在生成可编辑 PPTX…', 'Building editable PPTX…'));
    try {
      await G.PPTX.exportFile(baseName() + '_figure.pptx');
      toast(L('已导出 PPTX：文字图形可编辑，选中图片 → 裁剪可调整显示范围', 'Exported PPTX: text and shapes are editable; select a picture → Crop to adjust its visible region'));
      G.dispatchEvent(new Event('gelfigure-figure-exported'));
    } catch (e) { alert(e.message); } finally { App.busy(false); }
  }
  let pfSession = null;
  function renderPreflightSession() {
    if (!pfSession || !S()) return;
    const items = App.preflight(pfSession.targetKind);
    const lab = { block: L('需处理', 'Fix'), warn: L('注意', 'Warning'), info: L('提示', 'Note') };
    const seriousItems = items.filter(i => i.level === 'block' || i.level === 'warn');
    const seriousLeft = seriousItems.length;
    // SVG / PPTX are fully usable when the only flag is the low raster DPI of the embedded gel:
    // offer the optional 300 dpi print-width shortcut without framing it as "problems" / "Export anyway".
    const advisoryOnly = seriousLeft > 0 && seriousItems.every(i => i.code === 'lowDpi' && !i.altPptx);
    $('pfLead').textContent = advisoryOnly
      ? L('可以直接导出；如需按期刊 300 dpi 印刷，可选做下面的调整：', 'Ready to export directly; if you need 300 dpi journal print, apply the optional adjustment below:')
      : seriousLeft
        ? L(`发现 ${seriousLeft} 项可能影响成图清晰度或期刊规范的问题，可一键处理后继续：`, `Found ${seriousLeft} item${seriousLeft > 1 ? 's' : ''} that may affect figure sharpness or journal compliance:`)
        : L('主要问题已修正完毕，可直接继续导出。', 'All flagged issues have been resolved — ready to export.');
    const fixedHtml = pfSession.fixed.map(fn => `<div class="pf-item is-fixed"><span class="lv fixed">${L('已修正', 'Fixed')}</span><div class="pf-content"><span class="tx">${esc(fn())}</span></div></div>`).join('');
    const itemsHtml = items.map((it, k) => {
      const actions = [];
      if (it.fix) actions.push(`<button type="button" class="btn sm pf-fix-btn" data-fix="${k}">${esc(it.fix.label)}</button>`);
      if (it.altPptx && pfSession.targetKind !== 'pptx') actions.push(`<button type="button" class="btn sm pf-pptx-btn" data-pf-pptx="${k}">${L('改导可编辑 PPTX', 'Export editable PPTX')}</button>`);
      return `<div class="pf-item is-${it.level}"><span class="lv ${it.level}">${lab[it.level]}</span><div class="pf-content"><span class="tx">${esc(it.text)}</span>${actions.length ? `<div class="pf-item-actions">${actions.join('')}</div>` : ''}</div></div>`;
    }).join('');
    const box = $('pfList');
    box.innerHTML = fixedHtml + itemsHtml;
    const goZh = seriousLeft && !advisoryOnly ? '仍然导出' : '继续导出', goEn = seriousLeft && !advisoryOnly ? 'Export anyway' : 'Export now';
    $('pfGo').setAttribute('data-zh', goZh);
    $('pfGo').setAttribute('data-en', goEn);
    $('pfGo').textContent = L(goZh, goEn);
    box.querySelectorAll('[data-fix]').forEach(b => b.onclick = () => {
      const it = items[+b.dataset.fix];
      if (!it || !it.fix) return;
      const fallbackText = it.text;
      const doneFn = typeof it.fix.doneLabel === 'function' ? it.fix.doneLabel : () => fallbackText;
      it.fix.run();
      // only claim "Fixed" when the same issue really disappeared from the fresh check
      const still = App.preflight(pfSession.targetKind).some(x => x.code === it.code && (x.level === 'block' || x.level === 'warn'));
      if (!still) pfSession.fixed.push(doneFn);
      App.commit();
      renderPreflightSession();
      const again = $('pfList').querySelector('[data-fix],[data-pf-pptx]');
      (again || $('pfGo'))?.focus({ preventScroll: true });
    });
    box.querySelectorAll('[data-pf-pptx]').forEach(b => b.onclick = () => {
      if (!pfSession) return;
      if (pfSession.targetKind === 'pptx') pfSession.close(true);
      else { pfSession.close(false); runExportPPTX(); }
    });
  }
  // resolves true = go ahead, false = user went back to fix (or switched to PPTX)
  function preflight(targetKind = 'png') {
    const kind = targetKind === 'tiff' || targetKind === 'svg' || targetKind === 'pptx' ? targetKind : 'png';
    return new Promise(resolve => {
      if (App.prefs().preflight === false) return resolve(true);
      const items = App.preflight(kind), serious = items.filter(i => i.level === 'block' || i.level === 'warn');
      if (!serious.length) return resolve(true);
      if (pfSession) pfSession.close(false);
      const opener = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
      const close = ok => {
        if (!pfSession) return;
        const o = pfSession.opener;
        pfSession = null;
        $('preflightDlg').classList.add('hidden');
        if ($('pfOff').checked) { App.setPref('preflight', false); $('preflightOn').checked = false; }
        const target = o && o.isConnected && o.getClientRects().length
          ? o
          : [$('btnExportMenu'), $('btnPNG')].find(b => b && b.isConnected && b.getClientRects().length);
        target?.focus({ preventScroll: true });
        resolve(ok);
      };
      pfSession = { targetKind: kind, fixed: [], close, opener };
      $('pfOff').checked = false;
      renderPreflightSession();
      $('preflightDlg').classList.remove('hidden');
      $('pfBack').onclick = () => close(false);
      $('pfGo').onclick = () => close(true);
      if ($('pfClose')) $('pfClose').onclick = () => close(false);
      const firstAction = $('pfList').querySelector('[data-fix],[data-pf-pptx]') || $('pfBack');
      firstAction?.focus({ preventScroll: true });
    });
  }
  $('preflightDlg').addEventListener('click', e => { if (e.target === $('preflightDlg') && pfSession && backdropClick(e)) pfSession.close(false); });
  $('preflightDlg').addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (e.key === 'Escape' && pfSession) { e.preventDefault(); e.stopPropagation(); pfSession.close(false); return; }
    if (e.key === 'Tab') trapTab(e, $('preflightDlg'));
  });
  async function exportRaster(kind) {
    if (needImage()) return;
    if (!(await preflight(kind))) return;
    App.busy(true, L('正在导出…', 'Exporting…'));
    try {
      const f = App.buildFigure(false), dpi = S().style.dpi, eff = Math.round(App.effectiveDpi()), fmt = kind === 'tiff' ? 'TIFF' : 'PNG';
      if (kind === 'tiff') await G.Export.exportTIFF(f.svg, f.w, f.h, dpi, `${baseName()}_figure_${dpi}dpi.tif`, S());
      else await G.Export.exportPNG(f.svg, f.w, f.h, dpi, `${baseName()}_figure_${dpi}dpi.png`, S());
      const msg = eff < 300
        ? L(`已导出 ${fmt}：文字线条为 ${dpi} dpi，原胶当前宽度下为 ${eff} dpi（若显糊可缩窄胶宽或改导 PPTX）`, `Exported ${fmt}: text & lines at ${dpi} dpi, gel at ${eff} dpi (shrink gel width or export PPTX if soft)`)
        : eff < dpi
          ? L(`已导出 ${dpi} dpi ${fmt}（文字线条 ${dpi} dpi；原胶 ${eff} dpi，满足 300 dpi 投稿要求）`, `Exported ${dpi} dpi ${fmt} (text & lines ${dpi} dpi; gel ${eff} dpi, meets 300 dpi standard)`)
          : L(`已导出 ${dpi} dpi ${fmt}`, `Exported ${dpi} dpi ${fmt}`);
      toast(msg, eff < dpi ? 3800 : 2600);
      G.dispatchEvent(new Event('gelfigure-figure-exported'));
    } catch (e) { alert(e.message); } finally { App.busy(false); }
  }
  $('btnPNG').onclick = () => exportRaster('png');
  $('btnTIFF').onclick = () => exportRaster('tiff');
  $('btnPPTX').onclick = async () => {
    if (needImage() || !(await preflight('pptx'))) return;
    await runExportPPTX();
  };
  $('btnSVG').onclick = async () => { if (needImage() || !(await preflight('svg'))) return; G.Export.exportSVG(App.buildFigure(false).svg, baseName() + '_figure.svg'); toast(L('已导出 SVG', 'Exported SVG'));G.dispatchEvent(new Event('gelfigure-figure-exported')); };
  $('btnUncropped').onclick = () => { if (needImage()) return; App.renderFull(); G.Export.exportUncropped(S(), App.fullCanvas, baseName() + '_uncropped_same-processing.png'); toast(L('已导出未裁切图（与成图同处理）', 'Exported the uncropped image (same processing as the figure)')); };
  $('btnOriginal').onclick = () => { if (needImage()) return; G.Export.exportOriginal(S(), App.srcBuffer); toast(L('已导出原始文件', 'Exported the original file') + ' (SHA-256 ' + S().file.sha256.slice(0, 12) + '…)'); };
  $('btnLog').onclick = () => { if (needImage()) return; G.Export.download(new Blob([JSON.stringify(G.Export.processingLog(S()), null, 2)], { type: 'application/json' }), baseName() + '_processing_log.json'); toast(L('已导出处理记录（JSON）：含原图、旋转、裁切与全部标注操作', 'Exported the processing log (JSON): source, rotation, crop and every annotation action')); };

  /* ---------- project / style files ---------- */
  $('btnSaveProj').onclick = async () => {
    if (needImage()) return;
    const b = await App.projectBlob();
    G.Export.download(b, baseName() + '.gelfig');
    toast(L('项目已保存（含原图，可在其他电脑打开继续编辑）', 'Project saved (includes the original image; continue on any computer)'));
  };
  $('btnSaveTpl').onclick = () => { if (!needImage()) G.Export.download(new Blob([JSON.stringify(App.template(), null, 2)], { type: 'application/json' }), baseName() + '_style.json'); };
  $('tplInput').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f || needImage()) return;
    try {
      let t;
      try { t = JSON.parse(await f.text()); }
      catch (_) { throw new Error(L('样式文件内容损坏或不是有效的样式文件', 'The style file is damaged or not a valid style file')); }
      const chk = App.checkTemplate(t), a = chk.templateLanes, b = chk.figureLanes;
      const notes = [];
      if (chk.gelTypeMismatch) {
        notes.push(L(
          `这份样式保存自${chk.wantGelType === 'protein' ? '蛋白胶' : 'DNA 胶'}，当前是${chk.currentGelType === 'protein' ? '蛋白胶' : 'DNA 胶'}：套用后会切换胶类型，现有 Marker 型号、单位与条带位置也会按新类型重新匹配。`,
          `This style was saved on a ${chk.wantGelType === 'protein' ? 'protein' : 'DNA'} gel but the current gel is ${chk.currentGelType === 'protein' ? 'protein' : 'DNA'}: applying switches the gel type and re-matches existing marker models, units and bands.`));
      }
      if (chk.unplacedLanes > 0) {
        notes.push(L(
          `样式有 ${a} 条泳道，当前出图范围只有 ${chk.placedLanes} 条可用：只能套用前 ${chk.placedLanes} 条，其余 ${chk.unplacedLanes} 条不会折叠到最后一孔，出图范围保持不变。`,
          `The style has ${a} lanes but the current figure range only has ${chk.placedLanes} available: the first ${chk.placedLanes} will be applied; the remaining ${chk.unplacedLanes} are ignored instead of being folded onto the last lane, and the figure range stays unchanged.`));
      } else if (a && a !== b) {
        notes.push(L(
          `样式有 ${a} 条泳道，当前出图范围是 ${b} 条。套用后会从当前第一条泳道起按顺序对应，并把出图范围调整为 ${a} 条。`,
          `The style has ${a} lanes; the figure currently shows ${b}. Names are applied in order from the first lane and the figure range is set to ${a} lanes.`));
      }
      if (notes.length) {
        notes.push(L('另注：样式不包含区域放大框。', 'Note: styles do not include region boxes.'));
        if (!confirm(notes.join('\n\n') + '\n\n' + L('继续套用吗？', 'Apply the style?'))) return;
      }
      const r = App.applyTemplate(t);
      const extras = [];
      if (r.importedLadders.length) extras.push(L(`导入自定义 Ladder：${list(r.importedLadders)}`, `imported custom ladders: ${list(r.importedLadders)}`));
      if (r.gelTypeChanged) extras.push(L('胶类型已切换', 'gel type switched'));
      if (r.unplacedLanes) extras.push(L(`${r.unplacedLanes} 条超出可用泳道未套用`, `${r.unplacedLanes} lane${r.unplacedLanes > 1 ? 's' : ''} beyond the available wells not applied`));
      if (r.ignoredGroups) extras.push(L(`${r.ignoredGroups} 个分组超出可用泳道未套用`, `${r.ignoredGroups} group${r.ignoredGroups > 1 ? 's' : ''} beyond the available lanes not applied`));
      toast(L('样式已套用', 'Style applied') + (extras.length ? L('，', '; ') + extras.join(L('；', '; ')) : ''), 4600);
    } catch (err) { alert(L('样式载入失败：', 'Could not apply the style: ') + err.message); }
  });
  $('btnResetAll').onclick = () => {
    if (needImage()) return;
    if (!confirm(L('重置整图：旋转、裁切、泳道、Marker、名称、分组、箭头、版式全部回到刚导入时的样子。\n此操作会清空撤销记录。继续吗？',
      'Reset everything: rotation, crop, lanes, markers, names, groups, arrows and layout go back to how they were right after import.\nThis clears the undo history. Continue?'))) return;
    App.resetAll(); G.Editor.fitCrop(); toast(L('已回到导入时的状态', 'Back to the state after import'));
  };

  /* ---------- 1 image ---------- */
  document.querySelectorAll('#gelSeg button').forEach(b => b.onclick = done(() => {
    if (b.dataset.gel === App.gelKind()) return;
    const kind = b.dataset.gel;
    App.setGelType(kind);
    toast(kind === 'protein'
      ? L('已切换为蛋白胶模式：Marker 单位为 kDa，Ladder 库和匹配容差都换成了蛋白胶的', 'Switched to protein mode: kDa marker units, protein ladder library and tolerances')
      : L('已切换为 DNA 胶模式：Marker 单位为 bp', 'Switched to DNA mode: marker units in bp'));
  }));
  $('invChk').addEventListener('change', done(e => { S().levels.invert = e.target.checked; App.invertInherited = false; }));
  $('displayModeSeg').addEventListener('click', done(e => {
    const b = e.target.closest('[data-display]');
    if (b && !b.disabled) App.setDisplayMode(b.dataset.display);
  }));
  $('lvBlack').addEventListener('input', live(e => { S().levels.black = Math.min(fromSlider(+e.target.value), S().levels.white - 0.0005); $('lvBlackV').textContent = pct(S().levels.black); drawHisto(); updateClipLine(); }));
  $('lvWhite').addEventListener('input', live(e => { S().levels.white = Math.max(fromSlider(+e.target.value), S().levels.black + 0.0005); $('lvWhiteV').textContent = pct(S().levels.white); drawHisto(); updateClipLine(); }));
  $('lvBlack').addEventListener('change', done()); $('lvWhite').addEventListener('change', done());
  // rotation: live while dragging (annotations follow), one commit + band re-check when released
  $('rot').addEventListener('input', live(e => { App.setRotation(+e.target.value); $('rotNum').value = S().rotation; $('rotV').textContent = S().rotation + '°'; G.Editor.setGrid(true); }));
  function commitRotation() {
    G.Editor.setGrid($('showGrid').checked);
    App.afterRotation(); App.commit();
    const d = S().rotation;
    if (Math.abs(d) > App.AUTO_ROT_LIMIT) toast(L(`旋转 ${d}°：角度较大，图像四角会被裁掉或拉伸，请确认裁切框只框住胶块内部`, `Rotation ${d}°: at large angles the image corners are cut off; make sure the crop box stays inside the gel`), 4200);
  }
  $('rot').addEventListener('change', () => { if (S()) commitRotation(); });
  $('rotNum').addEventListener('change', e => { if (!S()) return; App.setRotation(+e.target.value || 0); commitRotation(); });
  $('rotMinus').onclick = () => { if (!S()) return; App.setRotation(S().rotation - 0.5); commitRotation(); };
  $('rotPlus').onclick = () => { if (!S()) return; App.setRotation(S().rotation + 0.5); commitRotation(); };
  // orientation: flips carry all annotations; quarter turns re-detect and keep names in order
  function applyOrient(next, what) {
    if (!S()) return;
    const r = App.setOrient(next);
    if (!r.ok || r.same) return;
    if (r.redetected) {
      const un = r.unplaced || {};
      const lostZh = [], lostEn = [];
      if (un.arrows) { lostZh.push(`${un.arrows} 个箭头`); lostEn.push(`${un.arrows} arrow${un.arrows > 1 ? 's' : ''}`); }
      if (un.brackets) { lostZh.push(`${un.brackets} 个括号`); lostEn.push(`${un.brackets} bracket${un.brackets > 1 ? 's' : ''}`); }
      if (un.boxes) { lostZh.push(`${un.boxes} 个区域框`); lostEn.push(`${un.boxes} region box${un.boxes > 1 ? 'es' : ''}`); }
      const lostZhTxt = lostZh.length ? `；${lostZh.join('、')}已移除（Ctrl+Z 可撤销）` : '';
      const lostEnTxt = lostEn.length ? `; removed ${lostEn.join(', ')} (Ctrl+Z undoes)` : '';
      const msg = r.lanesAfter === r.lanesBefore
        ? L(`${what}：已重新识别泳道并保留泳道名${lostZhTxt}`, `${what}: lanes re-detected, names kept${lostEnTxt}`)
        : L(`${what}：识别到 ${r.lanesAfter} 条泳道（原 ${r.lanesBefore} 条），已按顺序保留前 ${Math.min(r.lanesAfter, r.lanesBefore)} 个泳道名${lostZhTxt}`, `${what}: ${r.lanesAfter} lanes detected (was ${r.lanesBefore}); kept first ${Math.min(r.lanesAfter, r.lanesBefore)} names${lostEnTxt}`);
      toast(msg, 4600);
    } else {
      const st = S();
      const hasAnnos = [st.groups, st.conditions, st.arrows, st.boxes, st.brackets, st.labels, st.notes].some(a => a && a.length);
      toast(hasAnnos
        ? L(`${what}：已有标注已随图调整`, `${what}: annotations adjusted with the image`)
        : L(`${what}`, `${what}`), 2600);
    }
    requestAnimationFrame(() => G.Editor.resize());
  }
  $('btnRotCW').onclick = () => applyOrient({ r: 90, f: 0 }, L('顺时针 90°', 'Rotated 90° clockwise'));
  $('btnRotCCW').onclick = () => applyOrient({ r: 270, f: 0 }, L('逆时针 90°', 'Rotated 90° anticlockwise'));
  $('btnFlipH').onclick = () => applyOrient({ r: 0, f: 1 }, L('水平翻转', 'Mirrored left to right'));
  $('btnFlipV').onclick = () => applyOrient({ r: 180, f: 1 }, L('垂直翻转', 'Mirrored top to bottom'));
  let straightenRequest=0;
  $('btnDeskew').onclick = () => {
    if (!S()) return;
    const state=S(),request=++straightenRequest,busyLabel=L('正在检测角度…','Measuring the angle…');
    App.busy(true,busyLabel);
    setTimeout(() => {
      try {
        if(S()!==state)return;
        const a=App.autoDeskew();App.afterRotation();App.commit();
        toast(Math.abs(a)>=App.AUTO_ROT_LIMIT-.3
          ? L(`自动转正到达上限 ${a}°，可能还没转正，请手动确认`,`Auto-straightening hit its limit at ${a}°; the gel may still be tilted — please check`)
          : L(`已转正为 ${a}°（标注已随图转动）`,`Straightened to ${a}° (annotations rotated with the image)`),3600);
      } finally {
        // A canceled request still owns its waiting screen, but must not dismiss a newer image load.
        if(request===straightenRequest&&$('busyText').textContent===busyLabel)App.busy(false);
      }
    },20);
  };
  $('btnResetRot').onclick = () => { if (!S()) return; App.resetRotation(); App.commit(); toast(L(`已回到自动角度 ${S().rotation}°`, `Back to the automatic angle ${S().rotation}°`)); };
  $('showGrid').addEventListener('change', e => { G.Editor.setGrid(e.target.checked); });
  function clearImageGrid(){ $('showGrid').checked=false;G.Editor.setGrid(false); }
  $('rotationFine').addEventListener('toggle',()=>{if(!$('rotationFine').open)clearImageGrid();});
  $('btnResetLv').onclick = done(() => { App.resetLevels(); toast(L('对比度已重置（Ctrl+Z 可撤销）', 'Contrast reset (Ctrl+Z to undo)')); });
  $('btnAutoLv').onclick = done(() => App.autoLevels());
  function updateClipLine() {
    if (!S()) return;
    const k = App.clipStats(), bc = App.bandClipFrac();
    const p = v => (v * 100).toFixed(v < 0.001 ? 3 : 2) + '%';
    $('clipLine').innerHTML = `${L('相机过曝', 'Camera saturation')} <span class="${k.sensorFrac > 0.0005 ? 'bad' : 'ok'}">${p(k.sensorFrac)}</span> · ${L('色阶削顶', 'Contrast clipping')} <span class="${bc > 0.001 ? 'bad' : 'ok'}">${p(bc)}</span>`;
    $('clipLine').title = L(`裁切区 ${k.n} 像素中：相机饱和 ${k.sensor}；被对比度压成纯白/纯黑：亮端 ${k.high}、暗端 ${k.low}`,
      `Of ${k.n} pixels in the crop: ${k.sensor} saturated by the camera; clipped by the contrast setting: ${k.high} bright, ${k.low} dark`);
  }
  $('showSat').addEventListener('change', () => G.Editor.draw());
  $('gammaUnlock').addEventListener('change', e => {
    $('gamma').disabled = !e.target.checked;
    if (!e.target.checked && S()) { S().levels.gamma = 1; App.commit(); }
  });
  $('gamma').addEventListener('change', done(e => { S().levels.gamma = E.clamp(+e.target.value || 1, 0.2, 5); }));

  /* ---------- 2 lane alignment ---------- */
  $('btnAutoLanes').onclick = done(() => { App.autoLanes(); App.detectMarkersInCrop(); toast(L('已重新识别泳道和 Marker，请核对', 'Lanes and markers re-detected; please check')); });
  $('btnRedetectCrop').onclick = done(() => {
    const r = App.redetectCrop();
    toast(r.lanes ? L(`框内识别出 ${r.lanes} 条泳道、${r.markers} 个 Marker；请核对`, `Detected ${r.lanes} lanes and ${r.markers} markers inside the crop; please check`) : L('框内没识别到泳道，请调整红框或填写条数', 'No lanes detected; adjust the crop or enter the count'));
  });
  let gridFieldDirty = false;
  function setGridCount(n) {
    if (!S()) return;
    gridFieldDirty = false;
    const st = S(), field = $('cropLaneN'), curR = App.laneRange(), cur = curR ? curR[1] - curR[0] + 1 : 1;
    if (!Number.isFinite(n) || n < 1) { field.value = cur; return; }
    let want = Math.round(n), clamped = false;
    if (want > 60) { want = 60; clamped = true; }
    if (want < 1) { want = 1; clamped = true; }
    // Entering the same number still confirms/prunes lanes detected outside the crop; skip only when
    // there is nothing outside and no limit message to show.
    if (want === cur && st.lanes.length === cur) {
      field.value = cur;
      if (clamped) toast(L('每条胶最多按 60 条泳道排布，当前已是上限', 'The figure supports up to 60 lanes per gel; already at the limit'), 3800);
      return;
    }
    if (clamped) toast(L(`每条胶最多按 60 条泳道排布，已按 60 条处理（Ctrl+Z 可撤销）`, `The figure supports up to 60 lanes per gel; using 60 (Ctrl+Z undoes)`), 4200);
    G.FigEdit && G.FigEdit.flush();
    const res = App.setCropLaneCount(want); App.commit();
    const afterR = App.laneRange();
    field.value = afterR ? afterR[1] - afterR[0] + 1 : want;
    if (res.removedMarkers) toast(L('已移除框外或不再保留的 Marker，Ctrl/⌘+Z 可撤销', 'Markers outside the corrected lane set were removed; Ctrl/⌘+Z undoes it'));
  }
  $('cropLaneN').addEventListener('input', () => { gridFieldDirty = true; });
  $('cropLaneN').addEventListener('change', e => setGridCount(+e.target.value));
  $('cropLaneN').addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    setGridCount(+e.target.value);
    e.target.value = $('cropLaneN').value;
  });
  $('laneCountMinus').onclick = () => setGridCount(Math.max(1, +$('cropLaneN').value - 1));
  $('laneCountPlus').onclick = () => setGridCount(Math.min(60, +$('cropLaneN').value + 1));
  function gridLabels() {
    $('laneCountMinus').setAttribute('aria-label', L('减少一条泳道', 'One fewer lane'));
    $('laneCountPlus').setAttribute('aria-label', L('增加一条泳道', 'One more lane'));
    $('figureTools').setAttribute('aria-label', L('成图编辑', 'Figure editing'));
  }
  gridLabels(); G.I18N.onChange(gridLabels);
  $('laneLinked').onchange = done(e => { S().laneLinked = e.target.checked; if (e.target.checked) App.resizeLaneGrid(+$('cropLaneN').value); });

  // empty lanes inside the range: suggest cutting them (never done silently)
  const ignoredEmpty = new Set();
  function updateEmptyBar() {
    const st = S(), empt = App.emptyLanes().filter(i => !ignoredEmpty.has(st.file.sha256 + ':' + i));
    $('emptyBar').classList.toggle('hidden', !empt.length);
    if (!empt.length) return;
    const wells = list(empt.map(i => i + 1));
    $('emptyText').innerHTML = L(`孔 <b>${wells}</b> 看起来是空泳道（几乎没有条带）。剪除后会自动加拼接间隙，并在处理记录里注明。`,
      `Well${empt.length > 1 ? 's' : ''} <b>${wells}</b> look${empt.length > 1 ? '' : 's'} empty (almost no bands). Removing adds a splice gap and is recorded in the processing log.`);
    $('btnCutEmpty').onclick = done(() => { empt.forEach(i => App.setLaneHidden(i, true, 'empty lane (suggested, user confirmed)')); toast(L(`已剪除 ${empt.length} 条空泳道（Ctrl+Z 可撤销）`, `Removed ${empt.length} empty lane${empt.length > 1 ? 's' : ''} (Ctrl+Z to undo)`)); });
    $('btnIgnoreEmpty').onclick = () => { empt.forEach(i => ignoredEmpty.add(st.file.sha256 + ':' + i)); updateEmptyBar(); };
  }
  // cutting a marker lane removes the size reference: always ask
  function toggleLaneHidden(i, hidden) {
    if (hidden && isMarkerLane(i) && !confirm(L(`孔 ${i + 1} 是 Marker 泳道，剪除后成图上就没有分子量参照了。确定剪除吗？`, `Well ${i + 1} is a marker lane; removing it leaves the figure without a size reference. Remove it anyway?`))) return false;
    App.setLaneHidden(i, hidden, 'manual');
    return true;
  }
  App.toggleLaneHidden = toggleLaneHidden;
  $('spliceGap').addEventListener('input', live(e => { S().style.spliceGapPt = +e.target.value; $('spliceGapV').textContent = e.target.value + ' pt'; }));
  $('spliceGap').addEventListener('change', done());
  document.querySelectorAll('#spliceSeg button').forEach(b => b.onclick = done(() => { S().style.spliceStyle = b.dataset.sp; }));
  // the splice settings only mean something once a lane in the figure has been cut out
  function updateSpliceBox() {
    const st = S(), r = range(), y = st.style;
    const cut = r ? st.lanes.slice(r[0], r[1] + 1).some(l => l.hidden) : false;
    $('spliceBox').classList.toggle('hidden', !cut);
    document.querySelectorAll('#spliceSeg button').forEach(b => b.classList.toggle('on', b.dataset.sp === (y.spliceStyle || 'gap')));
    $('spliceGapRow').classList.toggle('hidden', y.spliceStyle === 'line');
    $('spliceGap').value = y.spliceGapPt != null ? y.spliceGapPt : 1.5; $('spliceGapV').textContent = $('spliceGap').value + ' pt';
  }

  /* ---------- 3 names (bulk & reuse recent project) ---------- */
  function prefillBulkNames() {
    if (!S()) return;
    const lanes = figLanes();
    $('laneBulk').value = lanes.map(li => String(S().lanes[li].name || '').replace(/\n/g, ' ↵ ')).join('\n');
    $('laneBulk').rows = Math.min(12, Math.max(3, lanes.length || 4));
  }
  function applyBulk() {
    if (!S()) return;
    const raw = $('laneBulk').value.replace(/\r/g, '');
    let lanes = figLanes();
    if (!lanes.length) return;
    const singleLine = raw.replace(/\n+$/, '');
    const firstEsc = String(S().lanes[lanes[0]].name || '').replace(/\n/g, ' ↵ ');
    let isFullList = false, names;
    if (!raw.trim()) {
      if (!lanes.some(li => S().lanes[li].name)) return;
      isFullList = true;
      names = lanes.map(() => '');
    } else if (raw.includes('\t')) {
      names = singleLine.split(/\t|\n/).map(s => s.replace(/\s*↵\s*/g, '\n').trim());
    } else if (!singleLine.includes('\n') && /[,，;；]/.test(singleLine) && !(raw.endsWith('\n') && lanes.length === 2 && singleLine === firstEsc)) {
      names = singleLine.split(/[,，;；]/).map(s => s.replace(/\s*↵\s*/g, '\n').trim());
    } else if (raw.includes('\n')) {
      isFullList = true;
      names = singleLine.split('\n').map(s => s.replace(/\s*↵\s*/g, '\n').trim());
    } else {
      names = [singleLine.replace(/\s*↵\s*/g, '\n').trim()];
    }
    // more names than lanes in the figure: widen the range to the right, as far as the gel allows
    let truncated = 0;
    if (names.length > lanes.length) {
      const r = range(), extra = names.length - lanes.length;
      const room = r ? Math.max(0, S().lanes.length - (r[1] + 1)) : 0;
      const add = Math.min(extra, room);
      if (r && add > 0) {
        App.setLaneRange(r[0], r[1] + add); lanes = figLanes();
        toast(L(`名称有 ${names.length} 个，出图范围已向右扩展 ${add} 孔`, `${names.length} names given: the figure range was extended by ${add} well${add > 1 ? 's' : ''} to the right`));
      }
      if (names.length > lanes.length) truncated = names.length - lanes.length;
    }
    const markerSet = new Set((S().markers || []).map(m => m.lane));
    const toRemember = [];
    let changed = false, namedCount = 0;
    lanes.forEach((li, k) => {
      if (!isFullList && k >= names.length) { if (S().lanes[li].name) namedCount++; return; }
      const next = k < names.length ? names[k] : '';
      const lane = S().lanes[li], prev = String(lane.name || '');
      if (next) namedCount++;
      if (next === prev) return; // preserve untouched lane's nameRuns and nameStyle
      changed = true;
      lane.name = next;
      delete lane.nameRuns;
      if (next && !(next === 'M' && markerSet.has(li))) toRemember.push(next);
    });
    if (toRemember.length) App.rememberLaneNames(toRemember);
    if (changed) App.commit();
    prefillBulkNames();
    const extraDropped = truncated ? L(`；超出可用泳道的 ${truncated} 个名称未写入`, `; ${truncated} extra name${truncated > 1 ? 's' : ''} beyond the available lanes were ignored`) : '';
    const extraDroppedEn = truncated ? `; ${truncated} extra name${truncated > 1 ? 's' : ''} beyond the available lanes were ignored` : '';
    toast(L(`已更新泳道名（当前共 ${namedCount} 个命名泳道${extraDropped}）`, `Updated lane names (${namedCount} named${extraDroppedEn})`), truncated ? 4600 : 3000);
  }
  function syncBulkBoxLayout() {
    if (S()) requestAnimationFrame(() => { if (S()) updatePreview(); });
  }
  $('btnEditNames').onclick = () => {
    if (!S()) return;
    if (G.Mobile && isPhone()) G.Mobile.setView('fig');
    const lanes = figLanes(), i = lanes.find(i => !S().lanes[i].name.trim()) ?? lanes[0];
    if (i != null) G.FigEdit.openEd('lane', i);
  };
  $('btnBulkNames').onclick = () => {
    if (!S()) return;
    flushPending();
    const opening = $('figureNames').classList.contains('hidden');
    $('figureNames').classList.toggle('hidden', !opening);
    if (opening) { prefillBulkNames(); $('laneBulk').focus(); }
    syncBulkBoxLayout();
  };
  const closeBulkAndFocus = () => { $('figureNames').classList.add('hidden'); syncBulkBoxLayout(); if (S()) $('btnBulkNames')?.focus({ preventScroll: true }); };
  $('btnBulkClose').onclick = closeBulkAndFocus;
  $('btnBulkApply').onclick = () => { if (S()) { applyBulk(); closeBulkAndFocus(); } };
  $('btnBulkCopy').onclick = async () => {
    if (!S()) return;
    const text = $('laneBulk').value || figLanes().map(li => S().lanes[li].name || '').join('\n');
    let ok = false;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try { await navigator.clipboard.writeText(text); ok = true; } catch (_) {}
    }
    if (!ok) {
      try { $('laneBulk').focus(); $('laneBulk').select(); ok = document.execCommand('copy'); } catch (_) {}
    }
    toast(ok ? L('已复制当前泳道名', 'Copied current lane names') : L('请全选文本框后按 Ctrl/⌘+C 复制', 'Select all and press Ctrl/⌘+C to copy'));
  };

  let reuseToken = 0;
  async function renderReuseRecentMenu() {
    const host = $('reuseRecentList');
    if (!host) return;
    const token = ++reuseToken;
    host.innerHTML = `<div class="reuse-empty">${L('正在读取最近项目…', 'Reading recent projects…')}</div>`;
    const res = await (App.listRecentAnnotations ? App.listRecentAnnotations(12) : Promise.resolve({ unavailable: true, items: [] }));
    if (token !== reuseToken) return;
    if (res.unavailable) {
      host.innerHTML = `<div class="reuse-empty">${L('当前浏览器限制了本地缓存（如无痕模式），暂时无法读取历史项目。您仍可通过顶部“文件 → 载入样式”复用已保存的标注文件。', 'Local browser history is unavailable (e.g. private browsing). You can still reuse saved annotations via File → Apply style.')}</div>`;
      placeFigureMenusSoon();
      return;
    }
    if (!res.items.length) {
      host.innerHTML = `<div class="reuse-empty">${L('还没有可复用的历史项目标注。填好一张胶图的泳道名后会自动记录，下次做新胶点这里即可一键套用。', 'No recent annotated projects yet. Once you label a gel, it is cached automatically and can be reused here in one click.')}</div>`;
      placeFigureMenusSoon();
      return;
    }
    const fmtTime = ts => {
      if (!Number.isFinite(ts)) return '';
      const d = new Date(ts);
      return d.toLocaleDateString(G.I18N.lang === 'en' ? 'en' : 'zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    };
    host.innerHTML = res.items.map(it => {
      const preview = it.previewNames.length
        ? it.previewNames.join(' · ') + (it.namedCount > it.previewNames.length ? ` … (+${it.namedCount - it.previewNames.length})` : '')
        : L('无泳道名（含分组/条件/Marker 设置）', 'No lane names (groups / conditions / marker)');
      const tags = [
        it.gelType === 'protein' ? L('蛋白胶', 'Protein') : L('DNA 胶', 'DNA'),
        L(`${it.laneCount} 道`, `${it.laneCount} lanes`)
      ];
      if (it.groupCount) tags.push(L(`${it.groupCount} 个分组`, `${it.groupCount} group${it.groupCount > 1 ? 's' : ''}`));
      if (it.condCount) tags.push(L(`${it.condCount} 行条件`, `${it.condCount} cond.`));
      if (it.markerName) tags.push(it.markerName.replace(/\s*\([^)]*\)$/, '') + (it.markerDeleted ? L('（已删除，不套用）', ' (deleted, not applied)') : ''));
      return `<button type="button" class="reuse-item" data-reuse-proj="${esc(it.projectId)}">
        <span class="reuse-item-top"><span class="reuse-item-name">${esc(it.projectName)}</span><span class="reuse-item-meta">${esc(fmtTime(it.savedAt))}</span></span>
        <span class="reuse-item-preview">${esc(preview)}</span>
        <span class="reuse-item-tags">${esc(tags.join(' · '))}</span>
      </button>`;
    }).join('');
    host.querySelectorAll('[data-reuse-proj]').forEach(btn => btn.onclick = async () => {
      try {
        flushPending();
        const r = await App.applyHistoryAnnotations(btn.dataset.reuseProj);
        if (!r || r.stale || !r.ok) return;
        $('reuseRecentMenu').open = false;
        const extraZh = [], extraEn = [];
        if (r.groups) { extraZh.push(`${r.groups} 个分组`); extraEn.push(`${r.groups} group${r.groups > 1 ? 's' : ''}`); }
        if (r.conditions) { extraZh.push(`${r.conditions} 行条件`); extraEn.push(`${r.conditions} condition row${r.conditions > 1 ? 's' : ''}`); }
        if (r.labels) { extraZh.push(`${r.labels} 条侧边文字`); extraEn.push(`${r.labels} side label${r.labels > 1 ? 's' : ''}`); }
        const keptZh = extraZh.length ? `、${extraZh.join('、')}` : '';
        const keptEn = extraEn.length ? `, ${extraEn.join(', ')}` : '';
        const notesZh = [], notesEn = [];
        const skMapZh = { arrows: '目标条带箭头', boxes: '区域放大框', brackets: '侧边括号', notes: '胶内文本框' };
        const skMapEn = { arrows: 'band arrows', boxes: 'region boxes', brackets: 'side brackets', notes: 'in-gel notes' };
        const sk = r.skippedPixelAnnos || [];
        if (sk.length) { notesZh.push(`原项目的${sk.map(k => skMapZh[k] || k).join('、')}依原图位置放置，未自动套用`); notesEn.push(`${sk.map(k => skMapEn[k] || k).join(', ')} stay tied to the old image and were not copied`); }
        if (r.ignoredGroups) { notesZh.push(`${r.ignoredGroups} 个分组超出当前泳道，未套用`); notesEn.push(`${r.ignoredGroups} group${r.ignoredGroups > 1 ? 's' : ''} beyond the current lanes were not applied`); }
        if (r.missingMarkerNames && r.missingMarkerNames.length) { notesZh.push(`已删除的型号未套用：${r.missingMarkerNames.join('、')}`); notesEn.push(`deleted marker not applied: ${r.missingMarkerNames.join(', ')}`); }
        const noteZh = notesZh.length ? `。${notesZh.join('；')}` : '';
        const noteEn = notesEn.length ? `. ${notesEn.join('; ')}` : '';
        toast(L(
          `已沿用「${r.projectName}」的 ${r.appliedNames} 个泳道名${keptZh}（当前裁切与泳道线未改动，Ctrl+Z 可撤销）${noteZh}`,
          `Applied ${r.appliedNames} lane name${r.appliedNames === 1 ? '' : 's'}${keptEn} from “${r.projectName}” (crop and lane lines unchanged; Ctrl+Z undoes)${noteEn}`
        ), 5600);
      } catch (err) {
        toast(L('套用失败：', 'Could not apply: ') + err.message, 4200);
      }
    });
    placeFigureMenusSoon();
  }
  $('reuseRecentMenu').addEventListener('toggle', () => {
    if ($('reuseRecentMenu').open) renderReuseRecentMenu();
  });

  const FIGURE_MENUS = ['figureTextMenu', 'laneAngleMenu', 'reuseRecentMenu'];
  function closeOtherFigureMenus(openId){ FIGURE_MENUS.forEach(o=>{ if(o!==openId && $(o) && $(o).open) $(o).open=false; }); }
  function placeFigureMenus(){
    const v=window.visualViewport,x=(v?.offsetLeft||0)+8,y=(v?.offsetTop||0)+8;
    // visualViewport can report the previous width for a frame during phone resizing.
    const w=Math.max(16,Math.min(v?.width||innerWidth,innerWidth-x+8)),h=Math.max(16,Math.min(v?.height||innerHeight,innerHeight-y+8));
    // keep menus below the top bar and above the phone bottom navigation; never over the export button
    const topR=document.querySelector('.topbar')?.getBoundingClientRect();
    const minY=Math.max(y,(topR&&topR.bottom>0?topR.bottom:0)+6);
    const nav=$('mNav'), navShown=nav&&getComputedStyle(nav).display!=='none';
    const nr=navShown?nav.getBoundingClientRect():null;
    const maxY=Math.min(y+h-8,nr&&nr.top>0?nr.top-4:y+h-8);
    FIGURE_MENUS.forEach(id=>{
      const menuEl=$(id); if(!menuEl||!menuEl.open)return;
      closeOtherFigureMenus(id);
      const field=menuEl.querySelector('.figure-text-fields'),a=menuEl.querySelector('summary').getBoundingClientRect();
      const room=Math.max(60,maxY-minY);
      field.style.maxHeight=Math.min(room,Math.max(40,h-16))+'px';
      const r=field.getBoundingClientRect();
      field.style.left=E.clamp(a.right-r.width,x,Math.max(x,x+w-r.width-16))+'px';
      field.style.top=E.clamp(a.bottom+6,minY,Math.max(minY,maxY-r.height))+'px';
    });
  }
  /* A viewport change and the click that opens a menu can be delivered in either order, so the first
   * placement may still see the old width and leave the menu hanging off a phone screen. Place again
   * once the new layout is live; the repeat is a no-op on a settled page. */
  const placeFigureMenusSoon=()=>{placeFigureMenus();requestAnimationFrame(placeFigureMenus);setTimeout(placeFigureMenus,80);};
  FIGURE_MENUS.forEach(id=>{
    // Watch the `open` attribute, not just `toggle`: toggle is a queued task, so a menu opened and
    // measured in the same tick (a phone rotating into the figure view, say) keeps its stale spot.
    new MutationObserver(()=>{ if($(id).open) closeOtherFigureMenus(id); placeFigureMenusSoon(); }).observe($(id),{attributes:true,attributeFilter:['open']});
    $(id).addEventListener('toggle',()=>{ if($(id).open) closeOtherFigureMenus(id); placeFigureMenusSoon(); });
    $(id).querySelector('summary').addEventListener('click',()=>{ setTimeout(()=>{ if($(id).open) closeOtherFigureMenus(id); placeFigureMenusSoon(); },0); });
    document.addEventListener('pointerdown', e=>{if(!$(id).contains(e.target))$(id).open=false;});
    $(id).addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.isComposing){e.stopPropagation();$(id).open=false;$(id).querySelector('summary').focus();}});
  });
  window.addEventListener('resize',placeFigureMenusSoon);
  window.visualViewport?.addEventListener('resize',placeFigureMenusSoon);
  window.visualViewport?.addEventListener('scroll',placeFigureMenus);
  $('laneBulk').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) { e.preventDefault(); e.stopPropagation(); applyBulk(); closeBulkAndFocus(); } });

  /* ---------- 4 markers ---------- */
  $('btnAutoMarkers').onclick = done(() => {
    App.detectMarkersInCrop();
    const n = S().markers.length;
    toast(n ? L(`找到 ${n} 个 Marker 泳道`, `Found ${n} marker lane${n > 1 ? 's' : ''}`) : L('出图范围内没找到明显的 Marker 泳道', 'No clear marker lane in the figure range'));
  });
  $('btnAddMarker').onclick = () => { if (S()) G.MarkerUI.pickLane(); };
  // live feedback for the size field: people paste "5000bp, 3000bp" straight from their notes
  function customParse() {
    if (!S()) return null;
    const el = $('customParse'), text = $('customSizes').value.trim();
    if (!text) { el.textContent = ''; el.classList.remove('warn-text'); return null; }
    try {
      const r = G.Ladders.parseSizes(text, App.gelKind());
      el.classList.remove('warn-text');
      el.textContent = L(`识别到 ${r.count} 条带（${r.unit}）：`, `Read ${r.count} bands (${r.unit}): `) + r.sizes.map(v => G.Ladders.fmt(v, r.unit + '-inline')).join(', ');
      return r;
    } catch (e) {
      el.classList.add('warn-text'); el.textContent = e.message; return null;
    }
  }
  let libraryState=null,libraryMarkers=[],libraryFocus=null;
  function bindMarkerDialog(dialog,closeDialog) {
    dialog.addEventListener('keydown',e=>{
      if(e.isComposing)return;
      // Ctrl/⌘+Z inside marker dialogs is real figure undo (toasts promise it); let the window handler see it
      // unless the user is typing in a text field, where the field keeps its own undo.
      if((e.ctrlKey||e.metaKey)&&/^(z|y)$/i.test(e.key||'')){
        const t=e.target,tag=(t.tagName||'').toLowerCase(),type=((t.getAttribute&&t.getAttribute('type'))||'').toLowerCase();
        const typing=t.isContentEditable||tag==='textarea'||(tag==='input'&&!/^(checkbox|radio|range|button|submit|file|search)$/.test(type));
        if(!typing)return;
      }
      e.stopPropagation();
      if(e.key==='Escape'){e.preventDefault();closeDialog();return;}
      if(e.key==='Tab')trapTab(e,dialog);
    });
    dialog.addEventListener('click',e=>{if(e.target===dialog&&backdropClick(e))closeDialog();});
  }
  function closeMarkerLibrary(restore=true){
    $('markerLibDlg').classList.add('hidden');libraryState=null;libraryMarkers=[];$('favApplyBar')?.classList.add('hidden');
    if(restore)restoresFocus(libraryFocus,['btnMarkerLib','btnCustomLadder','btnFavManage','btnMarkerPreset','btnMore']);libraryFocus=null;
  }
  function syncLibraryTargetSelect(keepVal = true) {
    const sel = $('customApplyTarget'); if (!sel) return;
    const prev = keepVal ? sel.value : '';
    sel.innerHTML = `<option value="">${L('仅保存到库，不改变当前图', 'Library only — keep the figure unchanged')}</option>`
      + libraryMarkers.map((m, i) => `<option value="${i}">${L('泳道', 'Lane')} ${m.lane + 1} · ${esc(G.Ladders.get(m.ladderId)?.name || m.ladderId)}</option>`).join('');
    if (prev !== '' && libraryMarkers[+prev]) sel.value = prev;
  }
  function openMarkerLibrary(mi=null,anchor,tab=null){
    const trigger=anchor||document.activeElement;
    flushPending();libraryState=S();libraryMarkers=S()?.markers.slice()||[];libraryFocus=trigger;
    syncLibraryTargetSelect(false);
    $('customApplyTarget').value=mi!=null&&libraryMarkers[mi]?String(mi):'';
    $('btnSaveLadder').textContent=mi!=null&&libraryMarkers[mi]?L(`保存并用于泳道 ${libraryMarkers[mi].lane+1}`,`Save and use in lane ${libraryMarkers[mi].lane+1}`):L('保存到库','Save to library');
    $('customLadderAdv').open=mi!=null||tab==='custom';if(tab==='fav')$('favAdv').open=true;$('favApplyBar')?.classList.add('hidden');
    renderFavs();$('markerLibDlg').classList.remove('hidden');
    (mi!=null||tab==='custom'?$('customName'):tab==='fav'?($('favList').querySelector('[data-fav]')||$('btnMarkerLibClose')):$('btnMarkerLibClose')).focus({preventScroll:true});
  }
  $('customSizes').addEventListener('input', customParse);
  $('btnSaveLadder').onclick = async () => {
    const name=$('customName').value.trim(),state=S(),kind=App.gelKind();
    const choice=$('customApplyTarget').value,target=libraryState===state&&choice!==''?libraryMarkers[+choice]:null;
    let parsed;
    try{parsed=G.Ladders.parseSizes($('customSizes').value,kind);}
    catch(e){$('customParse').classList.add('warn-text');$('customParse').textContent=e.message;toast(e.message,4500);return;}
    $('btnSaveLadder').disabled=true;
    try{
      await G.Ladders.ready;const lad=G.Ladders.saveCustom(name,parsed.sizes,kind);
      if(!G.Ladders.isFavorite(lad.id))G.Ladders.toggleFavorite(lad.id);
      const applied=!!(target&&state===S()&&G.MarkerUI.applyModel(target,lad.id));
      renderFavs();const saved=await G.Ladders.flush();
      $('customSizes').value='';$('customParse').textContent='';
      toast(!saved?L('已保存到本次库；本机缓存不可用，请备份 Marker 库','Saved for this session; local cache unavailable, so back up the marker library'):
        applied?L(`已保存，并用于泳道 ${target.lane+1}；可撤销`,`Saved and applied to lane ${target.lane+1}; undo is available`):
        L('已保存到库；当前图没有改变，可在“型号”中选择使用','Saved to the library; figure unchanged. Choose it under Ladder to use it.'),4500);
    }catch(e){toast(e.message,4500);}finally{
      const btn=$('btnSaveLadder');btn.disabled=false;
      // Chrome drops focus to <body> when a focused button becomes disabled; put it back if nothing else took it.
      if(!$('markerLibDlg').classList.contains('hidden')&&(document.activeElement===document.body||document.activeElement===btn||!document.activeElement))btn.focus({preventScroll:true});
    }
  };
  $('customApplyTarget').onchange=()=>{const v=$('customApplyTarget').value,m=v!==''?libraryMarkers[+v]:null;$('btnSaveLadder').textContent=m?L(`保存并用于泳道 ${m.lane+1}`,`Save and use in lane ${m.lane+1}`):L('保存到库','Save to library');};
  $('btnMarkerLib').onclick=()=>openMarkerLibrary();
  $('btnCustomLadder').onclick=()=>openMarkerLibrary(null,$('btnCustomLadder'),'custom');
  $('btnFavManage').onclick=()=>openMarkerLibrary(null,$('btnFavManage'),'fav');
  function redetectWithFavs(){
    if(!S())return;
    App.detectMarkersInCrop(true);App.commit();
    const n=S().markers.length;
    toast(n?L(`已按常用/星标优先重新识别：找到 ${n} 个 Marker 泳道`, `Re-detected with favourites first: found ${n} marker lane${n>1?'s':''}`)
      :L('未找到明显 Marker 泳道，请点“点选 Marker 泳道”手动指定', 'No clear marker lane found; use Pick a marker lane'));
  }
  $('btnRedetectFav').onclick=redetectWithFavs;
  $('btnFavApplyRedetect').onclick=()=>{closeMarkerLibrary(false);redetectWithFavs();};
  $('btnMarkerLibClose').onclick=()=>closeMarkerLibrary();
  $('btnMarkerLibDone').onclick=()=>closeMarkerLibrary();
  bindMarkerDialog($('markerLibDlg'),closeMarkerLibrary);
  $('btnBackupLadders').onclick=async()=>{await G.Ladders.ready;G.Export.download(new Blob([JSON.stringify(G.Ladders.backup(),null,2)],{type:'application/json'}),'GelFigure_markers.json');};
  $('btnImportLadders').onclick=()=>$('ladderLibraryInput').click();
  $('ladderLibraryInput').onchange=async e=>{
    const f=e.target.files[0];e.target.value='';if(!f)return;
    try{
      if(f.size>2*1024*1024)throw new Error(L('Marker 库文件不能超过 2 MB','Marker library file must be at most 2 MB'));
      let data;
      try { data = JSON.parse(await f.text()); }
      catch (_) { throw new Error(L('Marker 库文件内容损坏或不是有效的备份文件', 'The marker library file is damaged or not a valid backup')); }
      await G.Ladders.ready;const n=G.Ladders.importLibrary(data),saved=await G.Ladders.flush();renderFavs();if(S())renderMarkers();
      toast(saved?L(`已导入并保存 ${n} 个新型号，原有型号保留`,`${n} new models imported and saved; existing models kept`):
        L('已导入，但本机缓存不可用，请保留备份文件','Imported, but local caching is unavailable; keep the backup file'),5000);
    }catch(e){toast(L('导入失败：','Import failed: ')+e.message,5000);}
  };
  function ladderStatus(){
    const status=G.Ladders.cacheStatus;
    $('ladderCacheStatus').textContent=status==='saved'?L('已保存在此浏览器，下次打开可用','Saved in this browser; available next time'):
      status==='memory'?L('未能写入本机缓存，仅本次可用。请备份 Marker 库。','Local cache unavailable; this session only. Back up the marker library.'):
      status==='loading'?L('正在读取本机 Marker 库…','Loading local marker library…'):L('正在保存 Marker 库…','Saving marker library…');
    $('ladderCacheStatus').classList.toggle('warn-text',status==='memory');
  }
  let ladderRefresh=0;
  window.addEventListener('gelfigure-ladders',()=>{
    ladderStatus();cancelAnimationFrame(ladderRefresh);ladderRefresh=requestAnimationFrame(()=>{renderFavs();renderPresetCard();if(!$('presetDlg').classList.contains('hidden'))renderPresetLadders();if(S()&&!$('markerList').contains(document.activeElement))renderMarkers();});
  });
  ladderStatus();
  /* favourites: biased first in auto-detection, listed first in menus */
  $('onlyFav').checked = !!App.prefs().onlyFavLadders;
  $('onlyFav').addEventListener('change', e => {
    App.setPref('onlyFavLadders', e.target.checked);
    toast(e.target.checked ? L('之后的自动识别只在常用型号中挑选（不吻合时回退全库）', 'Detection now picks from favourites only (falls back to all ladders if none fits)')
      : L('自动识别在全部型号中挑选（常用型号略优先）', 'Detection picks from all ladders (favourites slightly preferred)'));
  });
  function renderFavSummary() {
    const kind = App.gelKind(), mine = G.Ladders.favoritesOf(kind);
    const txt = $('markerFavText'), btn = $('btnRedetectFav');
    if (txt) {
      if (mine.length) {
        const names = mine.slice(0, 2).map(l => l.name.replace(/\s*\([^)]*\)$/, '')).join(L('、', ', '));
        const more = mine.length > 2 ? L(` 等 ${mine.length} 个`, ` +${mine.length - 2}`) : '';
        txt.innerHTML = `<b>★ ${L('常用优先识别', 'Starred priority')}${L('：', ': ')}</b>${esc(names + more)}`;
      } else {
        txt.textContent = L('☆ 未星标常用型号：星标后将优先按它识别 Marker 泳道', '☆ No starred ladder yet — star yours to prioritise its lanes');
      }
    }
    if (btn) btn.classList.toggle('hidden', !(S() && mine.length));
  }
  function deleteCustomLadder(id) {
    const lad = id && G.Ladders.get(id);
    if (!lad || !lad.custom) return null;
    const nm = lad.name, wasFav = G.Ladders.isFavorite(id);
    const removedDef = JSON.parse(JSON.stringify({ id: lad.id, name: lad.name, sizes: lad.sizes.slice(), ref: (lad.ref || []).slice(), kind: lad.kind, custom: true, ...(lad.source ? { source: lad.source } : {}) }));
    G.Ladders.removeCustom(id);
    const res = App.purgeDeletedLadder(id, wasFav, removedDef);
    renderFavs();
    renderPresetCard();
    if (!$('presetDlg').classList.contains('hidden')) renderPresetLadders();
    if (!$('markerLibDlg').classList.contains('hidden')) syncLibraryTargetSelect(true);
    if (S() && !res.replacedCount) renderMarkers();
    const shortFb = (res.fallbackName || '').replace(/\s*\([^)]*\)$/, '');
    toast(res.replacedCount
      ? L(`已删除自定义 Marker「${nm}」；泳道 ${res.lanes.join('、')} 已自动切换为「${shortFb}」（Ctrl+Z 可撤销）`,
          `Deleted custom Marker “${nm}”; lane${res.lanes.length > 1 ? 's' : ''} ${res.lanes.join(', ')} switched to “${shortFb}” (Ctrl+Z to undo)`)
      : L(`已删除自定义 Marker「${nm}」（Ctrl+Z 可撤销）`, `Deleted custom Marker “${nm}” (Ctrl+Z to undo)`), 2800);
    // The catalogue is updated synchronously for this session; confirm persistence asynchronously.
    // When both localStorage and IndexedDB are blocked, say plainly that the deletion is only in memory.
    Promise.resolve().then(() => G.Ladders.flush()).then(ok => {
      if (ok) return;
      toast(L(`浏览器存储不可用：自定义 Marker「${nm}」仅在本次打开的窗口内删除，刷新页面后可能恢复。请先备份 Marker 库。`,
        `Browser storage is unavailable: custom Marker “${nm}” is deleted only in this window and may return after a reload. Back up your marker library first.`), 6500);
    }, () => {
      toast(L(`浏览器存储不可用：自定义 Marker「${nm}」仅在本次打开的窗口内删除，刷新页面后可能恢复。请先备份 Marker 库。`,
        `Browser storage is unavailable: custom Marker “${nm}” is deleted only in this window and may return after a reload. Back up your marker library first.`), 6500);
    });
    return Object.assign({ deleted: true, name: nm }, res);
  }
  function renderFavs() {
    const kind = App.gelKind();
    const mine = G.Ladders.favoritesOf(kind);
    $('favNote').textContent = mine.length ? L(` · 已星标 ${mine.length} 个`, ` · ${mine.length} starred`) : L(' · 未设置', ' · none');
    const sizesEl = $('customSizes');
    if (sizesEl) {
      sizesEl.placeholder = kind === 'protein'
        ? L('条带大小：如 180kDa, 100kDa, 55kDa, 35kDa（只写数字 = 当前蛋白胶 kDa）', 'Band sizes: e.g. 180kDa, 100kDa, 55kDa, 35kDa (bare numbers use kDa on this protein gel)')
        : L('条带大小：如 5000bp, 3000bp, 1000bp, 500bp（也支持 5kb；只写数字 = 当前 DNA 胶 bp）', 'Band sizes: e.g. 5000bp, 3000bp, 1000bp, 500bp (5kb also works; bare numbers use bp on this DNA gel)');
      sizesEl.removeAttribute('data-en-placeholder');
    }
    renderFavSummary();
    // the lists are rebuilt often (stars, deletion, library events): keep keyboard focus on the same control
    const act = document.activeElement;
    const favFocus = act && act.dataset && act.dataset.fav && $('favList').contains(act) ? act.dataset.fav : null;
    const cdelAll = [...$('customList').querySelectorAll('[data-cdel]')];
    const customFocus = act && act.closest && act.closest('#customList') ? cdelAll.indexOf(act) : -1;
    // a plain tick list: a half-lit star gave no way to tell which ladders were actually chosen
    let lastVendor = null;
    $('favList').innerHTML = G.Ladders.ordered(kind).map(l => {
      const on = G.Ladders.isFavorite(l.id);
      // vendor headings among the unticked ones: the protein list alone has dozens of entries
      const v = on ? '★' : (l.custom ? L('自定义', 'Custom') : l.name.split(' ')[0]);
      const head = v !== lastVendor ? `<div class="fav-head">${esc(v === '★' ? L('★ 已星标（优先识别）', '★ Starred (prioritised)') : v)}</div>` : '';
      lastVendor = v;
      return head + `<label class="item fav-row${on ? ' on' : ''}"><input type="checkbox" data-fav="${l.id}"${on ? ' checked' : ''}><span class="fav-name">${esc(l.name)}</span></label>`;
    }).join('');
    $('favList').querySelectorAll('[data-fav]').forEach(b => b.onchange = () => {
      G.Ladders.toggleFavorite(b.dataset.fav); renderFavs(); if (S()) { renderMarkers(); $('favApplyBar')?.classList.remove('hidden'); }
    });
    if (favFocus) { const f = [...$('favList').querySelectorAll('[data-fav]')].find(x => x.dataset.fav === favFocus); if (f) f.focus({ preventScroll: true }); }
    const custom = G.Ladders.all(kind).filter(l => l.custom);
    $('customList').innerHTML = custom.length
      ? custom.map(l => `<div class="item"><span style="flex:1">${esc(l.name)} <span class="h3-note">${L(`${l.sizes.length} 条`, `${l.sizes.length} bands`)}</span></span><button type="button" class="x" data-cdel="${esc(l.id)}" aria-label="${esc(L('删除自定义型号', 'Delete custom ladder'))}" title="${esc(L('直接删除此自定义型号', 'Delete this custom ladder'))}">×</button></div>`).join('')
      : `<p class="hint" style="margin:6px 2px">${L('当前类型暂无已保存的自定义型号', 'No custom ladders saved for this gel type')}</p>`;
    $('customList').querySelectorAll('[data-cdel]').forEach((b, idx) => b.onclick = () => {
      deleteCustomLadder(b.dataset.cdel);
      if (!$('markerLibDlg').classList.contains('hidden')) {
        const left = $('customList').querySelectorAll('[data-cdel]');
        (left[Math.min(idx, left.length - 1)] || $('customName') || $('btnMarkerLibClose')).focus({ preventScroll: true });
      }
    });
    if (customFocus >= 0) {
      const left = $('customList').querySelectorAll('[data-cdel]');
      const tgt = left[Math.min(customFocus, left.length - 1)] || $('customName') || $('btnMarkerLibClose');
      if (tgt && document.querySelector('#markerLibDlg') && !$('markerLibDlg').classList.contains('hidden')) tgt.focus({ preventScroll: true });
    }
  }
  renderFavs();

  /* ---------- lab preset onboarding & persistent preferences ---------- */
  let presetKind = 'dna', presetFocus = null, presetBands = [];
  const PRESET_PALETTE = {
    dna: [15000, 10000, 8000, 6000, 5000, 4000, 3000, 2500, 2000, 1500, 1200, 1000, 900, 800, 750, 700, 600, 500, 400, 300, 250, 200, 100, 50],
    protein: [250, 180, 170, 150, 130, 100, 95, 75, 70, 55, 50, 43, 40, 37, 35, 25, 20, 15, 10]
  };
  const fmtPresetBand = (v, kind) => kind === 'protein' ? `${v}` : (v >= 10000 ? `${v / 1000}k` : `${v}`);
  function setPresetBands(arr, syncInput = true) {
    presetBands = [...new Set((arr || []).map(Number).filter(v => Number.isFinite(v) && v > 0))].sort((a, b) => b - a);
    if (syncInput) $('presetCustomSizes').value = presetBands.join(', ');
    renderPresetBuilder();
  }
  function renderPresetMiniDiagram() {
    const box = $('presetMiniDiagram'); if (!box) return;
    if (!presetBands.length) {
      box.innerHTML = `<span class="hint" style="margin:0;text-align:center">${L('点选条带<br>实时预览', 'Tap bands<br>to preview')}</span>`;
      return;
    }
    const unit = presetKind === 'protein' ? 'kDa' : 'bp';
    const lo = Math.min(...presetBands), hi = Math.max(...presetBands);
    const logLo = Math.log(Math.max(1, lo)), logHi = Math.log(Math.max(lo + 1, hi));
    const span = Math.max(0.25, logHi - logLo);
    const rows = presetBands.map((v, i) => {
      const t = presetBands.length === 1 ? 0.5 : (logHi - Math.log(v)) / span;
      const y = 10 + t * 92;
      const showLbl = presetBands.length <= 9 || i === 0 || i === presetBands.length - 1 || i % 2 === 0;
      return `<line x1="6" y1="${y.toFixed(1)}" x2="26" y2="${y.toFixed(1)}" stroke="#2f6feb" stroke-width="2" stroke-linecap="round"/>`
        + (showLbl ? `<text x="30" y="${(y + 2.8).toFixed(1)}" font-size="7.5" fill="#334155">${esc(fmtPresetBand(v, presetKind))}</text>` : '');
    }).join('');
    box.innerHTML = `<svg viewBox="0 0 66 112" role="img" aria-label="${esc(unit)}"><rect x="3" y="4" width="26" height="104" rx="4" fill="#eef2f7" stroke="#d5dde8"/>${rows}</svg>`;
  }
  function renderPresetBuilder() {
    const unit = presetKind === 'protein' ? 'kDa' : 'bp';
    const pal = PRESET_PALETTE[presetKind] || PRESET_PALETTE.dna;
    const active = new Set(presetBands);
    $('presetBandPalette').innerHTML = pal.map(v => `<button type="button" class="preset-band-pill${active.has(v) ? ' on' : ''}" data-pband="${v}" aria-pressed="${active.has(v)}">${esc(fmtPresetBand(v, presetKind))}</button>`).join('');
    $('presetBandPalette').querySelectorAll('[data-pband]').forEach(btn => btn.onclick = () => {
      const v = +btn.dataset.pband;
      setPresetBands(active.has(v) ? presetBands.filter(x => x !== v) : presetBands.concat([v]));
    });
    $('presetSelectedCount').textContent = presetBands.length
      ? L(`已选 ${presetBands.length} 条带（${unit}，自动从大到小排序）`, `${presetBands.length} bands selected (${unit}, sorted largest first)`)
      : L(`尚未选择条带（至少选 3 条，单位 ${unit}）`, `No bands yet (pick at least 3, in ${unit})`);
    $('presetSelectedBands').innerHTML = presetBands.length
      ? presetBands.map(v => `<span class="preset-chip">${esc(G.Ladders.fmt(v, unit + '-inline'))}<button type="button" data-pdelband="${v}" aria-label="${L('移除', 'Remove')} ${v}">×</button></span>`).join('')
      : `<span class="preset-chips-empty">${L('点击上方常见数值按钮，或从上方下拉选一个相近型号来修改。', 'Tap common sizes above, or pick a similar model to tweak.')}</span>`;
    $('presetSelectedBands').querySelectorAll('[data-pdelband]').forEach(btn => btn.onclick = () => {
      setPresetBands(presetBands.filter(x => x !== +btn.dataset.pdelband));
    });
    const parseEl = $('presetCustomParse');
    if (presetBands.length >= 3) { parseEl.classList.remove('warn-text'); parseEl.textContent = ''; }
    renderPresetMiniDiagram();
  }
  function renderPresetBaseSelect() {
    const sel = $('presetCopyBase'); if (!sel) return;
    const list = G.Ladders.ordered(presetKind);
    sel.innerHTML = `<option value="">${L('— 从空白点选 —', '— Start from scratch —')}</option>`
      + list.map(l => `<option value="${esc(l.id)}">${esc(l.name)} (${l.sizes.length})</option>`).join('');
  }
  function forkLadderToCustom(id) {
    const lad = G.Ladders.get(id); if (!lad) return;
    $('presetCustomAdv').open = true;
    $('presetCopyBase').value = id;
    $('presetCustomName').value = lad.name.replace(/\s*\([^)]*\)$/, '') + L(' 自定义', ' custom');
    setPresetBands(lad.sizes);
    $('presetCustomAdv').scrollIntoView?.({ block: 'nearest' });
    $('presetCustomName').focus({ preventScroll: true });
    $('presetCustomName').select();
  }
  function addSinglePresetBand() {
    const inp = $('presetSingleBand'), raw = inp.value.trim();
    if (!raw) return;
    try {
      const r = G.Ladders.parseSizes(raw, presetKind);
      setPresetBands(presetBands.concat(r.sizes));
      inp.value = '';
      $('presetCustomParse').classList.remove('warn-text');
      $('presetCustomParse').textContent = '';
    } catch (e) {
      $('presetCustomParse').classList.add('warn-text');
      $('presetCustomParse').textContent = e.message;
    }
  }
  function presetCacheNote() {
    const el = $('presetCacheStatus'); if (!el) return;
    const prefOk = G.PrefStorage.persistent !== false, ladStatus = G.Ladders.cacheStatus;
    if (!prefOk || ladStatus === 'memory') {
      el.textContent = L('提示：当前浏览器禁止本地缓存，预设仅本次会话有效；可点“Marker 库管理 → 备份”保存自定义型号。',
        'Note: browser storage is unavailable, so presets apply to this session only; back up custom ladders in Manage library.');
      el.classList.add('warn-text');
    } else {
      el.textContent = L('预设与自定义 Marker 会缓存在本机浏览器中长久生效，以后每次导入图片自动按此识别和排版。',
        'Presets and custom markers stay cached in this browser and are applied automatically on every future import.');
      el.classList.remove('warn-text');
    }
  }
  function renderPresetCard() {
    const host = $('presetCard'); if (!host) return;
    const p = App.prefs(), dnaFavs = G.Ladders.favoritesOf('dna'), protFavs = G.Ladders.favoritesOf('protein');
    const allFavs = dnaFavs.concat(protFavs);
    const configured = !!p.presetConfigured || allFavs.length > 0;
    if (configured) {
      const st = Object.assign(App.defaultStyle(), p.style || {});
      const mkText = allFavs.length
        ? allFavs.slice(0, 2).map(l => l.name.replace(/\s*\([^)]*\)$/, '')).join(L('、', ', ')) + (allFavs.length > 2 ? L(` 等 ${allFavs.length} 个`, ` +${allFavs.length - 2}`) : '')
        : L('未指定常用 Marker', 'No starred marker');
      const styleText = `${st.fontFamily || 'Arial'} · ${st.fontPt || 7}pt · ${st.dpi || 600} dpi`;
      host.className = 'preset-card is-saved';
      host.innerHTML = `<div class="preset-card-title">★ ${L('已启用实验室预设（自动生效）', 'Lab presets active')}</div>
        <p>${esc(mkText)}<br>${esc(styleText)}</p>
        <div class="preset-card-actions"><button type="button" class="btn sm ghost" id="btnStartPreset">${L('修改预设 / 添加自定义 Marker', 'Edit presets / custom marker')}</button></div>`;
    } else if (p.presetDismissed) {
      host.className = 'preset-card is-muted';
      host.innerHTML = `<button type="button" class="btn sm ghost" id="btnStartPreset">★ ${L('设置实验室预设（常用 Marker 与默认风格）…', 'Set lab presets (markers & default style)…')}</button>`;
    } else {
      host.className = 'preset-card is-new';
      host.innerHTML = `<div class="preset-card-title">★ ${L('首次使用？先设好常用 Marker 与绘图偏好', 'First time? Set your lab’s markers & style')}</div>
        <p>${L('选好常用型号（没有可现场自定义）和字体/分辨率，缓存在本机长久生效；以后每次导图自动按你的预设识别和标注。', 'Pick or add your lab’s markers and figure defaults once — cached locally so every new gel is detected and styled automatically.')}</p>
        <div class="preset-card-actions">
          <button type="button" class="btn sm primary" id="btnStartPreset">${L('立即设置预设', 'Set lab presets')}</button>
          <button type="button" class="btn sm ghost" id="btnDismissPreset">${L('先直接试用', 'Skip for now')}</button>
        </div>`;
    }
    const openBtn = $('btnStartPreset');
    if (openBtn) openBtn.onclick = () => openPresetDialog(openBtn);
    const skipBtn = $('btnDismissPreset');
    if (skipBtn) skipBtn.onclick = () => { App.setPref('presetDismissed', true); renderPresetCard(); };
  }
  function presetCustomParse() {
    const el = $('presetCustomParse'), raw = $('presetCustomSizes').value.trim();
    if (!raw) { el.textContent = ''; el.classList.remove('warn-text'); setPresetBands([], false); return null; }
    try {
      const r = G.Ladders.parseSizes(raw, presetKind);
      el.classList.remove('warn-text');
      el.textContent = L(`识别到 ${r.count} 条带（${r.unit}）：`, `Read ${r.count} bands (${r.unit}): `) + r.sizes.map(v => G.Ladders.fmt(v, r.unit + '-inline')).join(', ');
      setPresetBands(r.sizes, false);
      return r;
    } catch (e) {
      el.classList.add('warn-text'); el.textContent = e.message; return null;
    }
  }
  function renderPresetLadders() {
    const dnaN = G.Ladders.favoritesOf('dna').length, protN = G.Ladders.favoritesOf('protein').length;
    $('presetTabDna').textContent = L('DNA 胶 (bp)', 'DNA (bp)') + (dnaN ? ` · ★${dnaN}` : '');
    $('presetTabProt').textContent = L('蛋白胶 (kDa)', 'Protein (kDa)') + (protN ? ` · ★${protN}` : '');
    $('presetGelSeg').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.pkind === presetKind));
    const favs = G.Ladders.favoritesOf(presetKind);
    $('presetFavChips').innerHTML = favs.length
      ? favs.map(l => `<span class="preset-chip">★ ${esc(l.name)}<button type="button" data-punstar="${esc(l.id)}" aria-label="${L('取消常用', 'Unstar')} ${esc(l.name)}">×</button></span>`).join('')
      : `<span class="preset-chips-empty">${L('尚未勾选该类型的常用型号；请在下表勾选，或点任意型号旁的“改几条带”快速自建。', 'No starred marker for this gel type yet — tick one below, or click Customise on a similar model.')}</span>`;
    $('presetFavChips').querySelectorAll('[data-punstar]').forEach(b => b.onclick = () => {
      G.Ladders.toggleFavorite(b.dataset.punstar); renderPresetLadders(); renderFavs(); renderPresetCard();
    });
    const q = $('presetLadderSearch').value.trim().toLowerCase();
    const list = G.Ladders.ordered(presetKind).filter(l => !q || (l.name + ' ' + l.id + ' ' + l.sizes.join(' ')).toLowerCase().includes(q));
    if (!list.length) {
      $('presetLadderList').innerHTML = `<p class="hint" style="margin:6px 4px">${L(`未找到匹配“${q}”的内置型号 — 已自动展开下方点选区，选好条带即可永久保存。`, `No built-in ladder matches “${q}” — use the visual band builder below to save it permanently.`)}</p>`;
      $('presetCustomAdv').open = true;
      if (!$('presetCustomName').value.trim()) $('presetCustomName').value = $('presetLadderSearch').value.trim();
    } else {
      $('presetLadderList').innerHTML = list.map(l => {
        const on = G.Ladders.isFavorite(l.id);
        const tag = l.custom ? `<span class="tag ok">${L('自定义', 'Custom')}</span>` : `<span class="tag">${l.sizes.length}</span>`;
        const delBtn = l.custom ? `<button type="button" class="preset-del-btn" data-pdelcustom="${esc(l.id)}" aria-label="${esc(L('删除自定义型号', 'Delete custom ladder'))}" title="${esc(L('删除此自定义 Marker', 'Delete this custom Marker'))}">×</button>` : '';
        return `<div class="item fav-row${on ? ' on' : ''}"><label style="display:flex;align-items:center;gap:6px;flex:1;min-width:0;cursor:pointer"><input type="checkbox" data-pfav="${esc(l.id)}"${on ? ' checked' : ''}><span class="fav-name">${esc(l.name)}</span></label>${tag}<button type="button" class="btn sm ghost preset-fork-btn" data-pfork="${esc(l.id)}" title="${L('复制它的条带再增删修改', 'Copy its bands and tweak')}">${L('改几条带', 'Customise')}</button>${delBtn}</div>`;
      }).join('');
      $('presetLadderList').querySelectorAll('[data-pfav]').forEach(cb => cb.onchange = () => {
        G.Ladders.toggleFavorite(cb.dataset.pfav); renderPresetLadders(); renderFavs(); renderPresetCard();
      });
      $('presetLadderList').querySelectorAll('[data-pfork]').forEach(btn => btn.onclick = () => forkLadderToCustom(btn.dataset.pfork));
      $('presetLadderList').querySelectorAll('[data-pdelcustom]').forEach((btn, idx) => btn.onclick = () => {
        deleteCustomLadder(btn.dataset.pdelcustom);
        if (!$('presetDlg').classList.contains('hidden')) {
          const left = $('presetLadderList').querySelectorAll('[data-pdelcustom]');
          (left[Math.min(idx, left.length - 1)] || $('presetLadderSearch') || $('btnPresetAddCustom'))?.focus({ preventScroll: true });
        }
      });
    }
    $('presetSingleBand').placeholder = presetKind === 'protein'
      ? L('其他大小（输一个数按回车），如 43 或 135', 'Other size (type one number + Enter), e.g. 43 or 135')
      : L('其他大小（输一个数按回车），如 1250 或 1.5kb', 'Other size (type one number + Enter), e.g. 1250 or 1.5kb');
    $('presetCustomSizes').placeholder = presetKind === 'protein'
      ? L('如 180, 130, 100, 70, 55, 40, 35, 25, 15, 10（kDa）', 'e.g. 180, 130, 100, 70, 55, 40, 35, 25, 15, 10 (kDa)')
      : L('如 2000, 1000, 750, 500, 250, 100（支持 bp / kb）', 'e.g. 2000, 1000, 750, 500, 250, 100 (bp / kb)');
    renderPresetBaseSelect();
    renderPresetBuilder();
    presetCacheNote();
  }
  function syncPresetForm(fromDefault) {
    const p = fromDefault ? {} : App.prefs();
    const st = Object.assign(App.defaultStyle(), fromDefault ? {} : (p.style || {}));
    $('presetFont').value = st.fontFamily || 'Arial';
    $('presetFontPt').value = st.fontPt || 7;
    $('presetDpi').value = String([300, 600, 1200].includes(+st.dpi) ? +st.dpi : 600);
    const wVal = st.autoWidth !== false ? 'auto' : ([85, 120, 180].includes(Math.round(st.gelWidthMm)) ? String(Math.round(st.gelWidthMm)) : 'auto');
    $('presetWidth').value = wVal;
    const rawDna = p.dnaUnit || (p.unit && !/^kDa/.test(p.unit) ? p.unit : 'bp');
    const rawProt = p.proteinUnit || (p.unit && /^(kDa|none)/.test(p.unit) ? p.unit : 'kDa');
    $('presetDnaUnit').value = ['bp', 'kb', 'auto', 'bp-inline', 'kb-inline', 'none'].includes(rawDna) ? rawDna : 'bp';
    $('presetProtUnit').value = ['kDa', 'kDa-inline', 'none'].includes(rawProt) ? rawProt : 'kDa';
    $('presetAngle').value = ['auto', '0', '30', '45', '60', '90'].includes(String(st.labelAngle)) ? String(st.labelAngle) : 'auto';
    $('presetLaneNum').value = st.laneNumbers ? (['well', 'seq', 'sample'].includes(st.laneNumberMode) ? st.laneNumberMode : 'well') : 'off';
    $('presetSplice').value = st.spliceStyle === 'line' ? 'line' : 'gap';
    $('presetFrame').checked = !!st.frame;
    $('presetItalic').checked = !!st.laneItalic;
    $('presetNamesAbove').checked = !!st.laneNamesAboveConditions;
    $('presetOnlyFav').checked = p.presetConfigured ? !!p.onlyFavLadders : true;
  }
  function closePresetDialog(restore = true) {
    $('presetDlg').classList.add('hidden');
    if (restore) restoresFocus(presetFocus, ['btnTplMenu', 'btnMarkerPreset', 'btnPresetMenu', 'btnStartPreset', 'btnMore']);
    presetFocus = null;
  }
  function openPresetDialog(anchor) {
    flushPending();
    presetFocus = anchor || document.activeElement;
    presetKind = S() ? App.gelKind() : 'dna';
    $('presetLadderSearch').value = '';
    $('presetCustomName').value = '';
    $('presetSingleBand').value = '';
    $('presetCustomParse').textContent = '';
    $('presetCustomAdv').open = false;
    $('presetPasteMore').open = false;
    setPresetBands([]);
    syncPresetForm(false);
    renderPresetLadders();
    const hasImg = !!S();
    $('btnPresetSaveApply').classList.toggle('hidden', !hasImg);
    $('btnPresetSave').classList.toggle('primary', !hasImg);
    $('btnPresetSave').textContent = hasImg ? L('仅保存给新图', 'Save for future gels') : L('保存预设（长久生效）', 'Save presets');
    $('presetDlg').classList.remove('hidden');
    $('presetLadderSearch').focus({ preventScroll: true });
  }
  async function savePresetFromDialog(applyNow) {
    const widthSel = $('presetWidth').value, lnSel = $('presetLaneNum').value;
    const style = {
      fontFamily: $('presetFont').value,
      fontPt: E.clamp(+$('presetFontPt').value || 7, 4, 14),
      dpi: +$('presetDpi').value || 600,
      autoWidth: widthSel === 'auto',
      ...(widthSel !== 'auto' ? { gelWidthMm: +widthSel } : {}),
      labelAngle: $('presetAngle').value,
      laneNumbers: lnSel !== 'off',
      laneNumberMode: lnSel === 'off' ? 'well' : lnSel,
      spliceStyle: $('presetSplice').value,
      frame: $('presetFrame').checked,
      laneItalic: $('presetItalic').checked,
      laneNamesAboveConditions: $('presetNamesAbove').checked
    };
    App.saveLabPreset({
      style,
      dnaUnit: $('presetDnaUnit').value,
      proteinUnit: $('presetProtUnit').value,
      onlyFavLadders: $('presetOnlyFav').checked
    }, applyNow);
    $('onlyFav').checked = !!App.prefs().onlyFavLadders;
    const saved = await G.Ladders.flush();
    renderFavs(); renderPresetCard();
    closePresetDialog();
    toast(!saved && G.PrefStorage.persistent === false
      ? L('预设已应用于本次会话；当前浏览器限制本地缓存', 'Presets applied for this session; local browser storage is unavailable')
      : applyNow
        ? L('实验室预设已长久保存，并已按常用型号重新识别与排版当前胶图（可撤销）', 'Lab presets saved and applied to the current gel (undo is available)')
        : L('实验室预设已长久保存！以后导入胶图会自动按你的常用 Marker 与风格处理', 'Lab presets saved! Future gel imports will use your markers and style automatically'), 4200);
  }
  $('presetGelSeg').addEventListener('click', e => {
    const b = e.target.closest('button[data-pkind]'); if (!b) return;
    if (b.dataset.pkind !== presetKind) { presetKind = b.dataset.pkind; setPresetBands([]); }
    renderPresetLadders();
  });
  $('presetLadderSearch').addEventListener('input', renderPresetLadders);
  $('presetCopyBase').onchange = e => {
    const id = e.target.value, lad = id && G.Ladders.get(id);
    if (!lad) { setPresetBands([]); return; }
    setPresetBands(lad.sizes);
    if (!$('presetCustomName').value.trim()) $('presetCustomName').value = lad.name.replace(/\s*\([^)]*\)$/, '') + L(' 自定义', ' custom');
  };
  $('btnPresetAddBand').onclick = addSinglePresetBand;
  $('presetSingleBand').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); addSinglePresetBand(); } });
  $('btnPresetClearBands').onclick = () => { $('presetCopyBase').value = ''; setPresetBands([]); };
  $('presetCustomSizes').addEventListener('input', presetCustomParse);
  $('btnPresetAddCustom').onclick = async () => {
    if ($('presetSingleBand').value.trim()) addSinglePresetBand();
    const name = $('presetCustomName').value.trim();
    let sizes = presetBands.slice();
    if (!sizes.length && $('presetCustomSizes').value.trim()) {
      try { sizes = G.Ladders.parseSizes($('presetCustomSizes').value, presetKind).sizes; }
      catch (e) { $('presetCustomParse').classList.add('warn-text'); $('presetCustomParse').textContent = e.message; toast(e.message, 4000); return; }
    }
    if (sizes.length < 3) {
      const msg = L('请至少点选 3 条带（点上方数字按钮，或从相近型号微调）', 'Pick at least 3 bands (tap the size buttons above or start from a similar model)');
      $('presetCustomParse').classList.add('warn-text'); $('presetCustomParse').textContent = msg; toast(msg, 4000); return;
    }
    $('btnPresetAddCustom').disabled = true;
    try {
      await G.Ladders.ready;
      const lad = G.Ladders.saveCustom(name, sizes, presetKind);
      if (!G.Ladders.isFavorite(lad.id)) G.Ladders.toggleFavorite(lad.id);
      await G.Ladders.flush();
      $('presetCustomName').value = ''; $('presetSingleBand').value = ''; $('presetCopyBase').value = '';
      $('presetCustomParse').textContent = ''; $('presetLadderSearch').value = ''; $('presetCustomAdv').open = false;
      setPresetBands([]);
      renderPresetLadders(); renderFavs(); renderPresetCard();
      toast(L(`已添加「${lad.name}」并设为常用（长久缓存）`, `Added “${lad.name}” and starred it permanently`), 3500);
    } catch (e) { toast(e.message, 4500); }
    finally { $('btnPresetAddCustom').disabled = false; }
  };
  $('btnPresetReset').onclick = () => { syncPresetForm(true); toast(L('已恢复默认排版参数（保留你的自定义与星标 Marker），点保存生效', 'Restored default layout values (markers kept); click Save to store')); };
  $('btnPresetSave').onclick = () => savePresetFromDialog(false);
  $('btnPresetSaveApply').onclick = () => savePresetFromDialog(true);
  $('btnPresetClose').onclick = () => closePresetDialog();
  bindMarkerDialog($('presetDlg'), closePresetDialog);
  $('btnPresetMenu').onclick = () => openPresetDialog($('btnTplMenu'));
  $('btnMarkerPreset').onclick = () => openPresetDialog($('btnMarkerPreset'));
  renderPresetCard();
  function laneOpt(i, sel) { const l = S().lanes[i]; return `<option value="${i}"${i === sel ? ' selected' : ''}>${i + 1}${l.name ? ' · ' + esc(l.name.replace(/\*/g, '')).slice(0, 10) : ''}</option>`; }
  // ladder menu: the lab's own ladders first, then one group per vendor (the list runs to dozens)
  function ladderOptions(all, selId) {
    const opt = l => `<option value="${l.id}"${l.id === selId ? ' selected' : ''}>${esc(l.name)}</option>`;
    const favs = all.filter(l => G.Ladders.isFavorite(l.id)), rest = all.filter(l => !G.Ladders.isFavorite(l.id));
    const groups = new Map();
    rest.forEach(l => { const v = l.custom ? L('自定义', 'Custom') : l.name.split(' ')[0]; if (!groups.has(v)) groups.set(v, []); groups.get(v).push(l); });
    return (favs.length ? `<optgroup label="${L('★ 常用', '★ Ours')}">${favs.map(opt).join('')}</optgroup>` : '')
      + [...groups].map(([v, ls]) => `<optgroup label="${esc(v)}">${ls.map(opt).join('')}</optgroup>`).join('');
  }
  function markerUnitOptions(kind) {
    const rows = kind === 'protein' ? [
      ['kDa', 'kDa（顶部单位）', 'kDa (heading)'], ['kDa-inline', '每条带带 kDa', 'kDa on each band']
    ] : [
      ['bp', 'bp（顶部单位）', 'bp (heading)'], ['kb', 'kb（顶部单位）', 'kb (heading)'],
      ['auto', 'bp / kb 自动', 'bp / kb auto'], ['bp-inline', '每条带带 bp', 'bp on each band'], ['kb-inline', '每条带带 kb', 'kb on each band']
    ];
    rows.push(['none', '不显示单位', 'No unit']);
    return rows.map(([v,zh,en]) => `<option value="${v}">${L(zh,en)}</option>`).join('');
  }
  // Band sizes in the marker card follow that marker's own display unit, so a "bp" marker never
  // lists "1 kb" in its band details while the figure prints "1000".
  function bandSizeLabel(m, v) {
    if (!v) return '';
    const u = m.unit || App.sizeUnit();
    if (u === 'kDa' || u === 'kDa-inline') {
      const n = v >= 10 ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100;
      return `${n} kDa`;
    }
    if (u === 'kb' || u === 'kb-inline') return `${G.Ladders.fmt(v, 'kb')} kb`;
    if (u === 'bp' || u === 'bp-inline') return `${Math.round(v)} bp`;
    if (u === 'none') return String(v);
    return App.fmtSize(v);
  }
  function renderMarkers() {
    const st = S(), r = range(), host = $('markerList'), scroll = $('panel').scrollTop;
    const a = document.activeElement, fc = a?.closest('.mk-card');
    const focus = host.contains(a) ? {id:a.id,mi:fc?.dataset.mi,f:a.dataset.f,band:a.dataset.band} : null;
    const opened = new Map();
    host.querySelectorAll('details[data-section]').forEach(d => {
      if(d.open)opened.set(d.dataset.lane+':'+d.dataset.section,d.querySelector('.list')?.scrollTop||0);
    });
    host.innerHTML = st.markers.map((m,mi) => {
      const sc=m.score!=null?Math.round(m.score*100):null, out=!r||m.lane<r[0]||m.lane>r[1];
      const shown=m.bands.filter(b=>b.show&&!b.excluded).length,matched=m.bands.filter(b=>b.matched||b.manual).length;
      const favMark=G.Ladders.isFavorite(m.ladderId)?'★ ':'';
      const favLads=G.Ladders.favoritesOf(App.gelKind()).slice(0,4);
      const favChips=favLads.length?`<div class="marker-fav-chips" role="group" aria-label="${L('常用型号快切','Quick switch starred ladders')}">${favLads.map(l=>`<button type="button" class="marker-fav-chip${l.id===m.ladderId?' on':''}" data-fav-chip="${esc(l.id)}" aria-pressed="${l.id===m.ladderId}" title="${esc(l.name)}">${esc(l.name)}</button>`).join('')}</div>`:'';
      const needGuide=(sc!=null&&sc<60)||matched<Math.min(4,m.bands.length);
      const mergeHint=!needGuide&&sc!=null&&sc>=60&&matched<m.bands.length?`<p class="marker-merge-hint">${L('部分条带在胶顶或密集区重合，已定位条带准确即可使用；如需补充可点下方“核对 / 快速校准条带”。','Some bands merge at the top or in dense clusters; if located bands match, it is ready to use, or click Review & align bands below.')}</p>`:'';
      const detail=(section,title,body)=>`<details class="adv marker-detail" data-lane="${m.lane}" data-section="${section}"${opened.has(m.lane+':'+section)?' open':''}><summary>${title}</summary>${body}</details>`;
      return `<div class="mk-card${out?' out':''}" data-mi="${mi}">
        <div class="mk-head"><b class="mk-badge">${L('泳道','Lane')} ${m.lane+1}</b><span class="mk-score${sc!=null&&sc<60?' low':''}">${out?L('不在出图范围','Outside figure'):sc==null?L('请核对','Check bands'):sc<60?L('请核对型号或校准','Check ladder / align'):L('吻合 ','Fit ')+sc+'%'}</span></div>
        <label class="marker-field"><span>${L('泳道','Lane')}</span><select data-f="lane" aria-label="${L('Marker 所在泳道','Marker lane')}">${st.lanes.map((l,i)=>laneOpt(i,m.lane).replace('<option ',`<option ${l.hidden||st.markers.some((q,j)=>j!==mi&&q.lane===i)?'disabled ':''}`)).join('')}</select></label>
        <div class="marker-field"><span>${L('型号','Ladder')}</span><button type="button" data-f="ladder" class="marker-model-button" aria-haspopup="dialog"><span>${favMark}${esc(G.Ladders.get(m.ladderId)?.name||m.ladderId)}</span><small>${L('更换 / 星标…','Change / star…')}</small></button></div>
        ${favChips}
        <label class="marker-field"><span>${L('单位','Units')}</span><select data-f="unit">${markerUnitOptions(App.gelKind())}</select></label>
        <p class="marker-match-summary">${L(`已定位 ${matched}/${m.bands.length} 条带 · 显示 ${shown} 条`,`Located ${matched}/${m.bands.length} bands · ${shown} shown`)}</p>
        ${needGuide?`<p class="marker-align-tip">${L('条带不准？点下方“核对条带”→“首尾两点快速对齐”，只需标出最大和最小 2 条带即可自动对齐全部。','Misaligned? Open Review bands and use 2-point quick align — mark the top & bottom bands to auto-align the rest.')}</p>`:mergeHint}
        <button class="btn sm primary marker-review" data-f="guide">${L('核对 / 快速校准条带','Review & align bands')}</button>
        ${detail('style',L('标签样式','Label style'),`<label class="marker-field"><span>${L('标签位置','Label side')}</span><select data-f="side"><option value="auto">${L('自动','Auto')}</option><option value="left">${L('左侧','Left')}</option><option value="right">${L('右侧','Right')}</option></select></label>${G.FigEdit.weightField('markerCardWeight-'+mi,m.weight)}${G.FigEdit.colorField('markerCardColor-'+mi,m.color)}<p class="hint">${L('字号在成图上方的“字体与字号”统一设置；点成图数字可单独标红。','Set the shared size in Fonts and sizes above the figure. Click a figure number to colour an individual label.')}</p>`)}
        ${detail('bands',L('条带明细与修正','Band details and correction'),`<p class="hint">${L('勾选控制显示；未定位的条带请先点“定位”。','Tick to show a label; use Locate for a band that has not been located.')}</p><div class="list">${m.bands.map((b,k)=>{const bs=bandSizeLabel(m,b.bp);return `<div class="item"><label class="switch"><input type="checkbox" data-band="${k}" aria-label="${L('显示','Show')} ${esc(bs)}" ${b.show?'checked':''} ${b.excluded?'disabled':''}><span>${esc(bs)}${b.ref?' ★':''}</span></label><span class="tag ${b.manual?'man':b.matched?'ok':''}">${b.excluded?L('已移除','Removed'):b.manual?L('手动','Manual'):b.matched?L('已定位','Located'):L('未定位','Not located')}</span><button class="btn sm ghost" data-locate="${k}">${L('定位','Locate')}</button></div>`;}).join('')}</div><div class="marker-actions"><button class="btn sm" data-f="thin">${L('精简标签','Thin labels')}</button><button class="btn sm" data-f="align">${L('重新识别此泳道','Re-detect this lane')}</button></div><button class="btn sm ghost danger" data-f="del">${L('取消此 Marker','Remove marker role')}</button><p class="hint">${L('重新识别保留手动定位与隐藏/删除选择。操作均可撤销。','Re-detection keeps manual anchors and hidden/removed labels. Changes can be undone.')}</p>`)}
      </div>`;
    }).join('')||`<p class="marker-empty">${G.Ladders.favoritesOf(App.gelKind()).length
      ?L('还没有 Marker。点“点选 Marker 泳道”手动指定，或点上方“按常用重新识别”。','No marker yet. Use Pick a marker lane, or click Re-detect with starred above.')
      :L('还没有 Marker。点“点选 Marker 泳道”手动指定，或先点上方“星标常用…”勾选常用型号。','No marker yet. Use Pick a marker lane, or star your lab’s common ladders first.')}</p>`;
    host.querySelectorAll('.mk-card').forEach(card => {
      const mi=+card.dataset.mi,m=st.markers[mi],q=f=>card.querySelector(`[data-f="${f}"]`);
      q('unit').value=m.unit;q('side').value=m.side;
      q('ladder').onclick=()=>G.MarkerUI.chooseModel(mi,q('ladder'));
      card.querySelectorAll('[data-fav-chip]').forEach(btn=>btn.onclick=()=>{if(btn.dataset.favChip!==m.ladderId)G.MarkerUI.applyModel(m,btn.dataset.favChip);});
      q('guide').onclick=()=>G.MarkerUI.open(mi);
      q('lane').onchange=e=>{if(!G.MarkerUI.assignLane(+e.target.value,mi))e.target.value=String(m.lane);};
      q('unit').onchange=done(e=>{m.unit=e.target.value;App.prefUnit=m.unit;});
      q('side').onchange=done(e=>{m.side=e.target.value;});
      $('markerCardWeight-'+mi).onchange=done(e=>{const w=+e.target.value;if(w===400)delete m.weight;else m.weight=w;});
      G.FigEdit.bindColor('markerCardColor-'+mi,m,true);
      q('align').onclick=done(()=>{App.alignMarker(mi);toast(L('已更新当前泳道，请核对条带','Updated this lane; check the bands'));});
      q('del').onclick=done(()=>App.removeMarker(mi));
      q('thin').onclick=done(()=>{m.bands.forEach(b=>b.show=!b.excluded&&(b.show||b.matched||b.manual));App.thinMarkerLabels(m,false);});
      card.querySelectorAll('[data-band]').forEach(cb=>cb.onchange=done(()=>{const b=m.bands[+cb.dataset.band];b.show=cb.checked;if(cb.checked)delete b.userHidden;else b.userHidden=true;}));
      card.querySelectorAll('[data-locate]').forEach(btn=>btn.onclick=()=>G.MarkerUI.open(mi,+btn.dataset.locate));
      card.querySelectorAll('details[data-section]').forEach(d=>{const top=opened.get(d.dataset.lane+':'+d.dataset.section);if(top&&d.querySelector('.list'))d.querySelector('.list').scrollTop=top;});
    });
    if(focus){
      const card=host.querySelector(`[data-mi="${focus.mi}"]`);
      const el=focus.id?$(focus.id):focus.f?card?.querySelector(`[data-f="${focus.f}"]`):focus.band!=null?card?.querySelector(`[data-band="${focus.band}"]`):null;
      el?.focus({preventScroll:true});
    }
    $('panel').scrollTop=scroll;
  }

  /* ---------- lane list (advanced) ---------- */
  function renderLanes() {
    const st = S(), r = range(), empty = new Set(App.emptyLanes());
    $('laneList').innerHTML = st.lanes.map((l, i) => {
      const out = !r || i < r[0] || i > r[1];
      return `<div class="item${i === App.selLane ? ' sel' : ''}${out ? ' out' : ''}">
        <span class="idx" data-pick="${i}" title="${L('选中这条泳道（之后可按 Delete / ⌫ 删除）', 'Select this lane (then Delete / ⌫ removes it)')}">${i + 1}</span>
        <button class="lane-name-link" data-edit-lane="${i}" title="${L('在成图中编辑', 'Edit on the figure')}">${esc(l.name || (isMarkerLane(i) ? 'M' : '—'))}</button>
        ${empty.has(i) ? `<span class="tag" title="${L('几乎没有条带', 'almost no bands')}">${L('空', 'empty')}</span>` : ''}
        <label class="switch" title="${L('取消 = 从成图剪除（自动加拼接间隙）；选中泳道后按 H 也可切换', 'Untick = remove from the figure (splice gap added); or select the lane and press H')}"><input type="checkbox" data-h="${i}" ${l.hidden ? '' : 'checked'}>${L('显示', 'Show')}</label>
        <button class="x" data-del="${i}" title="${L('删除这条泳道（误识别时用）', 'Delete this lane (if it was detected by mistake)')}">×</button></div>`;
    }).join('');
    $('laneList').querySelectorAll('[data-edit-lane]').forEach(b => b.onclick = () => { if (G.Mobile && isPhone()) G.Mobile.setView('fig'); G.FigEdit.openEd('lane', +b.dataset.editLane); });
    $('laneList').querySelectorAll('[data-h]').forEach(inp => inp.addEventListener('change', e => {
      if (toggleLaneHidden(+inp.dataset.h, !e.target.checked)) App.commit(); else e.target.checked = true;
    }));
    $('laneList').querySelectorAll('[data-pick]').forEach(el => el.onclick = () => {
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      App.selLane = +el.dataset.pick; App.selArrow = -1; listPick = true; App.emit('select'); G.Editor.draw();
    });
    $('laneList').querySelectorAll('[data-del]').forEach(b => b.onclick = done(() => { App.removeLane(+b.dataset.del); App.selLane = -1; toast(L('已删除泳道（Ctrl+Z 可撤销）', 'Lane deleted (Ctrl+Z to undo)')); }));
    $('laneCountNote').textContent = L(`${st.lanes.length} 孔`, `${st.lanes.length} wells`);
    const gridField = $('cropLaneN');
    if (!(document.activeElement === gridField && gridFieldDirty)) gridField.value = r ? r[1] - r[0] + 1 : '';
    $('laneLinked').checked = st.laneLinked !== false;
  }

  /* ---------- annotation list ---------- */
  function renderAnno() {
    const st = S(), rows = [];
    st.groups.forEach((g, k) => rows.push(`<div class="item"><span class="kind">${L('分组', 'Group')}</span>
      <span class="idx" style="width:auto">${Math.min(g.from, g.to) + 1}–${Math.max(g.from, g.to) + 1}</span>
      <input type="text" data-g="${k}" value="${esc((g.text || '').replace(/\n/g, ' ↵ '))}" placeholder="${L('分组文字', 'Group label')}" title="${L('↵ = 换行', '↵ = line break')}"><button class="x" data-gdel="${k}">×</button></div>`));
    st.arrows.forEach((a, k) => rows.push(`<div class="item${k === App.selArrow ? ' sel' : ''}"><span class="kind">${L('箭头', 'Arrow')}</span>
      <button class="btn sm ghost" data-aed="${k}" style="flex:1;justify-content:flex-start">${{ star: '* ', hash: '# ', dagger: '† ' }[a.sym] || ''}${esc(App.arrowLabel(a) || L('（未命名）', '(unnamed)'))}</button><button class="x" data-adel="${k}" title="${L('删除', 'Delete')}" aria-label="${L('删除', 'Delete')}">×</button></div>`));
    st.conditions.forEach((c, r) => rows.push(`<div class="item"><span class="kind">${L('条件', 'Condition')}</span>
      <input type="text" data-c="${r}" value="${esc(c.name)}" placeholder="${L('条件名，如 EcoRI', 'Condition, e.g. EcoRI')}"><button class="x" data-cdel="${r}">×</button></div>`));
    const KIND = { box: L('区域框', 'Box'), bracket: L('括号', 'Bracket'), label: L('文字', 'Text'), note: L('胶内', 'In-gel') };
    const POS = { left: L('左侧', 'left'), right: L('右侧', 'right'), below: L('下方', 'below') };
    // where along the gel edge the text sits; only worth showing once it is off centre
    const atNote = t => {
      if (t.at == null || t.at === '' || !Number.isFinite(+t.at)) return '';
      const a = +t.at;
      return Math.abs(a - 0.5) < 0.005 ? '' : `${Math.round(a * 100)}%`;
    };
    const qrow = (kind, k, text, note) => {
      const sel = App.selAnno && App.selAnno.kind === kind && App.selAnno.k === k;
      return `<div class="item${sel ? ' sel' : ''}"><span class="kind">${KIND[kind]}</span>
        <button class="btn sm ghost" data-qed="${kind}:${k}" style="flex:1;justify-content:flex-start">${esc(text || L('（未命名）', '(unnamed)'))}${note ? ` <span class="h3-note">${note}</span>` : ''}</button><button class="x" data-qdel="${kind}:${k}" title="${L('删除', 'Delete')}" aria-label="${L('删除', 'Delete')}">×</button></div>`;
    };
    const INSET_POS = { right: L('右侧', 'right'), bottom: L('下方', 'below'), left: L('左侧', 'left') };
    (st.boxes || []).forEach((b, k) => {
      const moved = (Number.isFinite(+b.insetDx) && Math.abs(+b.insetDx) > 0.01) || (Number.isFinite(+b.insetDy) && Math.abs(+b.insetDy) > 0.01);
      const note = b.zoom >= 2
        ? [L(`放大 ×${b.zoom}`, `×${b.zoom} inset`), INSET_POS[G.Render.insetPos(b.insetPos)], moved ? L('已微调', 'nudged') : ''].filter(Boolean).join(' · ')
        : '';
      rows.push(qrow('box', k, b.text, note));
    });
    (st.brackets || []).forEach((b, k) => rows.push(qrow('bracket', k, b.text, '')));
    (st.labels || []).forEach((t, k) => rows.push(qrow('label', k, t.text, [POS[t.pos] || '', atNote(t), Number.isFinite(+t.angle) ? `${Math.round(+t.angle)}°` : ''].filter(Boolean).join(' · '))));
    (st.notes || []).forEach((n, k) => {
      const legacy = n.kind === 'arrow';
      const label = n.text || (legacy ? L('箭头', 'Arrow') : L('文本框', 'Text box'));
      const note = legacy ? L('箭头', 'arrow')
        : [L('文本框', 'text box'), n.arrow ? L('带箭头', 'with arrow') : ''].filter(Boolean).join(' · ');
      rows.push(qrow('note', k, label, note));
    });
    const box = $('annoList');
    box.innerHTML = rows.join('');
    // a one-line field: line breaks of a group label show as ↵ and come back as breaks
    box.querySelectorAll('[data-g]').forEach(inp => { const g = st.groups[+inp.dataset.g]; inp.addEventListener('input', live(e => { g.text = e.target.value.replace(/\s*↵\s*/g, '\n'); })); inp.addEventListener('change', done()); });
    box.querySelectorAll('[data-c]').forEach(inp => { const c = st.conditions[+inp.dataset.c]; inp.addEventListener('input', live(e => { c.name = e.target.value; })); inp.addEventListener('change', done()); });
    box.querySelectorAll('[data-gdel]').forEach(b => b.onclick = done(() => st.groups.splice(+b.dataset.gdel, 1)));
    box.querySelectorAll('[data-cdel]').forEach(b => b.onclick = done(() => st.conditions.splice(+b.dataset.cdel, 1)));
    // an open popover may belong to the item being deleted: finish it first
    const closePop = () => { if (G.FigEdit) G.FigEdit.closePop(); };
    box.querySelectorAll('[data-adel]').forEach(b => b.onclick = done(() => { closePop(); st.arrows.splice(+b.dataset.adel, 1); App.selArrow = -1; }));
    box.querySelectorAll('[data-aed]').forEach(b => b.onclick = () => G.FigEdit.arrowPopover(+b.dataset.aed, b));
    box.querySelectorAll('[data-qed]').forEach(b => b.onclick = () => { const [kind, k] = b.dataset.qed.split(':'); App.selAnno = { kind, k: +k }; G.FigEdit.annoPopover(kind, +k, b); G.Editor.draw(); });
    box.querySelectorAll('[data-qdel]').forEach(b => b.onclick = done(() => { closePop(); const [kind, k] = b.dataset.qdel.split(':'); App.removeAnno({ kind, k: +k }); App.selAnno = null; }));
  }

  /* ---------- 6 layout ---------- */
  $('autoWidth').addEventListener('change', done(e => { S().style.autoWidth = e.target.checked; }));
  $('gelW').addEventListener('change', done(e => { S().style.gelWidthMm = E.clamp(+e.target.value || 45, 10, 180); S().style.autoWidth = false; }));
  $('fontPt').addEventListener('change', done(e => { S().style.fontPt = E.clamp(+e.target.value || 7, 4, 14); }));
  $('fontFamily').addEventListener('change', done(e => { S().style.fontFamily = G.Render.fontName(e.target.value); }));
  $('laneFace').addEventListener('change',done(e=>{S().style.laneItalic=e.target.value==='italic';}));
  $('lineW').addEventListener('change', done(e => { S().style.lineWidthPt = E.clamp(+e.target.value || 0.5, 0.25, 2); }));
  // empty = follow the figure font size
  ['lanePt', 'markerPt'].forEach(id => $(id).addEventListener('change', done(e => { const v = +e.target.value; S().style[id] = e.target.value === '' || !(v > 0) ? null : E.clamp(v, 4, 14); })));
  $('groupFit').addEventListener('change', done(e => { S().style.groupFit = e.target.value; }));
  $('minFontPt').addEventListener('change', done(e => { S().style.minFontPt = E.clamp(+e.target.value || 5, 4, 10); }));
  const anglePresets=['0','30','45','60','90'];
  function angleControls(){
    if(!S())return;const value=G.Render.labelAngle(S().style.labelAngle),auto=value==='auto';
    const angle=auto?(lastFig?.angle||0):+value;
    $('labelAngle').value=auto?'auto':anglePresets.includes(value)?value:'custom';
    if(document.activeElement!==$('laneAngleNumber'))$('laneAngleNumber').value=angle;
    $('laneAngleSlider').value=angle;
    $('angleInfo').textContent=auto?L(`自动 · 当前 ${angle}°`,`Auto · currently ${angle}°`):L(`自定义 · ${angle}°`,`Manual · ${angle}°`);
    const name=L('泳道名角度','Lane-name angle');$('laneAngleSlider').setAttribute('aria-label',name);$('laneAngleNumber').setAttribute('aria-label',name);
    placeFigureMenus();
  }
  function setAngle(value,commit){
    if(!S())return;const angle=G.Render.labelAngle(value);if(S().style.labelAngle===angle){angleControls();return;}
    S().style.labelAngle=angle;commit?App.commit():App.refresh();
  }
  $('labelAngle').addEventListener('change',e=>setAngle(e.target.value==='custom'?String(lastFig?.angle||0):e.target.value,true));
  $('laneAngleSlider').addEventListener('input',e=>setAngle(e.target.value,false));
  $('laneAngleSlider').addEventListener('change',()=>{if(S()){App.commit();angleControls();}});
  $('laneAngleNumber').addEventListener('change',e=>{
    if(e.target.value.trim()===''||!Number.isFinite(+e.target.value)){angleControls();e.target.value=G.Render.labelAngle(S()?.style.labelAngle)==='auto'?(lastFig?.angle||0):S().style.labelAngle;return;}
    const value=G.Render.labelAngle(e.target.value);e.target.value=value;setAngle(value,true);
  });
  $('laneAngleNumber').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();e.target.blur();}});
  ['laneNumbers', 'frame', 'groupTicks', 'laneNamesAboveConditions'].forEach(id => $(id).addEventListener('change', done(e => { S().style[id] = e.target.checked; })));
  $('panelLetter').addEventListener('change', done(e => { S().style.panelLetter = e.target.value.trim(); }));
  $('laneNumberMode').addEventListener('change', done(e => { S().style.laneNumberMode = e.target.value; }));
  // journal column width = total figure width (labels included): solve for the gel width
  $('widthPreset').addEventListener('change', e => {
    const target = +e.target.value; e.target.value = '';
    if (!S() || !target) return;
    const st = S().style;
    st.gelWidthMm = App.gelWidthMm(); st.autoWidth = false;
    for (let k = 0; k < 4; k++) {   // label widths depend weakly on the gel width; a few rounds converge
      const f = App.buildFigure(false), total = f.w / G.Render.MM;
      st.gelWidthMm = E.clamp(Math.round(st.gelWidthMm + (target - total)), 10, 180);
    }
    App.commit();
    const tot = (App.buildFigure(false).w / G.Render.MM).toFixed(1);
    toast(L(`成图总宽 ${tot} mm（凝胶 ${st.gelWidthMm} mm）`, `Figure width ${tot} mm (gel ${st.gelWidthMm} mm)`));
  });
  $('btnResetLayout').onclick = done(() => { App.resetLayout(); toast(L('版式已重置为默认（Ctrl+Z 可撤销）', 'Layout reset to defaults (Ctrl+Z to undo)')); });
  function updateDpiLine() {
    const eff = Math.round(App.effectiveDpi()), safe = App.maxSafeWidthMm(300), w = App.gelWidthMm();
    const host = $('dpiLine');
    if (eff >= 300) {
      host.className = 'dpiline is-ok';
      host.innerHTML = `<div class="dpi-head"><span class="dpi-title">${L('原图有效清晰度', 'Effective gel resolution')}</span><span class="dpi-badge ok">${eff} dpi · ≥ 300</span></div>`;
      return;
    }
    host.className = 'dpiline is-low';
    const desc = safe < 10
      ? L(
        `原图横向像素过少（最窄 10 mm 下仍不足 300 dpi），导图片会被拉伸放大；建议直接导 <b>PPTX</b> 或 <b>SVG</b>（文字矢量、原图不拉伸）。`,
        `Too few horizontal pixels (below 300 dpi even at the 10 mm minimum); export <b>PPTX</b> or <b>SVG</b> for crisp vector text without upscaling.`)
      : safe < 22
        ? L(
          `当前 ${w} mm 下原图像素被拉伸（仅 ${eff} dpi）；不拉伸宽度仅 <b>${safe} mm</b>（偏窄），做 PPT 或记录推荐直接导 <b>PPTX</b> / <b>SVG</b>。`,
          `Source pixels are stretched at ${w} mm (${eff} dpi); non-upscaled width is only <b>${safe} mm</b> (narrow) — <b>PPTX</b> / <b>SVG</b> is recommended for slides and notes.`)
        : L(
          `当前 ${w} mm 宽度下原图像素被拉伸放大，导图片会显糊。投稿请缩窄至 <b>${safe} mm</b>；做 PPT 或实验记录可直接导 <b>PPTX</b> / <b>SVG</b>（文字矢量、原图不拉伸）。`,
          `Source pixels are stretched at ${w} mm, making raster exports look soft. Shrink to <b>${safe} mm</b> for crisp 300 dpi print, or export <b>PPTX</b> / <b>SVG</b> for slides and notes.`);
    const fixBtn = safe >= 10 && w > safe
      ? `<div class="dpi-actions"><button type="button" class="btn sm dpi-fix-btn" id="btnSafeW">${L(`改为 ${safe} mm`, `Use ${safe} mm`)}</button></div>`
      : '';
    host.innerHTML = `<div class="dpi-head"><span class="dpi-title">${L('原图有效清晰度', 'Effective gel resolution')}</span><span class="dpi-badge bad">${eff} dpi · &lt; 300</span></div><p class="dpi-desc">${desc}</p>${fixBtn}`;
    const b = $('btnSafeW');
    if (b) b.onclick = done(() => { S().style.autoWidth = false; S().style.gelWidthMm = Math.max(10, safe); });
  }
  $('fitFull').onclick = () => G.Editor.fitFull();
  $('fitCrop').onclick = () => G.Editor.fitCrop();

  /* ---------- status + coach ---------- */
  function updateStatus() {
    const st = S(), r = range(), fl = figLanes();
    const named = fl.filter(i => st.lanes[i].name).length;
    const visMk = r ? st.markers.filter(m => m.lane >= r[0] && m.lane <= r[1]) : [];
    const lowMk = visMk.filter(m => m.score != null && m.score < 0.6);
    const set = (id, txt, cls) => { const el = $(id); el.textContent = txt; el.className = 'sec-status' + (cls ? ' ' + cls : ''); };
    set('stImage', (st.rotation ? L(`已转正 ${st.rotation}° · `, `rotated ${st.rotation}° · `) : '')
      + (App.isColour() ? L('保留原色', 'original colour') : App.displayDark() ? L('黑底白带', 'white on black') : L('白底黑带', 'dark on white'))
      + (!App.isColour() && st.saturatedInCrop ? L(' · 有过曝', ' · saturated') : ''), !App.isColour() && st.saturatedInCrop ? 'warn' : '');
    set('stRange', r ? L(`孔 ${r[0] + 1}–${r[1] + 1} · ${fl.length} 条`, `wells ${r[0] + 1}–${r[1] + 1} · ${fl.length} lanes`) : '');
    set('stNames', `${named}/${fl.length}`);
    set('stMarker', visMk.length ? (lowMk.length ? L('请核对型号', 'check ladder') : String(visMk.length)) : L('无', 'none'), lowMk.length || !visMk.length ? 'warn' : '');
    const hasAnno = [st.groups, st.conditions, st.arrows, st.boxes, st.brackets, st.labels, st.notes].some(a => a && a.length);
    const secs = document.querySelectorAll('#sections .sec');
    const done = [true, !!r, visMk.length > 0 && !lowMk.length, hasAnno, false];
    secs.forEach((s, i) => { s.classList.toggle('done', !!done[i]); s.classList.remove('todo'); });
    const firstTodo = [false, !r, !(visMk.length > 0 && !lowMk.length)].findIndex(Boolean);
    if (firstTodo >= 0 && secs[firstTodo]) secs[firstTodo].classList.add('todo');
    // coach: the single most useful next step
    let msg, ok = false;
    if (!r) msg = P(L('拖动原图上的红框包含泳道，再点左侧“框内重新识别泳道和 Marker”', 'Frame the lanes with the red box, then use Re-detect lanes + markers in crop on the left'),
      L('在「原图」页拖红框包含泳道，再到「设置」点“框内重新识别泳道和 Marker”', 'Frame the lanes on the Image tab, then use Re-detect lanes + markers in crop in Settings'));
    else if (named < fl.length) msg = P(L(`下一步：在右侧成图上<b>点灰色的泳道号</b>输入名称，回车跳到下一条（还差 ${fl.length - named} 条）`,
      `Next: <b>click a grey lane number</b> on the figure and type its name; Enter moves on (${fl.length - named} to go)`),
      L(`下一步：在「成图」页<b>点灰色泳道号</b>输入名称，键盘上的“下一项”跳到下一条（还差 ${fl.length - named} 条）`,
        `Next: on the Figure tab <b>tap a grey lane number</b> and type; the keyboard’s Next key moves on (${fl.length - named} to go)`));
    else if (!visMk.length) msg = P(L('没有 Marker：点左侧“点选 Marker 泳道”指定，或先“星标常用”再重新识别', 'No marker: use Pick a marker lane on the left, or star common ladders and re-detect'),
      L('没有 Marker：在「设置 → Marker」点“点选 Marker 泳道”，或先“星标常用”再重新识别', 'No marker: use Pick a marker lane in Settings → Marker, or star common ladders and re-detect'));
    else if (lowMk.length) msg = L(`孔 ${lowMk[0].lane + 1} 的 Marker 吻合度低：<b>核对型号</b>，或点“核对条带 → 首尾两点对齐”`, `The marker in well ${lowMk[0].lane + 1} fits poorly — <b>check ladder</b> or use 2-point align`);
    else {
      msg = P(L('已可导出 —— 右上角<b>导出 PNG</b>；需要分组、箭头、+/− 时用左侧"标注"', 'Ready — <b>Export PNG</b> at the top right; add groups, arrows or +/− rows under "Annotations"'),
        L('已可导出 —— 点右下角<b>导出</b>；分组、箭头、+/− 在「设置 → 标注」', 'Ready — tap <b>Export</b> at the bottom right; groups, arrows and +/− rows are under Settings → Annotations'));
      ok = true;
    }
    $('coachText').innerHTML = msg;
    $('coachText').title = $('coachText').textContent || '';
    $('coach').classList.toggle('done', ok);
    $('imgChip').classList.toggle('warn', st.saturatedInCrop > 0);
    $('imgChip').classList.toggle('ready', !st.saturatedInCrop);
  }

  function syncControls() {
    const st = S(), y = st.style;
    $('invChk').checked = !!st.levels.invert;
    const colour = App.isColour();
    $('imageColourField').classList.toggle('hidden',!App.hasColour());
    $('imageAngleState').textContent=L(`当前 ${st.rotation}°`,`Current ${st.rotation}°`);
    $('imageAdjustState').textContent=st.levels.gamma!==1?'Gamma '+st.levels.gamma+' · '+L('非线性','nonlinear'):L('线性调整','Linear');
    $('imageAdjustState').classList.toggle('warn-text',st.levels.gamma!==1);
    $('displayModeSeg').querySelectorAll('[data-display]').forEach(b => {
      b.disabled = b.dataset.display === 'colour' && !App.hasColour();
      b.classList.toggle('on', b.dataset.display === (colour ? 'colour' : 'gray'));
    });
    $('displayModeNote').textContent = !App.hasColour()
      ? L('原文件没有可用颜色，不能还原成真实彩图。', 'The source has no colour data to restore.')
      : colour ? L('保留原色，仍可旋转、裁切和标注。灰度的反色、对比度和 Gamma 不会应用到彩图。', 'Original colours are retained; rotation, crop and annotations still work. Grayscale inversion, contrast and gamma are not applied.')
        : L('识别一直使用灰度；切换显示不会改变泳道和标注。', 'Detection always uses grayscale; switching appearance keeps lanes and annotations.');
    $('grayPolarity').classList.toggle('hidden', colour);
    $('grayAdjustments').classList.toggle('hidden', colour);
    $('lvBlack').value = toSlider(st.levels.black); $('lvWhite').value = toSlider(st.levels.white);
    $('lvBlackV').textContent = pct(st.levels.black); $('lvWhiteV').textContent = pct(st.levels.white);
    $('rot').value = st.rotation; $('rotNum').value = st.rotation; $('rotV').textContent = st.rotation + '°';
    $('rotAuto').textContent = App.autoRotation != null ? L(`自动检测 ${App.autoRotation}°`, `auto ${App.autoRotation}°`) : '';
    const kind = App.gelKind();
    document.querySelectorAll('#gelSeg button').forEach(b => b.classList.toggle('on', b.dataset.gel === kind));
    const det = App.gelDetection;
    $('gelTypeNote').textContent = det ? (det.manual ? L('手动指定', 'set by you') : L(`自动判断 ${Math.round((det.confidence || 0) * 100)}%`, `detected ${Math.round((det.confidence || 0) * 100)}%`)) : '';
    $('gelTypeWhy').textContent = det && det.reasons && det.reasons.length
      ? (det.manual ? L('识别错了可以在这里切换；切换会保留泳道名、分组和箭头。', 'Detection can be wrong — switch here. Names, groups and arrows are kept.')
        : L('判断依据：', 'Detected from: ') + det.reasons.filter(r => (r.w > 0) === (kind === 'protein')).slice(0, 3).map(r => App.gelReasonText(r)).filter(Boolean).join(L('；', '; ')))
      : '';
    // say what the figure actually looks like now: the source may already be dark-bands-on-white
    const darkBg = !!App.S.bright !== !!st.levels.invert;
    $('invNote').textContent = L(`当前成图：${darkBg ? '黑底白带' : '白底黑带'}`, `Figure now: ${darkBg ? 'white bands on black' : 'dark bands on white'}`)
      + (App.invertInherited ? L('（沿用了上次的选择）', ' (kept from last time)') : '');
    $('laneNumberMode').value = y.laneNumberMode || 'well';
    updateClipLine(); updateDpiLine(); updateEmptyBar(); updateSpliceBox();
    $('gamma').value = st.levels.gamma; $('gammaUnlock').checked = st.levels.gamma !== 1; $('gamma').disabled = st.levels.gamma === 1 && !$('gammaUnlock').checked;
    $('autoWidth').checked = !!y.autoWidth; $('gelW').value = App.gelWidthMm(); $('gelW').disabled = !!y.autoWidth;
    $('fontPt').value = y.fontPt; $('lineW').value = y.lineWidthPt; angleControls();
    $('fontFamily').value = G.Render.fontName(y.fontFamily);
    $('laneFace').value=y.laneItalic?'italic':'normal';
    ['lanePt', 'markerPt'].forEach(id => { $(id).value = y[id] || ''; $(id).placeholder = y.fontPt; });
    $('groupFit').value = y.groupFit || 'wrap'; $('minFontPt').value = y.minFontPt || 5;
    $('minFontRow').classList.toggle('hidden', (y.groupFit || 'wrap') !== 'shrink');
    ['laneNumbers', 'frame', 'groupTicks', 'laneNamesAboveConditions'].forEach(id => { $(id).checked = !!y[id]; });
    $('panelLetter').value = y.panelLetter || '';
    $('dpiTop').value = String(y.dpi);
    $('stLayout').textContent = `${App.gelWidthMm()} mm · ${y.fontPt} pt`;
    $('imgChipName').textContent = st.file.name;
    $('imgChip').title = `${App.src.w} × ${App.src.h} px · ${st.file.bits}-bit${st.file.dpi ? ' · ' + Math.round(st.file.dpi) + ' dpi' : ''}` + L('（点击更换图片）', ' (click to replace)');
    if ($('menuReplaceKeep')) $('menuReplaceKeep').classList.toggle('hidden', !st);
    $('btnUndo').disabled = App.hist.length < 2; $('btnRedo').disabled = !App.future.length;
    drawHisto();
  }

  /* ---------- histogram ---------- */
  let histCache = null;
  function drawHisto() {
    const cv = $('histo'), st = S();
    if (!st || !cv.clientWidth) return;
    const dpr = window.devicePixelRatio || 1, W = cv.width = cv.clientWidth * dpr, H = cv.height = 40 * dpr;
    const ctx = cv.getContext('2d');
    const key = [st.file && st.file.sha256 || '', st.orient || '', st.rotation, st.crop.x, st.crop.y, st.crop.w, st.crop.h].join('|');
    if (!histCache || histCache.key !== key) {
      const c = App.cropImg(), bins = new Float32Array(200), step = Math.max(1, (c.data.length / 300000) | 0);
      for (let i = 0; i < c.data.length; i += step) bins[Math.min(199, (Math.sqrt(Math.max(0, c.data[i])) * 200) | 0)]++;
      let mx = 0; for (let i = 0; i < 200; i++) { bins[i] = Math.log1p(bins[i]); mx = Math.max(mx, bins[i]); }
      histCache = { key, bins, mx };
    }
    const { bins, mx } = histCache;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#c3cad4';
    for (let i = 0; i < 200; i++) { const h = bins[i] / mx * (H - 3); ctx.fillRect(i / 200 * W, H - h, W / 200 + 0.5, h); }
    const bx = Math.sqrt(st.levels.black) * W, wx = Math.sqrt(st.levels.white) * W;
    ctx.fillStyle = 'rgba(47,111,235,.16)'; ctx.fillRect(bx, 0, wx - bx, H);
    ctx.fillStyle = '#2f6feb'; ctx.fillRect(bx - 1, 0, 2, H); ctx.fillRect(wx - 1, 0, 2, H);
  }

  /* ---------- preview ---------- */
  let lastFig = null, buildMs = 0, lastLive = 0, liveTimer = 0;
  let figZoom = 1;   // × the fitted size; the phone's zoom button reads small labels this way
  // live updates while dragging: skip frames when building the figure is slow (large images),
  // always finishing with a final render shortly after the last input
  function livePreview() {
    clearTimeout(liveTimer);
    const gap = buildMs > 30 ? Math.min(400, buildMs * 3) : 0, now = performance.now();
    if (now - lastLive >= gap) { lastLive = now; updatePreview(); }
    else liveTimer = setTimeout(() => { lastLive = performance.now(); updatePreview(); }, gap);
  }
  // Safari draws nothing for a CSS drop-shadow() on an inline SVG group, so the edit highlight is an SVG
  // filter instead. It lives here, in the preview markup only: exported files must not carry it.
  // The region is a percentage of the element's box, so a thin arrow still gets its glow.
  const GLOW_DEFS = '<defs>'
    + '<filter id="gf-glow-hover" x="-30%" y="-30%" width="160%" height="160%">'
    + '<feDropShadow dx="0" dy="0" stdDeviation=".6" flood-color="#2f6feb"/>'
    + '<feDropShadow dx="0" dy="0" stdDeviation=".6" flood-color="#2f6feb"/></filter>'
    + '<filter id="gf-glow-active" x="-30%" y="-30%" width="160%" height="160%">'
    + '<feDropShadow dx="0" dy="0" stdDeviation="1" flood-color="#2f6feb"/>'
    + '<feDropShadow dx="0" dy="0" stdDeviation="1" flood-color="#2f6feb"/></filter>'
    + '</defs>';
  function updatePreview() {
    const st = S();
    let f;
    const t0 = performance.now();
    try { f = App.buildFigure(true); } catch (e) { console.error(e); return; }
    buildMs = buildMs ? buildMs * 0.6 + (performance.now() - t0) * 0.4 : performance.now() - t0;
    lastFig = f;
    $('preview').innerHTML = f.svg;
    $('preview').querySelector('svg')?.insertAdjacentHTML('afterbegin', GLOW_DEFS);
    showWarnings(f.warnings);
    const svg = $('preview').querySelector('svg'), box = $('previewBox').getBoundingClientRect();
    const basePad = parseFloat(getComputedStyle($('preview')).paddingLeft) || 24, pad = 2 * basePad;
    const ph = isPhone();
    const bannerEl = $('modeBanner'), bannerRect = ph && bannerEl && !bannerEl.classList.contains('hidden') ? bannerEl.getBoundingClientRect() : null;
    const topH = bannerRect && bannerRect.height > 0 && box.height > 0
      ? Math.min(Math.max(0, box.height * 0.34), Math.max(0, bannerRect.bottom + 8 - box.top - basePad))
      : 0;
    const warnEl = $('warnings'), warnRect = !ph && warnEl.children.length ? warnEl.getBoundingClientRect() : null;
    const warnH = warnRect && warnRect.height > 0 ? Math.min(Math.max(0, box.height * 0.34), warnRect.height + 12) : 0;
    $('preview').style.paddingTop = topH ? (basePad + topH) + 'px' : '';
    $('preview').style.paddingBottom = warnH ? (basePad + warnH) + 'px' : '';
    const k = Math.max(0.5, Math.min((box.width - pad) / f.w, (box.height - pad - topH - warnH) / f.h, 4)) * figZoom;
    svg.removeAttribute('width'); svg.removeAttribute('height');
    svg.style.width = (f.w * k) + 'px'; svg.style.height = (f.h * k) + 'px';
    $('figSize').textContent = `${(f.w / G.Render.MM).toFixed(1)} × ${(f.h / G.Render.MM).toFixed(1)} mm`;
    angleControls();
    // legend suggestions are English: they go into the manuscript
    const hints = G.Export.legendHints(st);
    $('legendHints').innerHTML = hints.length ? `<b>${L('图注可参考', 'Legend notes')}</b>` + hints.map(esc).join('<br>') : '';
    if (G.FigEdit) G.FigEdit.afterRender(f);
  }

  // the favourite list depends on the gel type, which is only known once an image is loaded
  let favKind = null;
  function renderPanel() {
    renderLanes(); renderMarkers(); renderAnno(); renderFavSummary();
    if (favKind !== App.gelKind()) { favKind = App.gelKind(); renderFavs(); }
  }

  let lastSrcDim = '';
  App.on(what => {
    if(what==='loaded'){if(rcSession)rcSession.close(null);
      const hadLib=!$('markerLibDlg').classList.contains('hidden'),hadPreset=!$('presetDlg').classList.contains('hidden');
      closeMarkerLibrary(hadLib);closePresetDialog(hadPreset);
      $('reuseRecentMenu').open=false;for(const id of ['rotationFine','contrastManual','gammaControls','gelDetectionDetails'])$(id).open=false;clearImageGrid();}
    else if(what==='change'&&!$('markerLibDlg').classList.contains('hidden')&&(S()!==libraryState||libraryMarkers.some(m=>!S()?.markers.includes(m))))closeMarkerLibrary(true);
    if (!S()) return;
    if (what === 'change' && pfSession && !$('preflightDlg').classList.contains('hidden')) renderPreflightSession();
    const curDim = App.src ? `${App.src.w}x${App.src.h}` : '';
    if (what === 'loaded') {
      lastSrcDim = curDim;
      $('figureTools').classList.remove('hidden'); $('figureNames').classList.add('hidden');
      requestAnimationFrame(() => { G.Editor.resize(); G.Editor.fitCrop(); });
      $('emptyState').classList.add('hidden'); $('draftBox').classList.add('hidden'); $('sections').classList.remove('hidden');
      histCache = null; renderExposures();
      // lanes that had to be re-spaced because neighbours ran together: worth a look before naming
      if (App.laneNotice) toast(App.laneNotice, 6000);
      // say which kind of gel was recognised: the user must notice before typing anything
      const det = App.gelDetection;
      if (det && !det.manual) {
        const pct = Math.round((det.confidence || 0) * 100);
        if (App.gelKind() === 'protein') toast(P(L(`识别为蛋白胶（${pct}%）：Marker 按 kDa 标注。不是蛋白胶？在左侧第 1 步切换。`,
          `Read as a protein gel (${pct}%): marker sizes in kDa. Not protein? Switch in step 1 on the left.`),
          L(`识别为蛋白胶（${pct}%）：Marker 按 kDa 标注。不是蛋白胶？在「设置」第 1 步切换。`,
            `Read as a protein gel (${pct}%): marker sizes in kDa. Not protein? Switch in Settings, step 1.`)), 5200);
        else if (pct >= 60) toast(L(`识别为 DNA 胶（${pct}%）：Marker 按 bp 标注`, `Read as a DNA gel (${pct}%): marker sizes in bp`), 3200);
      }
    }
    if (what === 'refresh') { livePreview(); return; }
    clearTimeout(liveTimer);
    if (what === 'select') { renderLanes(); renderAnno(); return; }
    if (curDim && lastSrcDim && curDim !== lastSrcDim) {
      lastSrcDim = curDim;
      histCache = null;
      requestAnimationFrame(() => { G.Editor.resize(); G.Editor.fitCrop(); });
    } else if (curDim) {
      lastSrcDim = curDim;
    }
    renderExposures();
    if (!$('figureNames').classList.contains('hidden') && document.activeElement !== $('laneBulk')) prefillBulkNames();
    syncControls(); renderPanel(); updateStatus(); updatePreview();
  });
  window.addEventListener('resize', () => { if (S()) { updatePreview(); drawHisto(); } });

  G.UI = {
    toast, layoutOverlays, observeOverlay, updatePreview, figLanes, range, esc, markerUnitOptions, openMarkerLibrary, openPresetDialog, bindMarkerDialog, deleteCustomLadder, flushPending, archiveCurrent, offerDraft, ladderOptions, lastFig: () => lastFig, preflight, renderExposures, openProject, load, replaceWithAnnotations, isPhone, phoneMq, openHelp, closeHelp, restoresFocus,
    figZoom: () => figZoom,
    setFigZoom(z) { figZoom = z; if (S()) updatePreview(); },
    backdropClick, modalOpen, trapTab
  };
  $('btnUndo').disabled = $('btnRedo').disabled = true;
  offerDraft();

  /* ---------- development / self-test URL parameters ----------
   * ?demo=1 loads the synthetic gel; ?uitest=1 runs js/uitest.js; ?annot=1, ?names=, ?range=, ?groups=,
   * ?arm=arrow and ?png=<dpi> set up states for screenshots; ?src=<url> loads a local file (for tests). */
  const qs = new URLSearchParams(location.search);
  if (qs.get('demo') === '1' || qs.get('demo') === 'protein' || qs.get('src')) setTimeout(async () => {
    App.forceJsHash = true;
    if (qs.get('src')) {
      const src = qs.get('src'), buf = await (await fetch(src)).arrayBuffer();
      await App.load({ name: decodeURIComponent(src.split('/').pop()), buffer: buf });
    } else await App.load(qs.get('demo') === 'protein' ? demoProteinFile() : demoFile());
    const st = S();
    if (qs.get('annot') === '1') {
      const prot = App.gelKind() === 'protein';
      const names = prot
        ? ['M', 'WT', 'WT', 'KO-1', 'NTC', '*lacZ*-1', '*lacZ*-2', 'IP', 'IP', 'Clone A', 'Clone B']
        : ['M', 'WT', 'WT', 'KO-1', 'NTC', '*lacZ*-1', '*lacZ*-2', 'pUC19', 'pUC19', 'Clone A', 'Clone B'];
      figLanes().forEach((li, k) => { st.lanes[li].name = names[k] || ''; });
      const fl = figLanes();
      st.groups = prot ? [{ from: fl[1], to: fl[3], text: 'Input' }, { from: fl[5], to: fl[8], text: 'IP' }]
        : [{ from: fl[1], to: fl[3], text: 'Genotyping' }, { from: fl[5], to: fl[8], text: 'Plasmid' }];
      st.conditions = [{ name: prot ? 'Dox' : 'EcoRI', values: st.lanes.map((l, i) => (fl.indexOf(i) > 0 ? (fl.indexOf(i) % 2 ? '+' : '−') : '')) }];
      const target = prot ? 55 : 1500;
      const bt = st.markers[0] && st.markers[0].bands.find(b => b.bp === target);
      st.arrows = bt ? [{ y: bt.y, text: prot ? 'Target' : 'Product', size: true, side: '' }] : [];
    }
    if (qs.get('names')) { const n = qs.get('names').split(','); figLanes().forEach((li, k) => { if (n[k] != null) st.lanes[li].name = n[k]; }); }
    if (qs.get('range')) { const [a, b] = qs.get('range').split('-').map(Number); App.setLaneRange(a - 1, b - 1); App.afterRangeChange(); }
    if (qs.get('groups')) {
      const fl = figLanes();
      st.groups = qs.get('groups').split(';').map(g => { const [r, t] = g.split(':'); const [a, b] = r.split('-').map(Number); return { from: fl[a - 1], to: fl[(b || a) - 1], text: t || '' }; });
    }
    App.commit();
    if (qs.get('arm') === 'arrow') G.FigEdit.setMode('arrow');
    if (qs.get('uitest') === '1') { const s = document.createElement('script'); s.src = 'js/uitest.js'; document.body.appendChild(s); return; }
    if (qs.get('png')) {
      const f = App.buildFigure(false), c = await G.Export.svgToCanvas(f.svg, f.w, f.h, +qs.get('png'));
      const pre = document.createElement('pre'); pre.id = 'figpng'; pre.style.display = 'none'; pre.textContent = c.toDataURL('image/png'); document.body.appendChild(pre);
    }
    const r = range();
    document.title = 'READY ' + JSON.stringify({
      file: st.file.name, rot: st.rotation, crop: st.crop, lanes: st.lanes.map(l => Math.round(l.x)), range: r && [r[0] + 1, r[1] + 1],
      halfW: Math.round(st.laneHalfW), markers: st.markers.map(m => ({ lane: m.lane + 1, ladder: m.ladderId, unit: m.unit, score: Math.round((m.score || 0) * 100) / 100 })),
      gelType: App.gelKind(), gelConfidence: App.gelDetection ? Math.round((App.gelDetection.confidence || 0) * 100) / 100 : null,
      coach: $('coachText').textContent
    });
  }, 50);
})(window);

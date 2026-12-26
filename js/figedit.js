/* Direct editing on the figure preview: click a lane name to type (Enter = next lane), drag across
 * lane names to make a group, click +/- cells to cycle, click an arrow for its size/label popover,
 * and the "place arrow" mode (click a band in either view). */
(function (G) {
  'use strict';
  const App = G.App, L = G.L, $ = id => document.getElementById(id);
  const S = () => App.S;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const fed = $('floatEd'), pop = $('popover'), prev = $('preview');
  const composing = e => e.isComposing || e.keyCode === 229;
  const coarse = matchMedia('(pointer: coarse)');
  const phone = () => !!(G.UI && G.UI.isPhone());
  const touch = () => !!(G.Mobile?.isPhone?.() || phone() || coarse.matches);
  let groupStart = null;   // touch: first lane name tapped for a group line

  /* ---------- modes ---------- */
  function modeText(m) {
    if (!m) return '';
    const t = touch();
    // on a phone the image is a tab of its own, not "on the left"
    if (m === 'group' && groupStart != null) return L('再点按最后一个泳道名', 'Now tap the last lane name');
    return m === 'arrow' ? (t ? L('点按目标条带（原图或成图上都行），自动吸附并估算大小', 'Tap the target band (on either image); it snaps to the band and estimates the size')
        : L('点击目标条带（原图或成图上都行），自动吸附并估算大小', 'Click the target band (on either image); it snaps to the band and estimates the size'))
      : m === 'group' ? (t ? L('依次点按第一个和最后一个泳道名，生成分组横线', 'Tap the first lane name, then the last, to make the group line')
        : L('在成图上从第一个泳道名拖到最后一个，松开即生成分组横线', 'Drag from the first to the last lane name on the figure; release to create the group line'))
      : m === 'box' ? (phone() ? L('在原图上按住拖出一个矩形，框住要强调的条带', 'Drag a rectangle on the image around the bands to highlight')
        : L('在左侧原图上按住拖出一个矩形，框住要强调的条带', 'On the image on the left, drag a rectangle around the bands to highlight'))
      : m === 'bracket' ? (phone() ? L('在原图上从上往下拖，选出括号覆盖的区域（如拖尾、多聚体）', 'Drag from top to bottom on the image over the region the bracket covers (smear, oligomers …)')
        : L('在左侧原图上从上往下拖，选出括号覆盖的区域（如拖尾、多聚体）', 'On the image on the left, drag from top to bottom over the region the bracket covers (smear, oligomers …)'))
      : m === 'marker-lane' ? (t ? L('点按原图中的 Marker 泳道，或点按成图上的泳道名；选中后可核对型号和条带', 'Tap the marker lane on the image, or its name on the figure; then review the ladder and bands')
        : L('点原图中的 Marker 泳道，或点成图上的泳道名；选中后可核对型号和条带', 'Click the marker lane on the image, or its name on the figure; then review the ladder and bands'))
      : m === 'marker-band' ? (t ? L('点按黄色 Marker 泳道的实际条带选大小，或先点按参考图大小再定位；拖黄线微调', 'Tap a band on the yellow marker lane to choose its size, or tap a reference size first; drag yellow lines to adjust')
        : L('点黄色 Marker 泳道的实际条带选大小，或先点参考图大小再定位；拖黄线微调', 'Click a band on the yellow marker lane to choose its size, or choose a reference size first; drag yellow lines to adjust'))
      : m === 'note' ? (t ? L('点按胶图上要写字的位置（原图或成图都行），然后输入文字', 'Tap where the text should go on the gel (either view), then type it')
        : L('点胶图上要写字的位置（原图或成图都行），然后输入文字', 'Click where the text should go on the gel (either view), then type it'))
      : m === 'lane' ? (t ? L('点按要加泳道的位置（红框内）', 'Tap where the new lane goes (inside the red box)')
        : L('点一下要加泳道的位置（红框内）', 'Click where the new lane goes (inside the red box)')) : '';
  }
  const refreshModeText = () => {
    if (!App.mode) return;
    if (App.mode === 'marker-band' && G.MarkerUI?.refreshBanner?.()) return;
    $('modeText').textContent = modeText(App.mode);
  };
  const RAW_MODES = new Set(['arrow', 'box', 'bracket', 'marker-lane', 'marker-band', 'lane']);
  function placeModeBanner() {
    if (phone()) return;
    const banner = $('modeBanner');
    const target = RAW_MODES.has(App.mode) ? $('editorBox') : $('previewBox');
    if (banner && target && banner.parentNode !== target) target.appendChild(banner);
  }
  function setMode(m) {
    App.mode = m;
    groupStart = null;
    placeModeBanner();
    $('modeBanner').classList.toggle('hidden', !m);
    $('modeText').textContent = modeText(m);
    $('btnAddArrow').classList.toggle('on', m === 'arrow');
    $('btnAddGroup').classList.toggle('on', m === 'group');
    $('btnAddBox').classList.toggle('on', m === 'box');
    $('btnAddBracket').classList.toggle('on', m === 'bracket');
    $('btnAddNote').classList.toggle('on', m === 'note');
    prev.classList.toggle('arming', m === 'arrow' || m === 'note');
    if (G.MarkerUI) G.MarkerUI.modeChanged(m);
    G.Editor.draw();
  }
  $('modeCancel').onclick = () => setMode(null);
  $('btnAddArrow').onclick = () => { if (S()) setMode(App.mode === 'arrow' ? null : 'arrow'); };
  $('btnAddGroup').onclick = () => { if (S()) setMode(App.mode === 'group' ? null : 'group'); };
  $('btnAddBox').onclick = () => { if (S()) setMode(App.mode === 'box' ? null : 'box'); };
  $('btnAddBracket').onclick = () => { if (S()) setMode(App.mode === 'bracket' ? null : 'bracket'); };
  $('btnAddNote').onclick = () => { if (S()) setMode(App.mode === 'note' ? null : 'note'); };
  $('btnAddLabel').onclick = () => {
    if (!S()) return;
    // the first side text goes on the left (where blot panels name the stain / antibody), later ones below
    S().labels.push({ text: '', pos: S().labels.some(t => t.pos === 'left') ? 'below' : 'left' });
    App.commit();
    App.openAnno('label', S().labels.length - 1);
  };

  // a box / bracket was drawn on the image (r in image pixels); tiny drags become a sensible default
  App.createAnno = function (kind, r) {
    const c = S().crop;
    if (kind === 'box') {
      if (r.w < 6 || r.h < 6) { const w = c.w * 0.14, h = c.h * 0.07; r = { x: r.x - w / 2, y: r.y - h / 2, w, h }; }
      S().boxes.push({ x: r.x, y: r.y, w: r.w, h: r.h, text: '', dash: true, zoom: 0 });
    } else {
      let y1 = r.y, y2 = r.y + r.h;
      if (y2 - y1 < 6) { y1 = r.y - c.h * 0.05; y2 = r.y + c.h * 0.05; }
      S().brackets.push({ y1: Math.max(c.y, y1), y2: Math.min(c.y + c.h, y2), text: '', side: '' });
    }
    setMode(null);
    App.commit();
    App.openAnno(kind, (kind === 'box' ? S().boxes : S().brackets).length - 1);
  };
  App.openAnno = function (kind, k) {
    App.selAnno = { kind, k };
    requestAnimationFrame(() => annoPopover(kind, k, prev.querySelector(`g[data-edit="${kind}"][data-k="${k}"]`)));
  };
  $('btnAddCond').onclick = () => {
    if (!S()) return;
    if (App.mode) setMode(null);
    closeEd(false);
    closePop();
    const st = S(), cond = { name: '', values: st.lanes.map(() => '') };
    st.conditions.push(cond);
    const r = st.conditions.length - 1;
    App.commit();
    G.UI.toast(touch()
      ? L('输入条件名后点“填写各道值 →”逐道填写；点按格子切换 + / − / 空，双击输入自定义值', "Type the row name, then tap 'Lane values →' to fill each lane; tap cells for + / − / empty, double-tap for custom text")
      : L('输入条件名后按 Tab 填各道值；单击格子切换 + / − / 空，双击或 Shift+单击输入自定义值', 'Type the row name, then Tab for lane values; click cells for + / − / empty, double-click or Shift+click for custom text'), 3800);
    scheduleOpenEd(() => { if (S() === st && st.conditions[r] === cond && !App.mode) openEd('condname', r); });
  };

  App.placeArrow = function (x, y) {
    const sy = App.snapBandY(x, y);
    S().arrows.push({ y: sy != null ? sy : y, text: '', size: true, side: '' });
    const k = S().arrows.length - 1;
    App.selArrow = k;
    setMode(null);
    App.commit();
    const open = () => {
      if (S()?.arrows[k]) arrowPopover(k, prev.querySelector(`g[data-edit="arrow"][data-k="${k}"]`) || prev);
    };
    if (prev.querySelector(`g[data-edit="arrow"][data-k="${k}"]`)) open();
    else requestAnimationFrame(open);
  };

  /* A free text box lives inside the gel image (x, y in rotated-image pixels). It can carry an
   * optional leader arrow; the box itself stays freely draggable in both views. */
  App.placeNote = function (mode, x, y) {
    S().notes.push({ x, y, kind: 'text', text: '', angle: 0, arrow: false, arrowAngle: -90, arrowLen: 0.18, bg: 'none', border: false, align: 'center' });
    const k = S().notes.length - 1;
    App.selAnno = { kind: 'note', k };
    setMode(null);
    App.commit();
    requestAnimationFrame(() => annoPopover('note', k, prev.querySelector(`g[data-edit="note"][data-k="${k}"]`)));
  };

  /* ---------- inline text editor (with a size / line-break bar & recent lane-name suggestions) ---------- */
  let edit = null;   // { kind, id, orig }
  const bar = $('fedBar'), suggestBox = $('fedSuggest');
  let suggestItems = [], suggestIdx = -1, suggestDismissed = false;

  function matchingRecentNames() {
    if (!edit || edit.kind !== 'lane' || suggestDismissed || !App.recentLaneNames) return [];
    const all = App.recentLaneNames();
    if (!all.length) return [];
    if (!edit.typed) return all;
    const q = fed.value.trim().toLowerCase();
    if (!q) return all;
    const pref = [], sub = [];
    for (const it of all) {
      const low = it.text.toLowerCase();
      if (low.startsWith(q)) pref.push(it);
      else if (low.includes(q)) sub.push(it);
    }
    return pref.concat(sub);
  }
  function renderSuggest() {
    if (!suggestBox) return;
    if (!edit || edit.kind !== 'lane') {
      suggestItems = []; suggestIdx = -1;
      suggestBox.classList.add('hidden');
      return;
    }
    if (edit.composing) return;
    suggestItems = matchingRecentNames();
    if (!suggestItems.length) {
      suggestIdx = -1;
      suggestBox.classList.add('hidden');
      return;
    }
    if (suggestIdx >= suggestItems.length) suggestIdx = -1;
    const headHint = (coarse.matches || phone())
      ? L('常用名（点选填入）', 'Recent names (tap to fill)')
      : L('常用名（点选，或 ↑↓ + 回车）', 'Recent names (click or ↑↓ + Enter)');
    suggestBox.innerHTML = `<div class="fed-suggest-head"><span>${headHint}</span><button type="button" class="fed-suggest-clear" data-recent-clear="1">${L('清空', 'Clear all')}</button></div>`
      + `<div class="fed-suggest-list" role="listbox">${suggestItems.map((it, k) => {
        const label = it.text.replace(/\s*\n\s*/g, ' ↵ ');
        return `<div class="fed-suggest-row${k === suggestIdx ? ' is-active' : ''}" data-recent-idx="${k}" role="option" aria-selected="${k === suggestIdx}">`
          + `<button type="button" class="fed-suggest-pick" data-recent-pick="${k}" title="${esc(label)}">${esc(label)}</button>`
          + `<button type="button" class="fed-suggest-del" data-recent-del="${k}" aria-label="${esc(L('删除此常用名', 'Remove this name'))}" title="${esc(L('从常用列表中删除', 'Remove from recent names'))}">×</button></div>`;
      }).join('')}</div>`;
    suggestBox.classList.remove('hidden');
    if (suggestIdx >= 0) suggestBox.querySelector(`[data-recent-idx="${suggestIdx}"]`)?.scrollIntoView({ block: 'nearest' });
  }
  function applySuggestedName(idx) {
    const it = suggestItems[idx];
    if (!edit || edit.kind !== 'lane' || !it) return;
    edit.runs = G.NameText.normalize(Array.isArray(it.runs) && it.runs.length ? it.runs : [{ text: it.text }]);
    G.NameText.write(S().lanes[edit.id], edit.runs);
    fed.value = G.NameText.plain(edit.runs);
    edit.typed = true; edit.dirty = true;
    suggestIdx = -1; suggestDismissed = true;
    renderSuggest();
    fed.focus({ preventScroll: true });
    fed.setSelectionRange(fed.value.length, fed.value.length);
    autoRows(); syncBar(); recordNameEdit(); App.refresh();
  }
  // One menu for every item's typography; explicit colours keep it readable on the dark bar.
  function weightField(id, value) {
    return `<label class="inline-label annotation-weight-field" for="${id}"><span data-en="Weight" data-zh="字重">${L('字重', 'Weight')}</span><select id="${id}" class="annotation-weight">${[
      [400, '常规', 'Regular'], [500, '中等', 'Medium'], [600, '半粗', 'Semibold'], [700, '粗体', 'Bold']
    ].map(([w, zh, en]) => `<option value="${w}" data-en="${en} · ${w}" data-zh="${zh} · ${w}"${(+value || 400) === w ? ' selected' : ''}>${L(zh, en)} · ${w}</option>`).join('')}</select></label>`;
  }
  $('fedWeightControl').innerHTML = weightField('fedWeight', 400);
  function nameEditSnapshot(){
    const lane=S().lanes[edit.id];return {data:JSON.parse(JSON.stringify({name:lane.name,nameRuns:lane.nameRuns,nameStyle:lane.nameStyle,weight:lane.weight,lanePt:S().style.lanePt})),runs:G.NameText.normalize(edit.runs),a:fed.selectionStart,z:fed.selectionEnd};
  }
  function recordNameEdit(){
    if(edit?.kind!=='lane'||!edit.stack||edit.composing)return;
    const next=nameEditSnapshot();if(JSON.stringify(next.data)===JSON.stringify(edit.stack[edit.cursor].data))return;
    edit.stack=edit.stack.slice(0,edit.cursor+1);edit.stack.push(next);if(edit.stack.length>100)edit.stack.shift();edit.cursor=edit.stack.length-1;
  }
  const isEdUntouched = () => !!edit && !edit.dirty && fed.value === edit.initVal && (edit.kind !== 'lane' || edit.cursor === 0);
  function untouchedUndoKey(e) {
    if (!edit || edit.composing || composing(e)) return false;
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || (e.key || '').toLowerCase() !== 'z') return false;
    if (e.target !== fed && /^(input|select)$/i.test(e.target.tagName)) return false;
    if (!isEdUntouched() || App.hist.length < 2) return false;
    e.preventDefault(); e.stopPropagation();
    closeEd(false);
    App.undo();
    return true;
  }
  function nameUndoKey(e){
    if(edit?.kind!=='lane'||edit.composing||composing(e)||!(e.ctrlKey||e.metaKey)||!['z','y'].includes(e.key.toLowerCase()))return false;
    if(e.target!==fed&&/^(input|select)$/i.test(e.target.tagName))return false;
    e.preventDefault();e.stopPropagation();
    const redo=e.key.toLowerCase()==='y'||e.shiftKey,at=edit.cursor+(redo?1:-1);if(at<0||at>=edit.stack.length)return true;
    edit.cursor=at;const snap=edit.stack[at],lane=S().lanes[edit.id];
    for(const k of ['name','nameRuns','nameStyle','weight']){if(snap.data[k]===undefined)delete lane[k];else lane[k]=JSON.parse(JSON.stringify(snap.data[k]));}
    S().style.lanePt=snap.data.lanePt??null;edit.runs=G.NameText.normalize(snap.runs);fed.value=G.NameText.plain(edit.runs);fed.focus({preventScroll:true});fed.setSelectionRange(snap.a,snap.z);syncBar();autoRows();App.refresh();return true;
  }
  function edPlaceholder(kind, id) {
    return kind === 'lane' ? L(`孔 ${id + 1} 名称`, `Well ${id + 1} name`)
      : kind === 'group' ? L('分组文字', 'Group label')
      : kind === 'condcell' ? L('如 +、−、5×、24 h', 'e.g. +, −, 5×, 24 h')
      : L('条件名', 'Condition name');
  }
  const getVal = (kind, id) => kind === 'lane' ? S().lanes[id].name : kind === 'group' ? S().groups[id].text : kind === 'condcell' ? (S().conditions[id.r]?.values?.[id.src] || '') : S().conditions[id].name;
  const editedObject = () => edit.kind === 'lane' ? S().lanes[edit.id] : edit.kind === 'group' ? S().groups[edit.id] : edit.kind === 'condcell' ? S().conditions[edit.id.r] : S().conditions[edit.id];
  const setVal = (kind, id, v) => { if (kind === 'lane') S().lanes[id].name = v; else if (kind === 'group') S().groups[id].text = v; else if (kind === 'condcell') { if (S().conditions[id.r]) S().conditions[id.r].values[id.src] = v; } else S().conditions[id].name = v; };
  // font size of what is being edited: lane names share one size; a group label or a +/− row has its own
  const sizeHost = () => (edit.kind === 'lane' ? S().lanes[edit.id].nameStyle?{o:S().lanes[edit.id].nameStyle,k:'pt'}:{ o: S().style, k: 'lanePt' } : { o: edit.kind === 'group' ? S().groups[edit.id] : edit.kind === 'condcell' ? S().conditions[edit.id.r] : S().conditions[edit.id], k: 'pt' });
  const curSize = () => { const h = sizeHost(); return h.o[h.k] || (edit.kind==='lane'?S().style.lanePt:0)||S().style.fontPt; };
  function setSize(v) {
    const h = sizeHost();
    const fallback=edit.kind==='lane'&&h.o!==S().style?(S().style.lanePt||S().style.fontPt):S().style.fontPt;
    if (v == null || v === fallback) { if (h.k === 'pt') delete h.o.pt; else h.o[h.k] = null; }
    else h.o[h.k] = clamp(Math.round(v * 2) / 2, 4, 14);
    edit.dirty = true;
    syncBar(); App.refresh();
    recordNameEdit();
  }
  function syncBar() {
    if (!edit || !editedObject()) return;
    fed.style.fontFamily = G.Render.fontStack(S().style.fontFamily);
    fed.placeholder = edPlaceholder(edit.kind, edit.id);
    const own = sizeHost().o[sizeHost().k];
    $('fedSizeLbl').textContent = edit.kind === 'lane' ? (S().lanes[edit.id].nameStyle?L('此泳道字号','This lane'):L('统一泳道字号', 'All lane names')) : edit.kind === 'group' ? L('字号', 'Size') : L('本行字号', 'Row size');
    $('fedSize').textContent = curSize() + ' pt';
    $('fedReset').classList.toggle('hidden', !own);
    $('fedBr').classList.toggle('hidden', edit.kind !== 'group' && edit.kind !== 'lane');
    $('fedMarker').classList.toggle('hidden', edit.kind !== 'lane');
    $('fedCondNav').classList.toggle('hidden', edit.kind !== 'condname');
    $('fedCondQuick').classList.toggle('hidden', edit.kind !== 'condcell');
    if (edit.kind === 'condcell') {
      const cur = fed.value.trim();
      $('fedCondQuick').querySelectorAll('button[data-cond-val]').forEach(b => {
        b.setAttribute('aria-pressed', String(b.dataset.condVal === cur));
      });
    }
    $('fedTextTools').classList.toggle('hidden',edit.kind!=='lane');$('fedLaneSettings').classList.toggle('hidden',edit.kind!=='lane');
    if(edit.kind==='lane'){
      const own=S().lanes[edit.id].nameStyle;$('fedOwn').checked=!!own;$('fedOwnFields').classList.toggle('hidden',!own);
      if(document.activeElement!==$('fedOwnPt'))$('fedOwnPt').value=curSize();
      if(document.activeElement!==$('fedOwnAngle'))$('fedOwnAngle').value=own?.angle==='auto'?'':own?.angle??'';
      const a=fed.selectionStart,b=fed.selectionEnd,r=G.NameText.slice(edit.runs,a===b?0:a,a===b?fed.value.length:b);
      for(const button of $('fedTextTools').querySelectorAll('button')){
        const k=button.dataset.format,on=r.length&&r.every(r=>k==='normal'?!(r.italic??S().style.laneItalic):k==='italic'?(r.italic??S().style.laneItalic):r.script===k);
        button.setAttribute('aria-pressed',String(!!on));button.disabled=!!edit.composing;
      }
    }
    const a=fed.selectionStart,z=fed.selectionEnd,r=edit.kind==='lane'?G.NameText.slice(edit.runs,a===z?0:a,a===z?fed.value.length:z):[{color:editedObject().color}];
    for(const [id,red] of [['fedRed',true],['fedColorDefault',false]]){
      $(id).setAttribute('aria-pressed',String(!!r.length&&r.every(v=>(v.color==='red')===red)));$(id).disabled=!!edit.composing;
    }
    if (edit.kind === 'lane') $('fedMarker').textContent = S().markers.some(m => m.lane === edit.id) ? L('Marker 设置', 'Marker settings') : L('设为 Marker', 'Use as marker');
    const weight = String((edit.kind === 'lane' ? S().lanes[edit.id].weight : editedObject().weight) || 400);
    $('fedWeight').value = weight;
    fed.style.fontWeight = weight;
    $('fedHint').textContent = coarse.matches ? ''
      : (edit.kind === 'group' || edit.kind === 'lane') ? L('Shift+Enter 换行', 'Shift+Enter: new line')
      : edit.kind === 'condname' ? L('Tab 填各道值', 'Tab: lane values')
      : edit.kind === 'condcell' ? L('Enter / Tab 下一道', 'Enter / Tab: next lane') : '';
  }
  function placeBar() {
    const r = fed.getBoundingClientRect();
    bar.classList.remove('hidden');
    const v=window.visualViewport,bottom=(v?.offsetTop||0)+(v?.height||innerHeight);
    bar.style.maxHeight=Math.max(70,bottom-r.bottom-12)+'px';
    const below = r.bottom + 4 + bar.offsetHeight < bottom;
    bar.style.left = clamp(r.left, 4, Math.max(4, innerWidth - bar.offsetWidth - 4)) + 'px';
    bar.style.top = Math.max(4,below?r.bottom+4:r.top-bar.offsetHeight-4)+'px';
  }
  // the textarea grows with typed line breaks (group labels only)
  const autoRows = () => { fed.rows = Math.min(4, Math.max(1, fed.value.split('\n').length)); if (edit) placeBar(); };
  let pendingOpenRaf = 0;
  function cancelPendingOpen() {
    if (pendingOpenRaf) { cancelAnimationFrame(pendingOpenRaf); pendingOpenRaf = 0; }
  }
  function scheduleOpenEd(fn) {
    cancelPendingOpen();
    pendingOpenRaf = requestAnimationFrame(() => { pendingOpenRaf = 0; fn(); });
  }
  function openEd(kind, id) {
    cancelPendingOpen();
    if (edit) closeEd(false);   // a previous editor whose blur has not been handled yet
    closePop();
    const sel = kind === 'lane' ? `g[data-edit="lane"][data-src="${id}"]`
      : kind === 'group' ? `g[data-edit="group"][data-k="${id}"]`
      : kind === 'condcell' ? `g[data-edit="cond"][data-r="${id.r}"][data-src="${id.src}"]`
      : `g[data-edit="condname"][data-r="${id}"]`;
    const el = prev.querySelector(sel);
    if (!el) return;
    if (kind === 'condcell' && !S().conditions[id.r]) return;
    const r = el.getBoundingClientRect();
    edit = { kind, id, orig: getVal(kind, id) || '', state: S(), typed: false, dirty: false };
    suggestIdx = -1; suggestDismissed = false;
    edit.origColor=editedObject().color;edit.origWeight=editedObject().weight;
    if(kind==='lane'){
      edit.original=JSON.parse(JSON.stringify(S().lanes[id]));edit.origLanePt=S().style.lanePt;edit.runs=G.NameText.runs(S().lanes[id]);
    }
    fed.value = kind==='lane'?G.NameText.plain(edit.runs):edit.orig;
    edit.initVal = fed.value;
    $('fedLaneSettings').open=false;
    fed.placeholder = edPlaceholder(kind, id);
    // the on-screen keyboard labels Enter "Next" while lane names or condition cells are filled in one after another
    fed.setAttribute('enterkeyhint', kind === 'lane' || kind === 'condcell' ? 'next' : 'done');
    const w = kind === 'condcell' ? Math.max(156, Math.min(210, r.width + 70)) : Math.max(120, Math.min(240, r.width + 50));
    fed.style.width = w + 'px';
    fed.style.left = clamp(r.left + r.width / 2 - w / 2, 4, innerWidth - w - 4) + 'px';
    fed.style.top = clamp(r.top + r.height / 2 - 15, 56, innerHeight - 40) + 'px';
    fed.classList.remove('hidden');
    fed.rows = 1;
    renderSuggest();
    autoRows();
    syncBar(); placeBar();
    fed.focus(); fed.select();
    if(kind==='lane'){edit.stack=[nameEditSnapshot()];edit.cursor=0;}
    if (kind === 'lane') { App.selLane = id; G.Editor.draw(); }
    if (kind === 'condcell') el.classList.add('active');
  }
  // group labels and lane names keep explicit line breaks; tidy spaces around them
  const clean = (kind, v) => (kind === 'group' || kind === 'lane'
    ? v.split('\n').map(s => s.trim()).join('\n').replace(/\n{2,}/g, '\n').trim()
    : v.replace(/\s*\n\s*/g, ' ').trim());
  function closeEd(revert) {
    cancelPendingOpen();
    if (!edit) return;
    const e = edit; edit = null;
    suggestItems = []; suggestIdx = -1; suggestDismissed = false;
    if (suggestBox) suggestBox.classList.add('hidden');
    if(e.state!==S()){fed.classList.add('hidden');bar.classList.add('hidden');return;}
    if(e.kind==='lane'){
      const lane=S().lanes[e.id];if(!lane)return;
      if(revert){for(const key of ['name','nameRuns','nameStyle','weight']){if(e.original[key]===undefined)delete lane[key];else lane[key]=e.original[key];}S().style.lanePt=e.origLanePt;}
      else {
        G.NameText.write(lane,G.NameText.edit(e.runs,clean(e.kind,fed.value)));
        const changed = e.dirty || lane.name !== (e.original.name || '') || JSON.stringify(lane.nameRuns) !== JSON.stringify(e.original.nameRuns);
        if (changed && lane.name && lane.name.trim() && App.rememberLaneNames) {
          App.rememberLaneNames({ text: lane.name, runs: lane.nameRuns });
        }
      }
    }else if (revert) {
      setVal(e.kind, e.id, e.orig);
      const o = e.kind === 'group' ? S().groups[e.id] : e.kind === 'condcell' ? S().conditions[e.id.r] : S().conditions[e.id];
      if (o) {
        if(e.origColor===undefined)delete o.color;else o.color=e.origColor;
        if(e.origWeight===undefined)delete o.weight;else o.weight=e.origWeight;
      }
    }
    else setVal(e.kind, e.id, clean(e.kind, fed.value));
    fed.classList.add('hidden'); bar.classList.add('hidden');
    if (document.activeElement === fed) fed.blur();
    App.commit();
  }
  fed.addEventListener('input', () => {
    if (!edit) return;
    if(edit.state!==S()){reset();return;}
    if (edit.kind !== 'group' && edit.kind !== 'lane' && fed.value.includes('\n')) fed.value = fed.value.replace(/\n/g, ' ');   // pasted text
    edit.dirty = true;
    if(edit.kind==='lane'){
      edit.typed = true;
      suggestIdx = -1; suggestDismissed = false;
      edit.runs=G.NameText.edit(edit.runs,fed.value);G.NameText.write(S().lanes[edit.id],edit.runs);
      renderSuggest();
    }
    else setVal(edit.kind, edit.id, fed.value);
    autoRows();syncBar();recordNameEdit();App.refresh();
  });
  fed.addEventListener('compositionstart',()=>{if(edit){edit.composing=true;syncBar();}});
  fed.addEventListener('compositionend',()=>{if(edit){edit.composing=false;if(edit.kind==='lane')renderSuggest();recordNameEdit();syncBar();placeBar();}});
  document.addEventListener('selectionchange',()=>{if(edit&&edit.kind==='lane'&&document.activeElement===fed)syncBar();});
  fed.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !composing(e) && !edit && pendingOpenRaf) {
      e.preventDefault();
      cancelPendingOpen();
      return;
    }
    if(untouchedUndoKey(e)||nameUndoKey(e))return;
    if (!edit || edit.composing || composing(e)) return;          // IME is choosing characters: Enter belongs to it
    if (edit.kind === 'lane' && suggestItems.length && !suggestBox.classList.contains('hidden')) {
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.altKey && !e.ctrlKey && !e.metaKey && (!fed.value.includes('\n') || suggestIdx >= 0)) {
        e.preventDefault();
        if (e.key === 'ArrowDown') suggestIdx = suggestIdx < 0 ? 0 : (suggestIdx + 1) % suggestItems.length;
        else suggestIdx = suggestIdx <= 0 ? suggestItems.length - 1 : suggestIdx - 1;
        renderSuggest(); placeBar();
        return;
      }
      if (e.key === 'Enter' && suggestIdx >= 0 && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        applySuggestedName(suggestIdx);
        return;
      }
      if (e.key === 'Escape' && suggestIdx >= 0) {
        e.preventDefault();
        suggestIdx = -1; suggestDismissed = true;
        renderSuggest(); placeBar();
        return;
      }
    }
    if (e.key === 'Escape') { e.preventDefault(); closeEd(true); return; }
    // Shift+Enter / Alt+Enter in a group label or lane name = a line break (the textarea inserts it)
    if (e.key === 'Enter' && (edit.kind === 'group' || edit.kind === 'lane') && (e.shiftKey || e.altKey)) return;
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      const { kind, id } = edit;
      closeEd(false);
      if (kind === 'lane') {
        const prevLane = e.key === 'Tab' && e.shiftKey;
        const fl = G.UI.figLanes(), k = fl.indexOf(id) + (prevLane ? -1 : 1);
        if (k >= 0 && k < fl.length) scheduleOpenEd(() => openEd('lane', fl[k]));
        else G.UI.toast(prevLane ? L('已是第一条', 'This is the first lane') : L('泳道名称填完了', 'All lane names are filled in'));
      } else if (kind === 'condname' && e.key === 'Tab' && !e.shiftKey) {
        const fl = G.UI.figLanes();
        if (fl.length) scheduleOpenEd(() => openEd('condcell', { r: id, src: fl[0] }));
      } else if (kind === 'condcell') {
        const back = e.key === 'Tab' && e.shiftKey;
        const fl = G.UI.figLanes(), k = fl.indexOf(id.src) + (back ? -1 : 1);
        if (k >= 0 && k < fl.length) scheduleOpenEd(() => openEd('condcell', { r: id.r, src: fl[k] }));
        else if (back) scheduleOpenEd(() => openEd('condname', id.r));
        else G.UI.toast(L('本行条件值填完了', 'All cells in this row are filled'));
      }
    }
  });
  // leaving the field finishes the edit — unless the tap went to the size / line-break bar
  let barPress = false;
  document.addEventListener('pointerdown',e=>{
    if(pendingOpenRaf&&e.target!==fed&&!bar.contains(e.target))cancelPendingOpen();
    if(!edit||bar.contains(e.target))return;barPress=false;
    if(e.target!==fed){const current=edit;setTimeout(()=>{if(edit===current)closeEd(false);},0);}
  },true);
  const finishOnBlur=()=>setTimeout(()=>{if(edit&&!barPress&&document.activeElement!==fed&&!bar.contains(document.activeElement))closeEd(false);},0);
  fed.addEventListener('blur',finishOnBlur);bar.addEventListener('focusout',finishOnBlur);
  bar.addEventListener('pointerdown', e => {
    barPress=true;
    // Never cancel pointerdown on buttons: WebKit touch uses it to decide whether a click fires.
    // The mousedown handler below (mouse only) keeps focus in the text field.
    if(!e.target.closest('button'))e.target.closest('input,select,summary')?.focus({preventScroll:true}); // Safari does not focus a clicked checkbox itself
  });
  bar.addEventListener('mousedown', e => {if(e.target.closest('button'))e.preventDefault();});
  bar.addEventListener('keydown',e=>{
    if(untouchedUndoKey(e)||nameUndoKey(e))return;
    if(e.key==='Tab'){barPress=false;finishOnBlur();}
    if(e.key==='Escape'&&!composing(e)&&edit){e.preventDefault();e.stopPropagation();closeEd(true);}
  });
  $('fedLaneSettings').addEventListener('toggle',()=>{if(edit)placeBar();});
  $('fedWeight').onchange=e=>{
    if(!edit)return;const w=+e.target.value,o=edit.kind==='lane'?S().lanes[edit.id]:editedObject();
    if(w===400)delete o.weight;else o.weight=w;
    edit.dirty=true;
    if(edit.kind==='lane')recordNameEdit();else App.commit();
    syncBar();App.refresh();G.Editor.draw();
  };
  $('fedOwn').onchange=e=>{
    if(!edit||edit.kind!=='lane')return;const lane=S().lanes[edit.id];
    if(e.target.checked)lane.nameStyle={pt:curSize(),angle:String(G.UI.lastFig()?.angle||0)};else delete lane.nameStyle;
    edit.dirty=true;
    syncBar();placeBar();recordNameEdit();App.refresh();
  };
  $('fedOwnPt').onchange=e=>{if(!edit||edit.kind!=='lane'||!S().lanes[edit.id].nameStyle)return;const v=+e.target.value;if(v>0)S().lanes[edit.id].nameStyle.pt=clamp(Math.round(v*2)/2,4,14);else delete S().lanes[edit.id].nameStyle.pt;e.target.value=curSize();edit.dirty=true;syncBar();recordNameEdit();App.refresh();};
  $('fedOwnAngle').onchange=e=>{if(!edit||edit.kind!=='lane'||!S().lanes[edit.id].nameStyle)return;const v=G.Render.labelAngle(e.target.value);S().lanes[edit.id].nameStyle.angle=v;e.target.value=v==='auto'?'':v;edit.dirty=true;recordNameEdit();App.refresh();};
  window.visualViewport?.addEventListener('resize',()=>{if(edit)placeBar();});
  bar.addEventListener('click', e => {
    const recentPick = e.target.closest('button[data-recent-pick]');
    if (recentPick && edit?.kind === 'lane' && !edit.composing) {
      applySuggestedName(+recentPick.dataset.recentPick);
      barPress = false;
      return;
    }
    const recentDel = e.target.closest('button[data-recent-del]');
    if (recentDel && edit?.kind === 'lane' && !edit.composing) {
      const it = suggestItems[+recentDel.dataset.recentDel];
      if (it && App.removeRecentLaneName) App.removeRecentLaneName(it.text);
      suggestIdx = -1; renderSuggest(); placeBar();
      fed.focus({ preventScroll: true });
      barPress = false;
      return;
    }
    const recentClear = e.target.closest('button[data-recent-clear]');
    if (recentClear && edit?.kind === 'lane' && !edit.composing) {
      barPress = true;
      const msg = L('清空全部常用泳道名？\n已记录的常用名会从本机移除，当前已填好的泳道名不受影响。',
        'Clear all recent lane names?\nSaved suggestions are removed from this browser; current lane names stay unchanged.');
      if (typeof confirm === 'function' && !confirm(msg)) { barPress = false; fed.focus({ preventScroll: true }); return; }
      if (App.clearRecentLaneNames) App.clearRecentLaneNames();
      suggestIdx = -1; renderSuggest(); placeBar();
      fed.focus({ preventScroll: true });
      barPress = false;
      return;
    }
    const condAct = e.target.closest('button[data-cond-act]');
    if (condAct && edit?.kind === 'condname') {
      const r = edit.id, fl = G.UI.figLanes();
      barPress = false;
      closeEd(false);
      if (fl.length) scheduleOpenEd(() => openEd('condcell', { r, src: fl[0] }));
      return;
    }
    const condVal = e.target.closest('button[data-cond-val]');
    if (condVal && edit?.kind === 'condcell') {
      const v = condVal.dataset.condVal;
      fed.value = v;
      edit.dirty = true;
      setVal('condcell', edit.id, v);
      syncBar(); App.refresh();
      fed.focus({ preventScroll: true }); fed.select();
      barPress = false;
      return;
    }
    const format=e.target.closest('button[data-format]');
    if(format&&edit&&edit.kind!=='lane'&&!edit.composing&&['red','autoColor'].includes(format.dataset.format)){
      if(format.dataset.format==='red')editedObject().color='red';else delete editedObject().color;
      edit.dirty=true;
      syncBar();App.refresh();fed.focus({preventScroll:true});barPress=false;return;
    }
    if(format&&edit?.kind==='lane'&&!edit.composing){
      const a=fed.selectionStart,z=fed.selectionEnd;edit.runs=G.NameText.format(edit.runs,a,z,format.dataset.format);G.NameText.write(S().lanes[edit.id],edit.runs);
      edit.dirty=true;
      fed.focus({preventScroll:true});fed.setSelectionRange(a,z);syncBar();recordNameEdit();App.refresh();barPress=false;return;
    }
    const b = e.target.closest('button[data-fz]');
    if (!b || !edit) return;
    barPress = false;
    const k = b.dataset.fz;
    if (k === 'marker') { const i = edit.id; closeEd(false); G.MarkerUI.assignLane(i); return; }
    if (k === '+' || k === '-') setSize(curSize() + (k === '+' ? 0.5 : -0.5));
    else if (k === 'reset') setSize(null);
    else if (k === 'br') { fed.setRangeText('\n', fed.selectionStart, fed.selectionEnd, 'end'); fed.dispatchEvent(new Event('input')); }
    fed.focus();
  });

  /* ---------- arrow / annotation popover ---------- */
  let popK = -1, popAnno = null, popPos = null, popDrag = null;
  function endPopDrag() {
    if (!popDrag) return;
    const d = popDrag; popDrag = null;
    pop.classList.remove('is-dragging');
    try { if (pop.hasPointerCapture(d.id)) pop.releasePointerCapture(d.id); } catch (_) {}
  }
  function closePop() {
    endPopDrag();
    if (popK >= 0 || popAnno) { popK = -1; popAnno = null; pop.classList.remove('pop-box'); pop.classList.add('hidden'); App.commit(); }
  }
  function movePop(x, y, remember = false) {
    if (phone()) { pop.style.left = ''; pop.style.top = ''; pop.style.maxWidth = ''; pop.style.maxHeight = ''; return; }
    const v = window.visualViewport, left = (v?.offsetLeft || 0) + 6, top = (v?.offsetTop || 0) + 58;
    const width = v?.width || innerWidth, height = v?.height || innerHeight;
    const pw = pop.offsetWidth || 264, ph = pop.offsetHeight || 200;
    const pos = { x: clamp(x, left, Math.max(left, left + width - pw - 12)), y: clamp(y, top, Math.max(top, (v?.offsetTop || 0) + height - ph - 8)) };
    if (pop.style.left !== pos.x + 'px') pop.style.left = pos.x + 'px';
    if (pop.style.top !== pos.y + 'px') pop.style.top = pos.y + 'px';
    if (remember) popPos = pos;
  }
  // A refresh or commit replaces the preview SVG, so the node captured when the popover opened can be
  // detached: re-query the annotation by identity before reading its screen position.
  function freshPopTarget() {
    if (popAnno) {
      const kind = popAnno.kind, k = popAnno.k;
      const inset = kind === 'box' ? prev.querySelector(`g[data-edit="box"][data-inset="1"][data-k="${k}"]`) : null;
      const g = inset || prev.querySelector(`g[data-edit="${kind}"][data-k="${k}"]`);
      if (g) return g.querySelector('[data-inset-hit]') || g;
    } else if (popK >= 0) {
      const g = prev.querySelector(`g[data-edit="arrow"][data-k="${popK}"]`);
      if (g) return g;
    }
    return null;
  }
  function placePop(anchor) {
    pop.classList.remove('hidden');
    if (phone()) { movePop(0, 0, false); return; }
    let a = anchor;
    if (!a || !a.isConnected || !a.getClientRects || !a.getClientRects().length) {
      a = freshPopTarget() || prev;
    } else if (popAnno) {
      const fresh = freshPopTarget();
      if (fresh) a = fresh;
    }
    const target = (a && a.querySelector && a.querySelector('[data-inset-hit]')) || a || prev;
    const r = target.getBoundingClientRect(), pw = pop.offsetWidth || 264;
    const defX = r.right + 10 + pw > innerWidth ? r.left - pw - 10 : r.right + 10;
    movePop(popPos ? popPos.x : defX, popPos ? popPos.y : r.top - 20, !!popPos);
  }
  const popHead = title => `<div class="marker-pop-head"><button type="button" class="marker-pop-grip" title="${L('拖动移动；方向键微调', 'Drag to move; arrow keys nudge')}" aria-label="${esc(title)} · ${L('移动面板', 'Move panel')}">${esc(title)}</button><button type="button" class="btn sm ghost" id="popClose" aria-label="${L('关闭', 'Close')}">×</button></div>`;
  pop.addEventListener('pointerdown', e => {
    if (phone()) return;
    const handle = e.target.closest('.marker-pop-grip');
    if (!handle || e.button !== 0 || popDrag) return;
    e.preventDefault(); e.stopPropagation(); handle.focus({ preventScroll: true });
    const r = pop.getBoundingClientRect();
    popDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, left: r.left, top: r.top };
    pop.classList.add('is-dragging');
    try { pop.setPointerCapture(e.pointerId); } catch (_) {}
  });
  pop.addEventListener('lostpointercapture', endPopDrag);
  pop.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePop(); return; }
    if (phone() || !e.target.closest('.marker-pop-grip')) return;
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d) return;
    e.preventDefault(); const r = pop.getBoundingClientRect(), step = e.shiftKey ? 20 : 5;
    movePop(r.left + d[0] * step, r.top + d[1] * step, true);
  });
  window.addEventListener('pointermove', e => {
    if (!popDrag || popDrag.id !== e.pointerId) return;
    if (e.cancelable) e.preventDefault();
    movePop(popDrag.left + e.clientX - popDrag.x, popDrag.top + e.clientY - popDrag.y, true);
  }, { passive: false });
  ['pointerup', 'pointercancel'].forEach(t => window.addEventListener(t, e => { if (popDrag?.id === e.pointerId) endPopDrag(); }));
  window.addEventListener('blur', endPopDrag);
  window.addEventListener('resize', () => { endPopDrag(); if (!pop.classList.contains('hidden')) { const r = pop.getBoundingClientRect(); movePop(r.left, r.top, !!popPos); } });
  App.on(w => { if (w === 'loaded') { popPos = null; endPopDrag(); } });

  // this item's own font size; empty = the figure's font size
  const ptField = (id, v) => `<div class="field inline"><label class="inline-label" for="${id}">${L('字号', 'Size')}</label>
    <input type="number" id="${id}" min="4" max="14" step="0.5" class="num" placeholder="${S().style.fontPt}" value="${v || ''}"> pt
    <span class="hint" style="margin:0">${L('留空 = 跟随全局字号', 'empty = figure font size')}</span></div>`;
  function bindPt(inp, o) {
    inp.addEventListener('input', () => {
      const v = +inp.value;
      if (inp.value !== '' && v >= 4 && v <= 14) o.pt = v; else if (inp.value === '') delete o.pt;
      App.refresh();
    });
  }
  // Two colour tokens keep imported styles safe and the controls compact on phones.
  const colorField = (id, value, title = L('颜色', 'Colour'), defaultText = L('默认', 'Default')) => `<label class="inline-label annotation-color-field" for="${id}">${title}<select id="${id}" class="annotation-color${value==='red'?' is-red':''}"><option value="">${defaultText}</option><option value="red"${value==='red'?' selected':''}>${L('● 红色','● Red')}</option></select></label>`;
  function bindColor(id, object, committed = false) {
    const input=$(id);input.addEventListener('change',()=>{
      const target=typeof object==='function'?object():object;if(!target)return;
      if(input.value==='red')target.color='red';else delete target.color;
      input.classList.toggle('is-red',target.color==='red');
      committed?App.commit():App.refresh();
    });
  }

  /* ---------- box / bracket / side-text popover ---------- */
  const hasInsetOffset = a => !!(a && ((Number.isFinite(+a.insetDx) && Math.abs(+a.insetDx) > 0.01) || (Number.isFinite(+a.insetDy) && Math.abs(+a.insetDy) > 0.01)));
  const fmtInsetOff = v => {
    const n = Math.round((+v || 0) * 10) / 10;
    return (n > 0 ? '+' : '') + n;
  };
  function syncOpenBoxOffset(force) {
    if (!popAnno || popAnno.kind !== 'box' || (!force && pop.classList.contains('hidden'))) return;
    const a = S()?.boxes?.[popAnno.k];
    if (!a) return;
    const panel = pop.querySelector('#qInsetPanel'), posSeg = pop.querySelector('#qInsetPos'), status = pop.querySelector('#qInsetStatus'), resetBtn = pop.querySelector('#qInsetReset');
    const zoomed = (+a.zoom || 0) >= 2;
    if (panel) panel.classList.toggle('hidden', !zoomed);
    const pos = G.Render.insetPos(a.insetPos);
    if (posSeg) posSeg.querySelectorAll('[data-inset-pos]').forEach(b => {
      const on = b.dataset.insetPos === pos;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    const moved = hasInsetOffset(a);
    if (status) {
      status.textContent = moved
        ? L(`已手动微调（${fmtInsetOff(a.insetDx)}, ${fmtInsetOff(a.insetDy)} pt）`, `Adjusted (${fmtInsetOff(a.insetDx)}, ${fmtInsetOff(a.insetDy)} pt)`)
        : L('在成图上直接拖动放大图可微调位置', 'Drag the enlarged inset on the figure to fine-tune');
      status.classList.toggle('is-moved', moved);
    }
    if (resetBtn) resetBtn.disabled = !moved;
  }
  function annoPopover(kind, k, anchor) {
    const list = { box: S().boxes, bracket: S().brackets, label: S().labels, note: S().notes }[kind], a = list && list[k];
    if (!a) return;
    closeEd(false);
    popK = -1; popAnno = { kind, k };
    pop.classList.toggle('pop-box', kind === 'box');
    const sel = (id, opts, v) => `<select id="${id}" style="width:auto">${opts.map(([val, t]) => `<option value="${val}"${String(v) === String(val) ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
    let title, body;
    if (kind === 'box') {
      title = L('区域框', 'Region box');
      const curPos = G.Render.insetPos(a.insetPos);
      const posBtns = [['right', L('右侧', 'Right')], ['bottom', L('下方', 'Below')], ['left', L('左侧', 'Left')]]
        .map(([v, t]) => `<button type="button" data-inset-pos="${v}" class="${curPos === v ? 'on' : ''}" aria-pressed="${curPos === v}">${t}</button>`).join('');
      body = `<div class="field"><input type="text" id="qText" placeholder="${L('标签（可空），如 a、Short exposure', 'Label (optional), e.g. a, Short exposure')}" value="${esc(a.text)}"></div>
        <div class="box-main-grid">
          <label class="box-ctl"><span>${L('框线样式', 'Border')}</span>${sel('qDash', [['1', L('虚线', 'Dashed')], ['0', L('实线', 'Solid')]], a.dash !== false ? 1 : 0)}</label>
          <label class="box-ctl"><span>${L('放大展示', 'Enlarge')}</span>${sel('qZoom', [['0', L('不放大', 'No')], ['2', '×2'], ['3', '×3'], ['4', '×4']], a.zoom || 0)}</label>
        </div>
        <div id="qInsetPanel" class="box-inset-card${(+a.zoom || 0) >= 2 ? '' : ' hidden'}">
          <div class="box-inset-head"><span class="box-inset-title">${L('放大图位置', 'Inset position')}</span></div>
          <div class="seg full" id="qInsetPos" role="group" aria-label="${L('放大图位置', 'Inset position')}">${posBtns}</div>
          <div class="box-inset-foot">
            <span class="box-inset-status" id="qInsetStatus"></span>
            <button type="button" class="btn sm ghost box-reset-btn" id="qInsetReset">${L('复位默认位置', 'Reset position')}</button>
          </div>
        </div>
        <p class="hint">${L('原图上拖青色框边移动选区、拖右下角改大小；开启放大后可在成图上直接拖动放大图。', 'Drag the teal box edge on the raw image to move the selection, or its corner to resize; drag the enlarged inset on the figure to reposition.')}</p>`;
    } else if (kind === 'bracket') {
      title = L('侧边括号', 'Side bracket');
      body = `<div class="field"><input type="text" id="qText" placeholder="${L('如 (Ub)n、Smear、Dimer、IgG HC', 'e.g. (Ub)n, Smear, Dimer, IgG HC')}" value="${esc(a.text)}"></div>
        <div class="field inline"><label class="inline-label">${L('位置', 'Side')}</label>${sel('qSide', [['', L('自动', 'Auto')], ['right', L('右侧', 'Right')], ['left', L('左侧', 'Left')]], a.side || '')}</div>
        <p class="hint">${L('上下两端在原图上拖青色虚线调整。', 'Drag the teal dashed lines on the image to set its top and bottom.')}</p>`;
    } else if (kind === 'note') {
      const arrow = a.kind === 'arrow';
      const ang = Number.isFinite(+a.angle) ? +a.angle : 0;
      if (arrow) {
        title = L('胶内箭头', 'Arrow on gel');
        body = `<div class="field inline"><label class="inline-label">${L('角度', 'Angle')} <input type="number" id="qAngle" class="num" min="-180" max="180" step="5" value="${Math.round(ang)}">°</label>`
          + `<label class="inline-label">${L('长度', 'Length')} <input type="range" id="qLen" min="2" max="60" step="1" value="${Math.round((+a.len || 0.14) * 100)}"><output id="qLenOut">${Math.round((+a.len || 0.14) * 100)}%</output></label></div>
          <p class="hint">${L('箭头指向点击的位置；角度 0° 向右、90° 向下。在原图上拖动箭头可移动它。', 'The head sits where you clicked; 0° points right, 90° down. Drag the arrow on the image to move it.')}</p>`;
      } else {
        title = L('自由文本框', 'Free text box');
        const aa = Number.isFinite(+a.arrowAngle) ? +a.arrowAngle : -90, al = Math.round((+a.arrowLen || 0.18) * 100);
        body = `<div class="field"><textarea id="qText" rows="2" placeholder="${L('写在胶图上的文字，可换行；如 5% input、IgG HC', 'Text on the gel; line breaks allowed, e.g. 5% input, IgG HC')}">${esc(a.text || '')}</textarea></div>
          <div class="field inline">
            <label class="inline-label">${L('旋转', 'Rotate')} <input type="number" id="qAngle" class="num" min="-180" max="180" step="5" value="${Math.round(ang)}">°</label>
            <label class="inline-label">${L('对齐', 'Align')}<select id="qAlign" style="width:auto"><option value="center"${(a.align || 'center') === 'center' ? ' selected' : ''}>${L('居中', 'Centre')}</option><option value="left"${a.align === 'left' ? ' selected' : ''}>${L('左', 'Left')}</option><option value="right"${a.align === 'right' ? ' selected' : ''}>${L('右', 'Right')}</option></select></label>
            <label class="inline-label">${L('背景', 'Background')}<select id="qBg" style="width:auto"><option value="none"${(a.bg || 'none') === 'none' ? ' selected' : ''}>${L('透明', 'Transparent')}</option><option value="white"${a.bg === 'white' ? ' selected' : ''}>${L('白底', 'White')}</option></select></label>
            <label class="switch"><input type="checkbox" id="qBorder"${a.border ? ' checked' : ''}><span>${L('边框', 'Border')}</span></label>
          </div>
          <div class="field inline">
            <label class="switch"><input type="checkbox" id="qArrow"${a.arrow ? ' checked' : ''}><span>${L('加指向箭头', 'Add arrow')}</span></label>
            <span id="qArrowFields" class="${a.arrow ? '' : 'hidden'}">
              <label class="inline-label">${L('箭头角度', 'Arrow angle')} <input type="number" id="qArrowAngle" class="num" min="-180" max="180" step="5" value="${Math.round(aa)}">°</label>
              <label class="inline-label">${L('长度', 'Length')} <input type="range" id="qArrowLen" min="4" max="70" step="1" value="${al}"><output id="qArrowLenOut">${al}%</output></label>
            </span>
          </div>
          <p class="hint">${L('文本框可在原图或成图上自由拖动；箭头角度 0° 向右、90° 向下。文字留空时只显示箭头。', 'Drag the box freely on either view; 0° points right, 90° down. Empty text shows only the arrow.')}</p>`;
      }
    } else {
      title = L('侧边文字', 'Side text');
      const av = a.at != null && a.at !== '' && Number.isFinite(+a.at) ? Math.min(1, Math.max(0, +a.at)) : 0.5;
      const at = Math.round(av * 100);
      const defAngle = a.pos === 'right' ? 90 : a.pos === 'below' ? 0 : -90;
      const ang = a.angle != null && a.angle !== '' && Number.isFinite(+a.angle) ? Math.round(+a.angle) : defAngle;
      body = `<div class="field"><input type="text" id="qText" placeholder="${L('如 Coomassie、EtBr、IB: anti-HA、30 s', 'e.g. Coomassie, EtBr, IB: anti-HA, 30 s')}" value="${esc(a.text)}"></div>
        <div class="field inline"><label class="inline-label">${L('位置', 'Position')}</label>${sel('qPos', [['left', L('左侧竖排', 'Left, vertical')], ['right', L('右侧竖排', 'Right, vertical')], ['below', L('胶图下方', 'Below the gel')]], a.pos || 'left')}
          <label class="inline-label">${L('旋转', 'Rotate')} <input type="number" id="qAngle" class="num" min="-180" max="180" step="5" value="${ang}">°</label></div>
        <div class="field"><label class="inline-label" id="qAtLabel">${a.pos === 'below' ? L('左右位置', 'Across the gel') : L('上下位置', 'Along the gel')}</label>
          <input type="range" id="qAt" min="0" max="100" step="1" value="${at}"><output id="qAtOut">${at}%</output></div>
        <p class="hint">${L('用于注明染色方法、抗体或曝光时间；拖动滑杆可让它避开 Marker 数字或其它文字。角度可自由旋转（默认左 -90°、右 90°、下方 0°）。*斜体* 写法同泳道名。', 'For the stain, antibody or exposure time. Drag the slider so it clears the marker numbers or other text. The angle is free (default −90° left, 90° right, 0° below). *italic* works as in lane names.')}</p>`;
    }
    pop.innerHTML = `${popHead(title)}${body}${ptField('qPt', a.pt)}<div class="pop-typo-row">${weightField('qWeight', a.weight)}${colorField('qColor',a.color)}</div>
      <div class="actions"><button class="btn sm danger" id="qDel">${L('删除', 'Delete')}</button><button class="btn sm primary" id="qOk">${L('完成', 'Done')}</button></div>`;
    pop.setAttribute('aria-label', title || L('编辑标注', 'Edit annotation'));
    syncOpenBoxOffset(true);
    placePop(anchor);
    const upd = () => App.refresh();
    const q = id => pop.querySelector('#' + id);
    if (q('popClose')) q('popClose').onclick = closePop;
    bindPt(q('qPt'), a);
    bindColor('qColor',a);
    if (q('qWeight')) q('qWeight').addEventListener('change', e => { const w = +e.target.value; if (w === 400) delete a.weight; else a.weight = w; upd(); G.Editor.draw(); });
    if (q('qText')) {
      q('qText').addEventListener('input', e => { a.text = e.target.value; upd(); G.Editor.draw(); });
      q('qText').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !composing(e)) closePop(); });
    }
    if (q('qAngle')) {
      q('qAngle').addEventListener('input', e => {
        if (e.target.value.trim() === '' || !Number.isFinite(+e.target.value)) { delete a.angle; upd(); return; }
        a.angle = clamp(Math.round(+e.target.value), -180, 180); upd(); G.Editor.draw();
      });
      q('qAngle').addEventListener('change', () => App.commit());
    }
    if (q('qLen')) {
      const out = q('qLenOut');
      q('qLen').addEventListener('input', e => { a.len = +e.target.value / 100; if (out) out.textContent = e.target.value + '%'; upd(); });
      q('qLen').addEventListener('change', () => App.commit());
    }
    if (q('qAlign')) q('qAlign').onchange = e => { a.align = e.target.value; upd(); App.commit(); };
    if (q('qBg')) q('qBg').onchange = e => { a.bg = e.target.value; upd(); App.commit(); };
    if (q('qBorder')) q('qBorder').onchange = e => { a.border = e.target.checked; upd(); App.commit(); };
    if (q('qArrow')) {
      const fields = q('qArrowFields');
      const syncArrow = () => { if (fields) fields.classList.toggle('hidden', !q('qArrow').checked); };
      q('qArrow').onchange = e => {
        a.arrow = e.target.checked;
        if (a.arrow) { if (!Number.isFinite(+a.arrowAngle)) a.arrowAngle = -90; if (!(a.arrowLen > 0)) a.arrowLen = 0.18; }
        syncArrow(); upd(); App.commit();
        placePop(anchor);
        if (!coarse.matches) requestAnimationFrame(() => { if (!pop.classList.contains('hidden') && popAnno?.kind === 'note') placePop(anchor); });
      };
      syncArrow();
    }
    if (q('qArrowAngle')) {
      q('qArrowAngle').addEventListener('input', e => { if (e.target.value.trim() !== '' && Number.isFinite(+e.target.value)) { a.arrowAngle = clamp(Math.round(+e.target.value), -180, 180); upd(); } });
      q('qArrowAngle').addEventListener('change', () => App.commit());
    }
    if (q('qArrowLen')) {
      const out = q('qArrowLenOut');
      q('qArrowLen').addEventListener('input', e => { a.arrowLen = +e.target.value / 100; if (out) out.textContent = e.target.value + '%'; upd(); });
      q('qArrowLen').addEventListener('change', () => App.commit());
    }
    if (q('qDash')) q('qDash').addEventListener('change', e => { a.dash = e.target.value === '1'; G.Editor.draw(); App.commit(); });
    if (q('qZoom')) q('qZoom').addEventListener('change', e => {
      a.zoom = +e.target.value;
      syncOpenBoxOffset();
      G.Editor.draw();
      App.commit();
      placePop(anchor);
    });
    if (q('qInsetPos')) q('qInsetPos').addEventListener('click', e => {
      const btn = e.target.closest('[data-inset-pos]');
      if (!btn) return;
      a.insetPos = G.Render.insetPos(btn.dataset.insetPos);
      delete a.insetDx; delete a.insetDy;
      syncOpenBoxOffset();
      App.commit();
      if (!popPos && popAnno?.kind === 'box') {
        requestAnimationFrame(() => {
          if (!popPos && popAnno?.kind === 'box' && !pop.classList.contains('hidden')) {
            placePop(prev.querySelector(`g[data-edit="box"][data-inset="1"][data-k="${popAnno.k}"]`) || anchor);
          }
        });
      }
    });
    if (q('qInsetReset')) q('qInsetReset').onclick = () => {
      if (!hasInsetOffset(a)) return;
      delete a.insetDx; delete a.insetDy;
      syncOpenBoxOffset();
      App.commit();
    };
    if (q('qSide')) q('qSide').addEventListener('change', e => { a.side = e.target.value; upd(); });
    if (q('qPos')) q('qPos').addEventListener('change', e => {
      a.pos = e.target.value;
      // without an explicit angle the label follows the new edge's default rotation; keep the
      // popover controls in sync with what is rendered instead of showing the old edge's angle
      const explicit = a.angle != null && a.angle !== '' && Number.isFinite(+a.angle);
      if (!explicit && q('qAngle')) q('qAngle').value = a.pos === 'right' ? 90 : a.pos === 'below' ? 0 : -90;
      const atLbl = q('qAtLabel');
      if (atLbl) atLbl.textContent = a.pos === 'below' ? L('左右位置', 'Across the gel') : L('上下位置', 'Along the gel');
      upd();
    });
    // dragging the slider only previews; letting go records one undo step
    if (q('qAt')) {
      const out = q('qAtOut');
      q('qAt').addEventListener('input', e => { a.at = +e.target.value / 100; if (out) out.textContent = e.target.value + '%'; upd(); });
      q('qAt').addEventListener('change', () => App.commit());
    }
    q('qOk').onclick = closePop;
    // by identity: other items may have been deleted while the popover was open
    q('qDel').onclick = () => { const i = list.indexOf(a); if (i >= 0) list.splice(i, 1); App.selAnno = null; popAnno = null; pop.classList.add('hidden'); App.commit(); };
    // a touch keyboard would cover the options: let the user tap the text field when wanted
    if (!coarse.matches && q('qText')) setTimeout(() => q('qText').focus(), 0);
  }
  function arrowPopover(k, anchor) {
    const a = S().arrows[k];
    if (!a) return;
    closeEd(false);
    popK = k; popAnno = null; App.selArrow = k;
    pop.classList.remove('pop-box');
    const info = App.estimateInfo(a.y), est = info && info.bp;
    // honest about where the number comes from: which marker(s), and whether it lies outside the ladder
    let estHtml = L('没有可用的 Marker，无法估算大小', 'No usable marker; the size cannot be estimated');
    if (info) {
      const v = `<b>${info.extrap || info.disagree ? '≈' : ''}${App.fmtSize(est)}</b>`;
      estHtml = L(`按 Marker 估算 ${v}`, `Estimated from marker: ${v}`);
      if (info.extrap) estHtml += '<br><span class="warn-t">' + L('超出 Marker 范围，为外推值，成图会标 ≈', 'Outside the marker range: extrapolated, shown with ≈') + '</span>';
      if (info.perMarker.length > 1) estHtml += '<br>' + info.perMarker.map(p => L(`孔 ${p.lane + 1}：`, `well ${p.lane + 1}: `) + App.fmtSize(p.bp) + (p.extrap ? L('（外推）', ' (extrapolated)') : '')).join(L('；', '; '))
        + (info.disagree ? ' <span class="warn-t">' + L('两者相差 &gt;10%', 'differ by &gt;10%') + '</span>' : '');
    }
    pop.innerHTML = `${popHead(L('目标条带箭头', 'Target band arrow'))}
      <div class="field"><input type="text" id="pName" placeholder="${L('名称（可空），如 GAPDH、PCR 产物', 'Name (optional), e.g. GAPDH, PCR product')}" value="${esc(a.text)}"></div>
      <div class="field inline"><label class="inline-label">${L('标记', 'Mark')}</label>
        <select id="pSym" style="width:auto"><option value="arrow">◀ ${L('箭头', 'Arrowhead')}</option><option value="star">* ${L('非特异条带', 'Non-specific band')}</option><option value="hash"># ${L('降解产物等', 'Degradation product etc.')}</option><option value="dagger">† ${L('其他', 'Other')}</option></select></div>
      <div class="est">${estHtml}</div>
      <div class="field inline"><label class="switch"><input type="checkbox" id="pSize" ${a.size ? 'checked' : ''}><span>${L('标注大小', 'Show size')}</span></label>
        <input type="text" id="pSizeText" placeholder="${est ? App.fmtSize(est) : L('如 452 bp / 55 kDa', 'e.g. 452 bp / 55 kDa')}" value="${esc(a.sizeText || '')}" style="flex:1" title="${L('留空 = 用估算值；也可填理论大小', 'Empty = use the estimate; or type the expected size')}"></div>
      <div class="field inline"><label class="inline-label">${L('位置', 'Side')}</label>
        <select id="pSide" style="width:auto"><option value="">${L('自动', 'Auto')}</option><option value="right">${L('右侧', 'Right')}</option><option value="left">${L('左侧', 'Left')}</option></select>
        <span class="hint" style="margin:0">${L('上下位置在原图上拖品红线', 'Drag the magenta line on the image to move it')}</span></div>
      ${ptField('pPt', a.pt)}<div class="pop-typo-row">${weightField('pWeight', a.weight)}${colorField('pColor',a.color)}</div>
      <div class="actions"><button class="btn sm danger" id="pDel">${L('删除', 'Delete')}</button><button class="btn sm primary" id="pOk">${L('完成', 'Done')}</button></div>`;
    pop.setAttribute('aria-label', L('目标条带箭头', 'Target band arrow'));
    pop.querySelector('#pSide').value = a.side || '';
    pop.querySelector('#pSym').value = a.sym || 'arrow';
    placePop(anchor);
    const upd = () => App.refresh();
    if (pop.querySelector('#popClose')) pop.querySelector('#popClose').onclick = closePop;
    pop.querySelector('#pWeight').addEventListener('change', e => { const w = +e.target.value; if (w === 400) delete a.weight; else a.weight = w; upd(); });
    pop.querySelector('#pSym').addEventListener('change', e => {
      a.sym = e.target.value;
      // a symbol marks a band as "not the one": it does not carry a size unless typed in
      if (a.sym !== 'arrow' && !a.sizeText) { a.size = false; pop.querySelector('#pSize').checked = false; }
      upd();
    });
    pop.querySelector('#pName').addEventListener('input', e => { a.text = e.target.value; upd(); });
    pop.querySelector('#pName').addEventListener('keydown', e => { if (e.key === 'Enter' && !composing(e)) closePop(); });
    pop.querySelector('#pSize').addEventListener('change', e => { a.size = e.target.checked; upd(); });
    pop.querySelector('#pSizeText').addEventListener('input', e => { a.sizeText = e.target.value.trim(); if (a.sizeText) { a.size = true; pop.querySelector('#pSize').checked = true; } upd(); });
    pop.querySelector('#pSide').addEventListener('change', e => { a.side = e.target.value; upd(); });
    bindPt(pop.querySelector('#pPt'), a);
    bindColor('pColor',a);
    pop.querySelector('#pOk').onclick = closePop;
    pop.querySelector('#pDel').onclick = () => { const i = S().arrows.indexOf(a); if (i >= 0) S().arrows.splice(i, 1); App.selArrow = -1; popK = -1; pop.classList.add('hidden'); App.commit(); };
    if (!coarse.matches) setTimeout(() => pop.querySelector('#pName').focus(), 0);
  }
  document.addEventListener('mousedown', e => {
    if (!e.target.closest) { if (popK >= 0 || popAnno) closePop(); return; }
    if ((popK >= 0 || popAnno) && !pop.contains(e.target) && !e.target.closest('[data-aed]') && !e.target.closest('[data-qed]')
      && !e.target.closest('g[data-edit="arrow"], g[data-edit="box"], g[data-edit="bracket"], g[data-edit="label"], g[data-edit="note"]') && e.target.id !== 'editor') closePop();
  });

  /* ---------- preview pointer handling ---------- */
  let press = null, dragLabel = null, labelDragged = false, dragNote = null, noteDragged = false, dragInset = null, insetDragged = false, lastCondClick = null;
  // A cancelled drag (pointercancel, window blur, state reset) puts the label/note back where it
  // started; capture on persistent `prev` (not the SVG <g>, which App.refresh() replaces each frame).
  function releasePrevCapture(id) {
    try { if (id != null && prev.hasPointerCapture && prev.hasPointerCapture(id)) prev.releasePointerCapture(id); } catch (_) {}
  }
  function cancelLabelDrag() {
    if (!dragLabel) return;
    const d = dragLabel; dragLabel = null;
    releasePrevCapture(d.id);
    if (d.moved) { if (d.at0 === undefined) delete d.t.at; else d.t.at = d.at0; App.refresh(); }
  }
  function cancelNoteDrag() {
    if (!dragNote) return;
    const d = dragNote; dragNote = null;
    releasePrevCapture(d.id);
    if (d.moved) { d.n.x = d.ox0; d.n.y = d.oy0; App.refresh(); }
  }
  function endInsetDrag(commit) {
    if (!dragInset) return;
    const d = dragInset; dragInset = null;
    prev.classList.remove('dragging-inset');
    try { if (d.id != null && prev.hasPointerCapture && prev.hasPointerCapture(d.id)) prev.releasePointerCapture(d.id); } catch (_) {}
    if (d.moved && App.S === d.state && App.S?.boxes?.includes(d.b)) {
      if (commit) {
        insetDragged = true;
        setTimeout(() => { insetDragged = false; }, 100);
        App.commit();
        syncOpenBoxOffset();
      } else {
        if (d.dx0) d.b.insetDx = d.dx0; else delete d.b.insetDx;
        if (d.dy0) d.b.insetDy = d.dy0; else delete d.b.insetDy;
        syncOpenBoxOffset();
        App.refresh();
      }
    }
  }
  const laneAt = (x, y, dragging) => {
    const el = document.elementFromPoint(x, y);
    const g = el && el.closest && el.closest('g[data-edit="lane"]');
    if (g) return +g.dataset.src;
    if (!dragging) return null;
    // While dragging a group line, resolve by horizontal lane column so fast drags, rotated labels
    // or sweeping slightly past the outermost lane never drop the last lane.
    const lanes = [...prev.querySelectorAll('g[data-edit="lane"]')];
    if (!lanes.length) return null;
    let best = null, bd = Infinity;
    for (const ln of lanes) {
      const hit = ln.querySelector('rect') || ln;
      const r = hit.getBoundingClientRect();
      const cx = r.left + r.width / 2, d = Math.abs(x - cx);
      if (d < bd) { bd = d; best = +ln.dataset.src; }
    }
    return best;
  };
  // preview coordinates: the figure is in points, while notes are stored in crop pixels. `_lastGel`
  // already knows the splice mapping, so undo it instead of guessing a linear scale.
  const noteFig = n => {
    const gel = App._lastGel, st = S();
    if (!gel || !st) return null;
    const sc = App.gelWidthMm() * G.Render.MM / gel.canvas.width;
    return { gel, sc, x: gel.map(n.x - st.crop.x) * sc, y: (n.y - st.crop.y) * sc, w: gel.canvas.width * sc, h: gel.canvas.height * sc };
  };
  const noteInvX = (fx, gel, sc) => {
    const px = fx / sc, segs = gel.segs || [];
    for (const s of segs) if (px >= s.off && px <= s.off + (s.px1 - s.px0)) return s.x0 + (px - s.off);
    const first = segs[0], last = segs[segs.length - 1];
    return !first ? px : px < first.off ? first.x0 : last.x1;
  };
  // where along the gel edge the pointer is (0..1): vertically beside the gel, across it below.
  // Uses the gel <image> in the preview, so zoom and phone scaling need no extra arithmetic.
  const labelAt = (e, t) => {
    const svg = prev.querySelector('svg'), gel = svg && svg.querySelector('image');
    if (!gel || !svg.createSVGPoint) return null;
    const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY;
    const m = svg.getScreenCTM(); if (!m) return null;
    const q = p.matrixTransform(m.inverse());
    const w = +gel.getAttribute('width'), h = +gel.getAttribute('height');
    const v = t.pos === 'below' ? q.x / w : q.y / h;
    return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : null;
  };
  function highlight(a, b) {
    prev.querySelectorAll('g[data-edit="lane"]').forEach(g => {
      const s = +g.dataset.src;
      g.classList.toggle('active', a != null && s >= Math.min(a, b) && s <= Math.max(a, b));
    });
  }
  prev.addEventListener('pointerdown', e => {
    if (!S()) return;
    const g = e.target.closest('[data-edit]');
    if (!g) return;
    if (App.mode === 'marker-lane' && g.dataset.edit === 'lane') { e.preventDefault(); G.MarkerUI.chooseLane(+g.dataset.src); return; }
    if (g.dataset.edit === 'lane') { press = { src: +g.dataset.src, x: e.clientX, y: e.clientY, moved: false, end: +g.dataset.src, touch: e.pointerType === 'touch' }; e.preventDefault(); }
    // side text: dragging along the gel edge moves it; a plain click opens its popover as before
    else if (g.dataset.edit === 'label') {
      const t = S().labels[+g.dataset.k];
      if (t) {
        dragLabel = { t, id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, at0: t.at };
        labelDragged = false;
      }
    }
    else if (g.dataset.edit === 'box' && g.dataset.inset === '1' && !App.mode) {
      const k = +g.dataset.k, b = S().boxes && S().boxes[k], svg = prev.querySelector('svg');
      const ctm = svg && svg.getScreenCTM && svg.getScreenCTM();
      if (b && ctm && ctm.a > 0 && ctm.d > 0) {
        if (e.button != null && e.button !== 0) return;
        e.preventDefault();
        const geom = G.Render.gelGeometry(App.renderState(false), App.gelWidthMm());
        dragInset = {
          b, k, state: S(), id: e.pointerId,
          x: e.clientX, y: e.clientY,
          sx: ctm.a, sy: ctm.d,
          dx0: Number.isFinite(+b.insetDx) ? +b.insetDx : 0,
          dy0: Number.isFinite(+b.insetDy) ? +b.insetDy : 0,
          lim: G.Render.insetOffsetLimit(geom.W, geom.H),
          moved: false
        };
        insetDragged = false;
        try { prev.setPointerCapture && prev.setPointerCapture(e.pointerId); } catch (_) {}
      }
    }
    else if (g.dataset.edit === 'note') {
      const n = S().notes[+g.dataset.k], svg = prev.querySelector('svg'), at = n && noteFig(n);
      if (at && svg && svg.createSVGPoint && svg.getScreenCTM) {
        const m = svg.getScreenCTM().inverse(), p = svg.createSVGPoint();
        p.x = e.clientX; p.y = e.clientY;
        const q = p.matrixTransform(m);
        dragNote = { n, at, svg, m, id: e.pointerId, x: e.clientX, y: e.clientY, x0: q.x, y0: q.y, moved: false, ox0: n.x, oy0: n.y };
        noteDragged = false;
      }
    }
  });
  function makeGroup(a, b) {
    const g = { from: Math.min(a, b), to: Math.max(a, b), text: '' }, st = S();
    st.groups.push(g);
    const k = st.groups.length - 1;
    setMode(null);
    App.commit();
    scheduleOpenEd(() => { if (S() === st && st.groups[k] === g && !App.mode) openEd('group', k); });
  }
  window.addEventListener('pointermove', e => {
    if (dragInset) {
      if (dragInset.id != null && e.pointerId != null && e.pointerId !== dragInset.id) return;
      if (App.S !== dragInset.state || !App.S?.boxes?.includes(dragInset.b)) { endInsetDrag(false); return; }
      if (!dragInset.moved && Math.abs(e.clientX - dragInset.x) + Math.abs(e.clientY - dragInset.y) <= 5) return;
      if (e.cancelable) e.preventDefault();
      // Bound the inset offset so a long drag cannot grow the exported viewBox without limit.
      // Same limit as the renderer, using the effective (Auto) gel width captured at drag start.
      const lim = dragInset.lim != null ? dragInset.lim : 120;
      dragInset.b.insetDx = clamp(Math.round((dragInset.dx0 + (e.clientX - dragInset.x) / dragInset.sx) * 100) / 100, -lim, lim);
      dragInset.b.insetDy = clamp(Math.round((dragInset.dy0 + (e.clientY - dragInset.y) / dragInset.sy) * 100) / 100, -lim, lim);
      if (!dragInset.moved) { dragInset.moved = true; prev.classList.add('dragging-inset'); }
      syncOpenBoxOffset();
      App.refresh();
      return;
    }
    if (dragNote) {
      if (!dragNote.moved && Math.abs(e.clientX - dragNote.x) + Math.abs(e.clientY - dragNote.y) <= 6) return;
      const st = App.S;
      if (!st) return;
      if (!dragNote.moved) {
        dragNote.moved = true;
        try { prev.setPointerCapture && prev.setPointerCapture(dragNote.id); } catch (_) {}
      }
      const q = dragNote.svg.createSVGPoint(); q.x = e.clientX; q.y = e.clientY;
      const v = q.matrixTransform(dragNote.m);
      const fx = Math.max(0, Math.min(dragNote.at.w, dragNote.at.x + v.x - dragNote.x0));
      const fy = Math.max(0, Math.min(dragNote.at.h, dragNote.at.y + v.y - dragNote.y0));
      dragNote.n.x = st.crop.x + noteInvX(fx, dragNote.at.gel, dragNote.at.sc);
      dragNote.n.y = st.crop.y + fy / dragNote.at.sc;
      App.refresh();
      return;
    }
    if (dragLabel) {
      if (!dragLabel.moved && Math.abs(e.clientX - dragLabel.x) + Math.abs(e.clientY - dragLabel.y) <= 6) return;
      const v = labelAt(e, dragLabel.t);
      if (v != null) {
        if (!dragLabel.moved) {
          dragLabel.moved = true;
          try { prev.setPointerCapture && prev.setPointerCapture(dragLabel.id); } catch (_) {}
        }
        dragLabel.t.at = Math.round(v * 100) / 100; App.refresh();
      }
      return;
    }
    if (!press) return;
    if (e.cancelable) e.preventDefault();
    if (Math.abs(e.clientX - press.x) + Math.abs(e.clientY - press.y) > 6) press.moved = true;
    if (press.moved) { const l = laneAt(e.clientX, e.clientY, true); if (l != null) press.end = l; highlight(press.src, press.end); }
  });
  window.addEventListener('pointerup', e => {
    if (dragInset) {
      if (dragInset.id != null && e.pointerId != null && e.pointerId !== dragInset.id) return;
      endInsetDrag(true);
      return;
    }
    if (dragNote) {
      const d = dragNote; dragNote = null;
      releasePrevCapture(d.id);
      if (d.moved) { noteDragged = true; setTimeout(() => { noteDragged = false; }, 100); App.commit(); }
      return;
    }
    if (dragLabel) {
      const d = dragLabel; dragLabel = null;
      releasePrevCapture(d.id);
      if (d.moved) { labelDragged = true; setTimeout(() => { labelDragged = false; }, 100); App.commit(); }
      return;
    }
    if (!press) return;
    const p = press; press = null;
    if (App.mode === 'group' && p.touch && !p.moved) {
      // a finger scrolls the figure instead of dragging across names: tap the first, then the last
      if (groupStart == null) {
        groupStart = p.src; highlight(p.src, p.src);
        refreshModeText();
        return;
      }
      const a = groupStart; groupStart = null; highlight(null);
      makeGroup(a, p.src);
      return;
    }
    highlight(null);
    // drag across lane names (or a click in group mode) = new group
    if ((p.moved && p.end !== p.src) || App.mode === 'group') makeGroup(p.src, p.end);
    else if (!p.moved) openEd('lane', p.src);
  });
  // the browser took the touch for scrolling the figure (or capture was lost): restore, never leave a partial drag
  window.addEventListener('pointercancel', e => {
    if (dragInset && (dragInset.id == null || e.pointerId == null || e.pointerId === dragInset.id)) endInsetDrag(false);
    if (press) { press = null; if (groupStart == null) highlight(null); }
    cancelLabelDrag(); cancelNoteDrag();
  });
  window.addEventListener('blur', () => {
    endPopDrag();
    cancelLabelDrag(); cancelNoteDrag();
    if (dragInset) endInsetDrag(false);
    if (press) { press = null; highlight(null); }
  });
  prev.addEventListener('click', e => {
    if (insetDragged) { insetDragged = false; return; }
    if (noteDragged) { noteDragged = false; return; }
    if (labelDragged) { labelDragged = false; return; }
    if (!S()) return;
    if (App.mode === 'arrow' || App.mode === 'marker-lane' || App.mode === 'note' || App.mode === 'note-arrow') {
      const gelImg = prev.querySelector('image[data-edit="gel"]'), gel = App._lastGel, c = S().crop;
      if (gelImg && gel) {
        const rect = gelImg.getBoundingClientRect();
        if (e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom) {
          const fx = (e.clientX - rect.left) / rect.width, fy = (e.clientY - rect.top) / rect.height;
          const px = fx * gel.canvas.width;
          const seg = gel.segs.find(s => px >= s.off && px <= s.off + (s.px1 - s.px0)) || gel.segs[0];
          const x = c.x + seg.px0 + (px - seg.off), y = c.y + fy * c.h;
          if (App.mode === 'marker-lane') G.MarkerUI.pickAt(x);
          else if (App.mode === 'arrow') App.placeArrow(x, y);
          else App.placeNote(App.mode, x, y);
          return;
        }
      }
      if (App.mode !== 'marker-lane') { G.UI.toast(touch() ? L('请点按在凝胶图像上', 'Tap on the gel image') : L('请点在凝胶图像上', 'Click on the gel image')); return; }
    }
    const g = e.target.closest('[data-edit]');
    if (!g) return;
    const kind = g.dataset.edit;
    if (kind === 'marker') { G.MarkerUI.labelPopover(+g.dataset.marker, +g.dataset.band, g); return; }
    if (kind === 'group') openEd('group', +g.dataset.k);
    else if (kind === 'condname') openEd('condname', +g.dataset.r);
    else if (kind === 'cond') {
      const r = +g.dataset.r, i = +g.dataset.src, c = S().conditions[r];
      if (!c) return;
      const cur = c.values[i] || '';
      const isSimple = cur === '' || cur === '+' || cur === '−';
      const now = performance.now();
      const isDouble = e.detail === 2 && lastCondClick && lastCondClick.r === r && lastCondClick.src === i && now - lastCondClick.t < 650;
      if (isDouble) {
        const prevVal = lastCondClick.prevVal, prevSeq = lastCondClick.commitSeq;
        lastCondClick = null;
        // Undo click 1's cycle cleanly so the editor opens on the original value with no stray undo step.
        if (App.commitSeq === prevSeq + 1 && App.hist.length > 1 && App.dropLastCommit) App.dropLastCommit();
        else if (S().conditions[r]) { S().conditions[r].values[i] = prevVal; App.refresh(); }
        openEd('condcell', { r, src: i });
        return;
      }
      if (e.shiftKey || !isSimple) {
        lastCondClick = null;
        openEd('condcell', { r, src: i });
        return;
      }
      const cyc = { '': '+', '+': '−', '−': '' };
      lastCondClick = { r, src: i, prevVal: cur, commitSeq: App.commitSeq, t: now };
      c.values[i] = cyc[cur];
      App.commit();
    } else if (kind === 'arrow') arrowPopover(+g.dataset.k, g);
    else if (kind === 'box' || kind === 'bracket' || kind === 'label' || kind === 'note') { App.selAnno = { kind, k: +g.dataset.k }; annoPopover(kind, +g.dataset.k, g); G.Editor.draw(); }
  });
  prev.addEventListener('dblclick', e => {
    if (!S() || edit) return;
    const g = e.target.closest('g[data-edit="cond"]');
    if (!g) return;
    openEd('condcell', { r: +g.dataset.r, src: +g.dataset.src });
  });

  window.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (pendingOpenRaf) { e.preventDefault(); cancelPendingOpen(); return; }
    if (dragInset) { e.preventDefault(); endInsetDrag(false); return; }
    if (popK >= 0 || popAnno) closePop();
    else if (App.mode) setMode(null);
  });

  // drop open editors without writing them back (undo, redo, a new image): they belong to the old state
  function reset() {
    cancelPendingOpen();
    endInsetDrag(false);
    cancelLabelDrag(); cancelNoteDrag();
    labelDragged = false; noteDragged = false; insetDragged = false;
    lastCondClick = null;
    suggestItems = []; suggestIdx = -1; suggestDismissed = false;
    if (suggestBox) suggestBox.classList.add('hidden');
    if (edit) { edit = null; fed.classList.add('hidden'); bar.classList.add('hidden'); }
    if (popK >= 0 || popAnno) { popK = -1; popAnno = null; pop.classList.remove('pop-box'); pop.classList.add('hidden'); }
  }
  App.on(w => { if (w === 'loaded') reset(); });
  G.I18N.onChange(() => {
    refreshModeText();
    if (edit) { renderSuggest(); syncBar(); placeBar(); }
    if (pop.classList.contains('hidden') || !S()) return;
    if (popK >= 0 && S().arrows[popK]) arrowPopover(popK, prev.querySelector(`g[data-edit="arrow"][data-k="${popK}"]`) || prev);
    else if (popAnno) annoPopover(popAnno.kind, popAnno.k, prev.querySelector(`g[data-edit="${popAnno.kind}"][data-k="${popAnno.k}"]`) || prev);
  });

  G.FigEdit = {
    setMode, placeModeBanner, arrowPopover, annoPopover, openEd, closePop, reset, colorField, bindColor, weightField,
    flush() { closeEd(false); closePop(); },
    afterRender() {
      if(edit){syncBar();placeBar();}
      if (edit && edit.kind === 'lane') {
        const el = prev.querySelector(`g[data-edit="lane"][data-src="${edit.id}"]`);
        if (el) el.classList.add('active');
      } else if (edit && edit.kind === 'condcell') {
        const el = prev.querySelector(`g[data-edit="cond"][data-r="${edit.id.r}"][data-src="${edit.id.src}"]`);
        if (el) el.classList.add('active');
      }
      syncOpenBoxOffset();
    }
  };
})(window);

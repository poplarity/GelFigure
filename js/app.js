/* Application state, processing pipeline, undo history and preview refresh.
 * Coordinates: lane x / band y / arrow y are stored in ROTATED-IMAGE pixels (absolute),
 * so moving the crop never shifts annotations relative to the gel.
 */
(function (G) {
  'use strict';
  const E = G.Engine, L = G.L;
  const SAT = 0.998;
  const PREF_KEY = 'gelfig.prefs';
  const RECENT_NAMES_KEY = 'gelfig.recentLaneNames';
  const RECENT_NAMES_MAX = 50;

  const defaultStyle = () => ({
    gelWidthMm: 45, autoWidth: true, mmPerLane: 5.5, fontFamily: 'Arial', fontPt: 7, fontWeight: 400, lineWidthPt: 0.5, labelAngle: 'auto', laneItalic:false,laneNumbers: false, frame: false,
    panelLetter: '', panelPt: 8, spliceStyle: 'gap', spliceGapPt: 1.5, tickLenPt: 2.5, labelGapPt: 2.5,
    unitHeader: true, groupTicks: false, dpi: 600, laneNumberMode: 'well',
    // lane names sit directly above the gel and condition rows stack above them, so adding a row
    // never pushes the names (or the marker lane's label) away from the image
    laneNamesAboveConditions: false,
    // text that does not fit: lane names / marker labels can have their own size (null = fontPt);
    // a group label wider than its line wraps ('wrap'), shrinks down to minFontPt ('shrink') or stays ('none')
    lanePt: null, markerPt: null, groupFit: 'wrap', minFontPt: 5
  });

  const WEIGHTS = [400, 500, 600, 700];
  const normalWeight = v => WEIGHTS.includes(+v) ? +v : 400;
  const normalStyle = style => Object.assign(defaultStyle(), style || {}, {
    fontFamily: G.Render.fontName(style && style.fontFamily),
    fontWeight: normalWeight(style && style.fontWeight),
    labelAngle: G.Render.labelAngle(style && style.labelAngle),
    laneItalic: style?.laneItalic === true,
    laneNumberMode: ['well', 'seq', 'sample'].includes(style?.laneNumberMode) ? style.laneNumberMode : 'well'
  });

  /* Side text `at` (0..1 along the gel edge). Absent means centred — and `+null` is 0, so test for a
   * value explicitly rather than with Number.isFinite(+v). */
  const atOf = v => (v != null && v !== '' && Number.isFinite(+v) ? Math.min(1, Math.max(0, +v)) : null);
  const angleOf = v => (v != null && v !== '' && Number.isFinite(+v) ? +v : null);

  const App = {
    S: null,            // serialisable state
    // The automatic angle belongs to this orientation and must survive undo/project restore.
    get autoRotation() { return this.S?.autoRotation; },
    set autoRotation(v) { if (this.S) this.S.autoRotation = v; },
    src: null, rot: null, rotFor: null,
    rawSrc: null, rawRGB: null,   // pixels exactly as decoded, before the D4 orientation is applied
    fullCanvas: document.createElement('canvas'),
    satCanvas: null,
    listeners: [],
    hist: [], future: [], commitSeq: 0,
    selLane: -1, selArrow: -1,
    _installedSha: null,
  };

  // In-session media cache & parallel undo metadata so replacing an image or deleting a custom
  // ladder remains cleanly undoable without bloating serialised App.S snapshots.
  const mediaCache = new Map();
  let histExtra = [], futureExtra = [];
  // Lookup table of custom ladders deleted in this session (id -> { def, fav }). Each history slot
  // stores the cumulative sorted list of currently-removed custom ladder IDs, so multi-step undo/redo
  // never resurrects a deleted ladder and deleting an unused custom ladder still pushes an undo entry.
  const deletedLadderDefs = new Map();
  let sessionRemovedLadders = new Set();
  function registerMedia(sha) {
    if (!sha || !App.rawSrc || !App.srcBuffer) return;
    mediaCache.set(sha, {
      rawSrc: App.rawSrc, rawRGB: App.rawRGB, srcBuffer: App.srcBuffer,
      colorStats: App._colorStats || null, loadWarnings: (App.loadWarnings || []).slice()
    });
    App._installedSha = sha;
  }
  function resetSessionMedia() {
    mediaCache.clear();
    histExtra = []; futureExtra = []; deletedLadderDefs.clear(); sessionRemovedLadders = new Set();
    App._installedSha = null;
  }
  function captureExtra() {
    const S = App.S;
    if (!S) return null;
    sessionRemovedLadders.forEach(id => { if (G.Ladders.get(id)) sessionRemovedLadders.delete(id); });
    const removed = sessionRemovedLadders.size ? [...sessionRemovedLadders].sort() : null;
    return {
      sha256: S.file && S.file.sha256 ? S.file.sha256 : null,
      exposures: App.exposures ? App.exposures.map(e => Object.assign({}, e)) : null,
      expIdx: App.exposures ? App.expIdx : null,
      initial: App.initial || null,
      projectId: App.projectId || null,
      projectName: App.projectName || '',
      ladders: G.Ladders.defsFor((S.markers || []).map(m => m.ladderId)),
      ...(removed ? { removedLadders: removed } : {})
    };
  }
  function applyExtra(extra) {
    if (extra) {
      const removedSet = new Set(Array.isArray(extra.removedLadders) ? extra.removedLadders : []);
      sessionRemovedLadders = new Set(removedSet);
      deletedLadderDefs.forEach((info, id) => {
        if (removedSet.has(id)) {
          if (G.Ladders.get(id)) G.Ladders.removeCustom(id);
        } else {
          if (!G.Ladders.get(id) && info.def) G.Ladders.importDef(info.def);
          if (info.fav && G.Ladders.get(id) && !G.Ladders.isFavorite(id)) G.Ladders.toggleFavorite(id);
        }
      });
      (extra.ladders || []).forEach(d => { if (!removedSet.has(d.id)) G.Ladders.importDef(d); });
      App.exposures = extra.exposures ? extra.exposures.map(e => Object.assign({}, e)) : null;
      App.expIdx = extra.exposures ? extra.expIdx : null;
      if (extra.initial) App.initial = extra.initial;
      if (extra.projectId && extra.projectId !== App.projectId) {
        App.projectId = extra.projectId;
        App.projectName = extra.projectName || '';
      }
    }
    const sha = App.S && App.S.file && App.S.file.sha256;
    if (sha && App._installedSha !== sha && mediaCache.has(sha)) {
      const m = mediaCache.get(sha);
      App.rawSrc = m.rawSrc;
      App.rawRGB = m.rawRGB;
      App.srcBuffer = m.srcBuffer;
      App._colorStats = m.colorStats;
      App.loadWarnings = (m.loadWarnings || []).slice();
      App._installedSha = sha;
      App._srcFor = -1;
      App.rot = null; App.satCanvas = null; App._display = null; App._clipKey = null; App._colourBg = null;
    }
    App.ensureSrc();
    App.ensureRot();
  }

  function prefs() { try { return JSON.parse(G.PrefStorage.getItem(PREF_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function savePrefs() {
    const S = App.S; if (!S) return;
    const kind = App.gelKind(), m0 = S.markers[0] || {}, p = prefs();
    const unit = m0.unit || (kind === 'protein' ? (p.proteinUnit || 'kDa') : (p.dnaUnit || App.prefUnit || 'bp'));
    const next = Object.assign({}, p, { style: S.style, ladderId: m0.ladderId || App.prefLadder, unit, invert: S.levels.invert });
    if (kind === 'protein' && m0.unit) next.proteinUnit = m0.unit;
    else if (kind === 'dna' && m0.unit) next.dnaUnit = m0.unit;
    G.PrefStorage.setItem(PREF_KEY, JSON.stringify(next));
  }

  function busy(on, text) {
    document.getElementById('busy').classList.toggle('hidden', !on);
    const t = document.getElementById('busyText'); if (t && on) t.textContent = text || L('处理中…', 'Working…');
  }
  App.busy = busy;
  App.defaultStyle = defaultStyle;
  App.onDropFile = null;   // set by the UI layer

  App.VERSION = '0.6.20';
  App.prefs = prefs;
  App.setPref = function (k, v) { const p = prefs(); p[k] = v; G.PrefStorage.setItem(PREF_KEY, JSON.stringify(p)); };
  App.saveLabPreset = function (cfg, applyNow) {
    const p = prefs();
    const nextStyle = normalStyle(Object.assign({}, p.style || {}, cfg.style || {}));
    const dnaUnit = ['bp', 'kb', 'auto', 'bp-inline', 'kb-inline', 'none'].includes(cfg.dnaUnit) ? cfg.dnaUnit : (p.dnaUnit || 'bp');
    const proteinUnit = ['kDa', 'kDa-inline', 'none'].includes(cfg.proteinUnit) ? cfg.proteinUnit : (p.proteinUnit || 'kDa');
    const next = Object.assign({}, p, {
      style: nextStyle,
      dnaUnit,
      proteinUnit,
      unit: App.S && App.gelKind() === 'protein' ? proteinUnit : dnaUnit,
      onlyFavLadders: !!cfg.onlyFavLadders,
      presetConfigured: true,
      presetDismissed: false
    });
    G.PrefStorage.setItem(PREF_KEY, JSON.stringify(next));
    App.prefUnit = dnaUnit;
    App.prefProteinUnit = proteinUnit;
    if (applyNow && App.S) {
      const keys = ['fontFamily', 'fontPt', 'dpi', 'labelAngle', 'laneNumbers', 'laneNumberMode', 'frame', 'spliceStyle', 'autoWidth', 'gelWidthMm', 'laneItalic', 'laneNamesAboveConditions'];
      keys.forEach(k => { App.S.style[k] = nextStyle[k]; });
      const u = App.gelKind() === 'protein' ? proteinUnit : dnaUnit;
      App.detectMarkersInCrop(true);
      App.S.markers.forEach(m => { m.unit = u; });
      App.commit();
    }
    return next;
  };

  // ---------- hashing ----------
  App.sha256 = async function (buffer) {
    // forceJsHash: headless test runs (off-thread WebCrypto does not hold their virtual clock)
    if (window.crypto && crypto.subtle && !App.forceJsHash) {
      try { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buffer))].map(b => b.toString(16).padStart(2, '0')).join(''); } catch (e) { /* fall through */ }
    }
    return sha256js(new Uint8Array(buffer));
  };
  // small pure-JS fallback (file:// in some browsers has no crypto.subtle)
  function sha256js(m) {
    const K = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
    const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    const l = m.length, nb = ((l + 9 + 63) >> 6) << 6, p = new Uint8Array(nb);
    p.set(m); p[l] = 0x80;
    const dv = new DataView(p.buffer);
    dv.setUint32(nb - 8, Math.floor(l / 0x20000000)); dv.setUint32(nb - 4, (l << 3) >>> 0);
    const w = new Uint32Array(64), r = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < nb; o += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
      for (let i = 16; i < 64; i++) {
        const s0 = r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ (w[i - 15] >>> 3), s1 = r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const t1 = (h + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
        const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
    }
    return [...H].map(x => x.toString(16).padStart(8, '0')).join('');
  }

  // ---------- loading ----------
  // read + decode one input (File or {name, buffer})
  App.readInput = async function (file) {
    await G.Ladders.ready; // cached custom models/favourites must be available before detection
    const buffer = file.buffer || await file.arrayBuffer();
    const img = await G.TIFF.decodeBuffer(buffer, file.name);
    return { name: file.name, buffer, img, sha256: await App.sha256(buffer) };
  };

  // install a decoded image as the current source and run the automatic pipeline
  // `orient` is the D4 element (see engine.js): the gel is turned upright here, BEFORE detection, so
  // every later stage keeps its "vertical lanes" assumption and nothing downstream needs to know.
  /* Install decoded pixels as the source. `orient` is the D4 element (see engine.js) that turns the
   * gel upright; the oriented buffer is derived by ensureSrc() from S.orient, so undo/redo follows. */
  function sourcePixels(img, orient) {
    App.rawSrc = { w: img.width, h: img.height, data: img.data };
    App.rawRGB = img.rgb || null;
    App.src = { w: img.width, h: img.height, data: img.data };
    App.sourceRGB = App.rawRGB;
    App._srcFor = 0;
    App._colourBg = null;
    App._orientOnInstall = E.orientId(orient);
  }
  function startFrom(input, orient) {
    const img = input.img;
    sourcePixels(img, orient);
    App.srcBuffer = input.buffer;
    App.rot = null; App.satCanvas = null; App._display = null; App._clipKey = null;
    const p = prefs();
    // provisional state so ensureSrc() can derive the oriented buffer before detection runs
    App.S = { orient: App._orientOnInstall };
    App.ensureSrc();
    App.S = {
      file: { name: input.name, bits: img.bits, dpi: img.dpi, actualMax: img.actualMax, sha256: input.sha256, size: input.buffer.byteLength },
      bright: E.detectBright(App.src),
      displayMode: 'gray',
      rotation: 0,
      orient: App._orientOnInstall,
      levels: { black: 0, white: 1, gamma: 1, invert: p.invert != null ? p.invert : false },
      crop: { x: 0, y: 0, w: App.src.w, h: App.src.h },
      lanes: [], laneHalfW: 10, laneLinked: true,
      gelType: null,          // 'dna' | 'protein'; decided from the image below, the user can override
      markers: [],
      groups: [], conditions: [], arrows: [],
      boxes: [], brackets: [], labels: [], notes: [],
      style: normalStyle(p.style),
      saturatedInCrop: 0
    };
    App.invertInherited = p.invert != null;
    App.prefLadder = G.Ladders.get(p.ladderId) ? p.ladderId : 'gr1kbplus';
    App.prefUnit = p.dnaUnit || p.unit || 'bp';
    App.prefProteinUnit = p.proteinUnit || (p.unit === 'kDa' || p.unit === 'kDa-inline' || p.unit === 'none' ? p.unit : 'kDa');
    App.loadWarnings = img.warnings || [];
    App._colorStats = img.colorStats || null;
    App.gelDetection = null;
    App.hist = []; App.future = [];
    histExtra = []; futureExtra = [];
    registerMedia(input.sha256);
    App.autoAll(true);
    // the state right after automatic processing: target of "reset everything"
    App.initial = App.snapshot();
    if (histExtra.length) histExtra[histExtra.length - 1].initial = App.initial;
    App.autoRotation = App.S.rotation;
  }

  // file: File or {name, buffer}; or an array of them (several exposures of one gel)
  App.load = async function (file) {
    if (Array.isArray(file) && file.length > 1) return App.loadMany(file);
    if (Array.isArray(file)) file = file[0];
    busy(true, L('正在读取并自动识别…', 'Reading and detecting…'));
    await new Promise(r => setTimeout(r, 30));
    try {
      const input = await App.readInput(file);
      await App.saveDraft();
      resetSessionMedia();
      App.newCachedProject();
      App.exposures = null;
      startFrom(input);
      App.emit('loaded');
    } catch (e) {
      console.error(e);
      alert(L('读取失败：', 'Could not read the file: ') + e.message);
    } finally { busy(false); }
  };

  /* Several exposures of one gel: score each on a downsampled copy, open the best. Only the chosen
   * image is kept decoded; the others keep their file bytes and are decoded again when picked. */
  App.loadMany = async function (files) {
    busy(true, L(`正在评估 ${files.length} 张曝光…`, `Scoring ${files.length} exposures…`));
    await new Promise(r => setTimeout(r, 30));
    try {
      const list = [];
      let bestInput = null;
      for (let k = 0; k < files.length; k++) {
        busy(true, L(`正在评估第 ${k + 1} / ${files.length} 张…`, `Scoring exposure ${k + 1} / ${files.length}…`));
        await new Promise(r => setTimeout(r, 0));
        const input = await App.readInput(files[k]);
        const img = { w: input.img.width, h: input.img.height, data: input.img.data };
        const q = E.exposureScore(img);
        list.push({ name: input.name, buffer: input.buffer, sha256: input.sha256, w: img.w, h: img.h, bits: input.img.bits,
          score: q.score, clipFrac: q.clipFrac, snr: q.snr, rangeUse: q.rangeUse, thumb: thumbnail(img, q.bright, input.img.rgb) });
        // keep decoded pixels only for the current best; the rest live on as file bytes
        if (!bestInput || q.score > bestInput.score) { if (bestInput) bestInput.img = null; bestInput = Object.assign(input, { score: q.score, k }); }
        else input.img = null;
      }
      const order = list.map((e, i) => i).sort((a, b) => list[b].score - list[a].score);
      list.forEach((e, i) => { e.rank = order.indexOf(i) + 1; });
      await App.saveDraft();
      resetSessionMedia();
      App.newCachedProject();
      App.exposures = list;
      App.expIdx = bestInput.k;
      startFrom(bestInput);
      App.emit('loaded');
    } catch (e) {
      console.error(e);
      alert(L('读取失败：', 'Could not read the file: ') + e.message);
    } finally { busy(false); }
  };

  function thumbnail(img, bright, rgb) {
    if (rgb) {
      const id = G.Colour.thumbnail(rgb, img.w, img.h, 140), c = document.createElement('canvas');
      c.width = id.width; c.height = id.height; c.getContext('2d').putImageData(id, 0, 0);
      return c.toDataURL('image/jpeg', 0.8);
    }
    const sm = E.downsample(img, 140), lv = E.autoLevels(sm);
    const c = document.createElement('canvas'); c.width = sm.w; c.height = sm.h;
    c.getContext('2d').putImageData(E.toImageData(sm, { black: lv.black, white: lv.white, gamma: 1, invert: !bright ? false : true }), 0, 0);
    return c.toDataURL('image/jpeg', 0.8);
  }

  /* Switch to another exposure of the same gel. Same pixel size = same framing: everything typed is
   * kept, only the pixels and contrast change. Different size: re-detect, names carried in order. */
  App.switchExposure = async function (k) {
    const ex = App.exposures && App.exposures[k];
    if (!ex || k === App.expIdx) return { ok: true };
    busy(true, L('正在切换曝光…', 'Switching exposure…'));
    await new Promise(r => setTimeout(r, 20));
    try {
      const img = await G.TIFF.decodeBuffer(ex.buffer, ex.name);
      const S = App.S;
      App.expIdx = k;
      if (App.rawSrc && img.width === App.rawSrc.w && img.height === App.rawSrc.h) {
        sourcePixels(img, S.orient);
        App._colorStats = img.colorStats || null;
        App.loadWarnings = img.warnings || [];
        App.srcBuffer = ex.buffer;
        registerMedia(ex.sha256);
        App.ensureSrc();
        if (!App.sourceRGB) S.displayMode = 'gray';
        App.rot = null; App.satCanvas = null; App._display = null; App._clipKey = null;
        S.file = { name: ex.name, bits: img.bits, dpi: img.dpi, actualMax: img.actualMax, sha256: ex.sha256, size: ex.buffer.byteLength };
        App.autoLevels();
        App.updateSaturation();
        App.refineMarkers();   // same geometry: keep band assignments
        App.commit();
        return { ok: true, kept: true };
      }
      const names = App.figureLanes().map(i => S.lanes[i].name);
      startFrom({ name: ex.name, buffer: ex.buffer, img, sha256: ex.sha256 }, S.orient);
      const fl = App.figureLanes();
      const same = fl.length === names.length;
      if (same) { fl.forEach((i, j) => { App.S.lanes[i].name = names[j]; }); App.commit(); }
      App.emit('loaded');
      return { ok: true, kept: false, namesCarried: same };
    } finally { busy(false); }
  };

  // lanes that appear in the figure, left to right
  App.figureLanes = function () {
    const r = App.laneRange(); if (!r) return [];
    const out = []; for (let i = r[0]; i <= r[1]; i++) if (!App.S.lanes[i].hidden) out.push(i);
    return out;
  };

  // ---------- pipeline ----------
  App.hasColour = function () { return !!App.sourceRGB; };
  App.isColour = function (S) { return !!App.sourceRGB && (S || App.S).displayMode === 'colour'; };
  App.displayLevels = function (S) { return App.isColour(S) ? { black: 0, white: 1, gamma: 1, invert: false } : (S || App.S).levels; };
  App.displayInfo = function () { return { mode: App.isColour() ? 'original-colour' : 'grayscale', sourceHasColour: App.hasColour(), rgbDisplayBits: App.isColour() ? 8 : null, grayscaleAdjustmentsApplied: !App.isColour() }; };
  App.setDisplayMode = function (mode) {
    if (!App.S || (mode === 'colour' && !App.hasColour())) return false;
    App.S.displayMode = mode === 'colour' ? 'colour' : 'gray';
    App._display = null;
    return true;
  };
  App.displayDark = function () {
    if (!App.isColour()) return !!App.S.bright !== !!App.S.levels.invert;
    const s = App.S, r = s.crop, key = [s.file.sha256, s.rotation, r.x, r.y, r.w, r.h].join('|');
    if (!App._colourBg || App._colourBg.key !== key) App._colourBg = { key, dark: G.Colour.isDark(App.sourceRGB, App.src.w, App.src.h, r, s.rotation) };
    return App._colourBg.dark;
  };
  /* The oriented source is derived from the decoded pixels by S.orient — exactly like App.rot is
   * derived from App.src by S.rotation. Keeping it derived (instead of mutating it in place) is what
   * makes undo/redo correct: restoring an older state restores its orientation too. */
  App.ensureSrc = function () {
    const code = E.orientCode(App.S && App.S.orient);
    if (!App.rawSrc) return App.src;
    if (App._srcFor !== code) {
      let w = App.rawSrc.w, h = App.rawSrc.h, data = App.rawSrc.data, rgb = App.rawRGB;
      if (code) {
        const g = E.orientPixels({ w, h, data }, code, false);
        w = g.w; h = g.h; data = g.data;
        if (rgb) rgb = E.orientPixels({ w: App.rawSrc.w, h: App.rawSrc.h, data: rgb }, code, true).data;
      }
      App.src = { w, h, data };
      App.sourceRGB = rgb;
      App._srcFor = code;
      App.rot = null; App.satCanvas = null; App._display = null; App._clipKey = null; App._colourBg = null;
    }
    return App.src;
  };
  App.ensureRot = function () {
    App.ensureSrc();
    if (!App.rot || App.rotFor !== App.S.rotation) {
      App.rot = E.rotate(App.src, App.S.rotation);
      App.rotFor = App.S.rotation;
      App.satCanvas = null;
      App._display = null;
    }
    return App.rot;
  };

  App.renderFull = function () {
    const rot = App.ensureRot(), lv = App.displayLevels(), colour = App.isColour();
    const key = [App.S.rotation, colour, lv.black, lv.white, lv.gamma, lv.invert].join('|');
    if (App._display === key) return;
    App._display = key;
    const c = App.fullCanvas;
    c.width = rot.w; c.height = rot.h;
    c.getContext('2d').putImageData(colour ? G.Colour.toImageData(App.sourceRGB, rot.w, rot.h, App.S.rotation) : E.toImageData(rot, lv), 0, 0);
    App._gelKey = null;
  };

  App.getSatCanvas = function () {
    if (App.satCanvas) return App.satCanvas;
    const rot = App.ensureRot();
    const c = document.createElement('canvas'); c.width = rot.w; c.height = rot.h;
    const id = new ImageData(rot.w, rot.h);
    for (let i = 0; i < rot.data.length; i++) if (rot.data[i] >= SAT) { id.data[i * 4] = 255; id.data[i * 4 + 3] = 255; }
    c.getContext('2d').putImageData(id, 0, 0);
    return (App.satCanvas = c);
  };

  App.cropImg = function () { return E.cropImg(App.ensureRot(), App.S.crop); };

  App.updateSaturation = function () {
    const c = App.cropImg();
    App.S.saturatedInCrop = E.saturation(c, SAT);
  };

  App.AUTO_ROT_LIMIT = 15;
  App.MAX_ROT = 45;
  // returns the detected angle; on a non-fresh image every annotation is carried along
  App.autoDeskew = function () {
    const a = E.deskew(App.src, App.S.bright);
    App.setRotation(a);
    return a;
  };

  /* Change the rotation and move everything with the gel. All coordinates live in the rotated frame;
   * going from angle d1 to d2 maps a point p to R(d2-d1)(p - centre) + centre (same canvas size).
   * Lanes are vertical lines, so they are mapped at the crop's vertical centre; marker bands at
   * their lane; arrows at the crop's horizontal centre. Nothing is re-detected, nothing is lost. */
  // Text stays readable at its chosen angle; anchors and arrow directions follow the gel.
  function carryNotes(notes, point) {
    (notes || []).forEach(n => {
      const p = point(n.x, n.y), key = n.kind === 'arrow' ? 'angle' : n.arrow ? 'arrowAngle' : null;
      if (key) {
        const a = (angleOf(n[key]) ?? (key === 'arrowAngle' ? -90 : 0)) * Math.PI / 180;
        const q = point(n.x + Math.cos(a), n.y + Math.sin(a));
        n[key] = Math.round(Math.atan2(q.y - p.y, q.x - p.x) * 180 / Math.PI * 1e8) / 1e8;
      }
      n.x = p.x; n.y = p.y;
    });
  }
  function rotationPoint(w, h, deg) {
    const a = deg * Math.PI / 180, co = Math.cos(a), si = Math.sin(a), cx = (w - 1) / 2, cy = (h - 1) / 2;
    return (x, y) => ({ x: co * (x - cx) - si * (y - cy) + cx, y: si * (x - cx) + co * (y - cy) + cy });
  }
  App.setRotation = function (deg) {
    const S = App.S;
    deg = Math.max(-App.MAX_ROT, Math.min(App.MAX_ROT, Math.round((+deg || 0) * 10) / 10));
    const d = deg - S.rotation;
    if (!d) return;
    const W = App.src.w, H = App.src.h, cx = (W - 1) / 2, cy = (H - 1) / 2;
    const t = d * Math.PI / 180, co = Math.cos(t), si = Math.sin(t);
    const T = (x, y) => { const dx = x - cx, dy = y - cy; return { x: co * dx - si * dy + cx, y: si * dx + co * dy + cy }; };
    const c = S.crop, ccx = c.x + c.w / 2, ccy = c.y + c.h / 2;
    const laneX0 = S.lanes.map(l => l.x);
    S.markers.forEach(m => { const lx = laneX0[m.lane]; if (lx == null) return; m.bands.forEach(b => { b.y = T(lx, b.y).y; }); });
    S.arrows.forEach(a => { a.y = T(ccx, a.y).y; });
    (S.brackets || []).forEach(b => { b.y1 = T(ccx, b.y1).y; b.y2 = T(ccx, b.y2).y; });
    // a box keeps its size; its centre moves with the gel
    (S.boxes || []).forEach(b => { const c2 = T(b.x + b.w / 2, b.y + b.h / 2); b.x = c2.x - b.w / 2; b.y = c2.y - b.h / 2; });
    carryNotes(S.notes, T);
    S.lanes.forEach(l => { l.x = T(l.x, ccy).x; });
    const nc = T(ccx, ccy);
    const w = Math.min(c.w, W), h = Math.min(c.h, H);
    S.crop = { x: Math.round(Math.max(0, Math.min(W - w, nc.x - w / 2))), y: Math.round(Math.max(0, Math.min(H - h, nc.y - h / 2))), w: Math.round(w), h: Math.round(h) };
    S.rotation = deg;
    App.sortLanesIfNeeded();
    App.ensureRot();
  };
  // after a rotation is committed: refresh things that depend on pixels
  App.afterRotation = function () {
    App.updateSaturation();
    App.refineMarkers();
  };
  /* Carried band positions are already close; re-matching from scratch could re-assign a band to a
   * different peak on a hard gel. Only snap each band to a detected peak nearby, keep assignments. */
  App.refineMarkers = function () {
    const S = App.S;
    if (!S.markers.some(m => m.bands.length)) { App.matchMarkers(false); return; }
    App._peakCrop = App.bandStrip();
    try {
      S.markers.forEach(m => {
        if (!S.lanes[m.lane] || !m.bands.length) return;
        const peaks = App.lanePeaks(m.lane).map(p => p.y + S.crop.y);
        const ys = m.bands.map(b => b.y).sort((a, b) => a - b);
        m.bands.forEach(b => {
          if (!b.matched || b.manual) return;
          // never further than a third of the way to the neighbouring band
          let gap = Infinity; ys.forEach(y => { if (y !== b.y) gap = Math.min(gap, Math.abs(y - b.y)); });
          const tol = Math.max(2, Math.min(8, gap / 3));
          let best = null; peaks.forEach(y => { if (Math.abs(y - b.y) <= tol && (best == null || Math.abs(y - b.y) < Math.abs(best - b.y))) best = y; });
          if (best != null) b.y = best;
        });
      });
    } finally { App._peakCrop = null; }
  };

  // ---------- resets ----------
  App.initialState = function () {
    if (!App.initial) return null;
    try {
      const parsed = JSON.parse(App.initial);
      const rawDims = App.rawSrc ? { width: App.rawSrc.w, height: App.rawSrc.h } : null;
      return validateProjectState(parsed, rawDims) || null;
    } catch (_) { return null; }
  };
  // contrast back to what the import produced (automatic linear levels, gamma 1); polarity untouched
  App.resetLevels = function () {
    const I = App.initialState(), lv = App.S.levels;
    if (I) { lv.black = I.levels.black; lv.white = I.levels.white; } else { lv.black = 0; lv.white = 1; }
    lv.gamma = 1;
  };
  App.resetLayout = function () { App.S.style = Object.assign(defaultStyle(), { dpi: App.S.style.dpi }); };
  App.resetRotation = function () { App.setRotation(App.autoRotation || 0); App.afterRotation(); };
  // everything back to the moment after import; the undo chain starts again from there
  App.resetAll = function () {
    const clean = App.initialState();
    if (!clean) return false;
    App.S = clean;
    applyExtra(null);
    App.hist = [App.snapshot()]; App.future = []; App.commitSeq++;
    histExtra = [captureExtra()]; futureExtra = [];
    savePrefs();
    App.emit('change');
    return true;
  };

  /* Clipping in the crop, as two different things:
   *  - sensor: the camera itself saturated (raw ≥ 0.998)
   *  - levels: pixels pushed past the black / white point by the contrast setting (display only,
   *    but a band core flattened this way is just as lost in the figure) */
  App.clipStats = function () {
    const S = App.S, lv = S.levels;
    const key = [S.file && S.file.sha256 || '', S.orient || '', S.rotation, S.crop.x, S.crop.y, S.crop.w, S.crop.h, lv.black, lv.white].join('|');
    if (App._clipKey === key) return App._clip;
    const c = App.cropImg(), d = c.data, n = d.length;
    let sensor = 0, high = 0, low = 0;
    for (let i = 0; i < n; i++) { const v = d[i]; if (v >= SAT) sensor++; if (v > lv.white) high++; else if (v < lv.black) low++; }
    App._clipKey = key;
    // "high" is what turns pure white on screen when not inverted, pure black when inverted
    return (App._clip = { n, sensor, high, low, highFrac: high / n, lowFrac: low / n, sensorFrac: sensor / n });
  };
  // the band side of the levels: bright bands are clipped at the white point, dark bands at black
  App.bandClipFrac = function () { if (App.isColour()) return 0; const k = App.clipStats(); return App.S.bright ? k.highFrac : k.lowFrac; };

  // ---------- resolution ----------
  // Pixel width of the composed gel panel (including any splice gaps inserted for cut lanes). This is
  // the raster that is actually drawn at gelWidthMm, so it is the honest basis for effective DPI.
  App.composedWidthPx = function () {
    const S = App.S;
    if (!S || !S.crop || !Array.isArray(S.lanes)) return S && S.crop ? S.crop.w : 0;
    if (!S.lanes.some(l => l.hidden)) return S.crop.w;
    try {
      const geom = G.Render.gelGeometry(App.renderState(false), App.gelWidthMm());
      return geom && geom.width > 0 ? geom.width : App.visibleWidthPx();
    } catch (_) { return App.visibleWidthPx(); }
  };
  // pixels of the gel actually placed per inch of the printed figure (no upsampling)
  App.effectiveDpi = function () { return App.composedWidthPx() / (App.gelWidthMm() / 25.4); };
  App.maxSafeWidthMm = function (dpi) { return Math.floor(App.composedWidthPx() / (dpi || 300) * 25.4); };
  App.autoCrop = function () {
    App.S.crop = E.autoCrop(App.ensureRot(), App.S.bright);
    App.cropMeta = E.autoCrop.meta || null;
    App.updateSaturation();
  };
  App.autoLevels = function () {
    const lv = E.autoLevels(App.cropImg());
    App.S.levels.black = lv.black; App.S.levels.white = lv.white;
  };

  /* Lanes are global: one per well across the whole gel, numbered like the notebook. The crop only
   * chooses which of them appear in the figure, so cropping never adds/removes lanes. */
  App.autoLanes = function () {
    const S = App.S, rot = App.ensureRot();
    let lat = E.detectLaneLattice(rot, S.bright, S.crop, App.cropMeta);
    /* On a crowded gel neighbouring lanes merge in the band region and the measured pitch comes out
     * a whole multiple of the real one. The top of the gel still separates them, so it is used only
     * to catch that one case — never to override an otherwise plausible pitch. */
    App.laneNotice = null;
    let topPitch = 0;
    if (lat && lat.centers.length > 1) {
      topPitch = E.measurePitch(rot, S.bright, S.crop);
      const halved = E.dividedPitch(lat.pitch, topPitch);
      if (halved) {
        const lat2 = E.detectLaneLattice(rot, S.bright, S.crop, App.cropMeta, halved);
        // only accept a halved pitch when lanes in `lat` were actually running together (not
        // well-separated with dark gaps) and `lat2` does not split single bands at their centre
        const merged = !(lat.midRatio < 0.45);
        const notSplit = !lat2 || !(lat2.midRatio > 0.85 && lat.midRatio < 0.7);
        if (lat2 && lat2.centers.length > lat.centers.length && merged && notSplit) {
          lat = lat2;
          App.laneNotice = L('相邻泳道挨得很近，已按胶顶部的间距重新排泳道；请核对泳道线是否对齐',
            'Neighbouring lanes run together; lanes were re-spaced using the top of the gel — please check that the lane lines line up');
        }
      }
    }
    let xs, half, pitch;
    if (lat && lat.centers.length) { xs = lat.centers; half = lat.halfW; pitch = lat.pitch; }
    else {
      const c = App.cropImg(), r = E.detectLanes(c, S.bright, topPitch);
      xs = (r.centers.length >= 2 ? r.centers : E.evenLanes(Math.max(S.lanes.length, 10), c.w)).map(x => x + S.crop.x);
      pitch = r.pitch || c.w / 10; half = pitch * 0.3;
    }
    App.replaceLanes(xs);
    S.laneHalfW = Math.max(2, half);
    S.lanePitch = pitch;
  };

  // swap in new lane positions, carrying names / markers / groups / conditions over by position
  App.replaceLanes = function (xs) {
    const S = App.S, old = S.lanes, tol = (S.lanePitch || 40) * 0.45;
    const fromOld = xs.map(()=>-1), used = new Set(), pairs=[];
    xs.forEach((x,n)=>old.forEach((l,o)=>{const d=Math.abs(x-l.x);if(d<tol)pairs.push({n,o,d});}));
    pairs.sort((a,b)=>a.d-b.d).forEach(({n,o})=>{if(fromOld[n]<0&&!used.has(o)){fromOld[n]=o;used.add(o);}});
    const toNew = new Map(); fromOld.forEach((o, n) => { if (o >= 0 && !toNew.has(o)) toNew.set(o, n); });
    const nearestNew = o => { if (toNew.has(o)) return toNew.get(o); let bi = 0, bd = Infinity; xs.forEach((x, n) => { const d = Math.abs(x - (old[o] ? old[o].x : 0)); if (d < bd) { bd = d; bi = n; } }); return bi; };
    S.lanes = xs.map((x, n) => { const o = fromOld[n] >= 0 ? old[fromOld[n]] : null; return { ...(o || {}), x, name: o ? o.name : '', hidden: o ? !!o.hidden : false }; });
    S.markers = S.markers.filter(m => toNew.has(m.lane)).map(m => Object.assign(m, { lane: toNew.get(m.lane) }));
    S.groups.forEach(g => { g.from = nearestNew(g.from); g.to = nearestNew(g.to); });
    S.conditions.forEach(c => { const v = c.values.slice(); c.values = xs.map((x, n) => (fromOld[n] >= 0 ? v[fromOld[n]] || '' : '')); });
    App.fixIndices();
  };

  /* Re-do the lanes using ONLY the pixels inside the crop: lanes outside stay untouched, lanes
   * inside are replaced. Names typed for the in-crop lanes are kept in left-to-right order, so a
   * wrong first detection never has to be corrected lane by lane. */
  function replaceInCrop(insideXs, pitch) {
    const S = App.S, c = S.crop, inC = l => l.x >= c.x && l.x <= c.x + c.w;
    const oldNames = S.lanes.filter(inC).map(l => l.name);
    const oldHidden = S.lanes.filter(inC).map(l => !!l.hidden);
    const outside = S.lanes.filter(l => !inC(l)).map(l => l.x);
    App.replaceLanes(outside.concat(insideXs).sort((a, b) => a - b));
    S.lanes.filter(inC).forEach((l, k) => { l.name = oldNames[k] || ''; l.hidden = oldHidden[k] || false; });
    S.lanePitch = pitch;
    S.laneHalfW = Math.max(2, pitch * 0.3);
  }
  // Re-detection needs one mapping for names, roles, conditions and groups. In particular, never
  // copy M names by ordinal while moving the corresponding marker by an unrelated nearest match.
  function replaceDetectedCrop(xs, pitch) {
    const S = App.S, old = S.lanes, c = S.crop, inCrop = l => l.x >= c.x && l.x <= c.x + c.w;
    const ids = old.map((_,i)=>i).filter(i=>inCrop(old[i])), oldMarkers = S.markers.slice();
    const markerIds = new Set(oldMarkers.map(m=>m.lane)), tol = (S.lanePitch || pitch || 40) * 0.45;
    const locked = new Set(oldMarkers.filter(m=>m.userAssigned || m.ladderLocked || m.bands.some(b=>b.manual)).map(m=>m.lane));
    ids.forEach(i=>{if(old[i].hidden || old[i].markerExcluded)locked.add(i);});
    const slots = xs.map(x=>({x,old:-1}));
    for (const i of ids.filter(i=>locked.has(i))) {
      let best=null,dist=tol;
      slots.forEach(s=>{const d=Math.abs(s.x-old[i].x);if(s.old<0 && d<=dist){best=s;dist=d;}});
      // A confirmed marker/exclusion is an image-coordinate anchor, not another detection guess.
      if(best){best.old=i;best.x=old[i].x;}else slots.push({x:old[i].x,old:i});
    }
    slots.sort((a,b)=>a.x-b.x);
    // Ordered sequence alignment preserves named wells, placing genuinely new slots between them.
    // Explicit marker/sample choices partition the sequence so a name cannot cross a fixed marker.
    const anchors=[{oi:ids.length?ids[0]-1:-1,ni:-1},...slots.map((s,ni)=>({oi:s.old,ni})).filter(a=>a.oi>=0),{oi:ids.length?ids[ids.length-1]+1:old.length,ni:slots.length}];
    for(let part=1;part<anchors.length;part++){
      const a=anchors[part-1],z=anchors[part],os=ids.filter(i=>i>a.oi&&i<z.oi),ns=Array.from({length:z.ni-a.ni-1},(_,k)=>a.ni+1+k);
      const dp=Array.from({length:os.length+1},()=>new Float64Array(ns.length+1).fill(Infinity)),move=dp.map(r=>new Uint8Array(r.length));dp[0][0]=0;
      // Keep a named M slot too: dropping it would shift the following sample names onto the
      // rediscovered marker. Its name is cleared below if that slot loses its marker identity.
      const drop=i=>(old[i].name ? 4 : 0.7)+(S.conditions.some(r=>r.values[i])?2:0);
      for(let i=0;i<=os.length;i++)for(let j=0;j<=ns.length;j++){
        if(i&&dp[i-1][j]+drop(os[i-1])<dp[i][j]){dp[i][j]=dp[i-1][j]+drop(os[i-1]);move[i][j]=1;}
        if(j&&dp[i][j-1]+0.7<dp[i][j]){dp[i][j]=dp[i][j-1]+0.7;move[i][j]=2;}
        if(i&&j){const cost=Math.min(4,((old[os[i-1]].x-slots[ns[j-1]].x)/(S.lanePitch||pitch||40))**2)*0.1;if(dp[i-1][j-1]+cost<=dp[i][j]){dp[i][j]=dp[i-1][j-1]+cost;move[i][j]=3;}}
      }
      let i=os.length,j=ns.length;while(i||j){const m=move[i][j];if(m===3){slots[ns[j-1]].old=os[i-1];i--;j--;}else if(m===1)i--;else j--;}
    }
    const records=old.map((l,i)=>({x:l.x,old:i})).filter(s=>!inCrop(old[s.old])).concat(slots).sort((a,b)=>a.x-b.x);
    const remap=new Map();records.forEach((s,i)=>{if(s.old>=0)remap.set(s.old,i);});
    S.lanes=records.map(s=>({...(s.old>=0?old[s.old]:{name:'',hidden:false}),x:s.x}));
    S.markers=oldMarkers.filter(m=>remap.has(m.lane)&&(locked.has(m.lane)||Math.abs(S.lanes[remap.get(m.lane)].x-old[m.lane].x)<=tol)).map(m=>({...m,lane:remap.get(m.lane)}));
    const keptMarkers=new Set(S.markers.map(m=>m.lane));
    records.forEach((s,i)=>{if(markerIds.has(s.old)&&old[s.old].name==='M'&&!keptMarkers.has(i))S.lanes[i].name='';});
    S.conditions.forEach(r=>{const v=r.values;r.values=records.map(s=>s.old>=0?v[s.old]||'':'');});
    S.groups=S.groups.flatMap(g=>{const kept=[...remap.keys()].filter(i=>i>=Math.min(g.from,g.to)&&i<=Math.max(g.from,g.to)).map(i=>remap.get(i));return kept.length?[{...g,from:Math.min(...kept),to:Math.max(...kept)}]:[];});
    S.lanePitch=pitch||S.lanePitch;S.laneHalfW=Math.max(2,S.lanePitch*0.3);App.selLane=remap.get(App.selLane)??-1;
    return slots.length;
  }
  App.redetectLanesInCrop = function () {
    const S = App.S, c = App.cropImg();
    const r = E.detectLanes(c, S.bright);
    if (!r.centers.length) return 0;
    let xs = r.centers.map(x => x + S.crop.x), pitch = r.pitch;
    // In a narrow crop (<= ~4.5 lanes) lane walls can look like extra profile peaks and halve the
    // voted pitch. Fall back to the whole-gel lattice only on narrow crops when that lattice yields
    // centres inside the crop; never discard a valid detectLanes result or trap recovery on wide crops.
    const refPitch = S.lanePitch > 0 ? S.lanePitch : 0;
    if (refPitch && c.w / refPitch <= 4.5 && (pitch < refPitch * 0.6 || pitch > refPitch * 1.6)) {
      let lat = null;
      try { lat = E.detectLaneLattice(App.ensureRot(), S.bright, S.crop, App.cropMeta); } catch (_) { lat = null; }
      const lx = lat ? lat.centers.filter(x => x >= S.crop.x && x <= S.crop.x + S.crop.w) : [];
      if (lx.length) { xs = lx; pitch = lat.pitch; }
    }
    // the crop is the user's statement of where the lanes are: keep edge lanes it deliberately includes
    return replaceDetectedCrop(xs, pitch);
  };
  // n lanes spread evenly across the crop width (default: keep the current in-crop count)
  App.evenLanesInCrop = function (n) {
    const S = App.S, c = S.crop;
    n = Math.max(1, Math.min(60, Math.round(n || S.lanes.filter(l => l.x >= c.x && l.x <= c.x + c.w).length || 1)));
    const p = c.w / n;
    replaceInCrop(Array.from({ length: n }, (_, k) => c.x + (k + 0.5) * p), p);
    return n;
  };

  /* n lanes spaced evenly between the outermost two lanes inside the crop, which stay where they are.
   * Lanes on one gel come from one comb, so their spacing is constant: once the user has dragged the
   * first and last lane lines onto their lanes, every lane in between is determined by the count. */
  App.evenLanesBetweenEnds = function (n) {
    const S = App.S, r = App.laneRange();
    if (!r || r[1] <= r[0]) return { n: App.evenLanesInCrop(n), fromEnds: false };
    n = Math.max(2, Math.min(60, Math.round(n || (r[1] - r[0] + 1))));
    const a = S.lanes[r[0]].x, b = S.lanes[r[1]].x, p = (b - a) / (n - 1);
    replaceInCrop(Array.from({ length: n }, (_, k) => a + k * p), p);
    return { n, fromEnds: true, pitch: p };
  };

  // Interactive grid: the crop selects the affected wells, including intentionally hidden lanes.
  // Keep the source pixels and annotation identities unchanged while the guide lines move.
  App.laneGrid = function () {
    const S = App.S, r = App.laneRange();
    return { range: r, xs: S.lanes.map(l => l.x), pitch: S.lanePitch, half: S.laneHalfW };
  };
  App.restoreLaneGrid = function (base) {
    App.S.lanes.forEach((l, i) => { l.x = base.xs[i]; });
    App.S.lanePitch = base.pitch; App.S.laneHalfW = base.half;
  };
  App.dragLane = function (i, x, base, single) {
    const S = App.S; base = base || App.laneGrid();
    if (!S.lanes[i]) return;
    const r = base.range, width = App.ensureRot().w;
    if (single || S.laneLinked === false || !r || i < r[0] || i > r[1]) {
      const lo = i ? base.xs[i - 1] + 0.5 : 0, hi = i + 1 < base.xs.length ? base.xs[i + 1] - 0.5 : width;
      S.lanes[i].x = E.clamp(x, lo, hi); return;
    }
    const a = r[0], b = r[1], c = S.crop, n = b - a + 1;
    let left = base.xs[a], right = base.xs[b];
    const minGap = Math.min(1, c.w / Math.max(1, n));
    if (n > 1 && i === a) left = E.clamp(x, c.x, right - minGap * (n - 1));
    else if (n > 1 && i === b) right = E.clamp(x, left + minGap * (n - 1), c.x + c.w);
    else {
      const dx = E.clamp(x - base.xs[i], c.x - left, c.x + c.w - right);
      left += dx; right += dx;
    }
    const pitch = n > 1 ? (right - left) / (n - 1) : base.pitch;
    for (let k = a; k <= b; k++) S.lanes[k].x = n > 1 ? left + (k - a) * pitch : left;
    if (n > 1) { S.lanePitch = pitch; S.laneHalfW = Math.max(1, pitch * 0.3); }
  };
  App.resizeLaneGrid = function (count) {
    const S = App.S, r = App.laneRange(), old = S.lanes;
    const n = E.clamp(Math.round(count || 1), 1, 60), a = r ? r[0] : old.filter(l => l.x < S.crop.x).length;
    const z = r ? r[1] + 1 : a, m = z - a;
    let left = m > 1 ? old[a].x : S.crop.x + S.crop.w / (2 * n);
    let right = m > 1 ? old[z - 1].x : S.crop.x + S.crop.w * (1 - 1 / (2 * n));
    if (n === 1) left = right = m ? (old[a].x + old[z - 1].x) / 2 : S.crop.x + S.crop.w / 2;
    const from = new Array(n).fill(-1);
    if (m && n >= m) for (let k = 0; k < m; k++) from[m === 1 ? Math.floor((n - 1) / 2) : Math.round(k * (n - 1) / (m - 1))] = a + k;
    else if (m) for (let k = 0; k < n; k++) from[k] = a + (n === 1 ? Math.floor((m - 1) / 2) : Math.round(k * (m - 1) / (n - 1)));
    const order = Array.from({ length: a }, (_, i) => i).concat(from, Array.from({ length: old.length - z }, (_, i) => z + i));
    const remap = new Map(); order.forEach((o, i) => { if (o >= 0) remap.set(o, i); });
    const pitch = n > 1 ? (right - left) / (n - 1) : S.lanePitch || S.crop.w;
    S.lanes = order.map((o, i) => {
      const l = o >= 0 ? { ...old[o] } : { name: '', hidden: false };
      // Preserve the exact endpoints: n*pitch may overshoot the crop by a floating-point epsilon.
      if (i >= a && i < a + n) l.x = i===a ? left : i===a+n-1 ? right : E.clamp(left+(i-a)*pitch,left,right);
      return l;
    });
    const removed = S.markers.filter(mk => !remap.has(mk.lane)).length;
    S.markers = S.markers.filter(mk => remap.has(mk.lane)).map(mk => ({ ...mk, lane: remap.get(mk.lane) }));
    S.conditions.forEach(c => { const v = c.values; c.values = order.map(o => o >= 0 ? v[o] || '' : ''); });
    S.groups = S.groups.flatMap(g => {
      const kept = [...remap.keys()].filter(i => i >= Math.min(g.from, g.to) && i <= Math.max(g.from, g.to)).map(i => remap.get(i));
      return kept.length ? [{ ...g, from: Math.min(...kept), to: Math.max(...kept) }] : [];
    });
    S.lanePitch = pitch; S.laneHalfW = Math.max(1, pitch * 0.3); S.laneLinked = true;
    App.selLane = remap.has(App.selLane) ? remap.get(App.selLane) : -1;
    return { n, removedMarkers: removed };
  };

  // Explicit count/re-detect actions make the crop the current working gel. Ordinary cropping
  // deliberately does not call this: only a correction discards old out-of-crop detection guesses.
  function retainCropLanes() {
    const S=App.S,c=S.crop,old=S.lanes,keep=old.map((l,i)=>i).filter(i=>old[i].x>=c.x&&old[i].x<=c.x+c.w);
    const remap=new Map(keep.map((i,k)=>[i,k]));
    if(keep.length===old.length)return 0;
    const before=S.markers.length;
    S.lanes=keep.map(i=>old[i]);
    S.markers=S.markers.filter(m=>remap.has(m.lane)).map(m=>({...m,lane:remap.get(m.lane)}));
    S.conditions.forEach(row=>{const values=row.values;row.values=keep.map(i=>values[i]||'');});
    S.groups=S.groups.flatMap(g=>{const ids=keep.filter(i=>i>=Math.min(g.from,g.to)&&i<=Math.max(g.from,g.to));return ids.length?[{...g,from:remap.get(ids[0]),to:remap.get(ids.at(-1))}]:[];});
    App.selLane=remap.get(App.selLane)??-1;
    return before-S.markers.length;
  }
  App.setCropLaneCount = function (count) {
    const result=App.resizeLaneGrid(count);
    result.removedMarkers+=retainCropLanes();
    return result;
  };

  // indices of lanes whose centre lies inside the crop
  App.laneRange = function () {
    const S = App.S, c = S.crop, idx = [];
    S.lanes.forEach((l, i) => { if (l.x >= c.x && l.x <= c.x + c.w) idx.push(i); });
    return idx.length ? [idx[0], idx[idx.length - 1]] : null;
  };
  // horizontal crop boundary half-way between lane a and its neighbour on side `dir` (-1 left, +1 right)
  App.laneEdge = function (a, dir) {
    const S = App.S, l = S.lanes, p = S.lanePitch || (S.laneHalfW / 0.3);
    const nb = l[a + dir];
    const x = nb ? (l[a].x + nb.x) / 2 : l[a].x + dir * p * 0.5;
    return Math.max(0, Math.min(App.ensureRot().w, x));
  };
  // show lanes a..b: crop x follows the lane boundaries, y untouched
  App.setLaneRange = function (a, b) {
    const S = App.S, n = S.lanes.length;
    if (!n) return;
    a = Math.max(0, Math.min(n - 1, a)); b = Math.max(0, Math.min(n - 1, b));
    if (a > b) [a, b] = [b, a];
    const x0 = Math.round(App.laneEdge(a, -1)), x1 = Math.round(App.laneEdge(b, 1));
    S.crop = { x: x0, y: S.crop.y, w: Math.max(10, x1 - x0), h: S.crop.h };
    App.updateSaturation();
  };
  // snap a crop x edge to the nearest lane boundary
  App.snapCropX = function (x) {
    const S = App.S, l = S.lanes;
    if (l.length < 2) return x;
    const edges = [App.laneEdge(0, -1)];
    for (let i = 0; i < l.length - 1; i++) edges.push((l[i].x + l[i + 1].x) / 2);
    edges.push(App.laneEdge(l.length - 1, 1));
    // gentle snap: if the lanes themselves are wrong, the user must still be able to frame freely
    let best = x, bd = (S.lanePitch || 40) * 0.2;
    edges.forEach(e => { const d = Math.abs(e - x); if (d < bd) { bd = d; best = e; } });
    return best;
  };

  // full-width image strip over the crop rows: band profiles for any lane, inside the crop or not
  App.bandStrip = function () {
    const S = App.S, rot = App.ensureRot();
    return E.cropImg(rot, { x: 0, y: S.crop.y, w: rot.w, h: S.crop.h });
  };
  // snap a row to the nearest detected band in the lane closest to x (null if nothing near)
  App.snapBandY = function (xAbs, yAbs, tolPx) {
    const S = App.S;
    if (!S.lanes.length) return null;
    let li = 0, bd = Infinity;
    S.lanes.forEach((l, i) => { const d = Math.abs(l.x - xAbs); if (d < bd) { bd = d; li = i; } });
    const strip = App.bandStrip();
    const pk = E.detectBands(E.laneProfile(strip, S.bright, S.lanes[li].x, S.laneHalfW), App.gelKind());
    const vmax = Math.max(0, ...pk.map(p => p.v));
    let best = null, d0 = tolPx || Math.max(8, S.crop.h * 0.025);
    pk.filter(p => p.v >= vmax * 0.08).forEach(p => { const d = Math.abs(p.y + S.crop.y - yAbs); if (d < d0) { d0 = d; best = p.y + S.crop.y; } });
    return best;
  };

  App.evenLanes = function () {
    const S = App.S, xs = S.lanes.map(l => l.x).sort((a, b) => a - b);
    if (xs.length < 2) return;
    const pos = E.evenLanes(xs.length, 0, xs[0], xs[xs.length - 1]);
    S.lanes.sort((a, b) => a.x - b.x).forEach((l, i) => { l.x = pos[i]; });
  };

  App.addLane = function (x) {
    const S = App.S;
    S.lanes.push({ x, name: '', hidden: false });
    const order = S.lanes.map((l, i) => i).sort((a, b) => S.lanes[a].x - S.lanes[b].x);
    App.reorderLanes(order);
    const added = S.lanes.findIndex(l => l.x === x), r = App.laneRange();
    if (S.laneLinked !== false && r) App.resizeLaneGrid(r[1] - r[0] + 1);
    return added;
  };

  App.removeLane = function (i) {
    const S = App.S;
    if (i < 0 || i >= S.lanes.length) return;
    S.lanes.splice(i, 1);
    const n = S.lanes.length;
    const shift = k => (k > i ? k - 1 : k);
    // A group that spans the deleted lane keeps its remaining lanes: when the deleted lane was its
    // right endpoint the range must shrink to the lane before it, not grow into the next lane.
    S.groups = S.groups.flatMap(g => {
      let a = Math.min(g.from, g.to), b = Math.max(g.from, g.to);
      if (b < i) { /* unchanged */ }
      else if (a > i) { a--; b--; }
      else if (a === b) return [];
      else { a = a > i ? a - 1 : a; b = b >= i ? b - 1 : b; }
      a = Math.max(0, Math.min(a, n - 1)); b = Math.max(0, Math.min(b, n - 1));
      return a <= b ? [{ ...g, from: a, to: b }] : [];
    });
    S.conditions.forEach(c => c.values.splice(i, 1));
    S.markers = S.markers.filter(m => m.lane !== i);
    S.markers.forEach(m => { m.lane = shift(m.lane); });
    App.fixIndices();
    const r = App.laneRange();
    if (S.laneLinked !== false && r) App.resizeLaneGrid(r[1] - r[0] + 1);
  };

  // apply permutation (order[newIdx] = oldIdx) to lanes and every index that references lanes
  App.reorderLanes = function (order) {
    const S = App.S, inv = [];
    order.forEach((o, n) => { inv[o] = n; });
    S.lanes = order.map(o => S.lanes[o]);
    S.groups.forEach(g => { g.from = inv[g.from] ?? g.from; g.to = inv[g.to] ?? g.to; });
    S.conditions.forEach(c => { const v = c.values.slice(); c.values = order.map(o => v[o] || ''); });
    S.markers.forEach(m => { m.lane = inv[m.lane] ?? m.lane; });
  };

  App.fixIndices = function () {
    const S = App.S, n = S.lanes.length;
    S.groups = S.groups.filter(() => n > 0).map(g => { g.from = Math.max(0, Math.min(g.from, n - 1)); g.to = Math.max(0, Math.min(g.to, n - 1)); return g; });
    S.conditions.forEach(c => { c.values.length = n; for (let i = 0; i < n; i++) c.values[i] = c.values[i] || ''; });
    S.markers = S.markers.filter(m => m.lane != null && m.lane >= 0 && m.lane < n);
  };

  App.sortLanesIfNeeded = function () {
    const S = App.S;
    const order = S.lanes.map((l, i) => i).sort((a, b) => S.lanes[a].x - S.lanes[b].x);
    if (order.some((o, i) => o !== i)) App.reorderLanes(order);
  };

  /* ---------- orientation (flip / quarter turns) ----------
   * Stored in S.orient and applied to the source pixels by ensureSrc(), so detection and every export
   * keep working on an upright gel. Two cases:
   *   - no quarter turn (mirror, or mirror + 180°): width/height are unchanged and lanes stay vertical,
   *     so every annotation is carried across exactly, the way setRotation moves them;
   *   - a quarter turn: lanes become horizontal, so the "vertical lane" model no longer applies. The
   *     gel is re-detected and the text the user typed survives in lane order.
   * Undo/redo is free: this is an ordinary committed state change and the pixels are derived from
   * S.orient, exactly like App.rot is derived from S.rotation. */
  App.setOrient = function (next) {
    const S = App.S;
    if (!S || !App.rawSrc) return { ok: false };
    const target = E.composeOrient(S.orient, next);
    if (target === E.orientCode(S.orient)) return { ok: true, same: true };
    const swap = E.orientSwap(target) !== E.orientSwap(S.orient);
    const oldW = App.src.w, oldH = App.src.h;

    if (swap) {
      // re-detect on the turned gel; keep what the user typed, in lane order
      const names = S.lanes.map(l => ({ name: l.name, nameRuns: l.nameRuns, nameStyle: l.nameStyle, weight: l.weight, hidden: !!l.hidden }));
      const conds = S.conditions.map(c => ({ name: c.name, pt: c.pt, color: c.color, weight: c.weight, values: S.lanes.map((_, i) => c.values[i] || '') }));
      const groups0 = (S.groups || []).map(g => JSON.parse(JSON.stringify(g)));
      const arrows0 = (S.arrows || []).map(a => JSON.parse(JSON.stringify(a)));
      const boxes0 = (S.boxes || []).map(b => JSON.parse(JSON.stringify(b)));
      const brackets0 = (S.brackets || []).map(b => JSON.parse(JSON.stringify(b)));
      const labels0 = (S.labels || []).map(t => JSON.parse(JSON.stringify(t)));
      const notes = S.notes || [], noteWidth = S.crop.w;
      // Only lock gelType across a 90° turn when the user explicitly chose it; otherwise let
      // autoAll re-detect on the now-upright gel (keeping gelDetection.manual honest).
      const keepKind = App.gelDetection && App.gelDetection.manual === true ? App.gelKind() : null;
      const unrotate = rotationPoint(oldW, oldH, -S.rotation);
      carryNotes(notes, (x, y) => { const p = unrotate(x, y); return E.orientPoint(E.orientCode(next), p.x, p.y, oldW, oldH); });
      const keepStyle = S.style, keepMode = S.displayMode, keepLevels = S.levels, keepRot = S.rotation;
      S.orient = E.orientId(target);
      S.crop = { x: 0, y: 0, w: App.rawSrc.w, h: App.rawSrc.h };
      S.lanes = []; S.markers = []; S.groups = []; S.arrows = []; S.boxes = []; S.brackets = []; S.labels = []; S.notes = []; S.conditions = [];
      S.style = keepStyle; S.displayMode = keepMode; S.levels = keepLevels; S.rotation = keepRot;
      App.selLane = -1; App.selArrow = -1;
      if (E.orientSwap(S.orient)) S.rotation = 0;   // a quarter turn makes the deskew angle meaningless
      const hBefore = App.hist.length;              // autoAll commits on its own; that is part of this turn
      App.ensureSrc();
      App.autoAll(true, keepKind ? { keepKind } : undefined);
      // the turned gel may detect a different number of wells; carry the names across in order anyway
      const n = Math.min(names.length, S.lanes.length);
      for (let i = 0; i < n; i++) {
        const s = names[i], l = S.lanes[i];
        // Do not overwrite a freshly auto-detected Marker's 'M' with an empty old sample name.
        const keepAutoMarker = !s.name && l.name === 'M' && S.markers.some(m => m.lane === i);
        if (!keepAutoMarker) l.name = s.name;
        l.hidden = s.hidden;
        if (s.nameRuns && G.NameText.plain(G.NameText.normalize(s.nameRuns)) === l.name) l.nameRuns = G.NameText.normalize(s.nameRuns);
        if (s.nameStyle) l.nameStyle = G.NameText.style(s.nameStyle);
        if (s.weight) l.weight = s.weight;
      }
      conds.forEach(c => { c.values = S.lanes.map((_, i) => c.values[i] || ''); S.conditions.push(c); });
      // groups are lane-order semantics like conditions; map their endpoints through the new lane count
      S.groups = groups0.map(g => {
        let a = Math.min(g.from, g.to), b = Math.max(g.from, g.to);
        if (a >= S.lanes.length) return null;
        b = Math.min(b, S.lanes.length - 1);
        return Object.assign(g, { from: a, to: b });
      }).filter(Boolean);
      const P = (x, y) => {
        const p0 = unrotate(x, y);
        const q = E.orientPoint(E.orientCode(next), p0.x, p0.y, oldW, oldH);
        return rotationPoint(App.src.w, App.src.h, S.rotation)(q.x, q.y);
      };
      // A quarter turn swaps the two axes: old side arrows and side brackets collapse onto one line,
      // so remove them honestly (Ctrl+Z restores). Boxes and notes map geometrically.
      const newCrop = S.crop;
      const boxes1 = boxes0.map(b => {
        const qs = [P(b.x, b.y), P(b.x + b.w, b.y), P(b.x, b.y + b.h), P(b.x + b.w, b.y + b.h)];
        const xs = qs.map(q => q.x), ys = qs.map(q => q.y);
        return Object.assign(b, { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) });
      });
      const boxes2 = boxes1.filter(b => b.x < newCrop.x + newCrop.w && b.x + b.w > newCrop.x && b.y < newCrop.y + newCrop.h && b.y + b.h > newCrop.y && b.w > 0 && b.h > 0);
      S.arrows = [];
      S.brackets = [];
      S.boxes = boxes2;
      S.labels = labels0;
      carryNotes(notes, rotationPoint(App.src.w, App.src.h, S.rotation));
      notes.forEach(n => {
        const key = n.kind === 'arrow' ? 'len' : 'arrowLen';
        if (n.kind === 'arrow' || n.arrow) n[key] = (+n[key] || (key === 'len' ? .12 : .18)) * noteWidth / Math.max(1, S.crop.w);
      });
      S.notes = notes;
      App.autoRotation = S.rotation;
      // one turn = one undo step: drop the intermediate snapshot autoAll pushed with empty lanes
      if (App.hist.length === hBefore + 1) App.hist.splice(hBefore, 1);
      App.commit();
      const unplaced = { arrows: arrows0.length, brackets: brackets0.length, boxes: boxes0.length - boxes2.length, notes: 0 };
      return { ok: true, redetected: true, lanesBefore: names.length, lanesAfter: S.lanes.length, gelKind: S.gelType,
        carried: { groups: S.groups.length, arrows: 0, boxes: boxes2.length, brackets: 0, labels: labels0.length, notes: notes.length }, unplaced };
    }

    // ---- no quarter turn: every coordinate goes through the same D4 element ----
    // Coordinates already have the current orientation; apply only the requested operation.
    const code = E.orientCode(next);
    const P = (x, y) => E.orientPoint(code, x, y, oldW, oldH);
    const flipX = P(1, 0).x < P(0, 0).x;      // a mirror reverses the direction of +x
    const flipY = P(0, 1).y < P(0, 0).y;      // so does a 180° turn for +y
    const swapSide = o => { if (flipX) { if (o.side === 'left') o.side = 'right'; else if (o.side === 'right') o.side = 'left'; } };
    S.orient = E.orientId(target);
    // A reflection reverses deskew too: F R(a) = R(-a) F. Keep image and annotations aligned.
    if (flipX !== flipY) {
      S.rotation = -S.rotation;
      if (Number.isFinite(S.autoRotation)) S.autoRotation = -S.autoRotation;
    }
    App.ensureSrc();
    const c1 = P(S.crop.x, S.crop.y), c2 = P(S.crop.x + S.crop.w - 1, S.crop.y + S.crop.h - 1);
    S.crop = {
      x: Math.round(Math.min(c1.x, c2.x)), y: Math.round(Math.min(c1.y, c2.y)),
      w: Math.round(Math.abs(c2.x - c1.x) + 1), h: Math.round(Math.abs(c2.y - c1.y) + 1),
    };
    S.lanes.forEach(l => { l.x = P(l.x, 0).x; });
    S.markers.forEach(m => { m.bands.forEach(b => { b.y = P(0, b.y).y; }); swapSide(m); });
    S.arrows.forEach(a => { a.y = P(0, a.y).y; swapSide(a); });
    (S.brackets || []).forEach(b => { b.y1 = P(0, b.y1).y; b.y2 = P(0, b.y2).y; swapSide(b); });
    (S.boxes || []).forEach(b => {
      const q1 = P(b.x, b.y), q2 = P(b.x + b.w, b.y + b.h);
      b.x = Math.min(q1.x, q2.x); b.y = Math.min(q1.y, q2.y);
      b.w = Math.abs(q2.x - q1.x); b.h = Math.abs(q2.y - q1.y);
    });
    carryNotes(S.notes, P);
    // side text is anchored to the gel edges: mirror its position and any custom angle too
    (S.labels || []).forEach(t => {
      if (!t) return;
      const oldPos = t.pos === 'right' ? 'right' : t.pos === 'below' ? 'below' : 'left';
      const hasAt = typeof t.at === 'number' && Number.isFinite(t.at);
      if (flipX) {
        if (oldPos === 'left') t.pos = 'right'; else if (oldPos === 'right') t.pos = 'left';
        if (oldPos === 'below' && hasAt) t.at = Math.round((1 - t.at) * 1000) / 1000;
      }
      // A reflection (mirror or vertical flip) negates the angle; a 180° rotation does not.
      if (flipX !== flipY && typeof t.angle === 'number' && Number.isFinite(t.angle)) t.angle = -t.angle;
      if (flipY && (oldPos === 'left' || oldPos === 'right') && hasAt) t.at = Math.round((1 - t.at) * 1000) / 1000;
    });
    // after a mirror, lane order must still run left to right; reorderLanes carries markers,
    // condition values and groups along with the lanes
    App.sortLanesIfNeeded();
    App.ensureRot();
    App.commit();
    return { ok: true, redetected: false };
  };

  // ---------- markers (one or more ladder lanes, matched jointly: same gel = same migration curve) ----------
  // fallback ladder when nothing is remembered or favourited: the most widely used of each kind
  App.defaultLadder = kind => (kind === 'protein' ? 'biorad_dual' : 'gr1kbplus');

  App.newMarker = function (lane, ladderId) {
    const kind = App.gelKind(), p = prefs();
    const fav = (G.Ladders.favoritesOf(kind)[0] || {}).id;
    const prefOk = G.Ladders.get(App.prefLadder) && G.Ladders.kindOf(G.Ladders.get(App.prefLadder)) === kind ? App.prefLadder : null;
    const def = App.defaultLadder(kind);
    const id = ladderId && G.Ladders.get(ladderId) && G.Ladders.kindOf(G.Ladders.get(ladderId)) === kind ? ladderId : fav || prefOk || def;
    // keep DNA and protein units separate so switching gel types never corrupts either preference
    const rawDna = p.dnaUnit || App.prefUnit || 'bp';
    const rawProt = p.proteinUnit || App.prefProteinUnit || (App.prefUnit === 'kDa' || App.prefUnit === 'kDa-inline' || App.prefUnit === 'none' ? App.prefUnit : 'kDa');
    const dnaUnit = ['bp', 'kb', 'auto', 'bp-inline', 'kb-inline', 'none'].includes(rawDna) ? rawDna : 'bp';
    const proteinUnit = ['kDa', 'kDa-inline', 'none'].includes(rawProt) ? rawProt : 'kDa';
    return { lane, ladderId: id, unit: kind === 'protein' ? proteinUnit : dnaUnit, side: 'auto', bands: [] };
  };

  App.lanePeaks = function (i) {
    const S = App.S, c = App._peakCrop || App.bandStrip();
    return E.detectBands(E.laneProfile(c, S.bright, S.lanes[i].x, S.laneHalfW), App.gelKind());
  };
  App.gelKind = function () { return App.S && App.S.gelType === 'protein' ? 'protein' : 'dna'; };
  App.sizeUnit = function () { return App.gelKind() === 'protein' ? 'kDa' : 'bp'; };

  /* Which kind of gel is this? Called once after the automatic pipeline has found lanes and before the
   * markers are matched, so every later step (band detection, tolerances, ladder library, units) runs in
   * the right mode. The vote itself lives in the engine; here we pick the most ladder-like lane and the
   * ladder that fits it best as evidence. A weak guess never overrides the user's favourites. */
  App.guessGelType = function () {
    const S = App.S;
    if (!S || !S.lanes.length) return null;
    const c = App.bandStrip(), h = c.h, rg = App.laneRange() || [0, S.lanes.length - 1];
    let best = null, richLanes = 0, laneCount = 0;
    for (let i = rg[0]; i <= rg[1]; i++) {
      const prof = E.laneProfile(c, S.bright, S.lanes[i].x, S.laneHalfW);
      const a = E.detectBands(prof, 'dna'), b = E.detectBands(prof, 'protein');
      const pk = E.sharpBandCount(a) >= E.sharpBandCount(b) ? a : b;
      const n = E.sharpBandCount(pk);
      laneCount++;
      if (n >= 8) richLanes++;
      if (!best || n > best.n) best = { i, prof, pk, n };
    }
    if (!best) return null;
    // the migration-curve vote needs a matched ladder; it is added by confirmGelType once the
    // markers have been matched, instead of ranking every ladder of both libraries here
    App._gelVoteInput = { colorStats: App._colorStats, peaks: best.pk, profile: best.prof, pitch: S.lanePitch, h, richLanes, laneCount };
    return applyGelVote(E.detectGelType(App._gelVoteInput), best.i);
  };
  function applyGelVote(det, lane) {
    // an ambiguous image with favourites of only one kind follows the favourites (they say what this lab runs)
    if (det.confidence < 0.35) {
      const kinds = new Set(G.Ladders.favorites().map(id => G.Ladders.kindOf(G.Ladders.get(id))));
      if (kinds.size === 1) det.kind = kinds.has('protein') ? 'protein' : 'dna';
      det.prior = true;
    }
    det.lane = lane;
    App.S.gelType = det.kind;
    App.gelDetection = det;
    return det;
  }
  /* Second look, once the markers are matched: how the matched marker bands fall against ln(size)
   * adds the migration-curve vote. If that flips the verdict, switch and match again. */
  App.confirmGelType = function () {
    const S = App.S, inp = App._gelVoteInput, m = S.markers.find(x => x.bands.some(b => b.matched));
    if (!inp || !m) return false;
    const pts = m.bands.filter(b => b.matched).map(b => [Math.log(b.bp), b.y - S.crop.y]);
    if (pts.length < 5) return false;
    const before = App.gelKind();
    /* The first guess took band count and width from the lane with the most bands; on a protein
     * gel that is a lysate, not the marker. Now that the marker is known, measure them on it. */
    const c = App.bandStrip(), prof = E.laneProfile(c, S.bright, S.lanes[m.lane].x, S.laneHalfW);
    const a = E.detectBands(prof, 'dna'), b = E.detectBands(prof, 'protein');
    const peaks = E.sharpBandCount(a) >= E.sharpBandCount(b) ? a : b;
    const det = applyGelVote(E.detectGelType(Object.assign({}, inp, { peaks, profile: prof, curvePts: pts })), m.lane);
    det.ladderId = m.ladderId;
    if (det.kind === before) return false;
    App.autoMarkers();
    return true;
  };

  // one detection reason in words (the engine reports codes so the UI can translate them)
  App.gelReasonText = function (r) {
    const v = r.v || {};
    switch (r.code) {
      case 'colour': return L(`彩色图像，蓝色像素占 ${v.blue}%`, `Colour image, ${v.blue}% blue-dominant pixels`);
      case 'grey': return L('灰度图像', 'Grey image');
      case 'broad': return L(`条带较宽（占泳道间距 ${v.pct}%）`, `Bands are broad (${v.pct}% of the lane pitch)`);
      case 'thin': return L(`条带很细（占泳道间距 ${v.pct}%）`, `Bands are thin (${v.pct}% of the lane pitch)`);
      case 'manyBands': return L(`一条泳道里 ${v.n} 条清晰条带`, `${v.n} crisp bands in one lane`);
      case 'fewBands': return L(`一条泳道里 ${v.n} 条条带`, `${v.n} bands in one lane`);
      case 'richLanes': return L(`${v.n} 条泳道都满是条带`, `${v.n} lanes are full of bands`);
      case 'fewRichLanes': return L('只有少数泳道条带多', 'Only a few lanes have many bands');
      case 'curve': return L(`迁移曲线弯曲（偏离直线 ${v.pct}%）`, `Migration curve bends (${v.pct}% off a straight line)`);
      case 'linear': return L('迁移接近 log 线性', 'Migration is close to log-linear');
      default: return '';
    }
  };

  /* Manual switch of the gel type (detection can be wrong). Keeps lane names, groups, conditions,
   * arrows and which lanes are markers; only the ladder library, units and matching change. */
  App.setGelType = function (kind) {
    const S = App.S;
    if (!S) return false;
    kind = kind === 'protein' ? 'protein' : 'dna';
    if (kind === App.gelKind()) return false;
    switchKind(kind);
    App.commit();
    return true;
  };
  // the gel type and everything that follows from it: library, unit and fit of the markers
  function switchKind(kind) {
    const S = App.S;
    S.gelType = kind;
    App.gelDetection = { kind, confidence: 1, reasons: [], manual: true };
    const def = App.defaultLadder(kind);
    const fav = (G.Ladders.favoritesOf(kind)[0] || {}).id;
    S.markers.forEach(m => {
      const l = G.Ladders.get(m.ladderId);
      if (!l || G.Ladders.kindOf(l) !== kind) m.ladderId = fav || def;
      m.unit = G.Ladders.unitOfKind(kind);
      m.bands = [];
    });
    App.matchMarkers(true);
    S.markers.forEach(m => { if (m.bands.length) App.thinMarkerLabels(m, true); });
  }

  // find ladder lanes (many sharp bands) and pick ladders for them
  App.autoMarkers = function () {
    const S = App.S;
    App._peakCrop = App.bandStrip();
    try {
      const peaks = S.lanes.map((l, i) => App.lanePeaks(i));
      const counts = peaks.map(p => E.sharpBandCount(p));
      const rg = App.laneRange() || [0, S.lanes.length - 1];
      // only lanes that will be in the figure
      const kind = App.gelKind(), mode = kind;
      // prestained protein markers have fewer bands than DNA ladders, so the ladder-lane bar is lower
      const minBands = kind === 'protein' ? 4 : 6;
      const all = G.Ladders.all(kind), favs = G.Ladders.favoritesOf(kind).map(l => l.id), favLads = favs.map(G.Ladders.get).filter(Boolean);
      const minFavBands = favLads.length ? Math.max(4, Math.min(...favLads.map(l => l.sizes.length))) : minBands;
      const h = App._peakCrop.h;
      /* Which lanes are marker lanes? Not simply "the ones with the most bands": on a protein gel a
       * whole-cell lysate lane has more bands than any ladder and some ladder fits a subset of them.
       * Rank by how completely a ladder explains the lane, and keep only lanes close to the best.
       * When the user has starred favourite ladders, score every lane against those favourites first
       * so marker-lane identification prefers lanes explained by the lab's starred ladders. */
      const fig = App.figureLanes(), edge = i => (i === fig[0] || i === fig[fig.length - 1] ? 0.03 : 0);
      const scoreSet = (lads, bandFloor) => {
        const out = [], ord = [];
        if (!lads.length) return { cand: out, picked: [], top: 0 };
        for (let i = rg[0]; i <= rg[1]; i++) if (counts[i] >= bandFloor && !S.lanes[i].hidden && !S.lanes[i].markerExcluded) ord.push({ i, ub: E.markerQuality.bound(peaks[i], lads) });
        ord.sort((a, b) => b.ub - a.ub);
        let topQ = 0;
        for (const { i, ub } of ord) {
          if (ub < Math.max(0.42, topQ - 0.15)) continue;
          const q = E.markerQuality(peaks[i], lads, h, mode, Math.max(0.42, topQ - 0.15));
          if (q) { out.push({ i, id: q.id, quality: q.quality, fit: q.score, explained: q.explained }); topQ = Math.max(topQ, q.quality); }
        }
        out.sort((a, b) => (b.quality + edge(b.i)) - (a.quality + edge(a.i)));
        const top = out.length ? Math.max(...out.map(c => c.quality)) : 0;
        const picked = [];
        out.filter(c => c.quality >= Math.max(0.42, top - 0.15)).forEach(c => {
          // nobody loads two ladders side by side: neighbouring hits are one lane found twice
          if (picked.length < 3 && !picked.some(p => Math.abs(p.i - c.i) <= 1)) picked.push(c);
        });
        return { cand: out, picked, top };
      };
      const favHit = scoreSet(favLads, Math.min(minBands, minFavBands));
      const allHit = scoreSet(all, minBands);
      const favPriority = favHit.picked.filter(f => prefs().onlyFavLadders || f.quality + 0.25 >= allHit.top);
      const picked = favPriority.concat(allHit.picked.filter(a => !favPriority.some(f => Math.abs(f.i - a.i) <= 1)));
      App.markerCandidates = favHit.cand.length ? favHit.cand.concat(allHit.cand.filter(a => !favHit.cand.some(f => f.i === a.i))) : allHit.cand;
      // "my ladders" get a bonus; without favourites the last used ladder plays that role
      const prefOk = App.prefLadder && G.Ladders.get(App.prefLadder) && G.Ladders.kindOf(G.Ladders.get(App.prefLadder)) === kind;
      const prefer = favs.length ? favs : [prefOk ? App.prefLadder : App.defaultLadder(kind)];
      // the same lane set always gets the same joint match: remember it instead of matching again
      const memo = new Map();
      const assign = lanes => {
        const key = lanes.join(','), hit = memo.get(key);
        if (hit) { S.markers = JSON.parse(hit.markers); App.ladderNotice = hit.notice; return; }
        match(lanes);
        memo.set(key, { markers: JSON.stringify(S.markers), notice: App.ladderNotice });
      };
      const match = lanes => {
        const pk = lanes.map(i => peaks[i]);
        let picks = null;
        App.ladderNotice = null;
        if (lanes.length) {
          if (favs.length) {
            const favPicks = E.jointLadders(pk, favLads, h, favs, mode);
            // never lock in a clearly wrong favourite: a partial fit (e.g. a 100 bp ladder matching the
            // lower half of a 1 kb ladder) leaves many actual gel peaks unexplained. When the starred
            // ladder already explains most observed peaks, keep it instead of switching to a shorter list.
            const full = E.jointLadders(pk, all, h, favs, mode);
            const favExplains = favPicks && pk.every((p, idx) => {
              const sc = E.sharpBandCount(p);
              const r = E.matchLadder(p, G.Ladders.get(favPicks[idx].id).sizes, h, null, mode);
              return sc ? r.matchedCount >= Math.max(4, sc * 0.65) : false;
            });
            const margin = prefs().onlyFavLadders ? 0.08 : 0.14;
            if (favPicks && ((favPicks.score >= 0.50 && favExplains && (!full || full.score <= favPicks.score + 0.22))
              || (favPicks.score >= 0.55 && (!full || full.score <= favPicks.score + margin)))) picks = favPicks;
            else if (full) {
              picks = full;
              if (prefs().onlyFavLadders) App.ladderNotice = L(`常用型号都不吻合，已改用：${full.map(p => G.Ladders.get(p.id).name).join('、')}`, `None of your favourite ladders fits; using ${full.map(p => G.Ladders.get(p.id).name).join(', ')}`);
            } else picks = favPicks;
          } else picks = E.jointLadders(pk, all, h, prefer, mode);
        }
        if (picks && lanes.length === 1) {
          // a single lane cannot tell ladders apart well: stay with a preferred ladder unless it clearly misfits
          let bestPref = null;
          prefer.forEach(id => { const l = G.Ladders.get(id); if (!l) return; const s = E.matchLadder(peaks[lanes[0]], l.sizes, h, null, mode).score; if (!bestPref || s > bestPref.score) bestPref = { id, score: s }; });
          if (bestPref && bestPref.score >= picks[0].score - 0.12) picks = [bestPref];
        }
        if (picks && favs.length && picks.some(p => !favs.includes(p.id)) && !App.ladderNotice)
          App.ladderNotice = L(`识别到的型号不在"常用"里：${picks.filter(p => !favs.includes(p.id)).map(p => G.Ladders.get(p.id).name).join('、')}，请核对`, `Detected ladder is not among your favourites: ${picks.filter(p => !favs.includes(p.id)).map(p => G.Ladders.get(p.id).name).join(', ')} — please check`);
        S.markers = lanes.map((ln, k) => App.newMarker(ln, picks ? picks[k].id : prefer[0]));
        App.matchMarkers(true);
      };
      // the "M" a previous detection wrote on its marker lanes goes with them (lanes outside the
      // figure are not looked at again, so they keep their names)
      S.markers.forEach(m => { if (m.lane >= rg[0] && m.lane <= rg[1] && S.lanes[m.lane] && S.lanes[m.lane].name === 'M') S.lanes[m.lane].name = ''; });
      /* Grow the set from the best lane. A sample lane can pass on its own — some ladder fits a
       * subset of its bands — yet it does not follow the migration curve the real marker defines.
       * Each further lane is matched jointly with the lanes kept so far, their ladders held fixed so
       * the shared curve stays theirs. It stays only if most of its own bands are explained and most
       * of its ladder's bands on the gel are found on that curve: a real second ladder passes, a
       * lysate lane fits only a few bands of whatever ladder it gets. (Real lanes do not share the
       * curve exactly, so the kept lanes may lose a band or two; that is not held against it.) The
       * final ladders are then chosen jointly for the lanes kept. */
      const markerAt = i => S.markers.find(x => x.lane === i);
      const nMatched = i => { const m = markerAt(i); return m ? m.bands.filter(b => b.matched).length : 0; };
      const mergeGap = Math.max(4, h * (mode === 'protein' ? 0.032 : 0.022));
      const effOnGel = i => {
        const m = markerAt(i); if (!m) return { og: 0, eog: 0 };
        const bands = m.bands.filter(b => b.y >= S.crop.y && b.y <= S.crop.y + S.crop.h);
        const hits = bands.filter(b => b.matched || b.manual);
        const merged = bands.filter(b => !b.matched && !b.manual && hits.some(t => Math.abs(t.y - b.y) <= mergeGap)).length;
        return { og: bands.length, eog: Math.max(hits.length, bands.length - Math.min(merged, Math.floor(bands.length * 0.45))) };
      };
      const sorted = a => a.slice().sort((x, y) => x - y);
      const fits = (i, companion) => {
        const n = nMatched(i), { og, eog } = effOnGel(i);
        const explainedPeak = peaks[i].length > 0 && n >= 0.75 * peaks[i].length && n >= Math.min(8, Math.ceil(0.6 * og));
        return n >= 4 && n >= 0.6 * counts[i] && n >= 0.5 * og
          && (n >= 0.75 * eog || explainedPeak || (companion && mode !== 'protein' && n >= 0.70 * counts[i] && n >= 0.65 * peaks[i].length));
      };
      // The first candidate must pass the same coverage checks as every additional marker.
      // Being the best-looking sample lane is not enough to make it a marker.
      // Try growing a consistent marker set from the top candidate; if multiple candidates exist
      // and the first seed leaves others behind (e.g. a 7-band lane took a shifted ladder scale
      // that conflicts with two outer markers), try the remaining seeds and keep the largest
      // consistent marker group (breaking ties by total matched bands).
      const buildFromSeed = seed => {
        assign([seed.i]);
        if (!fits(seed.i, false) && markerAt(seed.i).ladderId !== seed.id) { markerAt(seed.i).ladderId = seed.id; App.matchMarkers(true); }
        if (!fits(seed.i, false)) return null;
        let k = [seed.i];
        const lMap = new Map(S.markers.map(m => [m.lane, m.ladderId]));
        for (const { i, id } of picked.filter(c => c.i !== seed.i)) {
          assign(sorted(k.concat([i])));
          S.markers.forEach(m => { if (lMap.has(m.lane)) m.ladderId = lMap.get(m.lane); });
          App.matchMarkers(true);
          if (!(fits(i, true) && k.every(x => fits(x, x !== seed.i)))) {
            for (const tryId of [...new Set([id, ...lMap.values()].filter(Boolean))]) {
              if (markerAt(i).ladderId === tryId) continue;
              markerAt(i).ladderId = tryId; App.matchMarkers(true);
              if (fits(i, true) && k.every(x => fits(x, x !== seed.i))) break;
            }
          }
          if (fits(i, true) && k.every(x => fits(x, x !== seed.i))) { k = k.concat([i]); lMap.set(i, markerAt(i).ladderId); }
        }
        if (picked.length > 1) {
          for (let t = 0; t < 3 && k.length; t++) {
            assign(sorted(k));
            let changed = false;
            S.markers.forEach(m => { if (lMap.has(m.lane) && m.ladderId !== lMap.get(m.lane)) { m.ladderId = lMap.get(m.lane); changed = true; } });
            if (changed) App.matchMarkers(true);
            const bad = k.filter(i => !fits(i, i !== seed.i));
            if (!bad.length) break;
            k = k.filter(i => !bad.includes(i));
            S.markers = S.markers.filter(m => k.includes(m.lane));
          }
        }
        if (k.length >= 2) {
          const lockedMarkers = JSON.stringify(S.markers), lockedNotice = App.ladderNotice;
          const lockedFavs = S.markers.filter(m => favs.includes(m.ladderId)).length;
          const lockedScore = S.markers.reduce((s, m) => s + (m.score || 0), 0);
          match(sorted(k));
          const freeOk = k.every(i => fits(i, i !== seed.i));
          const freeFavs = S.markers.filter(m => favs.includes(m.ladderId)).length;
          const freeScore = S.markers.reduce((s, m) => s + (m.score || 0), 0);
          if (!freeOk || freeFavs < lockedFavs || (freeFavs === lockedFavs && freeScore <= lockedScore + 1e-4)) {
            S.markers = JSON.parse(lockedMarkers); App.ladderNotice = lockedNotice;
          }
        }
        const favHits = S.markers.filter(m => favs.includes(m.ladderId)).length;
        const matchedSum = S.markers.reduce((s, m) => s + m.bands.filter(b => b.matched).length, 0);
        const topQ = Math.max(0, ...k.map(i => (picked.find(p => p.i === i) || {}).quality || 0));
        const hasEdge = k.some(i => edge(i) > 0);
        return { keep: k, markers: S.markers, notice: App.ladderNotice, favHits, matchedSum, topQ, hasEdge };
      };
      let bestSet = null;
      for (const c of picked) {
        const res = buildFromSeed(c);
        if (!res) continue;
        // Do not let replicate interior lysate lanes (all non-edge, lower quality, no extra
        // starred favourites) overthrow a higher-quality outer marker lane.
        const blockedByEdge = bestSet && bestSet.hasEdge && !res.hasEdge && res.favHits <= bestSet.favHits && bestSet.topQ >= res.topQ + 0.05;
        if (!blockedByEdge && (!bestSet || res.keep.length > bestSet.keep.length
          || (res.keep.length === bestSet.keep.length && (res.favHits > bestSet.favHits || (res.favHits === bestSet.favHits && res.matchedSum > bestSet.matchedSum))))) {
          bestSet = res;
        }
        if (bestSet.keep.length === picked.length && bestSet.favHits === bestSet.keep.length) break;
      }
      if (!bestSet) { S.markers = []; return; }
      S.markers = bestSet.markers;
      App.ladderNotice = bestSet.notice;
      S.markers.forEach(m => { if (!S.lanes[m.lane].name) S.lanes[m.lane].name = 'M'; });
    } finally { App._peakCrop = null; }
  };

  // match all markers jointly; manually placed bands are kept as anchors
  App.matchMarkers = function (fresh, subset) {
    const S = App.S, outer = App._peakCrop, c = outer || App.bandStrip();
    const targets = subset || S.markers;
    const ms = targets.filter(m => G.Ladders.get(m.ladderId) && S.lanes[m.lane]);
    targets.forEach(m => { if (!ms.includes(m)) m.bands = []; });
    if (!ms.length) return;
    App._peakCrop = c;
    try {
      const input = ms.map(m => {
        const lad = G.Ladders.get(m.ladderId);
        const anchors = fresh ? [] : m.bands.filter(b => b.manual && !b.excluded && lad.sizes.includes(b.bp)).map(b => ({ k: lad.sizes.indexOf(b.bp), y: b.y - S.crop.y }));
        return { peaks: App.lanePeaks(m.lane), sizes: lad.sizes, anchors };
      });
      const res = E.matchMulti(input, c.h, App.gelKind());
      ms.forEach((m, i) => {
        const lad = G.Ladders.get(m.ladderId), r = res[i];
        const prev = new Map(m.bands.map(b => [b.bp, b]));
        let revealed = false;
        m.bands = lad.sizes.map((bp, k) => {
          const p = prev.get(bp);
          // Explicit hide/delete choices are terminal: re-matching (including resetting anchors or a
          // fresh model fit) must never bring a deleted or hidden label back.
          const excluded = !!(p && p.excluded), userHidden = !!(p && p.userHidden);
          const matched = excluded ? false : r[k].matched;
          const manual = !!r[k].anchored;
          const wasKnown = !!(p && (p.matched || p.manual || p.show));
          const show = excluded || userHidden ? false
            : fresh ? !!(matched || manual)
            : wasKnown ? p.show : !!(matched || manual);
          if (p && !fresh && !wasKnown && show) revealed = true;
          return {
            bp, y: r[k].y + S.crop.y, matched, manual, show, ref: lad.ref.includes(bp),
            ...(p?.color==='red'?{color:'red'}:{}),
            ...(userHidden ? { userHidden: true } : {}),
            ...(excluded ? { excluded: true } : {})
          };
        });
        m.score = r.score;
        // bands predicted outside the crop are not shown by default
        m.bands.forEach(b => { if (b.y < S.crop.y - 2 || b.y > S.crop.y + S.crop.h + 2) b.show = false; });
        if (fresh || !prev.size || revealed) App.thinMarkerLabels(m, true);
      });
    } finally { App._peakCrop = outer || null; }   // a caller's cached strip stays for its next steps
  };

  // A user-requested crop pass automates both stages while respecting explicit marker/sample choices.
  // Import detection stays independent; it has no confirmed choices to preserve yet.
  App.detectMarkersInCrop = function (forceFav) {
    const S=App.S,r=App.laneRange();if(!r)return 0;
    const inside=m=>m.lane>=r[0]&&m.lane<=r[1], previous=S.markers.slice(),names=S.lanes.map(l=>l.name);
    const keep=m=>forceFav?m.bands.some(b=>b.manual):(m.userAssigned||m.ladderLocked||m.bands.some(b=>b.manual));
    const protectedOnes=previous.filter(m=>inside(m)&&keep(m)&&!S.lanes[m.lane].markerExcluded);
    App.autoMarkers();
    const found=S.markers.filter(m=>!protectedOnes.some(p=>Math.abs(p.lane-m.lane)<=1));
    found.forEach(m=>{
      const old=previous.find(p=>p.lane===m.lane&&p.ladderId===m.ladderId);if(!old)return;
      if(old.color==='red')m.color='red';
      m.bands=m.bands.map(b=>{const p=old.bands.find(p=>p.bp===b.bp);return p?{...b,show:p.show,...(p.color==='red'?{color:'red'}:{}),...(p.excluded?{excluded:true,show:false,matched:false}:{})}:b;});
    });
    S.markers=previous.filter(m=>!inside(m)).concat(protectedOnes,found).sort((a,b)=>a.lane-b.lane);
    const targets=S.markers.filter(inside);App.matchMarkers(false,targets);
    const priorLanes=new Set(previous.map(m=>m.lane)),now=new Set(S.markers.map(m=>m.lane));
    S.lanes.forEach((l,i)=>{l.name=priorLanes.has(i)&&names[i]==='M'&&!now.has(i)?'':names[i];if(now.has(i)&&!l.name)l.name='M';});
    return targets.length;
  };
  App.redetectCrop = function () {
    const n=App.redetectLanesInCrop();
    if(n){retainCropLanes();App.detectMarkersInCrop();}
    return {lanes:n,markers:App.S.markers.filter(m=>{const r=App.laneRange();return r&&m.lane>=r[0]&&m.lane<=r[1];}).length};
  };
  App.alignMarker = function (mi) {
    const m=App.S.markers[mi];if(!m)return;
    m.userAssigned=true;m.calibrationEnabled=true;App.matchMarkers(false,[m]);
  };
  App.removeMarker = function (mi) {
    const S=App.S,m=S.markers[mi];if(!m)return;
    if(S.lanes[m.lane]){S.lanes[m.lane].markerExcluded=true;if(S.lanes[m.lane].name==='M')S.lanes[m.lane].name='';}
    S.markers.splice(mi,1);
  };
  App.removeMarkerBand = function (mi,bp) {
    const m=App.S.markers[mi],b=m&&m.bands.find(b=>b.bp===bp);if(!b)return;
    m.userAssigned=true;Object.assign(b,{show:false,manual:false,matched:false,excluded:true});App.matchMarkers(false,[m]);
  };

  // hide labels that would collide in the final figure; keep reference bands first
  App.thinMarkerLabels = function (m, keepHidden) {
    const S = App.S, st = S.style;
    const scale = (App.gelWidthMm() * G.Render.MM) / Math.max(1, App.visibleWidthPx());
    const minGap = (st.markerPt || st.fontPt) * 1.05 / scale; // in image px
    const B = m.bands.filter(b => !b.excluded && (b.show || b.matched || b.manual) && b.y >= S.crop.y && b.y <= S.crop.y + S.crop.h && (!keepHidden || b.show));
    const order = B.slice().sort((a, b) => (!!b.manual - !!a.manual) || (b.ref - a.ref) || ((b.matched || b.manual) - (a.matched || a.manual)) || (b.bp % 1000 === 0) - (a.bp % 1000 === 0));
    const kept = [];
    order.forEach(b => { if (kept.every(k => Math.abs(k.y - b.y) >= minGap)) kept.push(b); });
    m.bands.forEach(b => { b.show = kept.includes(b); });
  };

  // gel image width: fixed by the user, or ~5 mm per visible lane
  App.gelWidthMm = function () {
    const S = App.S, st = S.style;
    if (!st.autoWidth) return st.gelWidthMm;
    const n = S.lanes.filter(l => !l.hidden && l.x >= S.crop.x && l.x <= S.crop.x + S.crop.w).length || 8;
    return Math.max(22, Math.min(160, Math.round(n * st.mmPerLane)));
  };

  App.visibleWidthPx = function () {
    const S = App.S;
    if (!S.lanes.some(l => l.hidden)) return S.crop.w;
    const R = App.renderState();
    const b = G.Render.laneBounds(R.lanes, S.crop.w);
    let hidden = 0;
    R.lanes.forEach((l, i) => { if (l.hidden) hidden += b[i][1] - b[i][0]; });
    return Math.max(1, S.crop.w - hidden);
  };

  App.autoAll = function (fresh, opts) {
    const S = App.S, keep = opts && (opts.keepKind === 'dna' || opts.keepKind === 'protein') ? opts.keepKind : null;
    const T = (s) => { if (App.debug) document.title = 'STAGE ' + s; };
    T('deskew');
    if (fresh) { App.autoDeskew(); App.autoRotation = S.rotation; }
    T('crop');
    App.autoCrop();
    T('levels');
    App.autoLevels();
    T('lanes');
    App.autoLanes();
    // frame the crop on the lanes that carry bands, edges half-way between lanes
    const loaded = App.loadedLaneRange();
    if (loaded) App.setLaneRange(loaded[0], loaded[1]);
    T('marker');
    if (keep) { S.gelType = keep; App.gelDetection = { kind: keep, confidence: 1, reasons: [], manual: true, carried: true }; }
    else App.guessGelType();
    App.autoMarkers();
    if (!keep) App.confirmGelType();
    T('fix');
    App.fixIndices();
    App.updateSaturation();
    App.commit();
  };

  // first..last lane with visible bands or smears (over the crop rows)
  App.loadedLaneRange = function () {
    const S = App.S;
    if (!S.lanes.length) return null;
    const strip = App.bandStrip();
    App._peakCrop = strip;
    try {
      const strength = S.lanes.map((l, i) => { const p = App.lanePeaks(i); return p.length ? Math.max(...p.map(q => q.v)) : 0; });
      const mx = Math.max(...strength);
      // Also measure diffuse smear excess over the inter-lane gap below the well row, so faint
      // DNA smears next to saturated/overexposed bands are not clipped out of the figure.
      const P = S.lanePitch || (S.laneHalfW / 0.3) || 40;
      const hw = Math.max(2, Math.round(S.laneHalfW || P * 0.25));
      const meta = App.cropMeta;
      const yBand0 = meta && meta.wellY != null && meta.bandTop > meta.wellY
        ? Math.max(0, Math.round((meta.wellY + meta.bandTop) * 0.5 - S.crop.y))
        : Math.round(strip.h * 0.14);
      const y0 = Math.min(Math.max(0, yBand0), Math.max(0, strip.h - 4));
      const y1 = strip.h - 1;
      const stepY = Math.max(1, ((y1 - y0) / 160) | 0);
      const gapW = Math.max(2, Math.round(P * 0.14));
      const smear = S.lanes.map(l => {
        const cx = Math.round(l.x);
        const a = Math.max(0, cx - hw), b = Math.min(strip.w - 1, cx + hw);
        const gL0 = Math.max(0, Math.round(cx - P * 0.5 - gapW)), gL1 = Math.min(strip.w - 1, Math.round(cx - P * 0.5 + gapW));
        const gR0 = Math.max(0, Math.round(cx + P * 0.5 - gapW)), gR1 = Math.min(strip.w - 1, Math.round(cx + P * 0.5 + gapW));
        const ex = [];
        for (let y = y0; y <= y1; y += stepY) {
          const row = y * strip.w;
          let sc = 0, nc = 0, sg = 0, ng = 0;
          for (let x = a; x <= b; x++) { sc += S.bright ? strip.data[row + x] : 1 - strip.data[row + x]; nc++; }
          for (let x = gL0; x <= gL1; x++) { sg += S.bright ? strip.data[row + x] : 1 - strip.data[row + x]; ng++; }
          for (let x = gR0; x <= gR1; x++) { sg += S.bright ? strip.data[row + x] : 1 - strip.data[row + x]; ng++; }
          if (nc && ng) ex.push(Math.max(0, sc / nc - sg / ng));
        }
        if (!ex.length) return 0;
        ex.sort((u, v) => u - v);
        const k = Math.max(2, Math.round(ex.length * 0.12));
        let s = 0; for (let j = ex.length - k; j < ex.length; j++) s += ex[j];
        return s / k;
      });
      const smearMx = Math.max(0, ...smear);
      if (mx <= 0 && smearMx <= 0) return null;
      // Cap the reference peak so an overexposed lane (v ≈ 0.9–1.0) does not raise the bar above
      // genuine faint lanes; empty lanes stay near 0 in both peak and smear excess.
      const peakThr = Math.min(mx, 0.45) * 0.14;
      const smearThr = Math.max(0.025, Math.min(smearMx, 0.35) * 0.15);
      const idx = S.lanes.map((_, i) => (strength[i] > peakThr || smear[i] > smearThr ? i : -1)).filter(i => i >= 0);
      // a lane whose only "band" is a weak smear still counts if its neighbours are loaded; gaps of
      // empty lanes inside the run are kept (they are part of the experiment)
      return idx.length ? [idx[0], idx[idx.length - 1]] : null;
    } finally { App._peakCrop = null; }
  };

  // short label for a size in the gel's own unit: 1.5 kb / 480 bp / 55 kDa
  App.fmtSize = function (v) {
    if (!v) return '';
    if (App.gelKind() === 'protein') return (v >= 10 ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100) + ' kDa';
    if (v >= 1000) return G.Ladders.fmt(Math.round(v), 'kb') + ' kb';
    if (v >= 200) { const r = Math.round(v / 10) * 10; return (r >= 1000 ? Math.round(v) : r) + ' bp'; }
    return Math.round(v) + ' bp';
  };
  App.arrowLabel = function (a) {
    let sz = '';
    if (a.size) {
      if (a.sizeText) sz = a.sizeText;
      else {
        const info = App.estimateInfo(a.y);
        // outside the marker range the number is an extrapolation: say so on the figure
        if (info) sz = (info.extrap || info.disagree ? '≈' : '') + App.fmtSize(info.bp);
      }
    }
    if (a.text && sz) return `${a.text} (${sz})`;
    return a.text || sz;
  };

  /* Size at a row from every marker that can see it. Markers inside their band range are preferred
   * over extrapolating ones; the result is the geometric mean of those used. */
  App.estimateInfo = function (yAbs) {
    const S = App.S;
    // Agent plans can retain a hidden marker for editing while explicitly excluding its calibration.
    // Missing flags preserve legacy projects' use of every saved marker.
    const per = S.markers.filter(m => m.calibrationEnabled !== false).map(m => {
      const r = E.estimateSizeInfo(yAbs, m.bands.filter(b => b.matched || b.manual).map(b => ({ bp: b.bp, y: b.y })));
      return r && { lane: m.lane, ladderId: m.ladderId, bp: r.bp, extrap: r.extrap, range: r.range };
    }).filter(Boolean);
    if (!per.length) return null;
    const inside = per.filter(p => !p.extrap), used = inside.length ? inside : per;
    const bp = Math.exp(used.reduce((s, p) => s + Math.log(p.bp), 0) / used.length);
    const lo = Math.min(...used.map(p => p.bp)), hi = Math.max(...used.map(p => p.bp));
    return { bp, extrap: !inside.length, disagree: used.length > 1 && hi / lo > 1.1, perMarker: per, used: used.map(p => p.lane) };
  };
  App.estimateBp = function (yAbs) { const r = App.estimateInfo(yAbs); return r ? r.bp : null; };

  /* Lanes in the figure range with no real band signal (excluding markers and lanes already cut).
   * Only a suggestion: empty wells are usually part of the experiment (NTC, blank). */
  App.emptyLanes = function () {
    const S = App.S, r = App.laneRange();
    if (!r) return [];
    const key = [S.file.sha256, S.rotation, S.crop.y, S.crop.h, S.lanes.map(l => Math.round(l.x)).join()].join('|');
    if (App._emptyKey !== key) {
      App._peakCrop = App.bandStrip();
      try { App._laneStrength = S.lanes.map((l, i) => { const p = App.lanePeaks(i); return p.length ? Math.max(...p.map(q => q.v)) : 0; }); }
      finally { App._peakCrop = null; }
      App._emptyKey = key;
    }
    const st = App._laneStrength, mk = new Set(S.markers.map(m => m.lane));
    const mx = Math.max(0, ...st.slice(r[0], r[1] + 1));
    const out = [];
    for (let i = r[0]; i <= r[1]; i++) if (!mk.has(i) && !S.lanes[i].hidden && st[i] < mx * 0.15) out.push(i);
    return out;
  };
  // cut / restore one lane; refuses silently losing a marker (caller confirms)
  App.setLaneHidden = function (i, hidden, reason) {
    const l = App.S.lanes[i]; if (!l) return;
    l.hidden = !!hidden;
    if (hidden) l.hiddenReason = reason || 'manual'; else delete l.hiddenReason;
  };

  // ---------- derived state for rendering (crop-relative, lanes outside crop dropped) ----------
  App.renderState = function (preview) {
    const S = App.S, cx = S.crop.x, cy = S.crop.y;
    const keep = [];
    S.lanes.forEach((l, i) => { if (l.x >= cx && l.x <= cx + S.crop.w) keep.push(i); });
    const remap = new Map(keep.map((o, n) => [o, n]));
    const groups = S.groups.map((g, k) => {
      const a = Math.min(g.from, g.to), b = Math.max(g.from, g.to);
      // cut (hidden) lanes are not in the figure: a group must only span lanes that are still drawn,
      // and a group whose lanes are all cut is dropped instead of being stretched across neighbours
      const ins = keep.filter(i => i >= a && i <= b && !S.lanes[i].hidden);
      return ins.length ? { from: remap.get(ins[0]), to: remap.get(ins[ins.length - 1]), text: g.text, pt: g.pt, color:g.color, weight:g.weight, k } : null;
    }).filter(Boolean);
    return {
      preview: !!preview, bright: App.isColour() ? App.displayDark() : S.bright,
      crop: S.crop, levels: App.displayLevels(), style: Object.assign({}, S.style, { gelWidthMm: App.gelWidthMm() }), file: S.file,
      lanes: keep.map(i => ({ x: S.lanes[i].x - cx, name: S.lanes[i].name,nameRuns:S.lanes[i].nameRuns,nameStyle:G.NameText.style(S.lanes[i].nameStyle),weight:S.lanes[i].weight,hidden: S.lanes[i].hidden, src: i })),
      conditions: S.conditions.map(c => ({ name: c.name, values: keep.map(i => c.values[i] || ''), pt: c.pt, color:c.color, weight:c.weight })),
      groups,
      markers: S.markers.filter(m => remap.has(m.lane) && !S.lanes[m.lane].hidden).map(m => Object.assign({}, m, {
        lane: remap.get(m.lane), src: S.markers.indexOf(m),
        bands: m.bands.map(b => Object.assign({}, b, { y: b.y - cy }))
      })),
      arrows: S.arrows.map((a, k) => Object.assign({}, a, { y: a.y - cy, k, label: App.arrowLabel(a) })).filter(a => a.y >= 0 && a.y <= S.crop.h),
      // boxes are clipped to the crop; brackets to the crop rows
      boxes: (S.boxes || []).map((b, k) => {
        const x0 = Math.max(b.x, cx), y0 = Math.max(b.y, cy), x1 = Math.min(b.x + b.w, cx + S.crop.w), y1 = Math.min(b.y + b.h, cy + S.crop.h);
        return x1 - x0 > 1 && y1 - y0 > 1 ? Object.assign({}, b, { x: x0 - cx, y: y0 - cy, w: x1 - x0, h: y1 - y0, k }) : null;
      }).filter(Boolean),
      brackets: (S.brackets || []).map((b, k) => {
        const a = Math.max(Math.min(b.y1, b.y2) - cy, 0), z = Math.min(Math.max(b.y1, b.y2) - cy, S.crop.h);
        return z - a > 1 ? Object.assign({}, b, { y1: a, y2: z, k }) : null;
      }).filter(Boolean),
      labels: (S.labels || []).map((t, k) => Object.assign({}, t, { k })).filter(t => t.text || preview),
      // in-gel notes are stored in rotated-image pixels like boxes; the renderer works on the crop
      notes: (S.notes || []).map((n, k) => Object.assign({}, n, { x: n.x - cx, y: n.y - cy, k }))
        .filter(n => n.x >= -20 && n.x <= S.crop.w + 20 && n.y >= -20 && n.y <= S.crop.h + 20)
    };
  };

  // remove one of the free annotations; sel = {kind: 'box' | 'bracket' | 'label' | 'note', k}
  App.removeAnno = function (sel) {
    const list = { box: App.S.boxes, bracket: App.S.brackets, label: App.S.labels, note: App.S.notes }[sel && sel.kind];
    if (list && list[sel.k]) list.splice(sel.k, 1);
  };

  // ---------- figure ----------
  App.buildFigure = function (preview) {
    App.renderFull();
    const S = App.S, R = App.renderState(preview);
    const cc = document.createElement('canvas');
    const r = S.crop;
    cc.width = Math.max(1, Math.round(r.w)); cc.height = Math.max(1, Math.round(r.h));
    cc.getContext('2d').drawImage(App.fullCanvas, Math.round(r.x), Math.round(r.y), cc.width, cc.height, 0, 0, cc.width, cc.height);
    const approxScale = App.gelWidthMm() * G.Render.MM / App.visibleWidthPx();
    const gel = G.Render.composeGel(R, cc, approxScale);
    const key = [App._display, r.x, r.y, r.w, r.h, gel.canvas.width, R.lanes.map(l => l.hidden ? 'h' + l.x : '').join()].join('|');
    if (App._gelKey !== key) { App._gelKey = key; App._gelHref = gel.canvas.toDataURL('image/png'); }
    App._lastGel = gel;
    const out = G.Render.build(R, gel, App._gelHref);
    if (!App.isColour() && S.saturatedInCrop > 0) out.warnings.push(App.saturationText());
    const bc = App.bandClipFrac();
    const pctBc = (bc * 100).toFixed(2), toWhite = S.bright !== !!S.levels.invert;
    if (bc > 0.001) out.warnings.push(L(
      `对比度设置把裁切区 ${pctBc}% 的像素压到了纯${toWhite ? '白' : '黑'}（色阶削顶），条带核心可能被压平；把${S.bright ? '亮部' : '暗部'}滑块往回拉，或点"重置对比度"`,
      `The contrast setting clips ${pctBc}% of the pixels in the crop to pure ${toWhite ? 'white' : 'black'}, which can flatten band cores; pull the ${S.bright ? 'white' : 'black'} point back or click "Reset contrast"`));
    const eff = App.effectiveDpi(), safe = App.maxSafeWidthMm(300);
    if (eff < 300) out.warnings.push(safe >= 10
      ? L(
        `原图按当前宽度排版仅 ${Math.round(eff)} dpi（像素被拉伸放大，导图片会显糊）；投稿可在「版式」改为 ${safe} mm，放 PPT 或实验记录可直接导 PPTX / SVG`,
        `The gel is ${Math.round(eff)} dpi at this width (pixels are stretched, making raster exports soft); set gel width to ${safe} mm in Layout for 300 dpi print, or export PPTX / SVG for slides and notes`)
      : L(
        `原图横向像素较少（当前宽度下仅 ${Math.round(eff)} dpi，被拉伸放大）；建议直接导出可编辑 PPTX 或 SVG（文字矢量清晰、原图不拉伸）`,
        `The source gel has limited horizontal pixels (${Math.round(eff)} dpi at this width); export an editable PPTX or SVG for crisp vector text without upscaling`));
    if (S.markers.some(m => S.lanes[m.lane] && S.lanes[m.lane].hidden)) out.warnings.push(L('有 Marker 泳道已被剪除，其标注不会显示', 'A marker lane has been removed; its size labels are not shown'));
    S.arrows.forEach(a => {
      if (!a.size || a.sizeText) return;
      const info = App.estimateInfo(a.y);
      if (info && info.extrap) out.warnings.push(L(`箭头${a.text ? '“' + a.text + '”' : ''}在 Marker 范围之外，大小是外推估算值（已标 ≈）`,
        `Arrow${a.text ? ' “' + a.text + '”' : ''} lies outside the marker range; its size is extrapolated (marked ≈)`));
    });
    return out;
  };

  /* Pre-flight before export: problems a reviewer or a journal check would catch.
   * level 'block' items are asked about before exporting; 'warn' items are listed.
   * targetKind ('png' | 'tiff' | 'svg' | 'pptx', default 'png') tailors format-specific guidance. */
  App.preflight = function (targetKind = 'png') {
    const kind = targetKind === 'tiff' || targetKind === 'svg' || targetKind === 'pptx' ? targetKind : 'png';
    const S = App.S, st = S.style, out = [];
    const add = (level, text, fix, extra) => out.push(Object.assign({ level, text, fix }, extra || {}));
    const fig = App.buildFigure(false), wmm = fig.w / G.Render.MM;
    const isWidthOverlap = msg => !/Marker/i.test(msg);
    const baseOverlaps = new Set((fig.overlaps || []).filter(isWidthOverlap));
    const eff = App.effectiveDpi(), effRound = Math.round(eff);
    const safe = App.maxSafeWidthMm(300), curW = App.gelWidthMm();
    // Only block shrinking to `safe` when it genuinely causes new lane/condition overlaps or
    // squeezes lanes below render.js's real rotated-label spacing (reusing App._lastGel with no extra PNG encode).
    const widthFits = w => {
      const lanes = Math.max(1, App.figureLanes().length);
      const lp = st.lanePt || st.fontPt || 7;
      if (lanes >= 2 && (w * G.Render.MM) / lanes < lp * 0.9) return false;
      try {
        const R = App.renderState(false);
        const trial = G.Render.build(Object.assign({}, R, { style: Object.assign({}, R.style, { autoWidth: false, gelWidthMm: w }) }), App._lastGel, App._gelHref);
        return !(trial.overlaps || []).filter(isWidthOverlap).some(m => !baseOverlaps.has(m));
      } catch (_) { return false; }
    };
    if (eff < 300) {
      const narrowOk = safe >= 10 && curW > safe && widthFits(safe);
      const narrowBlocked = safe >= 10 && curW > safe && !narrowOk;
      const fixWidth = narrowOk
        ? {
          label: L(`改为 ${safe} mm（保持 300 dpi）`, `Use ${safe} mm (300 dpi)`),
          doneLabel: () => L(`已将凝胶宽度设为 ${safe} mm（有效清晰度 ≥ 300 dpi）`, `Gel width set to ${safe} mm (effective resolution ≥ 300 dpi)`),
          run: () => { st.autoWidth = false; st.gelWidthMm = safe; }
        }
        : null;
      const crowdedZh = `（缩到 ${safe} mm 会把泳道名和标签挤到重叠，不能只靠缩窄解决）`;
      const crowdedEn = ` (shrinking to ${safe} mm would crowd lane names and labels into overlaps, so narrowing alone cannot fix it)`;
      if (kind === 'pptx' || kind === 'svg') {
        const leadZh = kind === 'pptx'
          ? 'PPTX 中文字与线条全矢量清晰，且原图保留原始像素不插值放大，可直接导出用于 PPT 或实验记录。'
          : 'SVG 中文字与线条全矢量清晰，且原图保留原始像素不插值拉伸，可直接导出。';
        const leadEn = kind === 'pptx'
          ? 'PPTX keeps all text and lines as crisp vectors and embeds the gel without upscaling — ready to export for slides or lab notes. '
          : 'SVG keeps all text and lines as crisp vectors and embeds the gel without upscaling — ready to export directly. ';
        const tail = safe < 10
          ? L(`注意原图横向像素较少（当前 ${curW} mm 宽度下折算仅 ${effRound} dpi，最窄 10 mm 下仍不足 300 dpi），若按期刊印刷尺寸投稿建议更换更高分辨率原图。`,
              `Note that the source has limited horizontal pixels (${effRound} dpi at ${curW} mm; still below 300 dpi at the 10 mm minimum), so use a higher-resolution image for journal print.`)
          : narrowBlocked
            ? L(`当前 ${curW} mm 胶宽按印刷尺寸折算原图为 ${effRound} dpi${crowdedZh}；若需期刊 300 dpi 印刷，建议更换更高分辨率原图或减少出图泳道数。`,
                `At ${curW} mm physical width the gel is ${effRound} dpi${crowdedEn}; for 300 dpi journal print, use a higher-resolution source or fewer lanes.`)
            : safe < 22
              ? L(`当前 ${curW} mm 胶宽按印刷尺寸折算原图为 ${effRound} dpi（300 dpi 印刷宽度仅 ${safe} mm，偏窄）；若按期刊 300 dpi 印刷宽度排版可改为 ${safe} mm。`,
                  `At ${curW} mm physical width the gel is ${effRound} dpi (300 dpi print width is ${safe} mm, quite narrow); use ${safe} mm if sizing for 300 dpi journal print.`)
              : L(`当前 ${curW} mm 胶宽按印刷尺寸折算原图有效清晰度为 ${effRound} dpi；若按期刊 300 dpi 印刷宽度排版，可一键改为 ${safe} mm。`,
                  `At the current ${curW} mm width, effective print resolution is ${effRound} dpi; use ${safe} mm if sizing for 300 dpi journal print.`);
        add('warn', L(leadZh, leadEn) + tail, fixWidth, { code: 'lowDpi', altPptx: false });
      } else {
        const dpiMsg = safe < 10
          ? L(
            `原图横向像素过少（当前 ${curW} mm 宽度下仅 ${effRound} dpi，缩到最窄 10 mm 仍不足 300 dpi）。建议直接改导可编辑 PPTX 或 SVG（文字全矢量清晰、原图不拉伸变糊），或更换更高分辨率原图。`,
            `The source gel has too few horizontal pixels (${effRound} dpi at ${curW} mm; still below 300 dpi even at the 10 mm minimum width). Export an editable PPTX or SVG instead (crisp vector text, no upscaling), or use a higher-resolution source image.`)
          : narrowBlocked
            ? L(
              `原图像素在当前 ${curW} mm 胶宽下被拉伸放大，有效清晰度仅 ${effRound} dpi（低于期刊 300 dpi 要求，并非 ${st.dpi} dpi 导出把图弄糊）${crowdedZh}。建议直接改导可编辑 PPTX / SVG（文字全矢量、原图不拉伸），或更换更高分辨率原图。`,
              `At the current ${curW} mm gel width, source pixels are stretched to ${effRound} dpi (below the 300 dpi journal standard — exporting at ${st.dpi} dpi cannot add missing detail)${crowdedEn}. Export an editable PPTX / SVG instead (vector text, no upscaling), or use a higher-resolution source image.`)
            : safe < 22
              ? L(
                `原图像素偏少，在当前 ${curW} mm 宽度下被拉伸放大至 ${effRound} dpi（低于 300 dpi，并非 ${st.dpi} dpi 导出把图弄糊）。不拉伸宽度仅 ${safe} mm（偏窄）；用于汇报或实验记录建议直接改导可编辑 PPTX / SVG（文字矢量、原图不拉伸）。`,
                `Source pixels are limited and stretched to ${effRound} dpi at ${curW} mm (below 300 dpi — exporting at ${st.dpi} dpi cannot add missing detail). The non-upscaled width is only ${safe} mm (quite narrow); for slides or lab notes, export an editable PPTX / SVG instead (vector text, no upscaling).`)
              : L(
                `原图像素在当前 ${curW} mm 胶宽下被拉伸放大，有效清晰度仅 ${effRound} dpi（低于期刊 300 dpi 要求，并非 ${st.dpi} dpi 导出把图弄糊）。投稿要清晰请缩窄至 ${safe} mm；做 PPT 或实验记录可直接改导可编辑 PPTX / SVG（文字全矢量、原图不拉伸）。`,
                `At the current ${curW} mm gel width, source pixels are stretched to ${effRound} dpi (below the 300 dpi journal standard — exporting at ${st.dpi} dpi cannot add missing detail). Shrink the gel to ${safe} mm for crisp print, or export an editable PPTX / SVG for slides and lab notes (vector text, no upscaling).`);
        add('block', dpiMsg, fixWidth, { code: 'lowDpi', altPptx: true });
      }
    }
    const k = App.clipStats(), bc = App.bandClipFrac();
    const sp = (k.sensorFrac * 100).toFixed(2), bp = (bc * 100).toFixed(2);
    if (!App.isColour() && k.sensorFrac > 0.0005) add('warn', L(`相机过曝：裁切区 ${sp}% 像素饱和。建议换一张较短曝光。`, `Camera saturation: ${sp}% of the pixels in the crop are saturated. Consider a shorter exposure.`));
    if (App.isColour()) add('info', L('保留原色：以 8 位 RGB 显示和导出，未应用灰度的色阶、反色或 Gamma。灰度过曝指标不代表各 RGB 通道的饱和情况。', 'Original colour: displayed/exported as 8-bit RGB, without grayscale levels, inversion or gamma. Grayscale saturation does not assess the individual RGB channels.'));
    if (bc > 0.001) add('block', L(`色阶削顶：${bp}% 像素被对比度压平。`, `Contrast clipping: ${bp}% of the pixels are flattened by the contrast setting.`), { label: L('重置对比度', 'Reset contrast'), run: () => App.resetLevels() });
    // the smallest text actually printed: per-item sizes and shrunk group labels count, not just the base size
    const minPt = Math.round(fig.minPt * 10) / 10;
    if (minPt < 5) add('warn', L(`最小字号 ${minPt} pt 偏小（多数期刊要求 ≥ 5–6 pt）。`, `The smallest text is ${minPt} pt (most journals ask for ≥ 5–6 pt).`), { label: L('全部至少 6 pt', 'Make all text ≥ 6 pt'), run: () => {
      const up = v => (v && v < 6 ? 6 : v);
      st.fontPt = Math.max(st.fontPt, 6); st.lanePt = up(st.lanePt); st.markerPt = up(st.markerPt); st.minFontPt = Math.max(st.minFontPt || 5, 6);
      S.lanes.forEach(l=>{
        const needed=G.NameText.runs(l).some(r=>r.script)?8.5:6,own=G.NameText.style(l.nameStyle),size=own.pt||st.lanePt||st.fontPt;
        if(size<needed)l.nameStyle={...own,pt:needed};
      });
      [S.groups, S.conditions, S.arrows, S.labels, S.boxes, S.brackets, S.notes].forEach(list => (list || []).forEach(o => { if (o.pt) o.pt = up(o.pt); }));
    } });
    if (st.lineWidthPt < 0.25) add('warn', L(`线宽 ${st.lineWidthPt} pt 太细。`, `Line width ${st.lineWidthPt} pt is too thin.`), { label: L('改为 0.5 pt', 'Use 0.5 pt'), run: () => { st.lineWidthPt = 0.5; } });
    if (wmm > 183) add('warn', L(`成图宽 ${wmm.toFixed(0)} mm，超过双栏宽度（约 180 mm）。`, `The figure is ${wmm.toFixed(0)} mm wide, wider than a double column (about 180 mm).`));
    (fig.overlaps || []).forEach(w => add('warn', w));
    if (!App.isColour() && S.levels.gamma !== 1) add('warn', L(`Gamma = ${S.levels.gamma}：非线性调整，图注中必须说明。`, `Gamma = ${S.levels.gamma}: a non-linear adjustment that must be stated in the legend.`));
    if (S.lanes.some(l => l.hidden)) add('info', L('有剪除的泳道：成图已加拼接间隙，图注中需说明（见"图注可参考"）。', 'Lanes were removed: splice gaps are added; state this in the legend (see "Legend notes").'));
    if (S.arrows.some(a => a.size && !a.sizeText && (App.estimateInfo(a.y) || {}).extrap)) add('info', L('有箭头大小为外推估算值（已标 ≈）。', 'Some arrow sizes are extrapolated (marked ≈).'));
    if (!S.markers.length) add('warn', L('成图中没有 Marker。', 'The figure has no marker lane.'));
    // prestained protein sizes are apparent molecular weights, not the true mass
    if (App.gelKind() === 'protein') add('info', L('蛋白胶：预染 Marker 标注的是表观分子量（Tris-glycine 体系），不同胶浓度/缓冲体系下会偏移；图注中建议写 "apparent molecular weight"。',
      'Protein gel: prestained marker sizes are apparent molecular weights (Tris-glycine system) that shift with gel percentage and buffer; state "apparent molecular weight" in the legend.'));
    return out;
  };

  App.saturationText = function () {
    const S = App.S, n = S.saturatedInCrop;
    const where = L(`裁切区内有 ${n} 个饱和像素（过曝），条带亮度失真，审稿时可能被质疑。`, `${n} saturated pixels in the crop: band intensities are distorted and reviewers may question them. `);
    return S.file.bits <= 8
      ? where + L('这是 8 位图像：建议从成像仪以 16 位原始 TIFF 导出（动态范围更大），或缩短曝光重拍', 'This is an 8-bit image: export the 16-bit raw TIFF from the imager (more dynamic range) or re-image with a shorter exposure')
      : where + L('建议缩短曝光重拍', 'Consider re-imaging with a shorter exposure');
  };

  // ---------- change notifications / undo ----------
  App.on = function (fn) { App.listeners.push(fn); };
  App.emit = function (what) { App.listeners.forEach(fn => fn(what)); };

  let raf = 0;
  App.refresh = function () {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; App.emit('refresh'); });
  };

  App.snapshot = function () { return JSON.stringify(App.S); };
  App.commit = function () {
    if (!App.S) return;
    registerMedia(App.S.file && App.S.file.sha256);
    const snap = App.snapshot(), extra = captureExtra();
    const prevRem = (histExtra[histExtra.length - 1]?.removedLadders || []).join(',');
    const nextRem = (extra?.removedLadders || []).join(',');
    if (App.hist[App.hist.length - 1] !== snap || prevRem !== nextRem) {
      App.hist.push(snap);
      histExtra.push(extra);
      if (App.hist.length > 100) { App.hist.shift(); histExtra.shift(); }
      App.commitSeq++;
      App.future = []; futureExtra = [];
    } else if (histExtra.length) {
      histExtra[histExtra.length - 1] = extra;
    }
    savePrefs();
    App.saveDraftSoon();
    App.emit('change');
  };
  // Roll back the single most recent commit without putting it on the redo stack (e.g. click 1 of a double-click).
  App.dropLastCommit = function () {
    if (App.hist.length < 2) return false;
    App.hist.pop();
    if (histExtra.length > 1) histExtra.pop();
    App.commitSeq = Math.max(0, App.commitSeq - 1);
    App.S = JSON.parse(App.hist[App.hist.length - 1]);
    applyExtra(histExtra[histExtra.length - 1] || null);
    App.saveDraftSoon();
    App.emit('change');
    return true;
  };
  // after undo / redo the state is a new object: selections and open editors would point at the old one
  function dropSelection() {
    App.selLane = -1; App.selArrow = -1; App.selAnno = null;
    if (G.FigEdit) G.FigEdit.reset();
  }
  App.undo = function () {
    if (App.hist.length < 2) return;
    dropSelection();
    App.future.push(App.hist.pop());
    if (histExtra.length) futureExtra.push(histExtra.pop());
    App.commitSeq++;
    App.S = JSON.parse(App.hist[App.hist.length - 1]);
    applyExtra(histExtra[histExtra.length - 1] || null);
    App.saveDraftSoon();
    App.emit('change');
  };
  App.redo = function () {
    if (!App.future.length) return;
    dropSelection();
    const s = App.future.pop();
    const ex = futureExtra.pop() || null;
    App.hist.push(s);
    if (ex) histExtra.push(ex);
    App.commitSeq++;
    App.S = JSON.parse(s);
    applyExtra(ex);
    App.saveDraftSoon();
    App.emit('change');
  };

  // ---------- templates ----------
  // templates are relative to the first lane of the figure, so they fit the next gel wherever it was loaded
  App.template = function () {
    const S = App.S, r = App.laneRange() || [0, S.lanes.length - 1], rel = i => i - r[0];
    const lanes = [];
    for (let i = r[0]; i <= r[1]; i++) {
      const m = S.markers.find(x => x.lane === i);
      lanes.push({ name: S.lanes[i].name,nameRuns:S.lanes[i].nameRuns,nameStyle:S.lanes[i].nameStyle?G.NameText.style(S.lanes[i].nameStyle):undefined,weight:S.lanes[i].weight||undefined,hidden: !!S.lanes[i].hidden, marker: m ? { ladderId: m.ladderId, unit: m.unit, side: m.side, weight:m.weight||undefined, color:m.color==='red'?'red':undefined, redBands:m.bands.filter(b=>b.color==='red').map(b=>b.bp) } : null });
    }
    return { gelfigTemplate: 3, app: 'GelFigure ' + App.VERSION, gelType: App.gelKind(), lanes,
      // custom ladders travel with the template, so another computer gets the same Markers
      ladders: G.Ladders.defsFor(S.markers.map(m => m.ladderId)),
      groups: S.groups.map(g => ({ from: rel(g.from), to: rel(g.to), text: g.text, pt: g.pt || null, weight: g.weight || null, color:g.color })),
      conditions: S.conditions.map(c => ({ name: c.name, values: lanes.map((l, k) => c.values[r[0] + k] || ''), pt: c.pt || null, weight: c.weight || null, color:c.color })),
      arrows: S.arrows.map(a => ({ text: a.text, side: a.side, size: !!a.size, sizeText: a.sizeText || '', sym: a.sym || 'arrow', bp: App.estimateBp(a.y), pt: a.pt || null, weight: a.weight || null, color:a.color })),
      // side text travels as is; brackets by the sizes they span (positions differ between gels)
      labels: (S.labels || []).map(t => ({ text: t.text, pos: t.pos, at: atOf(t.at), angle: angleOf(t.angle), pt: t.pt || null, weight: t.weight || null, color:t.color })),
      // notes are positioned as fractions of the crop, so they land in the same place on another gel
      notes: (S.notes || []).map(n => ({ text: n.text || '', kind: n.kind === 'arrow' ? 'arrow' : 'text',
        fx: (n.x - S.crop.x) / Math.max(1, S.crop.w), fy: (n.y - S.crop.y) / Math.max(1, S.crop.h),
        angle: Number.isFinite(+n.angle) ? +n.angle : 0, len: n.kind === 'arrow' ? (+n.len || 0.12) : null,
        arrow: n.arrow === true, arrowAngle: Number.isFinite(+n.arrowAngle) ? +n.arrowAngle : -90,
        arrowLen: +n.arrowLen || 0.18, bg: n.bg === 'white' ? 'white' : 'none', border: n.border === true,
        align: n.align === 'left' || n.align === 'right' ? n.align : 'center',
        pt: n.pt || null, weight: n.weight || null, color: n.color })),
      brackets: (S.brackets || []).map(b => ({ text: b.text, side: b.side, bp1: App.estimateBp(b.y1), bp2: App.estimateBp(b.y2), pt: b.pt || null, weight: b.weight || null, color:b.color })).filter(b => b.bp1 && b.bp2),
      // recorded for reference only: each gel is straightened on its own
      rotation: S.rotation,
      style: S.style, displayMode: App.isColour() ? 'colour' : 'gray' };
  };
  // style files arrive from disk: validate their shape before touching any state or the ladder library
  const tplObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  function templateProblem(t) {
    if (!tplObj(t) || !t.gelfigTemplate) return 'not';
    if (t.lanes !== undefined && !Array.isArray(t.lanes)) return 'damaged';
    if (t.laneNames !== undefined && !Array.isArray(t.laneNames)) return 'damaged';
    const tl = t.lanes !== undefined ? t.lanes : t.laneNames;
    if (!tl) return 'damaged';
    if (t.lanes !== undefined) {
      for (const l of t.lanes) {
        if (!tplObj(l)) return 'damaged';
        if (l.name != null && typeof l.name !== 'string' && typeof l.name !== 'number') return 'damaged';
        if (l.marker != null && (!tplObj(l.marker) || typeof l.marker.ladderId !== 'string' || !l.marker.ladderId)) return 'damaged';
        if (l.nameRuns != null && !Array.isArray(l.nameRuns)) return 'damaged';
        if (l.nameStyle != null && !tplObj(l.nameStyle)) return 'damaged';
      }
    } else {
      for (const n of t.laneNames) if (typeof n !== 'string' && typeof n !== 'number') return 'damaged';
    }
    for (const k of ['hidden']) if (t[k] !== undefined && !Array.isArray(t[k])) return 'damaged';
    for (const k of ['groups', 'conditions', 'arrows', 'labels', 'notes', 'brackets']) {
      if (t[k] !== undefined && (!Array.isArray(t[k]) || t[k].some(x => !tplObj(x)))) return 'damaged';
    }
    if (t.conditions !== undefined) for (const c of t.conditions) if (c.values !== undefined && !Array.isArray(c.values)) return 'damaged';
    if (t.groups !== undefined) for (const g of t.groups) if (!Number.isFinite(+g.from) || !Number.isFinite(+g.to)) return 'damaged';
    if (t.ladders !== undefined && (!Array.isArray(t.ladders) || t.ladders.some(d => !tplObj(d) || typeof d.id !== 'string' || !d.id))) return 'damaged';
    if (t.style !== undefined && !tplObj(t.style)) return 'damaged';
    // a file that carries neither lanes nor any style/annotation content would only wipe the figure
    const hasStyle = tplObj(t.style) && Object.keys(t.style).length > 0;
    if (!tl.length && !hasStyle) return 'damaged';
    return null;
  }
  function templateError(t) {
    const problem = templateProblem(t);
    if (!problem) return null;
    return problem === 'not' ? L('不是 GelFigure 样式文件', 'Not a GelFigure style file')
      : L('样式文件内容损坏或缺少必要内容，无法套用', 'The style file is damaged or incomplete and cannot be applied');
  }
  App.templateError = templateError;
  // facts the UI needs before applying (lane-count mismatch, ladders that cannot be resolved)
  App.checkTemplate = function (t) {
    const err = templateError(t);
    if (err) throw new Error(err);
    const tl = t.lanes !== undefined ? t.lanes : t.laneNames;
    const fig = App.figureLanes().length + App.S.lanes.filter((l, i) => { const r = App.laneRange(); return r && i >= r[0] && i <= r[1] && l.hidden; }).length;
    const defs = new Map((t.ladders || []).map(d => [d.id, d]));
    const missing = (t.lanes || []).filter(l => l.marker && !G.Ladders.get(l.marker.ladderId) && !defs.has(l.marker.ladderId)).map(l => l.marker.ladderId);
    // Templates apply only inside the current figure range: a style saved with more lanes must not
    // silently expand a deliberately narrowed crop and bring hidden lanes back into the figure.
    const range = App.laneRange() || [0, Math.max(0, App.S.lanes.length - 1)];
    const availableFrom = Math.max(0, range[1] - range[0] + 1);
    const wantKind = t.gelType === 'protein' || t.gelType === 'dna' ? t.gelType : null;
    const currentKind = App.gelKind();
    return {
      templateLanes: tl.length, figureLanes: fig, missingLadders: [...new Set(missing)],
      availableLanes: availableFrom,
      placedLanes: Math.min(tl.length, availableFrom),
      unplacedLanes: Math.max(0, tl.length - availableFrom),
      wantGelType: wantKind, currentGelType: currentKind,
      gelTypeMismatch: !!wantKind && wantKind !== currentKind
    };
  };
  App.applyTemplate = function (t) {
    const S = App.S;
    const chk = App.checkTemplate(t);
    const missingErr = () => new Error(L(`样式里的 Ladder 在本机不存在，且文件中没有它的定义：${chk.missingLadders.join(', ')}。请先在"自定义 Ladder"里添加同名型号。`, `The style uses ladders that are not on this computer and carries no definition for them: ${chk.missingLadders.join(', ')}. Add them under "Custom ladder" first.`));
    // Validate before importing anything: a style that cannot be applied must leave the library untouched.
    if (chk.missingLadders.length) throw missingErr();
    const existed = new Set((t.ladders || []).map(d => d.id).filter(id => G.Ladders.get(id)));
    const imported = (t.ladders || []).filter(d => G.Ladders.importDef(d)).map(d => d.name);
    const stillMissing = (t.lanes || []).filter(l => l.marker && !G.Ladders.get(l.marker.ladderId)).map(l => l.marker.ladderId);
    if (stillMissing.length) {
      (t.ladders || []).forEach(d => { if (!existed.has(d.id) && G.Ladders.get(d.id)) G.Ladders.removeCustom(d.id); });
      chk.missingLadders = [...new Set(stillMissing)];
      throw missingErr();
    }
    // v1 files stored absolute lanes: treat them as starting at the figure's first lane
    const tl = t.lanes || (t.laneNames || []).map((name, i) => ({ name, hidden: !!(t.hidden || [])[i], marker: null }));
    // a style saved on a protein gel carries kDa markers: switch the gel type before the markers are built
    if (t.gelType === 'protein' || t.gelType === 'dna') {
      const want = t.gelType;
      // markers already on the gel switch library and unit too (a style without markers keeps them)
      if (want !== App.gelKind()) switchKind(want);
    }
    let r = App.laneRange() || [0, S.lanes.length - 1];
    // A shorter style narrows the figure to its lane count (disclosed in the confirmation); a longer
    // style never expands the crop past its current right edge.
    if (tl.length) { const end = Math.min(r[1], S.lanes.length - 1, r[0] + tl.length - 1); if (end !== r[1]) { App.setLaneRange(r[0], end); r = App.laneRange(); } }
    // Never fold lanes that have no target onto the last lane: apply only what fits and report the rest.
    const inRange = r[1] - r[0] + 1;
    const placedCount = Math.max(0, Math.min(tl.length, inRange));
    const applied = tl.slice(0, placedCount), unplacedLanes = tl.length - applied.length;
    const abs = k => Math.max(r[0], Math.min(r[1], r[0] + k));
    applied.forEach((l,k)=>{const i=abs(k),lane=S.lanes[i];lane.name=l.name||'';lane.hidden=!!l.hidden;
      delete lane.nameRuns;delete lane.nameStyle;delete lane.weight;
      if(WEIGHTS.includes(+l.weight))lane.weight=+l.weight;
      if(Array.isArray(l.nameRuns)&&G.NameText.plain(G.NameText.normalize(l.nameRuns))===lane.name)lane.nameRuns=G.NameText.normalize(l.nameRuns);
      if(l.nameStyle&&Object.keys(G.NameText.style(l.nameStyle)).length)lane.nameStyle=G.NameText.style(l.nameStyle);
    });
    const mk = applied.map((l, k) => (l.marker ? Object.assign(App.newMarker(abs(k), l.marker.ladderId), { unit: l.marker.unit || App.sizeUnit(), side: l.marker.side || 'auto', ...(WEIGHTS.includes(+l.marker.weight)?{weight:+l.marker.weight}:{}), userAssigned: true, ladderLocked: true, ...(l.marker.color==='red'?{color:'red'}:{}) }) : null)).filter(Boolean);
    // Applying a saved marker choice is explicit, just like choosing its lane/model in the UI.
    mk.forEach(m => { delete S.lanes[m.lane].markerExcluded; });
    if (mk.length) S.markers = mk;
    const ptOf = o => ({...(o && +o.pt > 0 ? { pt: +o.pt } : {}), ...(o && WEIGHTS.includes(+o.weight) ? { weight: +o.weight } : {}),...(o?.color==='red'?{color:'red'}:{})});
    const inScope = k => k >= 0 && k < placedCount;
    // a group must fit completely inside the placed lanes; never clamp its far end onto the last lane
    const tplGroups = (t.groups || []).filter(g => inScope(g.from) && inScope(g.to));
    const ignoredGroups = (t.groups || []).length - tplGroups.length;
    S.groups = tplGroups.map(g => {
      const a = Math.min(g.from, g.to), b = Math.max(g.from, g.to);
      return Object.assign({ from: abs(a), to: abs(b), text: g.text || '' }, ptOf(g));
    });
    S.conditions = (t.conditions || []).map(c => Object.assign({ name: c.name, values: S.lanes.map((l, i) => (i >= r[0] && i - r[0] < placedCount && i - r[0] < (c.values || []).length ? c.values[i - r[0]] : '')) }, ptOf(c)));
    S.style = normalStyle(t.style);
    if (t.displayMode === 'colour' || t.displayMode === 'gray') App.setDisplayMode(t.displayMode === 'colour' && App.hasColour() ? 'colour' : 'gray');
    App.fixIndices();
    App.matchMarkers(true);
    if(mk.length)applied.forEach((l,k)=>{
      const m=S.markers.find(m=>m.lane===abs(k));if(!m||!Array.isArray(l.marker?.redBands))return;
      m.bands.forEach(b=>{if(l.marker.redBands.includes(b.bp))b.color='red';});
    });
    S.arrows = (t.arrows || []).map(a => {
      let y = S.crop.y + S.crop.h / 2;
      const b = (S.markers[0] || { bands: [] }).bands.filter(k => k.matched);
      if (a.bp && b.length >= 2) { const pred = predictY(a.bp, b); if (pred != null) y = pred; }
      return Object.assign({ text: a.text, side: a.side, size: a.size !== false, sizeText: a.sizeText || '', sym: a.sym || 'arrow', y }, ptOf(a));
    });
    S.labels = (t.labels || []).map(x => Object.assign(
      { text: x.text || '', pos: x.pos || 'left', at: atOf(x.at), angle: angleOf(x.angle) }, ptOf(x)));
    // notes arrive as crop fractions; a style applied to a differently cropped gel still lands sensibly
    S.notes = (t.notes || []).map(x => Object.assign({
      text: x.text || '', kind: x.kind === 'arrow' ? 'arrow' : 'text',
      x: S.crop.x + Math.min(1, Math.max(0, +x.fx || 0)) * S.crop.w,
      y: S.crop.y + Math.min(1, Math.max(0, +x.fy || 0)) * S.crop.h,
      angle: Number.isFinite(+x.angle) ? +x.angle : 0, len: +x.len || 0.12,
      arrow: x.arrow === true, arrowAngle: Number.isFinite(+x.arrowAngle) ? +x.arrowAngle : -90,
      arrowLen: +x.arrowLen || 0.18, bg: x.bg === 'white' ? 'white' : 'none', border: x.border === true,
      align: x.align === 'left' || x.align === 'right' ? x.align : 'center'
    }, ptOf(x)));
    const mb = (S.markers[0] || { bands: [] }).bands.filter(k => k.matched);
    S.brackets = (t.brackets || []).map(b => {
      const y1 = mb.length >= 2 ? predictY(b.bp1, mb) : null, y2 = mb.length >= 2 ? predictY(b.bp2, mb) : null;
      return y1 != null && y2 != null ? Object.assign({ y1, y2, text: b.text || '', side: b.side || '' }, ptOf(b)) : null;
    }).filter(Boolean);
    App.commit();
    return { importedLadders: imported, placedLanes: placedCount, unplacedLanes, ignoredGroups, gelTypeChanged: !!chk.gelTypeMismatch };
  };

  // ---------- project files (.gelfig: gzip JSON with the source bytes inside) ----------
  function b64(buf) {
    const u = new Uint8Array(buf); let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function unb64(s) { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; }
  async function gz(text, inflate) {
    const Ctor = inflate ? G.DecompressionStream : G.CompressionStream;
    if (typeof Ctor === 'undefined') {
      // Saving falls back to plain JSON; opening a gzip project has no fallback, so say why.
      if (!inflate) return null;
      throw new Error(L('这个浏览器版本解不开压缩的项目文件，请升级 Safari，或改用未压缩的 .json 项目文件',
        'This browser cannot decompress project files. Update Safari, or open an uncompressed .json project.'));
    }
    try {
      return await new Response(new Blob([text]).stream().pipeThrough(new Ctor('gzip')))[inflate ? 'text' : 'blob']();
    } catch (err) {
      if (!inflate) return null;
      throw new Error(L('项目文件解压失败，文件可能已损坏', 'The project file could not be decompressed; it may be damaged'));
    }
  }
  App.projectData = function () {
    const S = App.S;
    return {
      gelfigProject: 1, app: 'GelFigure ' + App.VERSION, savedAt: new Date().toISOString(),
      source: { name: S.file.name, sha256: S.file.sha256, bytes: b64(App.srcBuffer) },
      ladders: G.Ladders.defsFor(S.markers.map(m => m.ladderId)),
      initial: App.initial, autoRotation: App.autoRotation,
      projectName: App.projectName || '',
      detection: App.gelDetection ? { kind: App.gelDetection.kind, confidence: App.gelDetection.confidence || 0, reasons: (App.gelDetection.reasons || []).map(r => Object.assign({}, r)), manual: !!App.gelDetection.manual } : null,
      state: S
    };
  };
  App.projectBlob = async function () {
    const json = JSON.stringify(App.projectData());
    return (await gz(json)) || new Blob([json], { type: 'application/json' });
  };
  App.openProject = async function (buffer) {
    await G.Ladders.ready;
    const damaged = L('项目文件内容损坏或格式不完整，无法打开', 'The project file is damaged or incomplete and cannot be opened');
    const u = buffer.byteLength >= 2 ? new Uint8Array(buffer, 0, 2) : new Uint8Array(0);
    const text = u[0] === 0x1f && u[1] === 0x8b ? await gz(new Blob([buffer]), true) : new TextDecoder().decode(buffer);
    let P;
    try { P = JSON.parse(text); } catch (e) { throw new Error(damaged); }
    if (!P || !P.gelfigProject) throw new Error(L('不是 GelFigure 项目文件', 'Not a GelFigure project file'));
    if (!tplObj(P.source) || typeof P.source.bytes !== 'string' || !P.state) throw new Error(damaged);
    if (P.source.name !== undefined && P.source.name !== null && typeof P.source.name !== 'string') throw new Error(damaged);
    if (P.source.sha256 !== undefined && P.source.sha256 !== null && typeof P.source.sha256 !== 'string') throw new Error(damaged);
    if (P.ladders !== undefined && (!Array.isArray(P.ladders) || P.ladders.some(d => !tplObj(d) || typeof d.id !== 'string' || !d.id))) throw new Error(damaged);
    let raw;
    try { raw = unb64(P.source.bytes); } catch (e) { throw new Error(damaged); }
    let img;
    try { img = await G.TIFF.decodeBuffer(raw, P.source.name); } catch (e) { throw new Error(damaged); }
    const dims = { width: img.width, height: img.height };
    const cleanState = validateProjectState(P.state, dims);
    if (!cleanState) throw new Error(damaged);
    const initial = typeof P.initial === 'string' && parseInitialSnapshot(P.initial, dims) ? P.initial : null;
    const autoRot = P.autoRotation != null && typeof P.autoRotation !== 'boolean' && Number.isFinite(+P.autoRotation) ? +P.autoRotation : null;
    const input = { name: P.source.name || 'project', buffer: raw, img, sha256: await App.sha256(raw) };
    const shaErr = L('项目里的原始图像校验失败（SHA-256 不一致），文件可能已损坏', 'The original image inside the project fails its SHA-256 check; the file may be damaged');
    if (P.source.sha256 && input.sha256 !== P.source.sha256) throw new Error(shaErr);
    if (cleanState.file.sha256 && cleanState.file.sha256 !== input.sha256) throw new Error(shaErr);
    cleanState.file.sha256 = input.sha256;
    const det = P.detection && tplObj(P.detection) && (P.detection.kind === 'dna' || P.detection.kind === 'protein')
      ? { kind: P.detection.kind, confidence: Number.isFinite(+P.detection.confidence) ? +P.detection.confidence : 0,
          reasons: Array.isArray(P.detection.reasons) ? P.detection.reasons.filter(r => tplObj(r)) : [], manual: !!P.detection.manual }
      : null;
    await App.saveDraft();
    const projectName = typeof P.projectName === 'string' ? P.projectName.trim().slice(0, 160) : '';
    App.withProjectRollback(P.ladders, null, projectName, () => {
      restore(input, cleanState, initial, autoRot, null, null, det);
    }, damaged);
  };
  // Lean structural validator: catches genuinely corrupt/truncated projects while preserving legacy
  // fields (e.g. boolean style.fontWeight, band y == null, empty optional strings, out-of-range
  // indices healed by fixIndices()) and forward-compatible unknown fields from newer versions.
  function validateProjectState(st, rawDims) {
    if (!tplObj(st) || !Array.isArray(st.lanes) || !tplObj(st.file) || !tplObj(st.style) || !tplObj(st.levels) || !tplObj(st.crop)) return null;
    const num = v => v !== null && v !== undefined && v !== '' && typeof v !== 'boolean' && Number.isFinite(+v);
    const orientIds = (E.orientList ? E.orientList() : []).map(o => o.id);
    if (st.orient != null && (typeof st.orient !== 'string' || !orientIds.includes(st.orient))) return null;
    const lv = st.levels, c = st.crop;
    if (![lv.black, lv.white, lv.gamma].every(num) || +lv.gamma <= 0) return null;
    if (![c.x, c.y, c.w, c.h].every(num) || +c.w <= 0 || +c.h <= 0) return null;
    if (rawDims && num(rawDims.width) && num(rawDims.height)) {
      const swap = E.orientSwap ? E.orientSwap(st.orient || '') : false;
      const W = swap ? +rawDims.height : +rawDims.width, H = swap ? +rawDims.width : +rawDims.height;
      if (!(W > 0 && H > 0) || +c.x < -1 || +c.y < -1 || +c.x + +c.w > W + 1 || +c.y + +c.h > H + 1) return null;
    }
    if (st.lanes.some(l => !tplObj(l) || !num(l.x))) return null;
    if (st.markers != null && (!Array.isArray(st.markers) || st.markers.some(m => !tplObj(m) || !num(m.lane) || !Number.isInteger(+m.lane) || typeof m.ladderId !== 'string' || !m.ladderId || (m.bands != null && (!Array.isArray(m.bands) || m.bands.some(b => !tplObj(b) || !num(b.bp) || (b.y != null && !num(b.y)))))))) return null;
    for (const k of ['groups', 'conditions', 'arrows', 'boxes', 'brackets', 'labels', 'notes']) {
      if (st[k] != null && (!Array.isArray(st[k]) || st[k].some(x => !tplObj(x)))) return null;
    }
    if (st.conditions && st.conditions.some(cond => !Array.isArray(cond.values))) return null;
    if (st.boxes && st.boxes.some(b => !num(b.x) || !num(b.y) || !num(b.w) || !num(b.h) || +b.w <= 0 || +b.h <= 0)) return null;
    if (st.displayMode != null && st.displayMode !== 'colour' && st.displayMode !== 'gray') return null;
    if (st.gelType != null && st.gelType !== 'dna' && st.gelType !== 'protein') return null;
    const out = Object.assign({}, st);
    for (const k of ['markers', 'groups', 'conditions', 'arrows', 'boxes', 'brackets', 'labels', 'notes']) {
      if (out[k] == null) out[k] = [];
    }
    return out;
  }
  function parseInitialSnapshot(initial, rawDims) {
    if (typeof initial !== 'string' || !initial) return null;
    try { return validateProjectState(JSON.parse(initial), rawDims); } catch (_) { return null; }
  }
  App.validateProjectState = validateProjectState;
  App.normalizeProjectState = validateProjectState;
  App.parseInitialSnapshot = parseInitialSnapshot;
  // Shared import-and-rollback helper used by both openProject() and library.js restoreHistory().
  App.withProjectRollback = function (ladders, projectId, projectName, fn, errorMessage) {
    const prevProject = { id: App.projectId, name: App.projectName, cached: App.cachedSnapshot, status: App.cacheStatus, error: App.cacheError };
    const list = Array.isArray(ladders) ? ladders : [];
    const existed = new Set(list.map(d => d && d.id).filter(id => id && G.Ladders.get(id)));
    list.forEach(d => G.Ladders.importDef(d));
    const added = list.filter(d => d && d.id && !existed.has(d.id) && G.Ladders.get(d.id)).map(d => d.id);
    App.newCachedProject(projectId, projectName);
    try { return fn(); }
    catch (e) {
      console.error(e);
      added.forEach(id => G.Ladders.removeCustom(id));
      App.projectId = prevProject.id; App.projectName = prevProject.name; App.cachedSnapshot = prevProject.cached;
      App.cacheStatus = prevProject.status; App.cacheError = prevProject.error;
      G.dispatchEvent(new Event('gelfigure-cache'));
      throw new Error(errorMessage || e.message);
    }
  };
  function restore(input, state, initial, autoRotation, exposures = null, expIdx = null, detection = null) {
    resetSessionMedia();
    // the saved orientation belongs to the stored coordinates: apply it before the state is installed.
    // Projects written before orientation existed carry no field and mean "as decoded".
    sourcePixels(input.img, state && state.orient);
    App.srcBuffer = input.buffer;
    App.rot = null; App.satCanvas = null; App._display = null; App._clipKey = null; App._emptyKey = null;
    App.exposures = exposures; App.expIdx = expIdx;
    // notices and detection inputs of the previous image do not belong to this project
    App.laneNotice = null; App.ladderNotice = null; App._gelVoteInput = null; App.cropMeta = null;
    App.S = state;
    App.S.style = normalStyle(App.S.style);
    // Old projects were displayed in grayscale; reopening must not silently change their appearance.
    App.S.displayMode = App.S.displayMode === 'colour' && App.hasColour() ? 'colour' : 'gray';
    ['markers', 'groups', 'conditions', 'arrows', 'boxes', 'brackets', 'labels', 'notes'].forEach(k => { if (!Array.isArray(App.S[k])) App.S[k] = []; });
    App.fixIndices();
    // projects made before protein mode existed carry no gelType: take it from the marker ladder
    if (App.S.gelType !== 'dna' && App.S.gelType !== 'protein') {
      const l = (App.S.markers[0] || {}).ladderId && G.Ladders.get(App.S.markers[0].ladderId);
      App.S.gelType = l && G.Ladders.kindOf(l) === 'protein' ? 'protein' : 'dna';
    }
    App.gelDetection = detection && detection.kind === App.S.gelType
      ? { kind: detection.kind, confidence: detection.confidence, reasons: detection.reasons, manual: detection.manual }
      : { kind: App.S.gelType, confidence: 1, reasons: [], manual: true };
    App._colorStats = input.img.colorStats || null;
    if (App.S.markers.some(m => /^(bp|kb|auto|bp-inline|kb-inline)$/.test(m.unit)) && G.Ladders.kindOf(G.Ladders.get(App.S.markers[0].ladderId)) === 'protein')
      App.S.markers.forEach(m => { m.unit = 'kDa'; });
    // a unit the current gel type cannot show (older files, hand-edited projects) falls back to the bare base unit
    const units = App.gelKind() === 'protein' ? ['kDa', 'kDa-inline', 'none'] : ['bp', 'kb', 'auto', 'bp-inline', 'kb-inline', 'none'];
    App.S.markers.forEach(m => { if (!units.includes(m.unit)) m.unit = App.sizeUnit(); });
    App.loadWarnings = input.img.warnings || [];
    App.initial = initial || App.snapshot();
    App.autoRotation = autoRotation != null ? +autoRotation : (App.S.autoRotation != null ? +App.S.autoRotation : (App.S.rotation != null ? +App.S.rotation : 0));
    registerMedia(App.S.file && App.S.file.sha256);
    App.hist = [App.snapshot()]; App.future = []; App.commitSeq++;
    histExtra = [captureExtra()]; futureExtra = [];
    App.ensureRot();
    App.emit('loaded');
    App.emit('change');
  }

  // History and project files share the same restoration path.
  App.restoreSnapshot = restore;
  function predictY(bp, bands) {
    const B = bands.slice().sort((a, b) => b.bp - a.bp);
    for (let i = 0; i < B.length - 1; i++) if (bp <= B[i].bp && bp >= B[i + 1].bp) {
      const t = (Math.log(bp) - Math.log(B[i].bp)) / (Math.log(B[i + 1].bp) - Math.log(B[i].bp));
      return B[i].y + t * (B[i + 1].y - B[i].y);
    }
    return null;
  }

  /* ---------- recent lane-name memory (PrefStorage, graceful memory fallback) ---------- */
  function cleanRecentEntry(item) {
    const text = String(typeof item === 'string' ? item : item && item.text != null ? item.text : item && item.name != null ? item.name : '').trim();
    if (!text || text.length > 160) return null;
    const rawRuns = item && typeof item === 'object' ? (item.runs || item.nameRuns) : null;
    let runs = null;
    if (Array.isArray(rawRuns)) {
      const norm = G.NameText.normalize(rawRuns);
      if (G.NameText.plain(norm) === text && norm.some(r => r.italic !== undefined || r.script || r.color)) runs = norm;
    }
    return runs ? { text, runs } : { text };
  }
  App.recentLaneNames = function () {
    try {
      const raw = JSON.parse(G.PrefStorage.getItem(RECENT_NAMES_KEY) || '[]');
      if (!Array.isArray(raw)) return [];
      const seen = new Set(), out = [];
      for (const it of raw) {
        const c = cleanRecentEntry(it);
        if (c && !seen.has(c.text)) { seen.add(c.text); out.push(c); }
        if (out.length >= RECENT_NAMES_MAX) break;
      }
      return out;
    } catch (_) { return []; }
  };
  App.rememberLaneNames = function (items) {
    const list = Array.isArray(items) ? items : [items];
    const fresh = [];
    const seenFresh = new Set();
    for (const it of list) {
      const c = cleanRecentEntry(it);
      if (!c || seenFresh.has(c.text)) continue;
      seenFresh.add(c.text);
      fresh.push(c);
    }
    if (!fresh.length) return App.recentLaneNames();
    const prev = App.recentLaneNames().filter(x => !seenFresh.has(x.text));
    const next = fresh.concat(prev).slice(0, RECENT_NAMES_MAX);
    G.PrefStorage.setItem(RECENT_NAMES_KEY, JSON.stringify(next));
    return next;
  };
  App.removeRecentLaneName = function (text) {
    const target = String(text || '').trim();
    const next = App.recentLaneNames().filter(x => x.text !== target);
    G.PrefStorage.setItem(RECENT_NAMES_KEY, JSON.stringify(next));
    return next;
  };
  App.clearRecentLaneNames = function () {
    G.PrefStorage.setItem(RECENT_NAMES_KEY, '[]');
    return [];
  };

  /* ---------- unified annotation reuse (replace image keeping labels & reuse recent project) ---------- */
  function laneRangeOf(st) {
    if (!st || !Array.isArray(st.lanes) || !st.crop) return null;
    const c = st.crop, idx = [];
    st.lanes.forEach((l, i) => { if (l && l.x >= c.x && l.x <= c.x + c.w) idx.push(i); });
    return idx.length ? [idx[0], idx[idx.length - 1]] : null;
  }
  function figLanesOf(st) {
    const r = laneRangeOf(st);
    if (!r) return [];
    const out = [];
    for (let i = r[0]; i <= r[1]; i++) if (st.lanes[i] && !st.lanes[i].hidden) out.push(i);
    return out;
  }
  App.hasUserAnnotations = function (state) {
    const st = state || App.S;
    if (!st || !Array.isArray(st.lanes)) return false;
    const autoMarkers = new Set((st.markers || []).filter(m => !m.userAssigned && !m.ladderLocked).map(m => m.lane));
    const hasLaneEdit = st.lanes.some((l, i) => {
      if (!l) return false;
      if (Array.isArray(l.nameRuns) && l.nameRuns.length) return true;
      if (l.nameStyle && Object.keys(G.NameText.style(l.nameStyle)).length) return true;
      if (WEIGHTS.includes(+l.weight) && +l.weight !== 400) return true;
      const nm = String(l.name || '').trim();
      if (!nm) return false;
      if (nm === 'M' && autoMarkers.has(i)) return false;
      return true;
    });
    if (hasLaneEdit) return true;
    if ([st.groups, st.conditions, st.arrows, st.boxes, st.brackets, st.labels, st.notes].some(a => Array.isArray(a) && a.length > 0)) return true;
    if ((st.markers || []).some(m => m.userAssigned || m.ladderLocked || m.color === 'red' || (WEIGHTS.includes(+m.weight) && +m.weight !== 400) || (m.bands || []).some(b => b.manual || b.userHidden || b.excluded || b.color === 'red'))) return true;
    return false;
  };
  App.extractReusableAnnotations = function (srcState, extraLadders) {
    const st = srcState || App.S;
    if (!st) return null;
    const fl = figLanesOf(st);
    const indices = fl.length ? fl : (st.lanes || []).map((_, i) => i);
    const lanes = indices.map(si => {
      const l = st.lanes[si] || {};
      const style = l.nameStyle ? G.NameText.style(l.nameStyle) : null;
      const runs = Array.isArray(l.nameRuns) ? G.NameText.normalize(l.nameRuns) : null;
      return {
        name: String(l.name || ''),
        nameRuns: runs && G.NameText.plain(runs) === String(l.name || '') ? runs : null,
        nameStyle: style && Object.keys(style).length ? style : null,
        weight: WEIGHTS.includes(+l.weight) && +l.weight !== 400 ? +l.weight : null
      };
    });
    const groups = (st.groups || []).flatMap(g => {
      const lo = Math.min(g.from, g.to), hi = Math.max(g.from, g.to);
      const ks = [];
      indices.forEach((si, k) => { if (si >= lo && si <= hi) ks.push(k); });
      if (!ks.length) return [];
      return [{
        fromRel: ks[0], toRel: ks[ks.length - 1], text: String(g.text || ''),
        ...(+g.pt > 0 ? { pt: +g.pt } : {}),
        ...(WEIGHTS.includes(+g.weight) && +g.weight !== 400 ? { weight: +g.weight } : {}),
        ...(g.color === 'red' ? { color: 'red' } : {})
      }];
    });
    const conditions = (st.conditions || []).map(c => ({
      name: String(c.name || ''),
      relValues: indices.map(si => (c.values && c.values[si]) || ''),
      ...(+c.pt > 0 ? { pt: +c.pt } : {}),
      ...(WEIGHTS.includes(+c.weight) && +c.weight !== 400 ? { weight: +c.weight } : {}),
      ...(c.color === 'red' ? { color: 'red' } : {})
    }));
    // Only markers on lanes that are actually in the figure travel with the annotations: a hidden
    // or out-of-crop marker lane must never map to relLane -1 and overwrite another lane's model.
    const visible = new Set(indices);
    const markers = (st.markers || []).filter(m => m && visible.has(m.lane)).map(m => ({
      relLane: indices.indexOf(m.lane),
      ladderId: m.ladderId,
      unit: m.unit,
      side: m.side || 'auto',
      ...(WEIGHTS.includes(+m.weight) && +m.weight !== 400 ? { weight: +m.weight } : {}),
      ...(m.color === 'red' ? { color: 'red' } : {})
    }));
    const markerIds = [...new Set(markers.map(m => m.ladderId).filter(Boolean))];
    const extraById = new Map((Array.isArray(extraLadders) ? extraLadders : []).filter(d => d && typeof d === 'object' && d.id).map(d => [d.id, d]));
    const ladders = extraById.size
      ? markerIds.map(id => extraById.get(id)).filter(Boolean)
      : G.Ladders.defsFor(markerIds);
    const pixelAnnos = {
      arrows: (st.arrows || []).length,
      boxes: (st.boxes || []).length,
      brackets: (st.brackets || []).length,
      notes: (st.notes || []).length
    };
    // side text is anchored to the gel edges (not to pixels), so it travels like names and groups
    const labels = (st.labels || []).map(t => ({
      text: String(t.text || ''), pos: t.pos === 'right' ? 'right' : t.pos === 'below' ? 'below' : 'left',
      at: atOf(t.at), angle: angleOf(t.angle),
      ...(+t.pt > 0 ? { pt: +t.pt } : {}),
      ...(WEIGHTS.includes(+t.weight) && +t.weight !== 400 ? { weight: +t.weight } : {}),
      ...(t.color === 'red' ? { color: 'red' } : {})
    }));
    return {
      gelType: st.gelType === 'protein' ? 'protein' : 'dna',
      lanes, groups, conditions, markers, ladders, labels,
      style: normalStyle(st.style),
      pixelAnnos
    };
  };
  App.applyReusableAnnotations = function (payload, opts = {}) {
    const S = App.S;
    if (!S || !payload) return null;
    const dstFl = App.figureLanes();
    const targets = dstFl.length ? dstFl : S.lanes.map((_, i) => i);
    if (opts.keepStyle && payload.style) {
      S.style = normalStyle(payload.style);
    } else if (payload.style && typeof payload.style.laneItalic === 'boolean') {
      S.style.laneItalic = payload.style.laneItalic;
    }
    const kind = App.gelKind();
    const validUnits = kind === 'protein' ? ['kDa', 'kDa-inline', 'none'] : ['bp', 'kb', 'auto', 'bp-inline', 'kb-inline', 'none'];
    const ladDefs = new Map((payload.ladders || []).filter(Boolean).map(d => [d.id, d]));
    const compatMarkers = (payload.markers || []).filter(m => {
      const lad = G.Ladders.get(m.ladderId);
      return lad && G.Ladders.kindOf(lad) === kind;
    });
    // Reuse only applies ladder models that still exist in the library: a custom Marker deleted by
    // the user must stay deleted (never silently resurrected by reusing an old history entry).
    const missingMarkerNames = [...new Set((payload.markers || []).filter(m => !G.Ladders.get(m.ladderId))
      .map(m => (ladDefs.get(m.ladderId) || {}).name || m.ladderId))];
    let markerApplied = false;
    const validCm = compatMarkers.filter(cm => cm.relLane >= 0 && cm.relLane < targets.length && S.lanes[targets[cm.relLane]]);
    if (validCm.length) {
      // Replace unconfirmed auto-detected markers on other lanes so reused marker count/placement
      // matches the source layout instead of leaving a stale auto marker on a sample lane.
      const destSet = new Set(validCm.map(cm => targets[cm.relLane]));
      S.markers = S.markers.filter(m => destSet.has(m.lane) || m.userAssigned || m.ladderLocked);
      const byLane = new Map(S.markers.map(m => [m.lane, m]));
      validCm.forEach(cm => {
        const lane = targets[cm.relLane];
        let mk = byLane.get(lane);
        if (!mk) {
          mk = App.newMarker(lane, cm.ladderId);
          S.markers.push(mk); byLane.set(lane, mk);
        } else {
          mk.ladderId = cm.ladderId;
          mk.bands = [];
        }
        mk.userAssigned = true; mk.ladderLocked = true;
        mk.unit = validUnits.includes(cm.unit) ? cm.unit : App.sizeUnit();
        mk.side = cm.side || 'auto';
        if (cm.weight) mk.weight = cm.weight; else delete mk.weight;
        if (cm.color === 'red') mk.color = 'red'; else delete mk.color;
        delete S.lanes[lane].markerExcluded;
      });
      App.matchMarkers(true);
      markerApplied = true;
    }
    const curMarkers = new Set(S.markers.map(m => m.lane));
    let appliedNames = 0;
    const srcLanes = Array.isArray(payload.lanes) ? payload.lanes : [];
    for (let k = 0; k < targets.length; k++) {
      const li = targets[k], lane = S.lanes[li], src = k < srcLanes.length ? srcLanes[k] : null;
      if (!lane) continue;
      const keepDefaultMarkerName = curMarkers.has(li) && lane.name === 'M' && !(Array.isArray(lane.nameRuns) && lane.nameRuns.length);
      if (!src) {
        if (!keepDefaultMarkerName) {
          lane.name = '';
          delete lane.nameRuns; delete lane.nameStyle; delete lane.weight;
        }
        continue;
      }
      if (!src.name && keepDefaultMarkerName) continue;
      lane.name = src.name || '';
      delete lane.nameRuns; delete lane.nameStyle; delete lane.weight;
      if (src.weight) lane.weight = src.weight;
      if (src.nameRuns && G.NameText.plain(src.nameRuns) === lane.name) lane.nameRuns = G.NameText.normalize(src.nameRuns);
      if (src.nameStyle && Object.keys(src.nameStyle).length) lane.nameStyle = G.NameText.style(src.nameStyle);
      if (lane.name.trim()) appliedNames++;
    }
    const reuseGroups = (payload.groups || []).filter(g => g.fromRel >= 0 && g.fromRel < targets.length && g.toRel >= 0 && g.toRel < targets.length);
    const ignoredGroups = (payload.groups || []).length - reuseGroups.length;
    S.groups = reuseGroups.map(g => ({
      from: targets[Math.min(g.fromRel, g.toRel)],
      to: targets[Math.max(g.fromRel, g.toRel)],
      text: g.text || '',
      ...(g.pt ? { pt: g.pt } : {}),
      ...(g.weight ? { weight: g.weight } : {}),
      ...(g.color === 'red' ? { color: 'red' } : {})
    }));
    S.conditions = (payload.conditions || []).map(c => {
      const values = S.lanes.map(() => '');
      (c.relValues || []).forEach((v, k) => { if (k < targets.length) values[targets[k]] = v || ''; });
      return {
        name: c.name || '', values,
        ...(c.pt ? { pt: c.pt } : {}),
        ...(c.weight ? { weight: c.weight } : {}),
        ...(c.color === 'red' ? { color: 'red' } : {})
      };
    });
    if (Array.isArray(payload.labels)) {
      S.labels = payload.labels.map(t => ({
        text: t.text || '', pos: t.pos === 'right' ? 'right' : t.pos === 'below' ? 'below' : 'left',
        ...(t.at != null ? { at: t.at } : {}), ...(t.angle != null ? { angle: t.angle } : {}),
        ...(t.pt ? { pt: t.pt } : {}), ...(t.weight ? { weight: t.weight } : {}), ...(t.color === 'red' ? { color: 'red' } : {})
      }));
    }
    App.fixIndices();
    const p = payload.pixelAnnos || {};
    const skipped = [];
    if (p.arrows) skipped.push('arrows');
    if (p.boxes) skipped.push('boxes');
    if (p.brackets) skipped.push('brackets');
    if (p.notes) skipped.push('notes');
    return {
      appliedNames,
      srcLanes: payload.lanes.length,
      dstLanes: targets.length,
      groups: S.groups.length,
      ignoredGroups,
      conditions: S.conditions.length,
      labels: S.labels.length,
      markerApplied,
      missingMarkerNames,
      skippedPixelAnnos: skipped
    };
  };
  App.replaceImageKeepAnnotations = async function (files) {
    const list = Array.isArray(files) ? files : [files];
    if (!list.length) return { ok: false };
    if (!App.S || !App.rawSrc) {
      await App.load(list.length > 1 ? list : list[0]);
      return { ok: true, freshLoad: true };
    }
    busy(true, L('正在更换底图并保留标注…', 'Replacing image and keeping annotations…'));
    await new Promise(r => setTimeout(r, 20));
    try {
      await App.saveDraft();
      registerMedia(App.S.file && App.S.file.sha256);
      if (!App.hist.length) {
        App.hist = [App.snapshot()];
        histExtra = [captureExtra()];
      }
      const decoded = [];
      for (let k = 0; k < list.length; k++) {
        const inp = await App.readInput(list[k]);
        const gray = { w: inp.img.width, h: inp.img.height, data: inp.img.data };
        const q = E.exposureScore(gray);
        decoded.push({
          input: inp, score: q.score,
          rec: {
            name: inp.name, buffer: inp.buffer, sha256: inp.sha256,
            w: gray.w, h: gray.h, bits: inp.img.bits,
            score: q.score, clipFrac: q.clipFrac, snr: q.snr, rangeUse: q.rangeUse,
            thumb: thumbnail(gray, q.bright, inp.img.rgb)
          }
        });
      }
      const sameSize = decoded.every(d => d.input.img.width === App.rawSrc.w && d.input.img.height === App.rawSrc.h);
      if (sameSize) {
        const S = App.S;
        let exposures = App.exposures ? App.exposures.map(e => Object.assign({}, e)) : null;
        if (!exposures) {
          const q0 = E.exposureScore(App.rawSrc);
          exposures = [{
            name: S.file.name, buffer: App.srcBuffer, sha256: S.file.sha256,
            w: App.rawSrc.w, h: App.rawSrc.h, bits: S.file.bits,
            score: q0.score, clipFrac: q0.clipFrac, snr: q0.snr, rangeUse: q0.rangeUse,
            thumb: thumbnail(App.rawSrc, q0.bright, App.rawRGB)
          }];
        }
        let chosen = decoded[0], targetIdx = -1;
        decoded.forEach(d => {
          if (d.score > chosen.score) chosen = d;
          const exist = exposures.findIndex(e => e.sha256 === d.rec.sha256);
          if (exist >= 0) {
            exposures[exist] = Object.assign({}, exposures[exist], { name: d.rec.name });
            if (d === chosen) targetIdx = exist;
          } else {
            exposures.push(d.rec);
            if (d === chosen) targetIdx = exposures.length - 1;
          }
        });
        if (targetIdx < 0) targetIdx = exposures.findIndex(e => e.sha256 === chosen.rec.sha256);
        const order = exposures.map((_, i) => i).sort((a, b) => exposures[b].score - exposures[a].score);
        exposures.forEach((e, i) => { e.rank = order.indexOf(i) + 1; });

        const inp = chosen.input;
        sourcePixels(inp.img, S.orient);
        App.srcBuffer = inp.buffer;
        App._colorStats = inp.img.colorStats || null;
        App.loadWarnings = inp.img.warnings || [];
        App.exposures = exposures;
        App.expIdx = targetIdx;
        registerMedia(inp.sha256);
        App.ensureSrc();
        if (!App.sourceRGB) S.displayMode = 'gray';
        App.rot = null; App.satCanvas = null; App._display = null; App._clipKey = null; App._colourBg = null;
        S.file = { name: inp.name, bits: inp.img.bits, dpi: inp.img.dpi, actualMax: inp.img.actualMax, sha256: inp.sha256, size: inp.buffer.byteLength };
        App.autoLevels();
        App.updateSaturation();
        App.ensureRot();
        App.commit();
        return { ok: true, sameSize: true, exposureCount: exposures.length, fileName: inp.name };
      }

      // Different image dimensions (re-run gel): keep previous gel archived in history and on the
      // in-memory undo stack, detect fresh crop & lanes on the new gel, then map semantic labels.
      const payload = App.extractReusableAnnotations(App.S);
      const prevHist = App.hist.slice(), prevExtra = histExtra.slice();
      let chosen = decoded[0];
      decoded.forEach(d => { if (d.score > chosen.score) chosen = d; });
      let nextExposures = null, nextExpIdx = null;
      if (decoded.length > 1) {
        nextExposures = decoded.map(d => d.rec);
        const order = nextExposures.map((_, i) => i).sort((a, b) => nextExposures[b].score - nextExposures[a].score);
        nextExposures.forEach((e, i) => { e.rank = order.indexOf(i) + 1; });
        nextExpIdx = decoded.indexOf(chosen);
      }
      App.newCachedProject(null, chosen.input.name);
      App.exposures = nextExposures;
      App.expIdx = nextExpIdx;
      startFrom(chosen.input);
      const summary = App.applyReusableAnnotations(payload, { keepStyle: true });
      App.hist = prevHist;
      histExtra = prevExtra;
      App.future = [];
      futureExtra = [];
      App.commit();
      return Object.assign({ ok: true, sameSize: false, fileName: chosen.input.name }, summary);
    } catch (e) {
      console.error(e);
      alert(L('更换图片失败：', 'Could not replace the image: ') + e.message);
      return { ok: false, error: e.message };
    } finally { busy(false); }
  };

  /* ---------- custom ladder deletion & graceful fallback ---------- */
  App.purgeDeletedLadder = function (id, wasFavorite, removedDef) {
    if (!id) return { replacedCount: 0, lanes: [] };
    deletedLadderDefs.set(id, { def: removedDef || null, fav: !!wasFavorite });
    sessionRemovedLadders.add(id);
    const p = prefs();
    if (p.ladderId === id) {
      delete p.ladderId;
      G.PrefStorage.setItem(PREF_KEY, JSON.stringify(p));
    }
    if (App.prefLadder === id) {
      const k = App.S ? App.gelKind() : 'dna';
      App.prefLadder = (G.Ladders.favoritesOf(k).find(l => l.id !== id) || {}).id || App.defaultLadder(k);
    }
    if (!App.S || !Array.isArray(App.S.markers)) return { replacedCount: 0, lanes: [] };
    const affected = App.S.markers.filter(m => m.ladderId === id);
    if (!affected.length) {
      App.commit();
      return { replacedCount: 0, lanes: [] };
    }
    const kind = App.gelKind();
    const fallbackId = (G.Ladders.favoritesOf(kind).find(l => l.id !== id) || {}).id || App.defaultLadder(kind);
    const fallbackLad = G.Ladders.get(fallbackId);
    affected.forEach(m => {
      m.ladderId = fallbackId;
      m.bands = [];
    });
    App.matchMarkers(true, affected);
    affected.forEach(m => { if (m.bands.length) App.thinMarkerLabels(m, true); });
    App.commit();
    return {
      replacedCount: affected.length,
      lanes: affected.map(m => m.lane + 1),
      fallbackId,
      fallbackName: fallbackLad ? fallbackLad.name : fallbackId
    };
  };

  G.App = App;
})(window);

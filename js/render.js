/* Figure renderer: project state -> publication SVG (units = pt, 1 pt = 1/72 in).
 * Gel image is embedded as a raster; every label, line and tick is vector.
 */
(function (G) {
  'use strict';
  const MM = 72 / 25.4;
  // Names only: use installed system fonts, never download or embed font files. Keep this allowlist
  // shared by canvas measurement, SVG, PPTX and imported styles (which must not inject CSS/XML).
  const FONTS = Object.freeze({
    Arial: 'Arial, Helvetica, sans-serif',
    'Times New Roman': "'Times New Roman', Times, serif",
    Helvetica: 'Helvetica, Arial, sans-serif',
    Calibri: 'Calibri, Arial, sans-serif',
    Cambria: "Cambria, 'Times New Roman', serif"
  });
  const fontName = name => typeof name === 'string' && Object.prototype.hasOwnProperty.call(FONTS, name) ? name : 'Arial';
  const fontStack = name => FONTS[fontName(name)];
  // Imported colours are tokens, never arbitrary CSS/XML. Default preserves dark-gel box contrast.
  const annotationColor = (value, fallback = '#000') => value === 'red' ? '#d32f2f' : fallback;

  const mctx = document.createElement('canvas').getContext('2d');
  // Font weight: 400 / 500 / 600 / 700 depending on whether the face has them; browsers synthesise
  // the rest. `true` / `false` are the older bold flag and still mean 700 / 400.
  const WEIGHTS = [400, 500, 600, 700];
  const weightOf = w => w === true ? 700 : w === false || w == null || w === '' ? 400 : WEIGHTS.includes(+w) ? +w : 400;
  const weightAttr = w => { const n = weightOf(w); return n === 400 ? '' : ` font-weight="${n}"`; };
  // label markup: *italic* segments
  function parseRuns(text) {
    const parts = String(text).split('*');
    return parts.map((t, i) => ({ t, it: i % 2 === 1 })).filter(r => r.t.length);
  }
  function measureText(text, pt, bold, family) {
    let w = 0;
    for (const r of parseRuns(text)) {
      mctx.font = `${r.it ? 'italic ' : ''}${weightOf(bold)} ${pt * 4}px ${fontStack(family)}`;
      w += mctx.measureText(r.t).width / 4;
    }
    return w;
  }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  const PH_FILL = '#b4bcc6';   // grey placeholders in the preview (never exported)
  let usedMin = Infinity;      // smallest font size actually printed in the current build (pre-flight check)
  let curWeight = 400;         // figure-wide weight, set by build(); per-item weights override it
  function textEl(text, x, y, pt, anchor, extra, weight) {
    const runs = parseRuns(text).map(r => r.it ? `<tspan font-style="italic">${esc(r.t)}</tspan>` : esc(r.t)).join('');
    if (!(extra || '').includes(PH_FILL) && String(text).trim()) usedMin = Math.min(usedMin, pt);
    return `<text x="${f(x)}" y="${f(y)}" font-size="${f(pt)}" text-anchor="${anchor}"${weightAttr(weight == null ? curWeight : weight)}${extra || ''}>${runs}</text>`;
  }
  function nameMetrics(lane,pt,family,italic,weight){
    const wt=weightOf(weight==null?curWeight:weight);
    const allRuns=G.NameText.runs(lane),rawLines=G.NameText.lines(allRuns);
    const lines=rawLines.map(lr=>{
      let width=0,ascent=0,descent=0,left=0,right=0;
      const runs=lr.map(r=>{
        const size=r.script?pt*.72:pt,shift=r.script==='sup'?-pt*.4:r.script==='sub'?pt*.22:0,it=r.italic??italic;
        mctx.font=`${it?'italic ':''}${wt} ${size*4}px ${fontStack(family)}`;const m=mctx.measureText(r.text),w=m.width/4;
        left=Math.min(left,width-(m.actualBoundingBoxLeft||0)/4);right=Math.max(right,width+(m.actualBoundingBoxRight||m.width)/4);
        ascent=Math.max(ascent,(m.actualBoundingBoxAscent||size*4*.85)/4-shift);
        descent=Math.max(descent,(m.actualBoundingBoxDescent||0)/4+shift);width+=w;
        return {...r,pt:size,shift,italic:it};
      });
      return {runs,width,ascent:ascent||pt*.85,descent,left,right:Math.max(right,width)};
    });
    const width=Math.max(0,...lines.map(l=>l.width));
    const left=Math.min(0,...lines.map(l=>l.left));
    const right=Math.max(width,...lines.map(l=>l.right));
    const lead=pt*LEAD;
    const ascent=(lines.length-1)*lead+(lines[0]?.ascent||pt*.85);
    const descent=lines[lines.length-1]?.descent||0;
    const runs=lines.flatMap(l=>l.runs);
    return {runs,lines,width,ascent,descent,left,right};
  }
  function nameLineEl(line,x,y,pt,anchor,extra,weight){
    let prev=0;
    const text=line.runs.map(r=>{
      const dy=r.shift-prev;prev=r.shift;usedMin=Math.min(usedMin,r.pt);
      // dy keeps one horizontal text chunk/anchor. PPTX uses the semantic baseline offset too.
      return `<tspan font-size="${f(r.pt)}" font-style="${r.italic?'italic':'normal'}"${r.color==='red'?' fill="'+annotationColor(r.color)+'"':''} dy="${f(dy)}" data-name-baseline="${f(-r.shift)}">${esc(r.text)}</tspan>`;
    }).join('');
    return `<text data-lane-name="1" x="${f(x)}" y="${f(y)}" font-size="${f(pt)}" text-anchor="${anchor}"${weightAttr(weight == null ? curWeight : weight)}${extra||''}>${text}</text>`;
  }
  function nameTextEl(metrics,x,y,pt,anchor,extra,weight){
    const ls=metrics.lines&&metrics.lines.length?metrics.lines:[{runs:metrics.runs}];
    if(ls.length<=1)return nameLineEl(ls[0],x,y,pt,anchor,extra,weight);
    const lead=pt*LEAD;
    return '<g data-pptx-lines="1">'+ls.map((line,i)=>nameLineEl(line,x,y-(ls.length-1-i)*lead,pt,anchor,extra,weight)).join('')+'</g>';
  }
  function f(v) { return (Math.round(v * 100) / 100).toString(); }

  // ---- multi-line labels ----
  const LEAD = 1.18;   // line spacing, × font size
  // several lines whose last baseline is y (they stack upwards from the line they label)
  function textLines(lines, x, y, pt, anchor, extra, weight) {
    // Keep the semantic paragraph for editable exports; this group has no visual effect in SVG.
    return '<g data-pptx-lines="1">' + lines.map((t, i) => textEl(t, x, y - (lines.length - 1 - i) * pt * LEAD, pt, anchor, extra, weight)).join('') + '</g>';
  }
  /* Break a label into lines no wider than maxW (pt). Typed line breaks (\n) are kept. Chinese /
   * Japanese characters may break anywhere, other words after a space, "-" or "/". *italic* runs are
   * closed at the end of a line and reopened on the next, so every line renders on its own. */
  const CJK = '\\u2E80-\\u9FFF\\uF900-\\uFAFF\\uFF00-\\uFFEF\\u3000-\\u303F';
  const TOKENS = new RegExp(`\\*|[${CJK}]|\\s+|[^\\s*${CJK}]+?[-/]|[^\\s*${CJK}]+`, 'g');
  function wrapText(text, pt, maxW, family, weight) {
    const out = [];
    let it = false;
    String(text).split('\n').forEach(par => {
      let startIt = it, cur = '';
      const line = (s, endIt) => (startIt ? '*' : '') + s.replace(/\s+$/, '') + (endIt ? '*' : '');
      for (const t of par.match(TOKENS) || []) {
        if (t === '*') { cur += t; it = !it; continue; }
        if (cur.trim() && measureText(line(cur + t, it), pt, weight, family) > maxW) {
          out.push(line(cur, it));
          startIt = it;
          cur = /^\s+$/.test(t) ? '' : t;
        } else cur += t;
      }
      out.push(line(cur, it));
    });
    return out.filter((l, i, a) => l.replace(/\*/g, '').trim() || a.length === 1);
  }
  // as few lines as wrapText needs, but evened out: "仕达酱 / 离开" rather than "仕达酱离 / 开"
  function balancedWrap(text, pt, maxW, family, weight) {
    const first = wrapText(text, pt, maxW, family, weight);
    if (first.length < 2) return first;
    let lo = maxW * 0.2, hi = maxW, best = first;
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2, l = wrapText(text, pt, mid, family, weight);
      if (l.length <= first.length) { hi = mid; best = l; } else lo = mid;
    }
    return best;
  }

  // Lane column boundaries in crop pixels
  function laneBounds(lanes, cropW) {
    const xs = lanes.map(l => l.x);
    return xs.map((x, i) => [
      i === 0 ? Math.max(0, x - (xs.length > 1 ? (xs[1] - x) / 2 : cropW)) : (xs[i - 1] + x) / 2,
      i === xs.length - 1 ? Math.min(cropW, x + (xs.length > 1 ? (x - xs[i - 1]) / 2 : cropW)) : (x + xs[i + 1]) / 2
    ]);
  }

  // Segments of consecutive visible lanes (hidden lanes are cut out, splice marked with a gap/line)
  function segments(S, cropW) {
    const lanes = S.lanes;
    if (!lanes.length || !lanes.some(l => l.hidden)) return [{ x0: 0, x1: cropW, lanes: lanes.map((_, i) => i) }];
    const b = laneBounds(lanes, cropW);
    const segs = [];
    let cur = null;
    lanes.forEach((l, i) => {
      if (l.hidden) { cur = null; return; }
      if (!cur) { cur = { x0: b[i][0], x1: b[i][1], lanes: [i] }; segs.push(cur); }
      else { cur.x1 = b[i][1]; cur.lanes.push(i); }
    });
    if (segs.length) {
      if (segs[0].lanes[0] === 0) segs[0].x0 = 0;
      const last = segs[segs.length - 1];
      if (last.lanes[last.lanes.length - 1] === lanes.length - 1) last.x1 = cropW;
    }
    return segs;
  }

  // Segment pixel layout of the composed gel panel: hidden lanes are cut out and the remaining
  // stretches are separated by the splice gap.
  function gelLayout(S, cropW, cropH, scalePtPerPx) {
    const segs = segments(S, cropW);
    const st = S.style;
    const gapPx = segs.length > 1 ? Math.max(1, Math.round((st.spliceStyle === 'line' ? 0 : st.spliceGapPt) / scalePtPerPx)) : 0;
    let total = 0;
    segs.forEach(s => { s.px0 = Math.round(s.x0); s.px1 = Math.round(s.x1); s.off = total; total += s.px1 - s.px0 + gapPx; });
    total -= gapPx;
    return { segs, gapPx, width: Math.max(1, total), height: cropH };
  }
  // a position inside a cut-out stretch moves to the next kept segment's start, or with
  // prefer = 'end' to the previous one's end (the right edge of a box that ends in a cut lane)
  function gelMap(segs) {
    const endOf = s => s.off + s.px1 - s.px0;
    return (x, prefer) => {
      for (const s of segs) if (x >= s.px0 - 0.5 && x <= s.px1 + 0.5) return s.off + (x - s.px0);
      const next = segs.find(s => s.px0 > x), last = segs.filter(s => s.px1 < x).pop();
      if (prefer === 'end') return last ? endOf(last) : next ? next.off : x;
      return next ? next.off : last ? endOf(last) : x;
    };
  }
  // Panel geometry for a render state (crop-relative lanes/boxes) without rasterising the gel:
  // export logging and legend hints use it so clamp limits and splice collapse match the renderer.
  function gelGeometry(S, gelWidthMm) {
    const cropW = Math.max(1, Math.round(S.crop.w)), cropH = Math.max(1, Math.round(S.crop.h));
    const b = laneBounds(S.lanes, S.crop.w);
    const hidden = S.lanes.some(l => l.hidden) ? S.lanes.reduce((a, l, i) => a + (l.hidden ? b[i][1] - b[i][0] : 0), 0) : 0;
    const visible = Math.max(1, S.crop.w - hidden);
    const W = gelWidthMm * MM;
    const layout = gelLayout(S, cropW, cropH, W / visible);
    return { map: gelMap(layout.segs), width: layout.width, height: layout.height, W, H: W * layout.height / layout.width };
  }
  // Compose processed gel (canvas of the crop) into final panel raster, cutting hidden lanes.
  // Returns {canvas, map(xCropPx) -> x in panel px, segs, gapPx}
  function composeGel(S, cropCanvas, scalePtPerPx) {
    const H = cropCanvas.height;
    const layout = gelLayout(S, cropCanvas.width, H, scalePtPerPx);
    const segs = layout.segs, gapPx = layout.gapPx;
    const c = document.createElement('canvas');
    c.width = layout.width; c.height = H;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, H);
    segs.forEach(s => ctx.drawImage(cropCanvas, s.px0, 0, s.px1 - s.px0, H, s.off, 0, s.px1 - s.px0, H));
    return { canvas: c, map: gelMap(segs), segs, gapPx };
  }

  function autoAngle(labels, pitchPt, pt, family) {
    const maxW = Math.max(0, ...labels.map(t => typeof t==='object'?t.width:measureText(t, pt, false, family)));
    if (maxW <= pitchPt * 0.9) return 0;
    if (pitchPt >= pt * 1.6) return 45;
    return 90;
  }
  function labelAngle(value) {
    if(value==null||value==='auto'||typeof value!=='number'&&typeof value!=='string'||String(value).trim()==='')return 'auto';
    const n=Number(value);return Number.isFinite(n)?String(Math.round(Math.max(0,Math.min(90,n)))):'auto';
  }

  /* Stack group lines into tiers: a group goes to the lowest tier where neither its line nor its text
   * touches another group's (narrow groups first, so they sit nearest the gel). Using the text's real
   * width — not just the lanes spanned — is what keeps long labels from running into each other. */
  function groupTiers(items, pad) {
    const tiers = [];
    items.map((o, i) => i).sort((p, q) => (items[p].x1 - items[p].x0) - (items[q].x1 - items[q].x0)).forEach(i => {
      const o = items[i];
      let t = 0;
      while ((tiers[t] || []).some(q => !(o.ext1 + pad < q.ext0 || o.ext0 - pad > q.ext1))) t++;
      (tiers[t] = tiers[t] || []).push(o);
      o.tier = t;
    });
    return tiers;
  }

  /* Build SVG. imgHref = data URL / blob URL of composed gel raster. Returns {svg, w, h, warnings} */
  function build(S, gel, imgHref) {
    usedMin = Infinity;
    // per-item sizes: an item's own pt wins, then the row-wide size (lane names, marker labels), then the figure font
    const st = S.style, pt = st.fontPt, lw = st.lineWidthPt;
    curWeight = 400;   // legacy global weight is ignored; every item carries its own weight
    const family = fontName(st.fontFamily), FONT = fontStack(family);
    const measure = (text, size, weight) => measureText(text, size, weight == null ? curWeight : weight, family);
    const vertical = (text, size, weight) => {
      const wt = weightOf(weight == null ? curWeight : weight);
      let ascent = 0, descent = 0;
      for (const r of parseRuns(text)) {
        mctx.font = `${r.it ? 'italic ' : ''}${wt} ${size * 4}px ${FONT}`;
        const m = mctx.measureText(r.t);
        ascent = Math.max(ascent, Number.isFinite(m.fontBoundingBoxAscent) ? m.fontBoundingBoxAscent / 4 : Math.max((m.actualBoundingBoxAscent || 0) / 4, size * 0.85));
        descent = Math.max(descent, Number.isFinite(m.fontBoundingBoxDescent) ? m.fontBoundingBoxDescent / 4 : Math.max((m.actualBoundingBoxDescent || 0) / 4, size * 0.45));
      }
      return { ascent, descent };
    };
    const lp = st.lanePt || pt, mp = st.markerPt || pt;
    const warnings = [], overlaps = [];
    const overlap = msg => { warnings.push(msg); overlaps.push(msg); };
    const Wpx = gel.canvas.width, Hpx = gel.canvas.height;
    const W = st.gelWidthMm * MM, sc = W / Wpx, H = Hpx * sc;
    const els = [];
    const box = { x0: 0, y0: 0, x1: W, y1: H };
    const grow = (x0, y0, x1, y1) => { box.x0 = Math.min(box.x0, x0); box.y0 = Math.min(box.y0, y0); box.x1 = Math.max(box.x1, x1); box.y1 = Math.max(box.y1, y1); };

    els.push(`<image ${S.preview ? 'data-edit="gel" ' : ''}x="0" y="0" width="${f(W)}" height="${f(H)}" preserveAspectRatio="none" href="${imgHref}" xlink:href="${imgHref}"/>`);
    // splice marker lines: they must contrast with the gel background, which is dark when the source
    // is bright-bands-on-dark and not inverted (or the other way round) — not simply when inverted
    if (gel.segs.length > 1 && st.spliceStyle === 'line') {
      const darkBg = !!S.bright !== !!S.levels.invert;
      gel.segs.slice(1).forEach(s => {
        const x = s.off * sc;
        els.push(`<line x1="${f(x)}" y1="0" x2="${f(x)}" y2="${f(H)}" stroke="${darkBg ? '#fff' : '#000'}" stroke-width="${f(Math.max(lw, 0.5))}"/>`);
      });
    }
    if (st.frame) els.push(`<rect x="0" y="0" width="${f(W)}" height="${f(H)}" fill="none" stroke="#000" stroke-width="${f(lw)}"/>`);

    const vis = S.lanes.map((l, i) => ({ l, i })).filter(o => !o.l.hidden);
    const X = (i) => gel.map(S.lanes[i].x) * sc;
    let pitch = Infinity;
    for (let k = 1; k < vis.length; k++) pitch = Math.min(pitch, X(vis[k].i) - X(vis[k - 1].i));
    if (!isFinite(pitch)) pitch = W;

    // Units belong to the marker scale, not to the lane-name/condition table. Place them just below
    // the gel's top edge, in the side margin. This keeps the condition table close to the image
    // without spending an empty row on the heading. Crop-edge values may limit the space available.
    const markers = (S.markers || []).filter(mk => mk.bands && mk.bands.length && S.lanes[mk.lane]);
    const sides = markers.map(mk => mk.side !== 'auto' ? mk.side : (S.lanes[mk.lane].x < S.crop.w / 2 ? 'left' : 'right'));
    if (markers.length === 2 && sides[0] === sides[1]) {
      if (markers[0].side === 'auto') sides[0] = 'left';
      if (markers[1].side === 'auto') sides[1] = 'right';
    }
    const shownBands = mk => mk.bands.filter(b => b.show && b.y != null && b.y >= 0 && b.y <= Hpx);
    // Inline units ("5000 bp") carry the unit on every number, so they must not also print a header
    const unitMarkers = markers.filter(mk => mk.unit !== 'auto' && mk.unit !== 'none' && !G.Ladders.isInlineUnit(mk.unit) && shownBands(mk).length);
    const hasUnits = unitMarkers.length > 0;
    const firstBandY = hasUnits ? Math.min(...unitMarkers.flatMap(mk => shownBands(mk).map(b => b.y * sc))) : Infinity;
    const unitRowY = Math.min(mp + 1, firstBandY - mp * 1.2);

    // ---- top stack (y grows negative) ----
    let yTop = -st.labelGapPt;
    // lane numbers
    if (st.laneNumbers && vis.length) {
      // default: the well number, so the figure matches the notebook even after lanes are cut;
      // 'sample' skips marker lanes and numbers experimental samples from 1
      const mkLanes = new Set(markers.map(mk => mk.lane));
      let n = 0;
      vis.forEach(o => {
        if (st.laneNumberMode === 'sample' && mkLanes.has(o.i)) return;
        n++;
        const num = String((st.laneNumberMode === 'seq' || st.laneNumberMode === 'sample') ? n : (o.l.src != null ? o.l.src : o.i) + 1), x = X(o.i);
        els.push(textEl(num, x, yTop, pt, 'middle'));
        // Numbers need their own bounds: unnamed lanes have preview-only placeholders, which used
        // to conceal the missing export margin and leave the entire number row outside the SVG.
        const half = measure(num, pt) / 2, v = vertical(num, pt);
        grow(x - half, yTop - v.ascent, x + half, yTop + v.descent);
      });
      if (n > 0) yTop -= pt * 1.25;
    }
    // condition rows (+/- matrix), bottom row closest to the gel
    // preview mode: editable elements carry data-edit, empty slots show grey placeholders
    const P = !!S.preview;
    const ed = (attrs, inner) => P ? `<g ${attrs} class="ed">${inner}</g>` : inner;
    const phStyle = ` fill="${PH_FILL}"`;
    const conds = (S.conditions || []).map((c, r) => Object.assign({ r }, c)).filter(c => P || c.name || c.values.some(v => v));
    const leftUnits = unitMarkers.filter(mk => sides[markers.indexOf(mk)] === 'left');

    /* Lane names usually sit directly above the gel and condition rows are stacked above THEM, so
     * adding a row never pushes the names (and the marker lane's label) away from the image. Journals
     * that put the condition matrix nearest the gel can switch back with laneNamesAboveConditions. */
    const namesFirst = st.laneNamesAboveConditions !== true;
    let rowNameX = -st.labelGapPt * 2;
    const condLeftOcc = [];
    /* In the legacy order the condition rows sit directly on the gel, where their left-hand names can
     * collide with the marker unit header anchored in the side margin. Measure and shift only then. */
    const shiftConditionsForUnits = () => {
      if (!leftUnits.length || !conds.length) return;
      // Font substitutions have different descenders (notably Firefox/Linux). Measure them rather
      // than assuming a fixed fraction of the point size; shift only named rows that would collide.
      const headerTop = unitRowY - Math.max(...leftUnits.map(mk => vertical(`(${mk.unit === 'kDa' ? 'kDa' : mk.unit === 'kb' ? 'kb' : 'bp'})`, mp).ascent));
      let cy = yTop, shift = 0;
      for (let k = conds.length - 1; k >= 0; k--) {
        const c = conds[k], cp = c.pt || pt, name = c.name || (P ? G.L('条件', 'Condition') : '');
        // A small optical gap scales with the larger label, also covering native-scale SVG hinting.
        if (name) shift = Math.max(shift, cy + vertical(name, cp).descent + 0.5 + Math.max(mp, cp) / 8 - headerTop);
        cy -= cp * 1.3;
      }
      yTop -= shift;
    };
    // the lane-name block is emitted by a function so the two orders share one implementation
    // `angle` is the angle actually used for shared labels; the slider reads it back via fig.angle
    let angle = 0;
    const drawLaneNames = () => {
      const names = vis.map(o => o.l.name || (P ? String((o.l.src != null ? o.l.src : o.i) + 1) : ''));
      if (!names.some(t => t.trim())) return;
      const chosen = labelAngle(st.labelAngle);
      const labels = vis.map((o, k) => {
        const own = G.NameText.style(o.l.nameStyle), size = own.pt || lp;
        const weight = weightOf(o.l.weight == null ? curWeight : o.l.weight);
        const metrics = nameMetrics(o.l.name ? o.l : { name: names[k] }, size, family, !!st.laneItalic, weight);
        return { own, size, metrics, weight };
      });
      const angle0 = chosen === 'auto' ? autoAngle(labels.map(l => l.metrics), pitch, lp, family) : +chosen;
      angle = angle0;
      const extraDescent = Math.max(0, ...labels.map(l => l.metrics.runs.some(r => r.script) ? l.metrics.descent - l.size * .2 : 0));
      const baseline = yTop - extraDescent;
      let hMax = lp, anyTilt = false, wideHorizontal = false, narrowTilt = false;
      vis.forEach((o, vi) => {
        const t = names[vi];
        if (!t.trim()) return;
        const extra = o.l.name ? '' : phStyle, src = o.l.src != null ? o.l.src : o.i;
        const { own, size, metrics, weight } = labels[vi], tw = metrics.width, x = X(o.i);
        const tilt = own.angle == null ? angle0 : own.angle === 'auto' ? autoAngle([metrics], pitch, size, family) : +own.angle;
        if (o.l.name && tilt === 0 && tw > pitch * 1.02) wideHorizontal = true;
        if (o.l.name && tilt !== 0 && pitch < size * 1.15) narrowTilt = true;
        const rad = tilt * Math.PI / 180, sn = Math.sin(rad), cs = Math.cos(rad);
        if (tilt === 0 || !o.l.name) {
          // placeholders stay horizontal: a rotated lone digit reads like a stray glyph
          // a column-wide invisible hit rect in preview makes clicking and group-dragging reliable on every lane
          const hitAsc = Math.max(size, metrics.ascent);
          const hx0 = Math.max(0, Math.min(x - tw / 2 + metrics.left, x - pitch * 0.45));
          const hx1 = Math.min(W, Math.max(x - tw / 2 + metrics.right, x + pitch * 0.45));
          const hit = P ? `<rect x="${f(hx0)}" y="${f(baseline - hitAsc)}" width="${f(Math.max(1, hx1 - hx0))}" height="${f(hitAsc + metrics.descent)}" fill="transparent"/>` : '';
          els.push(ed(`data-edit="lane" data-src="${src}"`, hit + (o.l.name ? nameTextEl(metrics, x, baseline, size, 'middle', extra, weight) : textEl(t, x, baseline, size, 'middle', extra))));
          grow(x - tw / 2 + metrics.left, baseline - hitAsc, x - tw / 2 + metrics.right, baseline + metrics.descent);
          hMax = Math.max(hMax, hitAsc);
        } else {
          anyTilt = true;
          // rotated text grows up-right from the lane centre; offset so the text's centre line sits on the lane
          const ox = x + size * .35 * sn, oy = baseline, hitAsc = Math.max(size, metrics.ascent);
          const bx0 = Math.max(0, x - pitch * 0.45), bx1 = Math.min(W, x + pitch * 0.45);
          const bh = Math.min(size * 0.8, hitAsc, Math.max(1, tw * sn + hitAsc * cs));
          const baseHit = P ? `<rect x="${f(bx0)}" y="${f(baseline - bh)}" width="${f(Math.max(1, bx1 - bx0))}" height="${f(bh)}" fill="transparent"/>` : '';
          const rotHit = P ? `<rect x="${f(metrics.left)}" y="${f(-hitAsc)}" width="${f(Math.max(0.5, metrics.right - metrics.left))}" height="${f(Math.max(0.5, hitAsc + metrics.descent))}" fill="transparent"/>` : '';
          els.push(ed(`data-edit="lane" data-src="${src}"`, baseHit + `<g transform="translate(${f(ox)},${f(oy)}) rotate(${-tilt})">${rotHit}${nameTextEl(metrics, 0, 0, size, 'start', extra, weight)}</g>`));
          hMax = Math.max(hMax, tw * sn + size * cs * .8, tw * sn + hitAsc * cs);
          const pts = [[metrics.left, -hitAsc], [metrics.right, -hitAsc], [metrics.right, metrics.descent], [metrics.left, metrics.descent]]
            .map(([xx, yy]) => [ox + xx * cs + yy * sn, oy - xx * sn + yy * cs]);
          pts.forEach(([gx, gy]) => grow(gx, gy, gx, gy));
        }
      });
      if (narrowTilt) overlap(G.L('泳道过窄：即使 90° 标签也会重叠，请减小字号或增大图宽', 'Lanes are too narrow: even 90° labels overlap; use a smaller font or a wider figure'));
      if (wideHorizontal) overlap(G.L('水平泳道标签可能重叠，请调节该泳道的角度、字号或图宽', 'Horizontal lane labels may overlap; adjust the lane angle, font size or figure width'));
      yTop = baseline - (anyTilt ? hMax + lp * .35 : Math.max(lp * 1.3, ...labels.map(l => Math.max(l.size, l.metrics.ascent) + l.size * 0.32)));
    };
    const drawConditions = () => {
      let condOverlap = false;
      for (let k = conds.length - 1; k >= 0; k--) {
        const c = conds[k], cp = c.pt || pt, cw = weightOf(c.weight == null ? curWeight : c.weight);
        let prevRight = -Infinity;
        vis.forEach(o => {
          const v = c.values[o.i], src = o.l.src != null ? o.l.src : o.i;
          // a wide invisible hit area makes each cell easy to click in the preview
          const hit = P ? `<rect x="${f(X(o.i) - Math.min(pitch, 20) * 0.45)}" y="${f(yTop - cp)}" width="${f(Math.min(pitch, 20) * 0.9)}" height="${f(cp * 1.25)}" fill="transparent"/>` : '';
          if (v) {
            els.push(ed(`data-edit="cond" data-r="${c.r}" data-src="${src}"`, hit + textEl(v, X(o.i), yTop, cp, 'middle', ` fill="${annotationColor(c.color)}"`, cw)));
            const w = measure(v, cp, cw), half = w / 2 + Math.max(0.4, cp * 0.06);
            grow(X(o.i) - w / 2, yTop - cp, X(o.i) + w / 2, yTop + cp * 0.25);
            if (X(o.i) - half < prevRight) condOverlap = true;
            prevRight = Math.max(prevRight, X(o.i) + half);
          }
          else if (P) els.push(ed(`data-edit="cond" data-r="${c.r}" data-src="${src}"`, hit + textEl('·', X(o.i), yTop, cp, 'middle', phStyle, cw)));
        });
        const nm = c.name || (P ? G.L('条件', 'Condition') : '');
        if (nm) {
          const nmW = measure(nm, cp, cw);
          els.push(ed(`data-edit="condname" data-r="${c.r}"`, textEl(nm, rowNameX, yTop, cp, 'end', c.name ? ` fill="${annotationColor(c.color)}"` : phStyle, cw)));
          grow(rowNameX - nmW, yTop - cp, 0, yTop);
          condLeftOcc.push({ y0: yTop - cp, y1: yTop + cp * 0.3, ext: Math.max(0, -(rowNameX - nmW)) });
        }
        yTop -= cp * 1.3;
      }
      if (condOverlap) overlap(G.L('条件行文字可能重叠：请缩短条件文字、减小字号或增大图宽', 'Condition row cells may overlap; shorten the labels, reduce font size or widen the figure'));
    };
    if (namesFirst) { drawLaneNames(); shiftConditionsForUnits(); drawConditions(); }
    else { shiftConditionsForUnits(); drawConditions(); drawLaneNames(); }
    // groups: line spanning lanes + shared text above
    const groups = (S.groups || []).filter(g => g.from != null && g.to != null && S.lanes[g.from] && S.lanes[g.to] &&
      Array.from({ length: Math.max(g.from, g.to) - Math.min(g.from, g.to) + 1 }, (_, d) => Math.min(g.from, g.to) + d).some(i => S.lanes[i] && !S.lanes[i].hidden));
    if (groups.length) {
      // a label wider than its line: wrap it to the line (default), shrink it (not below minFontPt),
      // or keep one line; whatever still sticks out is moved up a tier instead of overlapping
      const fit = st.groupFit || 'wrap', minPt = st.minFontPt || 5;
      const half = Math.min(pitch, W) * 0.42;
      const items = groups.map((g, k) => {
        const a = Math.min(g.from, g.to), b = Math.max(g.from, g.to);
        // one line piece per spliced segment: a group line must never bridge a splice gap
        const runs = [];
        gel.segs.forEach(sg => {
          const ins = (sg.lanes || []).filter(i => i >= a && i <= b && !S.lanes[i].hidden);
          if (ins.length) runs.push([X(ins[0]) - half, X(ins[ins.length - 1]) + half]);
        });
        if (!runs.length) return null;
        const x0 = runs[0][0], x1 = runs[runs.length - 1][1], cx = (x0 + x1) / 2;
        const gp = g.pt || pt, gw = weightOf(g.weight == null ? curWeight : g.weight), text = g.text || (P ? G.L('点击输入', 'Click to type') : '');
        let size = gp, lines = text ? String(text).split('\n') : [];
        const widest = () => Math.max(0, ...lines.map(t => measure(t, size, gw)));
        const room = Math.max(x1 - x0, gp * 2);
        if (g.text && widest() > room) {
          if (fit === 'wrap') lines = balancedWrap(g.text, size, room, family, gw);
          else if (fit === 'shrink') size = Math.max(Math.min(minPt, gp), gp * room / widest());
        }
        const tw = widest();
        // from the line up to the top of the text
        const h = lines.length ? size * 0.3 + (lines.length - 1) * size * LEAD + size : pt;
        return { g, k, runs, x0, x1, cx, size, gw, lines, tw, h, placeholder: !g.text, ext0: Math.min(x0, cx - tw / 2), ext1: Math.max(x1, cx + tw / 2) };
      }).filter(Boolean);
      // neighbouring groups' lines are 0.16 pitch apart by design: a small margin keeps them on one tier
      const tiers = groupTiers(items, pt * 0.25);
      const tierH = tiers.map(ts => Math.max(pt * 1.7, ...ts.map(o => o.h + pt * 0.4)));
      const base = yTop - pt * 0.15;
      const tierY = t => base - tierH.slice(0, t).reduce((s, v) => s + v, 0);
      items.forEach(o => {
        const y = tierY(o.tier);
        const col = annotationColor(o.g.color);
        o.runs.forEach(([r0, r1]) => {
          els.push(`<line x1="${f(r0)}" y1="${f(y)}" x2="${f(r1)}" y2="${f(y)}" stroke="${col}" stroke-width="${f(lw)}"/>`);
          if (st.groupTicks) {
            els.push(`<line x1="${f(r0)}" y1="${f(y)}" x2="${f(r0)}" y2="${f(y + pt * 0.35)}" stroke="${col}" stroke-width="${f(lw)}"/>`);
            els.push(`<line x1="${f(r1)}" y1="${f(y)}" x2="${f(r1)}" y2="${f(y + pt * 0.35)}" stroke="${col}" stroke-width="${f(lw)}"/>`);
          }
        });
        if (o.lines.length) {
          els.push(ed(`data-edit="group" data-k="${o.g.k != null ? o.g.k : o.k}"`, textLines(o.lines, o.cx, y - o.size * 0.3, o.size, 'middle', o.placeholder ? phStyle : ` fill="${col}"`, o.gw)));
          grow(o.cx - o.tw / 2, y - o.h, o.cx + o.tw / 2, y);
        }
        grow(o.x0, y - pt, o.x1, y);
      });
      yTop = tierY(tiers.length);
    }

    // ---- marker size labels (one column per marker; left/right of the gel) ----
    const tick = st.tickLenPt;
    const extent = { left: 0, right: 0 };   // how far labels already reach beyond the gel edge
    markers.forEach((mk, mi) => {
      const shown = shownBands(mk);
      // Hidden/out-of-crop labels still calibrate sizes, but must not reserve an invisible column.
      if(!shown.length)return;
      const side = sides[mi];
      const off = extent[side] ? extent[side] + 3 : 0;  // a second column on the same side sits further out
      let maxTw = 0;
      shown.forEach(b => {
        const col = annotationColor(b.color, annotationColor(mk.color));
        const attrs = `data-edit="marker" data-marker="${mk.src != null ? mk.src : mi}" data-band="${mk.bands.indexOf(b)}"`;
        const y = b.y * sc, label = G.Ladders.fmt(b.bp, mk.unit), mw = weightOf(mk.weight == null ? curWeight : mk.weight);
        const tw = measure(label, mp, mw); maxTw = Math.max(maxTw, tw);
        if (side === 'left') {
          if (!off) els.push(`<line x1="${f(-tick - 1)}" y1="${f(y)}" x2="${f(-1)}" y2="${f(y)}" stroke="${col}" stroke-width="${f(lw)}"/>`);
          els.push(ed(attrs, textEl(label, -tick - 2.5 - off, y + mp * 0.35, mp, 'end', ` fill="${col}"`, mw)));
          grow(-tick - 2.5 - off - tw, y - mp, 0, y + mp);
        } else {
          if (!off) els.push(`<line x1="${f(W + 1)}" y1="${f(y)}" x2="${f(W + 1 + tick)}" y2="${f(y)}" stroke="${col}" stroke-width="${f(lw)}"/>`);
          els.push(ed(attrs, textEl(label, W + tick + 2.5 + off, y + mp * 0.35, mp, 'start', ` fill="${col}"`, mw)));
          grow(W, y - mp, W + tick + 2.5 + off + tw, y + mp);
        }
      });
      for (let k = 1; k < shown.length; k++) if ((shown[k].y - shown[k - 1].y) * sc < mp * 0.95) {
        overlap(G.L('部分 Marker 标签间距过小会重叠，可点"精简标签"或手动取消勾选', 'Some marker labels are too close and overlap; click "Thin labels" or untick some')); break;
      }
      // the unit header is as wide as the unit actually in use: "(kDa)" is wider than "(bp)"
      const unitText = mk.unit !== 'auto' && mk.unit !== 'none' && !G.Ladders.isInlineUnit(mk.unit) ? `(${mk.unit === 'kb' || mk.unit === 'kb-inline' ? 'kb' : mk.unit === 'kDa' || mk.unit === 'kDa-inline' ? 'kDa' : 'bp'})` : '';
      const unitW = unitText ? measure(unitText, mp, weightOf(mk.weight == null ? curWeight : mk.weight)) : 0;
      if (unitText && shown.length) {
        const ux = side === 'left' ? -tick - 2.5 - off : W + tick + 2.5 + off;
        const uy = unitRowY;
        els.push(ed(`data-edit="marker" data-marker="${mk.src != null ? mk.src : mi}" data-band="-1"`, textEl(unitText, ux, uy, mp, side === 'left' ? 'end' : 'start', ` fill="${annotationColor(mk.color)}"`, weightOf(mk.weight == null ? curWeight : mk.weight))));
        grow(side === 'left' ? ux - unitW : ux, uy - mp * 1.2, side === 'left' ? 0 : ux + unitW, uy + mp * 0.3);
      }
      extent[side] = tick + 2.5 + off + Math.max(maxTw, unitW);
    });

    // ---- arrows (expected product): free side preferred, otherwise outside the marker labels ----
    const arrows = (S.arrows || []).filter(a => a.y != null);
    const defSide = !extent.right ? 'right' : !extent.left ? 'left' : 'right';
    const reach = { left: extent.left, right: extent.right };   // outermost edge reached so far, per side
    // what occupies each side at which heights, so a bracket only steps past things it would hit
    const occ = { left: [], right: [] };
    ['left', 'right'].forEach(sd => { if (extent[sd]) occ[sd].push({ y0: -Infinity, y1: Infinity, ext: extent[sd] }); });
    // band marks: an arrowhead, or a text symbol (* for a non-specific band, # for a degradation product)
    const SYM = { star: '*', hash: '#', dagger: '†' };
    arrows.forEach((a, k) => {
      const col = annotationColor(a.color);
      const y = a.y * sc, side = a.side || defSide, pt = a.pt || st.fontPt;   // this arrow's own size
      const s = pt * 0.75, label = a.label != null ? a.label : (a.text || '');
      const off = extent[side] ? extent[side] + 2 : 0;
      const attrs = `data-edit="arrow" data-k="${a.k != null ? a.k : k}"`;
      const glyph = SYM[a.sym];
      const gw = glyph ? measure(glyph, pt * 1.15, a.weight) : s * 1.3;   // width of the mark itself
      const tw = measure(label, pt, a.weight);
      // written out directly: textEl would read "*" as the start of italic markup and drop it
      const mark = (x, dir) => glyph
        ? `<text x="${f(x + dir * gw / 2)}" y="${f(y + pt * (a.sym === 'star' ? 0.62 : 0.4))}" font-size="${f(pt * 1.15)}" text-anchor="middle" fill="${col}"${weightAttr(a.weight)}>${esc(glyph)}</text>`
        : `<path d="M${f(x)},${f(y)} L${f(x + dir * s * 1.3)},${f(y - s * 0.6)} L${f(x + dir * s * 1.3)},${f(y + s * 0.6)} Z" fill="${col}"/>`;
      if (side === 'right') {
        const x = W + 1.5 + off;
        const hit = P ? `<rect x="${f(x - 1)}" y="${f(y - pt * 0.8)}" width="${f(gw + 4 + tw)}" height="${f(pt * 1.6)}" fill="transparent"/>` : '';
        els.push(ed(attrs, hit + mark(x, 1) + (label ? textEl(label, x + gw + 2, y + pt * 0.35, pt, 'start', ` fill="${col}"`, a.weight) : '')));
        grow(W, y - pt, x + gw + 2 + tw, y + pt);
        reach.right = Math.max(reach.right, 1.5 + off + gw + 2 + tw);
        occ.right.push({ y0: y - pt * 0.7, y1: y + pt * 0.7, ext: 1.5 + off + gw + 2 + tw });
      } else {
        const x = -1.5 - off;
        const hit = P ? `<rect x="${f(x - gw - 3 - tw)}" y="${f(y - pt * 0.8)}" width="${f(gw + 4 + tw)}" height="${f(pt * 1.6)}" fill="transparent"/>` : '';
        els.push(ed(attrs, hit + mark(x, -1) + (label ? textEl(label, x - gw - 2, y + pt * 0.35, pt, 'end', ` fill="${col}"`, a.weight) : '')));
        grow(x - gw - 2 - tw, y - pt, 0, y + pt);
        reach.left = Math.max(reach.left, 1.5 + off + gw + 2 + tw);
        occ.left.push({ y0: y - pt * 0.7, y1: y + pt * 0.7, ext: 1.5 + off + gw + 2 + tw });
      }
    });

    // ---- side brackets: a vertical bar spanning a size range (smear, (Ub)n, dimer …) ----
    const brackets = (S.brackets || []).filter(b => b.y2 > b.y1);
    brackets.forEach((b, k) => {
      const side = b.side || defSide, y1 = b.y1 * sc, y2 = b.y2 * sc, bp = b.pt || pt;
      const label = b.text || (P ? G.L('点击输入', 'Click to type') : '');
      const tw = label ? measure(label, bp, b.weight) : 0, tk = pt * 0.45;
      // clear of whatever already sits on that side at these heights (marker labels, arrows, brackets)
      let off = 2.5;
      occ[side].filter(o => !(y2 < o.y0 - pt * 0.3 || y1 > o.y1 + pt * 0.3)).forEach(o => { off = Math.max(off, o.ext + 2.5); });
      const dir = side === 'right' ? 1 : -1, xb = (side === 'right' ? W : 0) + dir * (off + tk);
      const attrs = `data-edit="bracket" data-k="${b.k != null ? b.k : k}"`;
      const path = `M${f(xb - dir * tk)},${f(y1)} L${f(xb)},${f(y1)} L${f(xb)},${f(y2)} L${f(xb - dir * tk)},${f(y2)}`;
      const ty = (y1 + y2) / 2 + bp * 0.35, tx = xb + dir * 2;
      const hit = P ? `<rect x="${f(Math.min(xb - dir * tk, tx + dir * tw) - 1)}" y="${f(y1 - 1)}" width="${f(tk + 2 + tw + 2)}" height="${f(y2 - y1 + 2)}" fill="transparent"/>` : '';
      els.push(ed(attrs, hit + `<path d="${path}" fill="none" stroke="${annotationColor(b.color)}" stroke-width="${f(lw)}"/>` +
        (label ? textEl(label, tx, ty, bp, side === 'right' ? 'start' : 'end', b.text ? ` fill="${annotationColor(b.color)}"` : phStyle, b.weight) : '')));
      const end = off + tk + 2 + tw;
      occ[side].push({ y0: y1, y1: y2, ext: end });
      if (side === 'right') { grow(W, y1, W + end, y2); reach.right = Math.max(reach.right, end); }
      else { grow(-end, y1, 0, y2); reach.left = Math.max(reach.left, end); }
    });

    // ---- region boxes on the gel, optionally enlarged beside/below the figure ----
    const darkBg = !!S.bright !== !!S.levels.invert;
    const boxCol = darkBg ? '#fff' : '#000';
    const boxes = (S.boxes || []);
    const pendingInsets = [];
    boxes.forEach((b, k) => {
      const idx = b.k != null ? b.k : k;
      const x0 = gel.map(b.x) * sc, x1 = gel.map(b.x + b.w, 'end') * sc, y0 = b.y * sc, y1 = (b.y + b.h) * sc;
      // a box that sits entirely inside a cut lane collapses when its edges map onto the same splice
      // point; skip it instead of drawing a 1 pt sliver on the neighbouring lane
      if (!(x1 - x0 > 0.01) || !(y1 - y0 > 0.01)) return;
      const bw = Math.max(1, x1 - x0), bh = Math.max(1, y1 - y0);
      const dash = b.dash !== false ? ` stroke-dasharray="${f(pt * 0.45)} ${f(pt * 0.3)}"` : '';
      const sw = f(Math.max(lw, 0.5));
      const attrs = `data-edit="box" data-k="${idx}"`;
      const label = b.text || '', bp = b.pt || pt;
      // the label sits just above the box in the box colour; a box at the top edge of the gel takes
      // it inside, so it never runs into the lane names or the +/− rows above the gel
      const inside = y0 - bp * 1.3 < 0, ly = inside ? y0 + bp * 1.05 : y0 - bp * 0.3, col = annotationColor(b.color, boxCol), lcol = col;
      const lx = inside ? x0 + bp * 0.3 : x0;
      const labelW = label ? measure(label, bp, b.weight) : 0;
      // in the preview only the frame is clickable, so clicks inside still reach the gel (arrow tool)
      const hitB = P ? `<rect x="${f(x0)}" y="${f(y0)}" width="${f(bw)}" height="${f(bh)}" fill="none" stroke="transparent" stroke-width="${f(pt * 0.9)}" pointer-events="stroke"/>` : '';
      els.push(ed(attrs, hitB + `<rect x="${f(x0)}" y="${f(y0)}" width="${f(bw)}" height="${f(bh)}" fill="none" stroke="${col}" stroke-width="${sw}"${dash}/>` +
        (label ? textEl(label, lx, ly, bp, 'start', ` fill="${lcol}"`, b.weight) : '')));
      if (label) grow(lx, ly - bp, lx + labelW, ly + bp * .3);
      const z = +b.zoom || 0;
      if (z >= 2) pendingInsets.push({ b, idx, x0, y0, bw, bh, z, sw, dash, label, bp, labelW });
    });

    /* ---- notes drawn inside the gel: free text and arrows placed by the user ----
     * Coordinates are crop-relative and independent of the lane splices for y; x goes through
     * gel.map so a note stays on its lane when another lane is cut. Arrow angle is the direction
     * its head points (0° = right, 90° = down); `len` is a fraction of the crop width. */
    const noteColor = n => annotationColor(n.color, darkBg ? '#fff' : '#000');
    (S.notes || []).forEach((n, k) => {
      const np = n.pt || pt, ang = Number.isFinite(+n.angle) ? +n.angle : 0, rad = ang * Math.PI / 180;
      const cs = Math.cos(rad), sn = Math.sin(rad), attrs = `data-edit="note" data-k="${n.k != null ? n.k : k}"`;
      // legacy arrow-only note (kept so old projects keep working)
      if (n.kind === 'arrow') {
        const lenFrac = Math.min(1, Math.max(0.01, Math.abs(+n.len || 0.12)));
        const len = Math.max(4, lenFrac * S.crop.w) * sc;
        const hx = gel.map(n.x) * sc, hy = n.y * sc;
        const hs = Math.max(1.4, np * 0.42), tailX = hx - cs * len, tailY = hy - sn * len;
        const bxk = hx - cs * hs * 1.5, byk = hy - sn * hs * 1.5;      // arrowhead base centre
        const w1x = bxk + sn * hs, w1y = byk - cs * hs, w2x = bxk - sn * hs, w2y = byk + cs * hs;
        els.push(ed(attrs, `<line x1="${f(tailX)}" y1="${f(tailY)}" x2="${f(bxk)}" y2="${f(byk)}" stroke="${noteColor(n)}" stroke-width="${f(Math.max(lw, 0.4))}"/>` +
          `<path d="M${f(hx)},${f(hy)} L${f(w1x)},${f(w1y)} L${f(w2x)},${f(w2y)} Z" fill="${noteColor(n)}"/>`));
        grow(tailX, tailY, tailX, tailY); grow(hx, hy, hx, hy);
        grow(w1x, w1y, w1x, w1y); grow(w2x, w2y, w2x, w2y);
        return;
      }
      const x = gel.map(n.x) * sc, y = n.y * sc;
      const raw = String(n.text || ''), text = raw || (P ? G.L('点击输入', 'Click to type') : '');
      const lines = text ? text.split('\n') : [];
      const v = vertical(lines[0] || 'x', np, n.weight), lh = np * LEAD;
      const tw = Math.max(0, ...lines.map(t => measure(t, np, n.weight)));
      const th = lines.length ? v.ascent + v.descent + (lines.length - 1) * lh : 0;
      const pad = (n.bg && n.bg !== 'none') || n.border ? np * 0.35 : 0;
      const bw = tw + pad * 2, bh = th + pad * 2;
      const align = n.align === 'left' ? 'left' : n.align === 'right' ? 'right' : 'center';
      const anchor = align === 'center' ? 'middle' : align === 'left' ? 'start' : 'end';
      const tx = align === 'center' ? 0 : align === 'left' ? -bw / 2 + pad : bw / 2 - pad;
      if (n.arrow) {
        const aa = Number.isFinite(+n.arrowAngle) ? +n.arrowAngle : -90, ar = aa * Math.PI / 180;
        const acs = Math.cos(ar), asn = Math.sin(ar);
        const arrowFrac = Math.min(1, Math.max(0.01, Math.abs(+n.arrowLen || 0.18)));
        const len = Math.max(np * 1.5, arrowFrac * S.crop.w) * sc;
        const hx = x + acs * len, hy = y + asn * len;
        const edgeX = Math.abs(acs) > 1e-6 && bw ? (bw / 2) / Math.abs(acs) : Infinity;
        const edgeY = Math.abs(asn) > 1e-6 && bh ? (bh / 2) / Math.abs(asn) : Infinity;
        const td = Math.min(edgeX, edgeY, len);
        const tailX = x + acs * td, tailY = y + asn * td;
        const hs = Math.max(1.4, np * 0.42), bxk = hx - acs * hs * 1.5, byk = hy - asn * hs * 1.5;
        const w1x = bxk + asn * hs, w1y = byk - acs * hs, w2x = bxk - asn * hs, w2y = byk + acs * hs;
        els.push(ed(attrs, `<line x1="${f(tailX)}" y1="${f(tailY)}" x2="${f(bxk)}" y2="${f(byk)}" stroke="${noteColor(n)}" stroke-width="${f(Math.max(lw, 0.4))}"/>` +
          `<path d="M${f(hx)},${f(hy)} L${f(w1x)},${f(w1y)} L${f(w2x)},${f(w2y)} Z" fill="${noteColor(n)}"/>`));
        grow(tailX, tailY, tailX, tailY); grow(hx, hy, hx, hy);
        grow(w1x, w1y, w1x, w1y); grow(w2x, w2y, w2x, w2y);
      }
      if (!lines.length) return;
      const col = annotationColor(n.color, n.bg === 'white' ? '#000' : darkBg ? '#fff' : '#000'), extra = raw ? ` fill="${col}"` : phStyle;
      let inner = '';
      if ((n.bg && n.bg !== 'none') || n.border) {
        inner += `<rect x="${f(-bw / 2)}" y="${f(-bh / 2)}" width="${f(bw)}" height="${f(bh)}" rx="${f(np * 0.15)}" fill="${n.bg === 'white' ? '#fff' : 'none'}"${n.border ? ` stroke="${col}" stroke-width="${f(Math.max(lw, 0.4))}"` : ''}/>`;
      }
      inner += textLines(lines, tx, -th / 2 + v.ascent + (lines.length - 1) * lh, np, anchor, extra, n.weight);
      els.push(ed(attrs, `<g transform="translate(${f(x)},${f(y)}) rotate(${f(ang)})">${inner}</g>`));
      if (bw) for (const [lx, ly] of [[-bw / 2, -bh / 2], [bw / 2, -bh / 2], [bw / 2, bh / 2], [-bw / 2, bh / 2]]) {
        const gx = x + lx * cs - ly * sn, gy = y + lx * sn + ly * cs;
        grow(gx, gy, gx, gy);
      }
    });

    /* ---- side text: stain / antibody / exposure, beside the gel or a line below it ----
     * `at` (0..1) moves the text along the gel edge: vertically for left/right, horizontally for
     * below. It is eased so the whole label stays on the gel, which also makes 0/0.5/1 read as
     * top/middle/bottom. Absent (every project written before this field) means centred.
     * `angle` is free: it defaults to -90 / 90 / 0 for left / right / below. The side labels are
     * pushed out by their rotated half-width, so any angle still starts outside the gel. */
    let belowY = Math.max(H, box.y1) + pt * 1.3;
    const alongGel = (t, len, span) => {
      const v = t.at;
      const want = v != null && v !== '' && Number.isFinite(+v) ? Math.min(1, Math.max(0, +v)) : 0.5;
      const half = span > 0 ? Math.min(0.5, len / span / 2) : 0;
      return half >= 0.5 ? 0.5 : half + want * (1 - 2 * half);
    };
    (S.labels || []).forEach((t, k) => {
      const text = t.text || (P ? G.L('点击输入文字', 'Click to type') : '');
      if (!text) return;
      const lp = t.pt || st.fontPt;   // this label's own size
      const attrs = `data-edit="label" data-k="${t.k != null ? t.k : k}"`, extra = t.text ? ` fill="${annotationColor(t.color)}"` : phStyle;
      const tw = measure(text, lp, t.weight), v = vertical(text, lp, t.weight);
      const defaultAngle = t.pos === 'right' ? 90 : t.pos === 'below' ? 0 : -90;
      const ang = t.angle != null && t.angle !== '' && Number.isFinite(+t.angle) ? Math.max(-180, Math.min(180, +t.angle)) : defaultAngle;
      const rad = ang * Math.PI / 180, cs = Math.cos(rad), sn = Math.sin(rad), vh = Math.max(v.ascent, v.descent);
      const hw = tw / 2 * Math.abs(cs) + vh * Math.abs(sn);   // rotated half-width
      const hh = tw / 2 * Math.abs(sn) + vh * Math.abs(cs);   // rotated half-height
      let x, y;
      if (t.pos === 'below') { x = W * alongGel(t, hw * 2, W); y = belowY + v.ascent * Math.abs(cs) + tw / 2 * Math.abs(sn); }
      else if (t.pos === 'right') { x = box.x1 + lp * 0.45 + hw; y = H * alongGel(t, hh * 2, H); }
      else { x = box.x0 - lp * 0.45 - hw; y = H * alongGel(t, hh * 2, H); }
      els.push(ed(attrs, `<g transform="translate(${f(x)},${f(y)}) rotate(${f(ang)})">${textEl(text, 0, 0, lp, 'middle', extra, t.weight)}</g>`));
      let lx0 = Infinity, ly0 = Infinity, lx1 = -Infinity, ly1 = -Infinity;
      for (const [lx, ly] of [[-tw / 2, -v.ascent], [tw / 2, -v.ascent], [tw / 2, v.descent], [-tw / 2, v.descent]]) {
        const gx = x + lx * cs - ly * sn, gy = y + lx * sn + ly * cs;
        lx0 = Math.min(lx0, gx); ly0 = Math.min(ly0, gy);
        lx1 = Math.max(lx1, gx); ly1 = Math.max(ly1, gy);
        grow(gx, gy, gx, gy);
      }
      if (t.pos === 'right' && lx1 > W) occ.right.push({ y0: ly0, y1: ly1, ext: lx1 - W });
      else if (t.pos !== 'below' && lx0 < 0) occ.left.push({ y0: ly0, y1: ly1, ext: -lx0 });
      if (t.pos === 'below' && Math.abs(ang) < 1) belowY += lp * 1.3;
      else if (t.pos === 'below') belowY += hh * 2 + lp * 0.3;
    });

    // ---- enlarged region insets (right / bottom / left, plus optional manual pt offset) ----
    if (pendingInsets.length) {
      const bottomBaseY = Math.max(H, box.y1);
      let prevRightBottom = null, prevLeftBottom = null;
      const bottomRows = [];
      pendingInsets.forEach(({ b, idx, x0, y0, bw, bh, z, sw, dash, label, bp, labelW }) => {
        // enlarged copy of the boxed region from the same raster (no resampling in the file: the viewer
        // scales it), framed the same way and carrying the same label
        let iw = bw * z, ih = bh * z;
        const maxH = Math.max(H, pt * 6);
        if (ih > maxH) { iw *= maxH / ih; ih = maxH; }
        const pos = insetPos(b.insetPos);
        const unitW = Math.max(iw, labelW);
        const labelH = label ? bp * 1.3 : 0;
        let baseX, baseY;
        if (pos === 'bottom') {
          const gapX = pt * 1.6, gapY = pt * 1.2, spanW = Math.max(W, unitW);
          const wantX = Math.max(0, Math.min(x0, spanW - unitW));
          let rowIdx = 0, chosenX = wantX;
          while (true) {
            const row = bottomRows[rowIdx] || (bottomRows[rowIdx] = { items: [], maxTotalH: 0 });
            const hits = x => row.items.some(it => !(x + unitW + gapX <= it.x || x >= it.x + it.w + gapX));
            if (!hits(wantX)) { chosenX = wantX; break; }
            const cands = [0, ...row.items.map(it => it.x + it.w + gapX)]
              .filter(x => x >= 0 && x + unitW <= spanW + 0.01 && !hits(x))
              .sort((a, q) => Math.abs(a - wantX) - Math.abs(q - wantX));
            if (cands.length) { chosenX = cands[0]; break; }
            rowIdx++;
          }
          let rowTop = bottomBaseY + gapY;
          for (let r = 0; r < rowIdx; r++) rowTop += bottomRows[r].maxTotalH + gapY;
          baseX = chosenX; baseY = rowTop + labelH;
          bottomRows[rowIdx].items.push({ x: chosenX, w: unitW });
          bottomRows[rowIdx].maxTotalH = Math.max(bottomRows[rowIdx].maxTotalH, labelH + ih);
        } else if (pos === 'left') {
          const stackGap = Math.max(pt * 1.2, label ? bp * 0.35 : 0);
          const minY = prevLeftBottom == null ? 0 : prevLeftBottom + labelH + stackGap;
          const iy0 = Math.max(minY, Math.min(y0, Math.max(0, H - ih)));
          const topY = iy0 - (label ? bp * 1.4 : 0);
          let clear = 0;
          occ.left.concat(condLeftOcc).filter(o => !(iy0 + ih < o.y0 - pt || topY > o.y1 + pt)).forEach(o => { clear = Math.max(clear, o.ext); });
          baseX = -clear - pt * 1.2 - unitW; baseY = iy0;
          prevLeftBottom = iy0 + ih;
        } else {
          const stackGap = Math.max(pt * 1.2, label ? bp * 0.35 : 0);
          const minY = prevRightBottom == null ? 0 : prevRightBottom + labelH + stackGap;
          const iy0 = Math.max(minY, Math.min(y0, Math.max(0, H - ih)));
          const topY = iy0 - (label ? bp * 1.4 : 0);
          let clear = 0;
          occ.right.filter(o => !(iy0 + ih < o.y0 - pt || topY > o.y1 + pt)).forEach(o => { clear = Math.max(clear, o.ext); });
          baseX = W + clear + pt * 1.2; baseY = iy0;
          prevRightBottom = iy0 + ih;
        }
        // Keep old/hand-edited offsets within a sane range so the viewBox cannot balloon indefinitely.
        const dx = clampInsetOffset(b.insetDx, W, H);
        const dy = clampInsetOffset(b.insetDy, W, H);
        const ix = baseX + dx, iy = baseY + dy;
        const insetCol = annotationColor(b.color);
        const hitTop = label ? bp * 1.15 : 0;
        const hitI = P ? `<rect data-inset-hit="1" x="${f(ix)}" y="${f(iy - hitTop)}" width="${f(unitW)}" height="${f(ih + hitTop)}" fill="transparent"/>` : '';
        els.push(ed(`data-edit="box" data-inset="1" data-k="${idx}"`,
          `<svg x="${f(ix)}" y="${f(iy)}" width="${f(iw)}" height="${f(ih)}" viewBox="${f(x0)} ${f(y0)} ${f(bw)} ${f(bh)}" preserveAspectRatio="none" overflow="hidden">` +
          `<image x="0" y="0" width="${f(W)}" height="${f(H)}" preserveAspectRatio="none" href="${imgHref}" xlink:href="${imgHref}"/></svg>` +
          `<rect x="${f(ix)}" y="${f(iy)}" width="${f(iw)}" height="${f(ih)}" fill="none" stroke="${insetCol}" stroke-width="${sw}"${dash}/>` +
          (label ? textEl(label, ix, iy - bp * 0.3, bp, 'start', ` fill="${insetCol}"`, b.weight) : '') +
          hitI));
        grow(ix, iy - (label ? bp * 1.3 : 0), ix + unitW, iy + ih);
      });
    }

    // panel letter
    if (st.panelLetter) {
      const px = box.x0 - 2, py = box.y0 - 1;
      els.push(textEl(st.panelLetter, px, py + st.panelPt, st.panelPt, 'end', '', 700));
      grow(px - measure(st.panelLetter, st.panelPt, 700), py, px, py + st.panelPt);
    }

    const m = 2;
    const vx = box.x0 - m, vy = box.y0 - m, vw = box.x1 - box.x0 + 2 * m, vh = box.y1 - box.y0 + 2 * m;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
      `width="${f(vw / MM)}mm" height="${f(vh / MM)}mm" viewBox="${f(vx)} ${f(vy)} ${f(vw)} ${f(vh)}" ` +
      `font-family="${esc(FONT)}" fill="#000">` +
      `<rect x="${f(vx)}" y="${f(vy)}" width="${f(vw)}" height="${f(vh)}" fill="#fff"/>` +
      els.join('') + `</svg>`;
    return { svg, w: vw, h: vh, angle, warnings, overlaps, scale: sc, vx, vy, gelW: W, gelH: H, minPt: usedMin === Infinity ? pt : usedMin, fontFamily: family };
  }

  const insetPos = v => v === 'bottom' || v === 'left' ? v : 'right';
  function insetOffsetLimit(W, H) { return Math.max(120, Math.max(W, H) * 1.2); }
  function clampInsetOffset(v, W, H) {
    const n = Number.isFinite(+v) ? +v : 0, lim = insetOffsetLimit(W, H);
    return Math.max(-lim, Math.min(lim, n));
  }

  G.Render = { build, composeGel, gelGeometry, insetOffsetLimit, clampInsetOffset, measure: measureText, wrapText, MM, laneBounds, fontName, fontStack, labelAngle, insetPos, annotationColor, fontNames: Object.freeze(Object.keys(FONTS)) };
})(window);

/* Export: PNG (DPI + sRGB + embedded processing summary), TIFF (LZW), SVG, uncropped figure-matched
 * image, untouched original data, JSON processing log. */
(function (G) {
  'use strict';

  function download(blob, name) {
    // phones hand the file over differently (long-press save, share sheet): see mobile.js
    if (G.Export && typeof G.Export.deliver === 'function' && G.Export.deliver(blob, name)) return;
    saveAs(blob, name);
  }
  function saveAs(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  // ---- PNG chunks ----
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(bytes) { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  function chunk(type, data) {
    const out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer);
    dv.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  }
  const latin1 = s => Uint8Array.from(String(s), ch => { const c = ch.charCodeAt(0); return c < 256 ? c : 63; });
  // iTXt keeps UTF-8 (Chinese lane names survive)
  function itxt(key, text) {
    const k = latin1(key), t = new TextEncoder().encode(text);
    const d = new Uint8Array(k.length + 5 + t.length);
    d.set(k, 0); d.set(t, k.length + 5);   // keyword\0, compression flag 0, method 0, empty lang\0, empty translated\0
    return chunk('iTXt', d);
  }
  /* Insert pHYs (dpi), sRGB and text metadata right after IHDR. dpi is the pixel density of THIS
   * raster (text and lines really are rendered at it); the gel's own effective dpi is written as
   * text and checked before export, never passed off as the raster density.
   * Every other encoder chunk is copied through except source/colour metadata, which must not travel
   * into an exported figure: WebKit adds an eXIf block carrying the canvas' origin, and iCCP/gAMA
   * would contradict the sRGB we declare. Pass dpi 0 to clean a picture without decorating it (the
   * PowerPoint media file is used as-is, at the canvas' own size). */
  async function pngDecorate(blob, dpi, texts) {
    const src = new Uint8Array(await blob.arrayBuffer());
    const parts = [];
    if (dpi) {
      const ppm = Math.round(dpi / 0.0254), ph = new Uint8Array(9), dv = new DataView(ph.buffer);
      dv.setUint32(0, ppm); dv.setUint32(4, ppm); ph[8] = 1;
      parts.push(chunk('pHYs', ph), chunk('sRGB', Uint8Array.of(0)));
    }
    Object.entries(texts || {}).forEach(([k, v]) => parts.push(itxt(k, v)));
    // copy the encoder's chunks, dropping the ones we replace (each may appear only once; iCCP and
    // sRGB are mutually exclusive), the source metadata WebKit adds (eXIf) and any text the encoder
    // wrote, and inserting ours right after IHDR
    const keep = [src.subarray(0, 33)];
    for (let p = 33; p + 8 <= src.length;) {
      const len = ((src[p] << 24) | (src[p + 1] << 16) | (src[p + 2] << 8) | src[p + 3]) >>> 0;
      const type = String.fromCharCode(src[p + 4], src[p + 5], src[p + 6], src[p + 7]);
      if (!['pHYs', 'sRGB', 'iCCP', 'gAMA', 'cHRM', 'eXIf', 'tEXt', 'iTXt', 'zTXt'].includes(type)) keep.push(src.subarray(p, p + 12 + len));
      p += 12 + len;
    }
    return new Blob([keep[0], ...parts, ...keep.slice(1)], { type: 'image/png' });
  }

  function unescapeXml(s) {
    return s.replace(/&(amp|quot|apos|lt|gt);/g, (_, k) => ({ amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' }[k]));
  }
  function loadImageSrc(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = async () => {
        try {
          if (typeof img.decode === 'function') await img.decode().catch(() => {});
          resolve(img);
        } catch (err) { reject(err); }
      };
      img.onerror = () => reject(new Error(G.L('SVG 栅格化失败', 'Could not rasterise the SVG')));
      img.src = src;
    });
  }
  function loadSvgBlob(svgText) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' }));
      img.onload = async () => {
        try {
          if (typeof img.decode === 'function') await img.decode().catch(() => {});
          resolve({ img, revoke: () => URL.revokeObjectURL(url) });
        } catch (err) {
          URL.revokeObjectURL(url);
          reject(err);
        }
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(G.L('SVG 栅格化失败', 'Could not rasterise the SVG'))); };
      img.src = url;
    });
  }
  /* Safari/WebKit can paint an SVG Blob onto a canvas before finishing the async decode of
   * embedded <image href="data:..."> elements, leaving only vector annotations on a blank white
   * canvas (affecting both PNG and TIFF exports). Firefox also stalls on multi-megabyte data:
   * attributes in SVG XML. Strip <image> payloads before parsing, composite the rasters directly
   * onto the export canvas (reusing App._lastGel.canvas when it matches, or decoding a standalone
   * <img> otherwise), and draw only the lightweight pure-vector annotation SVG on top. */
  function splitSvgRasters(svg, wPt, hPt) {
    const rawSources = [];
    const lite = String(svg).replace(/<image\b([^>]*)>/g, (full, rawAttrs) => {
      const selfClose = rawAttrs.endsWith('/');
      const attrs = selfClose ? rawAttrs.slice(0, -1) : rawAttrs;
      let href = '';
      const rest = attrs.replace(/\s+(?:xlink:)?href\s*=\s*(?:"([^"]*)"|'([^']*)')/g, (_, dq, sq) => {
        if (!href) {
          const val = dq != null ? dq : sq;
          href = val.includes('&') ? unescapeXml(val) : val;
        }
        return '';
      });
      if (!href) return full;
      const idx = rawSources.length;
      rawSources.push(href);
      return `<image data-gf-raster="${idx}"${rest}${selfClose ? '/' : ''}>`;
    });
    if (!rawSources.length) return { steps: [{ kind: 'vector', svg }], rasters: [], viewBox: null, rootPar: '' };

    const doc = new DOMParser().parseFromString(lite, 'image/svg+xml');
    const root = doc.documentElement;
    if (!root || doc.querySelector('parsererror')) return { steps: [{ kind: 'vector', svg }], rasters: [], viewBox: null, rootPar: '' };

    const num = (el, k, def = 0) => {
      const v = el.getAttribute(k);
      if (v == null || v === '') return def;
      const n = parseFloat(v);
      return Number.isFinite(n) ? n : def;
    };
    const parseVB = (el, fw, fh) => {
      const vb = (el.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
      return vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0
        ? { x: vb[0], y: vb[1], w: vb[2], h: vb[3] }
        : { x: 0, y: 0, w: fw, h: fh };
    };
    const viewBox = parseVB(root, wPt, hPt);
    const rootPar = (root.getAttribute('preserveAspectRatio') || '').trim();
    const rasterByEl = new Map();
    let validRasters = 0;

    for (const imgEl of Array.from(root.querySelectorAll('image[data-gf-raster]'))) {
      const idx = +imgEl.getAttribute('data-gf-raster');
      const src = rawSources[idx];
      let p = imgEl.parentElement, nestedSvg = null, ok = true;
      while (p && p !== root) {
        const tag = p.localName;
        if (p.hasAttribute('transform') || tag === 'defs' || tag === 'clipPath' || tag === 'mask' || tag === 'pattern') { ok = false; break; }
        if (tag === 'svg') {
          if (nestedSvg) { ok = false; break; }
          nestedSvg = p;
        }
        p = p.parentElement;
      }
      if (!ok || imgEl.hasAttribute('transform')) {
        imgEl.removeAttribute('data-gf-raster');
        imgEl.setAttribute('href', src);
        imgEl.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', src);
        continue;
      }
      const rx = num(imgEl, 'x', 0), ry = num(imgEl, 'y', 0), rw = num(imgEl, 'width', 0), rh = num(imgEl, 'height', 0);
      const par = (imgEl.getAttribute('preserveAspectRatio') || '').trim();
      if (!(rw > 0 && rh > 0)) { rasterByEl.set(imgEl, null); continue; }
      if (nestedSvg) {
        const nx = num(nestedSvg, 'x', 0), ny = num(nestedSvg, 'y', 0), nw = num(nestedSvg, 'width', 0), nh = num(nestedSvg, 'height', 0);
        const nvb = parseVB(nestedSvg, nw, nh);
        const r = nw > 0 && nh > 0 ? { src, rx, ry, rw, rh, par, clip: { x: nx, y: ny, w: nw, h: nh, vb: nvb } } : null;
        if (r) validRasters++;
        rasterByEl.set(nestedSvg.children.length === 1 ? nestedSvg : imgEl, r);
      } else {
        validRasters++;
        rasterByEl.set(imgEl, { src, rx, ry, rw, rh, par, clip: null });
      }
    }

    if (!validRasters) return { steps: [{ kind: 'vector', svg }], rasters: [], viewBox: null, rootPar: '' };

    // Drop the full-bleed white background <rect> at the start of root <svg> so pure-vector
    // overlay layers stay transparent over composited gel rasters (svgToCanvas paints #fff first).
    for (const ch of Array.from(root.children)) {
      if (ch.localName === 'defs') continue;
      if (ch.localName === 'rect') {
        const fill = (ch.getAttribute('fill') || '').trim().toLowerCase();
        const stroke = (ch.getAttribute('stroke') || 'none').trim().toLowerCase();
        if ((fill === '#fff' || fill === '#ffffff' || fill === 'white') && stroke === 'none') {
          const bx = num(ch, 'x', 0), by = num(ch, 'y', 0), bw = num(ch, 'width', 0), bh = num(ch, 'height', 0);
          if (Math.abs(bx - viewBox.x) <= 0.5 && Math.abs(by - viewBox.y) <= 0.5 && Math.abs(bw - viewBox.w) <= 1 && Math.abs(bh - viewBox.h) <= 1) {
            ch.remove();
          }
        }
      }
      break;
    }

    // Partition into document-ordered raster and pure-vector steps so an enlarged inset dragged
    // over earlier vector annotations occludes them while keeping its own frame/label crisp on top,
    // without ever embedding an <image> inside any rasterised SVG Blob.
    const hasRasterDesc = new Set();
    for (const el of rasterByEl.keys()) {
      let cur = el.parentElement;
      while (cur && cur !== root) { hasRasterDesc.add(cur); cur = cur.parentElement; }
    }
    const defsNodes = Array.from(root.children).filter(ch => ch.localName === 'defs');
    const serializer = new XMLSerializer();
    const steps = [], rasters = [];
    let vecNodes = [];
    const flushVector = () => {
      if (!vecNodes.length) return;
      const shell = root.cloneNode(false);
      for (const d of defsNodes) shell.appendChild(d.cloneNode(true));
      for (const n of vecNodes) shell.appendChild(n);
      vecNodes = [];
      steps.push({ kind: 'vector', svg: serializer.serializeToString(shell) });
    };
    const wrapInChain = (leaf, chain) => {
      let cur = leaf;
      for (let i = chain.length - 1; i >= 0; i--) {
        const w = chain[i].cloneNode(false);
        w.appendChild(cur);
        cur = w;
      }
      return cur;
    };
    const walk = (node, chain) => {
      if (node.localName === 'defs') return;
      if (rasterByEl.has(node)) {
        flushVector();
        const r = rasterByEl.get(node);
        if (r) { rasters.push(r); steps.push({ kind: 'raster', raster: r }); }
        return;
      }
      if (!hasRasterDesc.has(node)) {
        vecNodes.push(wrapInChain(node.cloneNode(true), chain));
        return;
      }
      const next = chain.concat(node);
      for (const sub of Array.from(node.children)) walk(sub, next);
    };
    for (const ch of Array.from(root.children)) walk(ch, []);
    flushVector();

    return { steps, rasters, viewBox, rootPar };
  }

  async function svgToCanvas(svg, wPt, hPt, dpi) {
    const scale = dpi / 72;
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(wPt * scale));
    c.height = Math.max(1, Math.round(hPt * scale));
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error(G.L('浏览器无法分配导出画布，请降低分辨率后重试', 'Could not allocate export canvas; try a lower DPI'));
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.imageSmoothingQuality = 'high';

    const { steps, rasters, viewBox, rootPar } = splitSvgRasters(svg, wPt, hPt);

    let sx = 1, sy = 1, ox = 0, oy = 0;
    const resolved = new Map();
    if (rasters.length && viewBox) {
      if (rootPar === 'none') {
        sx = c.width / viewBox.w; sy = c.height / viewBox.h;
        ox = -viewBox.x * sx; oy = -viewBox.y * sy;
      } else {
        const s = Math.min(c.width / viewBox.w, c.height / viewBox.h);
        sx = s; sy = s;
        ox = (c.width - viewBox.w * s) / 2 - viewBox.x * s;
        oy = (c.height - viewBox.h * s) / 2 - viewBox.y * s;
      }

      const liveCanvas = G.App && G.App._lastGel && G.App._lastGel.canvas;
      const liveHref = G.App && G.App._gelHref;
      for (const r of rasters) {
        if (resolved.has(r.src)) continue;
        if (liveCanvas && liveCanvas.width > 0 && liveCanvas.height > 0 && liveHref && r.src === liveHref) {
          resolved.set(r.src, { el: liveCanvas, w: liveCanvas.width, h: liveCanvas.height });
        } else {
          const im = await loadImageSrc(r.src);
          resolved.set(r.src, { el: im, w: im.naturalWidth || im.width, h: im.naturalHeight || im.height });
        }
      }
    }

    const drawRaster = r => {
      const bmp = resolved.get(r.src);
      if (!bmp || !(bmp.w > 0 && bmp.h > 0)) return;
      if (r.clip) {
        const cl = r.clip, vb = cl.vb;
        const cx = ox + cl.x * sx, cy = oy + cl.y * sy, cw = cl.w * sx, ch = cl.h * sy;
        const vx0 = Math.max(r.rx, vb.x), vy0 = Math.max(r.ry, vb.y);
        const vx1 = Math.min(r.rx + r.rw, vb.x + vb.w), vy1 = Math.min(r.ry + r.rh, vb.y + vb.h);
        if (vx1 <= vx0 || vy1 <= vy0) return;
        const sX = ((vx0 - r.rx) / r.rw) * bmp.w, sY = ((vy0 - r.ry) / r.rh) * bmp.h;
        const sW = ((vx1 - vx0) / r.rw) * bmp.w, sH = ((vy1 - vy0) / r.rh) * bmp.h;
        const dX = cx + ((vx0 - vb.x) / vb.w) * cw, dY = cy + ((vy0 - vb.y) / vb.h) * ch;
        const dW = ((vx1 - vx0) / vb.w) * cw, dH = ((vy1 - vy0) / vb.h) * ch;
        ctx.drawImage(bmp.el, sX, sY, sW, sH, dX, dY, dW, dH);
      } else {
        let dx = ox + r.rx * sx, dy = oy + r.ry * sy, dw = r.rw * sx, dh = r.rh * sy;
        if (r.par !== 'none') {
          const fit = Math.min(dw / bmp.w, dh / bmp.h);
          const fw = bmp.w * fit, fh = bmp.h * fit;
          dx += (dw - fw) / 2; dy += (dh - fh) / 2; dw = fw; dh = fh;
        }
        ctx.drawImage(bmp.el, 0, 0, bmp.w, bmp.h, dx, dy, dw, dh);
      }
    };

    for (const step of steps) {
      if (step.kind === 'raster') {
        drawRaster(step.raster);
      } else {
        const { img, revoke } = await loadSvgBlob(step.svg);
        try {
          ctx.drawImage(img, 0, 0, c.width, c.height);
        } finally {
          revoke();
        }
      }
    }
    return c;
  }

  // minimal summary embedded in exported rasters: the figure carries its own audit trail
  function summaryText(S) {
    const A = G.App, k = A.clipStats();
    const range = A.laneRange();
    const inRange = i => !range || (i >= range[0] && i <= range[1]);
    return JSON.stringify({
      tool: 'GelFigure ' + A.VERSION, source: S.file.name, sha256: S.file.sha256,
      figureFont: G.Render.fontName(S.style.fontFamily),
      rotationDeg: S.rotation, orientation: S.orient || null, display: A.displayInfo(), levels: A.displayLevels(S), effectiveGelDpi: Math.round(A.effectiveDpi()),
      sensorSaturatedFrac: A.isColour(S) ? null : +k.sensorFrac.toFixed(5), levelClippedFrac: +A.bandClipFrac().toFixed(5),
      splicedLanes: S.lanes.map((l, i) => (l.hidden && inRange(i) ? i + 1 : null)).filter(v => v != null),
      disclosure: legendHints(S).join(' ')
    });
  }

  async function exportPNG(svg, wPt, hPt, dpi, name, S) {
    const c = await svgToCanvas(svg, wPt, hPt, dpi);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    if (!blob) throw new Error(G.L('导出图片分辨率过大，浏览器无法生成 PNG，请改用 300 dpi 或减小图宽后重试', 'Image is too large for this browser to encode as PNG; try 300 dpi or a narrower figure width'));
    download(await pngDecorate(blob, dpi, S ? { Software: 'GelFigure ' + G.App.VERSION, Description: summaryText(S) } : {}), name);
  }

  // ---- TIFF (8-bit grayscale or interleaved RGB, LZW, with resolution) ----
  function lzwEncode(bytes) {
    const out = []; let acc = 0, nacc = 0, width = 9;
    const emit = c => { acc = (acc << width) | c; nacc += width; while (nacc >= 8) { out.push((acc >>> (nacc - 8)) & 255); nacc -= 8; } acc &= (1 << nacc) - 1; };
    let dict = new Map(), next = 258;
    emit(256);
    let w = bytes[0];
    for (let i = 1; i < bytes.length; i++) {
      const c = bytes[i], key = w * 256 + c;
      const hit = dict.get(key);
      if (hit !== undefined) { w = hit; continue; }
      emit(w);
      dict.set(key, next++);
      if (next > (1 << width) - 1 && width < 12) width++;
      if (next >= 4094) { emit(256); dict = new Map(); next = 258; width = 9; }
      w = c;
    }
    // the reader adds a table entry for this last code before it reads the end code, so the end code
    // must already use the wider code if that entry crosses a width boundary (as libtiff does)
    emit(w);
    if (bytes.length > 1 && ++next > (1 << width) - 1 && width < 12) width++;
    emit(257);
    if (nacc) out.push((acc << (8 - nacc)) & 255);
    return Uint8Array.from(out);
  }
  // one strip per ~64 KB of pixels keeps every LZW stream small and readers happy
  function encodeTiff(data, w, h, dpi, desc, channels) {
    const stride = w * channels;
    const rps = Math.max(1, Math.floor(65536 / stride)), nStrips = Math.ceil(h / rps);
    const strips = [];
    for (let s = 0; s < nStrips; s++) strips.push(lzwEncode(data.subarray(s * rps * stride, Math.min(h, (s + 1) * rps) * stride)));
    // TIFF ASCII fields are 7-bit: the summary is JSON, so other characters (γ, ≈, Chinese file
    // names) are written as \u escapes and nothing is lost
    const ascii = s => String(s).replace(/[^\x00-\x7f]/g, ch => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'));
    const d = latin1(ascii(desc || '')), sw = latin1('GelFigure ' + G.App.VERSION);
    const tags = 14;
    let off = 8 + 2 + tags * 12 + 4;
    const resOff = off; off += 16;
    const bitsOff = off; if (channels === 3) off += 6;
    const soOff = off; off += 4 * nStrips;
    const sbOff = off; off += 4 * nStrips;
    const descOff = off; off += d.length + 1;
    const swOff = off; off += sw.length + 1;
    const dataOff = off;
    const total = dataOff + strips.reduce((n, s) => n + s.length, 0);
    const buf = new ArrayBuffer(total), dv = new DataView(buf), u8 = new Uint8Array(buf);
    dv.setUint16(0, 0x4949); dv.setUint16(2, 42, true); dv.setUint32(4, 8, true);
    let p = 8; dv.setUint16(p, tags, true); p += 2;
    const tag = (t, type, count, val) => { dv.setUint16(p, t, true); dv.setUint16(p + 2, type, true); dv.setUint32(p + 4, count, true); if (type === 3 && count === 1) dv.setUint16(p + 8, val, true); else dv.setUint32(p + 8, val, true); p += 12; };
    tag(256, 4, 1, w); tag(257, 4, 1, h); tag(258, 3, channels, channels === 3 ? bitsOff : 8); tag(259, 3, 1, 5); tag(262, 3, 1, channels === 3 ? 2 : 1);
    tag(270, 2, d.length + 1, descOff);
    tag(273, 4, nStrips, nStrips === 1 ? dataOff : soOff);
    tag(277, 3, 1, channels); tag(278, 4, 1, rps);
    tag(279, 4, nStrips, nStrips === 1 ? strips[0].length : sbOff);
    tag(282, 5, 1, resOff); tag(283, 5, 1, resOff + 8); tag(296, 3, 1, 2);
    tag(305, 2, sw.length + 1, swOff);
    dv.setUint32(p, 0, true);
    dv.setUint32(resOff, dpi, true); dv.setUint32(resOff + 4, 1, true); dv.setUint32(resOff + 8, dpi, true); dv.setUint32(resOff + 12, 1, true);
    if (channels === 3) for (let i = 0; i < 3; i++) dv.setUint16(bitsOff + i * 2, 8, true);
    u8.set(d, descOff); u8.set(sw, swOff);
    let q = dataOff;
    strips.forEach((s, i) => { if (nStrips > 1) { dv.setUint32(soOff + 4 * i, q, true); dv.setUint32(sbOff + 4 * i, s.length, true); } u8.set(s, q); q += s.length; });
    return buf;
  }
  const encodeTiffGray = (data, w, h, dpi, desc) => encodeTiff(data, w, h, dpi, desc, 1);
  const encodeTiffRGB = (data, w, h, dpi, desc) => encodeTiff(data, w, h, dpi, desc, 3);
  async function exportTIFF(svg, wPt, hPt, dpi, name, S) {
    const c = await svgToCanvas(svg, wPt, hPt, dpi);
    const id = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, n = c.width * c.height;
    // A grayscale gel can still have red vector annotations. Inspect the rendered figure so TIFF
    // keeps their colour, while figures containing only gray pixels retain the compact gray writer.
    let colour = G.App.isColour(S);
    for(let i=0;!colour&&i<n;i++)if(id[i*4]!==id[i*4+1]||id[i*4+1]!==id[i*4+2])colour=true;
    const g = new Uint8Array(n * (colour ? 3 : 1));
    for (let i = 0; i < n; i++) {
      if (colour) { g[i * 3] = id[i * 4]; g[i * 3 + 1] = id[i * 4 + 1]; g[i * 3 + 2] = id[i * 4 + 2]; }
      else g[i] = Math.round(0.299 * id[i * 4] + 0.587 * id[i * 4 + 1] + 0.114 * id[i * 4 + 2]);
    }
    download(new Blob([(colour ? encodeTiffRGB : encodeTiffGray)(g, c.width, c.height, dpi, summaryText(S))], { type: 'image/tiff' }), name);
  }

  function exportSVG(svg, name) {
    download(new Blob(['<?xml version="1.0" encoding="UTF-8"?>\n' + svg], { type: 'image/svg+xml' }), name);
  }

  /* Uncropped image for the supplement, processed exactly like the figure (Nature asks for the
   * same contrast and orientation), with the crop box and well numbers; cut lanes are marked X. */
  function exportUncropped(S, fullCanvas, name) {
    const W = fullCanvas.width, H = fullCanvas.height;
    const fs = Math.max(14, Math.round(W / 70));
    const top = fs * 4, bottom = fs * 3.2;
    const c = document.createElement('canvas');
    c.width = W; c.height = H + top + bottom;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(fullCanvas, 0, top);
    const r = S.crop;
    ctx.strokeStyle = '#e53935'; ctx.lineWidth = Math.max(2, W / 600);
    ctx.setLineDash([fs * 0.6, fs * 0.4]);
    ctx.strokeRect(r.x, r.y + top, r.w, r.h);
    ctx.setLineDash([]);
    const family = G.Render.fontStack(S.style.fontFamily);
    ctx.font = `${fs}px ${family}`; ctx.textAlign = 'center';
    S.lanes.forEach((l, i) => {
      ctx.fillStyle = l.hidden ? '#e53935' : '#000';
      ctx.fillText(l.hidden ? 'X' : String(i + 1), l.x, top - fs * 0.5);   // lane x is already absolute
    });
    ctx.fillStyle = '#000'; ctx.textAlign = 'left';
    ctx.font = `bold ${fs}px ${family}`;
    ctx.fillText('Uncropped image (same processing as figure)', fs * 0.5, fs * 1.3);
    ctx.font = `${fs * 0.8}px ${family}`;
    const lv = G.App.displayLevels(S);
    const info = `${S.file.name} · SHA-256 ${String(S.file.sha256 || '').slice(0, 16)}… · ${S.file.bits}-bit · rotation ${S.rotation}°${S.orient && S.orient !== '' ? ` · orientation ${S.orient}` : ''} · ${G.App.isColour(S) ? 'original colour (8-bit RGB)' : `levels ${(lv.black * 100).toFixed(2)}–${(lv.white * 100).toFixed(2)}% (linear${lv.gamma !== 1 ? ', gamma ' + lv.gamma : ''})${lv.invert ? ' · inverted' : ''}`}`;
    ctx.fillText(info, fs * 0.5, H + top + fs * 1.2, W - fs);
    const key = S.lanes.map((l, i) => `${l.hidden ? 'X' : i + 1}: ${l.name || '—'}`).join('   ');
    ctx.fillText(key, fs * 0.5, H + top + fs * 2.4, W - fs);
    // Keep the source's own pixel density when the file recorded one; never stamp a made-up 300 dpi.
    // With no density available the pHYs chunk is omitted rather than claiming a false physical size.
    const srcDpi = Number.isFinite(+S.file.dpi) && +S.file.dpi > 0 ? Math.round(+S.file.dpi) : 0;
    c.toBlob(async b => download(await pngDecorate(b, srcDpi, { Software: 'GelFigure ' + G.App.VERSION, Description: summaryText(S) }), name), 'image/png');
  }

  // the untouched bytes of the source file (byte-identical to what the imager wrote)
  function exportOriginal(S, buffer) {
    const ext = (S.file.name.match(/\.[^.]+$/) || ['.tif'])[0];
    download(new Blob([buffer]), S.file.name.replace(/\.[^.]+$/, '') + `_original_sha256-${String(S.file.sha256).slice(0, 12)}${ext}`);
  }

  function processingLog(S) {
    const A = G.App, k = A.clipStats(), r = A.laneRange();
    const bounds = G.Render.laneBounds(S.lanes, A.src.w);
    const raw = A.rawSrc || A.src;
    const wt = v => { const n = +v; return n === 500 || n === 600 || n === 700 ? n : 400; };
    const numOrNull = v => v != null && v !== '' && Number.isFinite(+v) ? +v : null;
    const R = A.renderState(false), geom = G.Render.gelGeometry(R, A.gelWidthMm()), geomSc = geom.W / geom.width;
    const shownBoxes = new Map();
    R.boxes.forEach(rb => { if ((geom.map(rb.x + rb.w, 'end') - geom.map(rb.x)) * geomSc > 0.01) shownBoxes.set(rb.k, rb); });
    const clampOff = v => Math.round(G.Render.clampInsetOffset(v, geom.W, geom.H) * 100) / 100;
    return {
      tool: 'GelFigure', version: A.VERSION, exportedAt: new Date().toISOString(),
      environment: { userAgent: navigator.userAgent, figureFont: G.Render.fontName(S.style.fontFamily), fontFallbacks: G.Render.fontStack(S.style.fontFamily), fontsEmbedded: false },
      source: { file: S.file.name, sha256: S.file.sha256, bytes: S.file.size, width: raw.w, height: raw.h, orientedWidth: A.src.w, orientedHeight: A.src.h, bitDepth: S.file.bits, dpi: S.file.dpi || null },
      rotationDeg: S.rotation, autoRotationDeg: A.autoRotation, orientation: S.orient || null,
      crop: S.crop, figureWells: r ? [r[0] + 1, r[1] + 1] : null,
      display: A.displayInfo(),
      levels: Object.assign({ note: A.isColour(S) ? 'original-colour display; grayscale adjustments are not applied' : 'linear whole-image stretch; values are fractions of full scale' }, A.displayLevels(S)),
      savedGrayscaleLevels: Object.assign({}, S.levels),
      clipping: {
        basis: 'grayscale analysis image; not an assessment of individual RGB channels',
        grayscaleAdjustmentsApplied: !A.isColour(S),
        sensorSaturatedPixels: k.sensor, sensorSaturatedFrac: k.sensorFrac,
        levelClippedHighPixels: k.high, levelClippedLowPixels: k.low,
        levelClippedOnBandSideFrac: A.bandClipFrac(), pixelsInCrop: k.n
      },
      resolution: { gelWidthMm: A.gelWidthMm(), gelPixelsAcross: A.composedWidthPx(), effectiveGelDpi: Math.round(A.effectiveDpi()), exportDpi: S.style.dpi },
      lanes: S.lanes.map((l, i) => ({ well: i + 1, x: Math.round(l.x * 10) / 10, name: l.name,nameRuns:G.NameText.runs(l),nameStyle:G.NameText.style(l.nameStyle),weight: wt(l.weight),removedFromFigure: !!l.hidden,
        removal: l.hidden ? { reason: l.hiddenReason || 'manual', xFrom: Math.round(bounds[i][0]), xTo: Math.round(bounds[i][1]) } : undefined })),
      gel: { type: A.gelKind(), sizeUnit: A.sizeUnit(), detection: A.gelDetection ? { kind: A.gelDetection.kind, confidence: Math.round((A.gelDetection.confidence || 0) * 100) / 100, manual: !!A.gelDetection.manual, reasons: (A.gelDetection.reasons || []).map(r => A.gelReasonText(r)).filter(Boolean) } : null },
      annotationColours: { default:'black; region boxes use white on a dark gel', red:'#d32f2f' },
      markers: S.markers.map(m => ({ well: m.lane + 1, ladder: (G.Ladders.get(m.ladderId) || {}).name, unit: m.unit, side: m.side || 'auto', color:m.color==='red'?'red':'default', weight: wt(m.weight), fitScore: m.score, calibrationEnabled:m.calibrationEnabled!==false, bands: m.bands.map(b => ({ bp: b.bp, y: Math.round(b.y * 10) / 10, autoMatched: b.matched, manual: b.manual, labelled: b.show, color:b.color==='red'?'red':'inherit' })) })),
      arrows: S.arrows.map(a => {
        const e = A.estimateInfo(a.y);
        const isBp = A.sizeUnit() === 'bp';
        return { text: a.text, y: Math.round(a.y * 10) / 10, label: A.arrowLabel(a), symbol: a.sym || 'arrow', side: a.side || 'auto', userSize: a.sizeText || null, color:a.color==='red'?'red':'default', weight: wt(a.weight), fontPt: numOrNull(a.pt),
          estimatedSize: e ? Math.round(e.bp * 10) / 10 : null, sizeUnit: A.sizeUnit(), estimatedBp: e && isBp ? Math.round(e.bp) : undefined,
          extrapolated: e ? e.extrap : null, markersDisagree: e ? e.disagree : null, markersUsed: e ? e.used.map(i => i + 1) : [],
          perMarker: e ? e.perMarker.map(p => ({ well: p.lane + 1, size: Math.round(p.bp * 10) / 10, bp: Math.round(p.bp), extrapolated: p.extrap })) : [] };
      }),
      groups: S.groups.map(g => ({ fromWell: Math.min(g.from, g.to) + 1, toWell: Math.max(g.from, g.to) + 1, text: g.text, fontPt: numOrNull(g.pt), weight: wt(g.weight), color:g.color==='red'?'red':'default' })),
      regionBoxes: (S.boxes || []).map((b, k) => {
        const pos = G.Render.insetPos(b.insetPos);
        const shown = shownBoxes.has(k), zoomed = shown && b.zoom >= 2;
        const dx = zoomed ? clampOff(b.insetDx) : 0;
        const dy = zoomed ? clampOff(b.insetDy) : 0;
        return {
          text: b.text, x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h),
          dashed: b.dash !== false, rendered: shown, enlarged: zoomed ? b.zoom : null,
          ...(zoomed ? { insetPosition: pos, ...(dx || dy ? { insetOffsetPt: { x: dx, y: dy } } : {}) } : {}),
          fontPt: numOrNull(b.pt), weight: wt(b.weight),
          color: b.color === 'red' ? 'red' : 'default'
        };
      }),
      brackets: (S.brackets || []).map(b => {
        const s1 = A.estimateBp(Math.min(b.y1, b.y2)), s2 = A.estimateBp(Math.max(b.y1, b.y2));
        return { text: b.text, y1: Math.round(b.y1), y2: Math.round(b.y2), side: b.side || 'auto', color:b.color==='red'?'red':'default', fontPt: numOrNull(b.pt), weight: wt(b.weight),
          sizeRange: s1 && s2 ? { from: Math.round(s2 * 10) / 10, to: Math.round(s1 * 10) / 10, unit: A.sizeUnit() } : null };
      }),
      sideText: (S.labels || []).map(t => ({ text: t.text, position: t.pos, at: numOrNull(t.at), angle: numOrNull(t.angle), fontPt: numOrNull(t.pt), weight: wt(t.weight), color:t.color==='red'?'red':'default' })),
      notes: (S.notes || []).map(n => ({
        kind: n.kind === 'arrow' ? 'arrow' : 'text', text: n.text || '',
        x: Math.round(n.x), y: Math.round(n.y), angle: numOrNull(n.angle) != null ? Math.round(+n.angle) : 0,
        arrow: n.arrow === true, arrowAngle: numOrNull(n.arrowAngle) != null ? Math.round(+n.arrowAngle) : null,
        arrowLen: numOrNull(n.arrowLen) != null ? Math.round(+n.arrowLen * 1000) / 1000 : null,
        len: numOrNull(n.len) != null ? Math.round(+n.len * 1000) / 1000 : null,
        background: n.bg === 'white' ? 'white' : 'none', border: n.border === true, align: n.align || 'center',
        fontPt: numOrNull(n.pt), weight: wt(n.weight), color: n.color === 'red' ? 'red' : 'default'
      })),
      conditions: (S.conditions || []).map(c => Object.assign({}, c, { pt: numOrNull(c.pt), weight: wt(c.weight) })),
      style: Object.assign({}, S.style, { gelWidthMm: A.gelWidthMm() }),
      legendHints: legendHints(S)
    };
  }

  // hints describe what the exported figure shows: annotations outside the crop and markers on cut
  // lanes are left out
  function legendHints(S) {
    const h = [];
    const A = G.App, R = A.renderState(false), range = A.laneRange();
    const inRange = i => !range || (i >= range[0] && i <= range[1]);
    const cut = S.lanes.map((l, i) => (l.hidden && inRange(i) ? i + 1 : null)).filter(v => v != null);
    if (cut.length) h.push(`Lane${cut.length > 1 ? 's' : ''} ${cut.join(', ')} ${cut.length > 1 ? 'were' : 'was'} removed from the same gel; splice sites are indicated by ` + (S.style.spliceStyle === 'line' ? 'lines.' : 'white gaps.'));
    const lv = A.displayLevels(S);
    if (A.isColour(S)) h.push('Original colours are retained as 8-bit RGB; grayscale contrast, inversion and gamma settings were not applied.');
    if (lv.invert) h.push('Image colours were inverted for display.');
    const syms = new Set(R.arrows.map(a => a.sym));
    if (syms.has('star')) h.push('Asterisks (*) indicate non-specific bands.');
    if (syms.has('hash')) h.push('# indicates [describe, e.g. degradation products].');
    if (syms.has('dagger')) h.push('† indicates [describe].');
    // the inset is shrunk to the gel height when the enlarged box would be taller than the gel;
    // a box hidden inside a cut lane collapses at the splice and is not drawn
    const geom = G.Render.gelGeometry(R, A.gelWidthMm()), geomSc = geom.W / geom.width;
    const boxShown = b => (geom.map(b.x + b.w, 'end') - geom.map(b.x)) * geomSc > 0.01;
    R.boxes.filter(b => b.zoom >= 2 && boxShown(b)).forEach(b => {
      const z = Math.round(Math.min(b.zoom, S.crop.h / b.h) * 10) / 10;
      const pos = G.Render.insetPos(b.insetPos);
      const where = pos === 'bottom' ? 'below' : pos === 'left' ? 'on the left' : 'on the right';
      h.push(`The boxed region${b.text ? ` (${b.text})` : ''} is shown enlarged ${z}× ${where}.`);
    });
    if (lv.gamma !== 1) h.push(`A non-linear gamma adjustment (γ = ${lv.gamma}) was applied to the whole image.`);
    const shown = S.markers.filter(m => S.lanes[m.lane] && !S.lanes[m.lane].hidden && inRange(m.lane) && G.Ladders.get(m.ladderId));
    const ladName = m => G.Ladders.get(m.ladderId).name.replace(/\s*\(.*\)/, '');
    const names = [...new Set(shown.map(ladName))];
    const kind = A.gelKind() === 'protein' ? 'molecular-weight markers' : 'DNA ladders';
    if (names.length === 1) h.push(`M, ${names[0]}.`);
    else if (names.length > 1) h.push(`M, ${kind} (${shown.map(m => `lane ${m.lane + 1}: ${ladName(m)}`).join('; ')}).`);
    const infos = R.arrows.filter(a => a.size && !a.sizeText).map(a => A.estimateInfo(a.y + S.crop.y)).filter(Boolean);
    if (infos.some(e => e.extrap)) h.push('Sizes marked ≈ were extrapolated beyond the ladder range.');
    if (infos.some(e => e.disagree && !e.extrap)) h.push('Sizes marked ≈ differ by more than 10% between the marker lanes; the geometric mean is shown.');
    return h;
  }

  G.Export = { download, saveAs, deliver: null, exportPNG, exportTIFF, exportSVG, exportUncropped, exportOriginal, processingLog, legendHints, svgToCanvas, encodeTiffGray, encodeTiffRGB, pngDecorate };
})(window);

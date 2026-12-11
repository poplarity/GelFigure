import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readPptx } from './pptx.mjs';

// Regression suite for zoom-inset docking (right / bottom / left), direct figure dragging + reset,
// 4-format export consistency (SVG / PNG / TIFF / PPTX without SVG <image> rasterisation),
// plain-language effective-DPI guidance, pre-flight "Export editable PPTX" shortcut, and bilingual UI.
export async function insetDpiUxChecks(browser, base, root, engine) {
  const out = [];
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  const pageErrors = [];
  p.on('pageerror', e => pageErrors.push(e.message));
  const check = async (name, fn) => {
    try { await fn(); out.push(['ok', 'Inset & DPI UX: ' + name]); }
    catch (e) { out.push(['FAIL', 'Inset & DPI UX: ' + name, e.stack]); }
  };
  const ready = async (lang = 'en') => {
    await p.goto(`${base}/index.html?demo=1&lang=${lang}`);
    await p.waitForFunction(() => document.title.startsWith('READY '), null, { timeout: 120000 });
  };

  try {
    await ready('en');

    await check('inset docks right / bottom / left with automatic clearance, non-overlap and tight bounds', async () => {
      const r = await p.evaluate(() => {
        const S = App.S, c = S.crop, fl = App.figureLanes();
        S.lanes.forEach((l, i) => { if (fl.includes(i)) l.name = i === fl[0] ? 'M' : `S${fl.indexOf(i)}`; });
        S.conditions = [{ name: 'Treatment', values: S.lanes.map((_, i) => (i % 2 ? '+' : '−')) }];
        const band = S.markers[0].bands.find(b => b.bp === 1500) || S.markers[0].bands.find(b => b.matched) || { y: c.y + c.h * 0.45 };
        S.arrows = [{ y: band.y, text: 'Target PCR product', size: true, side: 'right' }];
        S.labels = [{ text: 'EtBr stain', pos: 'left' }, { text: '30 s exposure', pos: 'below' }];
        const baseW = App.buildFigure(false).w / Render.MM;

        S.boxes = [{
          x: S.lanes[fl[2]].x - 18, y: Math.max(c.y + 4, band.y - 26), w: 120, h: 56,
          text: 'Inset A', dash: true, zoom: 2
        }];
        App.commit();

        const inspect = () => {
          const fig = App.buildFigure(false);
          const doc = new DOMParser().parseFromString(fig.svg, 'image/svg+xml');
          const rootSvg = doc.documentElement;
          const vb = rootSvg.getAttribute('viewBox').split(/\s+/).map(Number);
          const insets = [...rootSvg.querySelectorAll('svg[viewBox]')].map(el => ({
            x: +el.getAttribute('x'), y: +el.getAttribute('y'),
            w: +el.getAttribute('width'), h: +el.getAttribute('height')
          }));
          return {
            wMm: +(fig.w / Render.MM).toFixed(2),
            hMm: +(fig.h / Render.MM).toFixed(2),
            gelW: fig.gelW, gelH: fig.gelH,
            vb: { x: vb[0], y: vb[1], w: vb[2], h: vb[3] },
            insets,
            hasEditorAttr: /data-edit=|data-inset=|gf-glow/.test(fig.svg),
            legend: Export.legendHints(S).join(' '),
            logBox: Export.processingLog(S).regionBoxes[0]
          };
        };

        const right = inspect();
        S.boxes[0].insetPos = 'bottom'; App.commit();
        const bottom = inspect();
        S.boxes[0].insetPos = 'left'; App.commit();
        const left = inspect();

        // Add a second inset on the same side to verify automatic non-overlapping stacking
        S.boxes.push({
          x: S.lanes[fl[3]].x - 18, y: c.y + c.h * 0.28, w: 90, h: 52,
          text: 'Inset B', dash: false, zoom: 2, insetPos: 'bottom'
        });
        S.boxes[0].insetPos = 'bottom'; App.commit();
        const twoBottom = inspect();

        S.boxes[0].insetPos = 'left'; S.boxes[1].insetPos = 'left'; App.commit();
        const twoLeft = inspect();

        // QA-03: same-side stacked insets where the 2nd inset uses a custom large label size (14 pt)
        const measureLargeLabelStack = (side) => {
          S.boxes = [
            { x: S.lanes[fl[2]].x - 16, y: c.y + 8, w: 86, h: 42, text: 'TopROI', zoom: 2, insetPos: side },
            { x: S.lanes[fl[3]].x - 16, y: c.y + 18, w: 86, h: 42, text: 'BigLabel2', pt: 14, zoom: 2, insetPos: side }
          ];
          App.commit();
          UI.updatePreview();
          const snap = inspect();
          const box0Bottom = snap.insets[0].y + snap.insets[0].h;
          const box1LabelTop = snap.insets[1].y - 14 * 1.3;
          const prevGroups = [...document.querySelectorAll('#preview g[data-edit="box"][data-inset="1"]')];
          const r0 = prevGroups[0].querySelector('rect:not([data-inset-hit])').getBoundingClientRect();
          const t1 = prevGroups[1].querySelector('text').getBoundingClientRect();
          return {
            gapPt: +(box1LabelTop - box0Bottom).toFixed(2),
            domGapPx: +(t1.top - r0.bottom).toFixed(2),
            snap
          };
        };
        const largeLeft = measureLargeLabelStack('left');
        const largeRight = measureLargeLabelStack('right');

        return { baseW: +baseW.toFixed(2), right, bottom, left, twoBottom, twoLeft, largeLeft, largeRight };
      });

      assert(!r.right.hasEditorAttr && !r.bottom.hasEditorAttr && !r.left.hasEditorAttr, 'no editor attributes in exported SVG');
      assert(r.right.insets[0].x > r.right.gelW, 'default right inset sits right of the gel');
      assert(r.right.wMm > r.baseW + 12, `right inset widens figure past right arrow (${r.right.wMm} vs ${r.baseW})`);
      assert(r.bottom.wMm <= r.baseW + 0.5, `bottom inset must avoid widening figure (${r.bottom.wMm} vs ${r.baseW})`);
      assert(r.bottom.insets[0].y > r.bottom.gelH + 10, 'bottom inset clears gel bottom and below-gel side text');
      assert(r.left.insets[0].x + r.left.insets[0].w < -10, 'left inset clears left marker labels and left side text');

      for (const [tag, snap] of [['right', r.right], ['bottom', r.bottom], ['left', r.left], ['twoBottom', r.twoBottom], ['twoLeft', r.twoLeft], ['largeLeft', r.largeLeft.snap], ['largeRight', r.largeRight.snap]]) {
        for (const ins of snap.insets) {
          assert(ins.x >= snap.vb.x && ins.y >= snap.vb.y, `${tag}: inset top-left inside viewBox`);
          assert(ins.x + ins.w <= snap.vb.x + snap.vb.w && ins.y + ins.h <= snap.vb.y + snap.vb.h, `${tag}: inset bottom-right inside viewBox`);
        }
      }
      const [b0, b1] = r.twoBottom.insets;
      const overlapBottom = !(b0.x + b0.w <= b1.x || b1.x + b1.w <= b0.x || b0.y + b0.h <= b1.y || b1.y + b1.h <= b0.y);
      assert(!overlapBottom, 'two bottom insets must not overlap: ' + JSON.stringify(r.twoBottom.insets));

      const [l0, l1] = r.twoLeft.insets;
      const overlapLeft = !(l0.x + l0.w <= l1.x || l1.x + l1.w <= l0.x || l0.y + l0.h <= l1.y || l1.y + l1.h <= l0.y);
      assert(!overlapLeft, 'two left insets must not overlap: ' + JSON.stringify(r.twoLeft.insets));

      assert(r.largeLeft.gapPt >= 6 && r.largeLeft.domGapPx > 2, 'left stacked 14 pt inset label must never overlap upper inset: ' + JSON.stringify(r.largeLeft));
      assert(r.largeRight.gapPt >= 6 && r.largeRight.domGapPx > 2, 'right stacked 14 pt inset label must never overlap upper inset: ' + JSON.stringify(r.largeRight));

      assert.match(r.right.legend, /on the right\./);
      assert.match(r.bottom.legend, /below\./);
      assert.match(r.left.legend, /on the left\./);
      assert.equal(r.left.logBox.insetPosition, 'left');
    });

    await check('popover dock switcher, figure drag, reset, undo/redo, arrow click-through and .gelfig round-trip', async () => {
      await p.evaluate(() => {
        const S = App.S, c = S.crop, fl = App.figureLanes();
        S.boxes = [{ x: S.lanes[fl[2]].x - 16, y: c.y + c.h * 0.3, w: 110, h: 64, text: 'DragROI', dash: true, zoom: 2 }];
        App.commit();
        UI.updatePreview();
        FigEdit.annoPopover('box', 0, document.querySelector('#preview g[data-edit="box"][data-inset="1"]'));
      });

      assert.equal(await p.locator('#qInsetReset').isDisabled(), true);
      await p.locator('#qInsetPos [data-inset-pos="bottom"]').click();
      assert.equal(await p.evaluate(() => App.S.boxes[0].insetPos), 'bottom');

      // Drag the enlarged inset directly on the preview figure
      await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const insetLoc = p.locator('#preview g[data-edit="box"][data-inset="1"] [data-inset-hit]');
      const boxBefore = await insetLoc.boundingBox();
      assert(boxBefore && boxBefore.width > 10 && boxBefore.height > 10);
      const histBeforeDrag = await p.evaluate(() => App.hist.length);

      const cx = boxBefore.x + boxBefore.width / 2, cy = boxBefore.y + boxBefore.height / 2;
      await p.mouse.move(cx, cy);
      await p.mouse.down();
      await p.mouse.move(cx + 42, cy + 24, { steps: 5 });
      await p.mouse.up();

      const afterDrag = await p.evaluate(() => ({
        dx: App.S.boxes[0].insetDx, dy: App.S.boxes[0].insetDy,
        hist: App.hist.length,
        resetDisabled: document.getElementById('qInsetReset')?.disabled,
        status: document.getElementById('qInsetStatus')?.textContent
      }));
      assert(Number.isFinite(afterDrag.dx) && afterDrag.dx > 3, 'insetDx recorded in pt: ' + JSON.stringify(afterDrag));
      assert(Number.isFinite(afterDrag.dy) && afterDrag.dy > 2, 'insetDy recorded in pt: ' + JSON.stringify(afterDrag));
      assert.equal(afterDrag.hist, histBeforeDrag + 1, 'one drag = one undo snapshot');
      assert.equal(afterDrag.resetDisabled, false, 'reset button enables when offset exists');
      assert.match(afterDrag.status, /pt/);

      // Project (.gelfig) round-trip preserves insetPos + insetDx/insetDy
      const roundTrip = await p.evaluate(async () => {
        FigEdit.closePop();
        const snap = App.snapshot();
        const buf = await (await App.projectBlob()).arrayBuffer();
        App.S.boxes[0].insetPos = 'right'; delete App.S.boxes[0].insetDx; delete App.S.boxes[0].insetDy;
        await App.openProject(buf);
        return { same: App.snapshot() === snap, box: App.S.boxes[0] };
      });
      assert(roundTrip.same, '.gelfig project round-trip matches snapshot');
      assert.equal(roundTrip.box.insetPos, 'bottom');
      assert.equal(roundTrip.box.insetDx, afterDrag.dx);
      assert.equal(roundTrip.box.insetDy, afterDrag.dy);

      // Re-create undo chain to test undo/redo, reset button, and dock-switch offset clearing
      await p.evaluate(() => {
        FigEdit.annoPopover('box', 0, document.querySelector('#preview g[data-edit="box"][data-inset="1"]'));
      });
      await p.locator('#qInsetReset').click();
      const afterReset = await p.evaluate(() => ({
        dx: App.S.boxes[0].insetDx, dy: App.S.boxes[0].insetDy,
        resetDisabled: document.getElementById('qInsetReset').disabled
      }));
      assert.equal(afterReset.dx, undefined);
      assert.equal(afterReset.dy, undefined);
      assert.equal(afterReset.resetDisabled, true);

      // Undo restores the dragged offset; switching dock side clears it automatically
      await p.evaluate(() => App.undo());
      assert.equal(await p.evaluate(() => App.S.boxes[0].insetDx), afterDrag.dx);
      await p.evaluate(() => FigEdit.annoPopover('box', 0, document.querySelector('#preview g[data-edit="box"][data-inset="1"]')));
      await p.locator('#qInsetPos [data-inset-pos="left"]').click();
      const afterSwitch = await p.evaluate(() => ({
        pos: App.S.boxes[0].insetPos, dx: App.S.boxes[0].insetDx, dy: App.S.boxes[0].insetDy
      }));
      assert.equal(afterSwitch.pos, 'left');
      assert.equal(afterSwitch.dx, undefined);
      assert.equal(afterSwitch.dy, undefined);
      await p.evaluate(() => FigEdit.closePop());

      // Arrow placement clicks inside the on-gel region box still pass through to the gel
      const arrowPlaced = await p.evaluate(() => {
        const before = App.S.arrows.length;
        FigEdit.setMode('arrow');
        const onGelBox = document.querySelector('#preview g[data-edit="box"]:not([data-inset]) rect:not([pointer-events])');
        const r = onGelBox.getBoundingClientRect();
        const target = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { hitTag: target?.tagName, hitEdit: target?.getAttribute('data-edit'), before };
      });
      assert.equal(arrowPlaced.hitEdit, 'gel', 'interior of on-gel region box still passes clicks through to gel');
      await p.evaluate(() => FigEdit.setMode(null));
    });

    await check('SVG, PNG, TIFF and PPTX exports match across bottom & left+offset insets with zero <image> SVG rasterisation', async () => {
      const res = await p.evaluate(async () => {
        const S = App.S, c = S.crop, fl = App.figureLanes();
        S.lanes[fl[3]].hidden = true; // include a lane splice inside the boxed region
        S.boxes = [
          { x: S.lanes[fl[2]].x - 15, y: c.y + c.h * 0.22, w: S.lanes[fl[4]].x - S.lanes[fl[2]].x + 30, h: c.h * 0.22, text: 'LeftDrag', color: 'red', dash: false, zoom: 2, insetPos: 'left', insetDx: -14, insetDy: -8 },
          { x: S.lanes[fl[5]].x - 15, y: c.y + c.h * 0.48, w: 90, h: c.h * 0.2, text: 'BottomBox', dash: true, zoom: 2, insetPos: 'bottom', insetDx: 12, insetDy: 6 }
        ];
        App.commit();

        const OrigBlob = window.Blob, svgBlobs = [];
        window.Blob = function (parts, opts) {
          if (opts && /svg\+xml/.test(opts.type)) svgBlobs.push(String(parts[0]));
          return new OrigBlob(parts, opts);
        };
        window.Blob.prototype = OrigBlob.prototype;
        const oldDeliver = Export.deliver, files = {};
        Export.deliver = (blob, name) => { files[name] = blob; return true; };

        try {
          const fig = App.buildFigure(false);
          const doc = new DOMParser().parseFromString(fig.svg, 'image/svg+xml');
          const insets = [...doc.documentElement.querySelectorAll('svg[viewBox]')].map(el => ({
            x: +el.getAttribute('x'), y: +el.getAttribute('y'),
            w: +el.getAttribute('width'), h: +el.getAttribute('height')
          }));
          svgBlobs.length = 0;
          await Export.exportPNG(fig.svg, fig.w, fig.h, 300, 'inset.png', S);
          await Export.exportTIFF(fig.svg, fig.w, fig.h, 300, 'inset.tif', S);
          const rasterSvgBlobs = svgBlobs.slice();

          // Decode PNG pixels
          const pngUrl = URL.createObjectURL(files['inset.png']);
          const im = new Image();
          await new Promise((r, j) => { im.onload = r; im.onerror = j; im.src = pngUrl; });
          URL.revokeObjectURL(pngUrl);
          const pc = document.createElement('canvas'); pc.width = im.naturalWidth; pc.height = im.naturalHeight;
          const pctx = pc.getContext('2d'); pctx.drawImage(im, 0, 0);

          const sx = pc.width / fig.w, sy = pc.height / fig.h;
          const sampleRegion = (ins) => {
            const x = Math.max(0, Math.round((ins.x - fig.vx) * sx));
            const y = Math.max(0, Math.round((ins.y - fig.vy) * sy));
            const w = Math.max(2, Math.min(pc.width - x, Math.round(ins.w * sx)));
            const h = Math.max(2, Math.min(pc.height - y, Math.round(ins.h * sy)));
            const d = pctx.getImageData(x, y, w, h).data;
            let nonWhite = 0, redPx = 0;
            for (let i = 0; i < w * h; i++) {
              const R = d[i * 4], G = d[i * 4 + 1], B = d[i * 4 + 2];
              if (R < 245 || G < 245 || B < 245) nonWhite++;
              if (R > 170 && R - G > 70 && R - B > 70) redPx++;
            }
            return { frac: nonWhite / (w * h), redPx };
          };
          const pngChecks = insets.map(sampleRegion);

          // Decode TIFF pixels
          const tif = await TIFF.decodeBuffer(await files['inset.tif'].arrayBuffer(), 'inset.tif');
          const tiffChecks = insets.map(ins => {
            const x0 = Math.max(0, Math.round((ins.x - fig.vx) * sx) + 3);
            const y0 = Math.max(0, Math.round((ins.y - fig.vy) * sy) + 3);
            const x1 = Math.min(tif.width, Math.round((ins.x + ins.w - fig.vx) * sx) - 3);
            const y1 = Math.min(tif.height, Math.round((ins.y + ins.h - fig.vy) * sy) - 3);
            let nonWhite = 0, total = 0;
            for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) {
              if (tif.data[y * tif.width + x] < 0.96) nonWhite++;
              total++;
            }
            return total ? nonWhite / total : 0;
          });

          // Build PPTX
          const pptxBlob = await PPTX.build();
          const bytes = new Uint8Array(await pptxBlob.arrayBuffer());
          let b64 = '';
          for (let i = 0; i < bytes.length; i += 16384) b64 += String.fromCharCode(...bytes.subarray(i, i + 16384));

          S.lanes[fl[3]].hidden = false; App.commit();
          return {
            fig: { vx: fig.vx, vy: fig.vy, w: fig.w, h: fig.h },
            insets,
            rasterBlobsCount: rasterSvgBlobs.length,
            anyImageTagInRasterSvg: rasterSvgBlobs.some(s => /<image\b/i.test(s)),
            pngChecks,
            tiffHasRgb: !!tif.rgb,
            tiffChecks,
            pptx: btoa(b64)
          };
        } finally {
          window.Blob = OrigBlob;
          Export.deliver = oldDeliver;
        }
      });

      assert.equal(res.rasterBlobsCount, 6, 'PNG + TIFF each rasterise 3 document-ordered pure-vector layers');
      assert.equal(res.anyImageTagInRasterSvg, false, 'PNG/TIFF SVG Blob must never contain <image>');
      assert.equal(res.insets.length, 2);
      assert(res.insets[0].x < 0, 'left+offset inset has negative SVG x');
      assert(res.pngChecks[0].frac > 0.25 && res.pngChecks[1].frac > 0.25, 'PNG renders both displaced insets: ' + JSON.stringify(res.pngChecks));
      assert(res.pngChecks[0].redPx > 20, 'PNG renders red border on left displaced inset');
      assert(res.tiffHasRgb, 'TIFF preserves red border colour');
      assert(res.tiffChecks[0] > 0.25 && res.tiffChecks[1] > 0.25, 'TIFF renders both displaced insets: ' + JSON.stringify(res.tiffChecks));

      // Verify PPTX XML coordinates match displaced insets
      const slideXml = readPptx(Buffer.from(res.pptx, 'base64')).get('ppt/slides/slide1.xml').toString('utf8');
      const pptxParsed = await p.evaluate(xml => {
        const d = new DOMParser().parseFromString(xml, 'application/xml');
        const a = 'http://schemas.openxmlformats.org/drawingml/2006/main', pp = 'http://schemas.openxmlformats.org/presentationml/2006/main';
        const pics = [...d.getElementsByTagNameNS(pp, 'pic')].map(el => {
          const off = el.getElementsByTagNameNS(a, 'off')[0], ext = el.getElementsByTagNameNS(a, 'ext')[0], sr = el.getElementsByTagNameNS(a, 'srcRect')[0];
          return {
            name: el.getElementsByTagNameNS(pp, 'cNvPr')[0].getAttribute('name'),
            x: +off.getAttribute('x') / 12700, y: +off.getAttribute('y') / 12700,
            w: +ext.getAttribute('cx') / 12700, h: +ext.getAttribute('cy') / 12700,
            crop: ['l', 't', 'r', 'b'].map(k => +sr.getAttribute(k))
          };
        });
        const texts = [...d.getElementsByTagNameNS(a, 't')].map(t => t.textContent);
        return { pics, texts };
      }, slideXml);

      const enlargedPics = pptxParsed.pics.filter(q => q.name.startsWith('Enlarged region'));
      assert(enlargedPics.length >= 3, 'spliced left inset (2 segments) + bottom inset (>=1 segment) exported as native cropped pictures');
      enlargedPics.forEach(pic => {
        assert(pic.x >= 1.5 && pic.y >= 1.5 && pic.x + pic.w <= res.fig.w + 1 && pic.y + pic.h <= res.fig.h + 1, 'PPTX inset inside slide bounds: ' + JSON.stringify(pic));
        assert(pic.crop.every(v => Number.isFinite(v) && v >= 0 && v < 100000), 'valid a:srcRect percentages');
      });
      assert(pptxParsed.texts.includes('LeftDrag') && pptxParsed.texts.includes('BottomBox'));

      // QA-04: inset manually dragged over a red arrow label must occlude underlying red text in PNG/TIFF
      const zOrder = await p.evaluate(async () => {
        const S = App.S, c = S.crop, fl = App.figureLanes();
        S.arrows = [{ y: c.y + c.h * 0.44, text: 'UnderInsetRedLabel', color: 'red', size: false, side: 'right' }];
        S.boxes = [{
          x: S.lanes[fl[2]].x - 16, y: c.y + c.h * 0.25, w: 110, h: c.h * 0.36,
          text: 'TopLayerInset', color: 'black', dash: false, zoom: 2, insetPos: 'right', insetDx: -60, insetDy: 0
        }];
        App.commit();
        const OrigBlob = window.Blob, blobs = [];
        window.Blob = function (parts, opts) {
          if (opts && /svg\+xml/.test(opts.type)) blobs.push(String(parts[0]));
          return new OrigBlob(parts, opts);
        };
        window.Blob.prototype = OrigBlob.prototype;
        try {
          const fig = App.buildFigure(false);
          const doc = new DOMParser().parseFromString(fig.svg, 'image/svg+xml');
          const insEl = doc.documentElement.querySelector('svg[viewBox]');
          const ins = { x: +insEl.getAttribute('x'), y: +insEl.getAttribute('y'), w: +insEl.getAttribute('width'), h: +insEl.getAttribute('height') };
          const cv = await Export.svgToCanvas(fig.svg, fig.w, fig.h, 300);
          const sx = cv.width / fig.w, sy = cv.height / fig.h;
          const x = Math.max(0, Math.round((ins.x - fig.vx) * sx) + 6);
          const y = Math.max(0, Math.round((ins.y - fig.vy) * sy) + 6);
          const w = Math.max(2, Math.round(ins.w * sx) - 12);
          const h = Math.max(2, Math.round(ins.h * sy) - 12);
          const d = cv.getContext('2d').getImageData(x, y, w, h).data;
          let redInside = 0;
          for (let i = 0; i < w * h; i++) {
            const R = d[i * 4], G = d[i * 4 + 1], B = d[i * 4 + 2];
            if (R > 170 && R - G > 70 && R - B > 70) redInside++;
          }
          return { redInside, anyImageTag: blobs.some(s => /<image\b/i.test(s)), layerCount: blobs.length };
        } finally {
          window.Blob = OrigBlob;
        }
      });
      assert.equal(zOrder.anyImageTag, false, 'layered vector blobs must still contain zero <image> tags');
      assert.equal(zOrder.redInside, 0, 'dragged inset raster must cover underlying red arrow text in PNG/TIFF: ' + JSON.stringify(zOrder));
    });

    await check('effective DPI copy, no 128 dpi option, preflight "Export editable PPTX" shortcut, narrow-gel guidance & bilingual switch', async () => {
      // 1. Strictly no 128 dpi option anywhere
      const dpiOptions = await p.evaluate(() => ({
        top: [...document.getElementById('dpiTop').options].map(o => o.value),
        preset: [...document.getElementById('presetDpi').options].map(o => o.value),
        mobile: [...document.querySelectorAll('#mDpiSeg [data-dpi]')].map(b => b.dataset.dpi)
      }));
      assert.deepEqual(dpiOptions.top, ['300', '600', '1200']);
      assert.deepEqual(dpiOptions.preset, ['300', '600', '1200']);
      assert.deepEqual(dpiOptions.mobile, ['300', '600', '1200']);

      // 2. Load a 504 px crop at 100 mm physical width -> effective DPI = 128 dpi, safe width = 42 mm
      await p.evaluate(async () => {
        App.setPref('preflight', true);
        document.getElementById('preflightOn').checked = true;
        const g = Demo.makeGel();
        await App.load(new File([Demo.encodeTiff16(g)], 'lowdpi_test.tif', { type: 'image/tiff' }));
        App.S.crop = { x: 40, y: 40, w: 504, h: 250 };
        App.S.lanes = App.S.lanes.filter(l => l.x >= 40 && l.x <= 544);
        if (App.S.lanes.length < 4) App.evenLanesInCrop(6);
        App.S.style.autoWidth = false;
        App.S.style.gelWidthMm = 100;
        App.S.style.dpi = 300;
        App.commit();
      });

      const dpiStateEn = await p.evaluate(() => ({
        eff: Math.round(App.effectiveDpi()),
        safe: App.maxSafeWidthMm(300),
        line: document.getElementById('dpiLine').textContent,
        btnSafe: document.getElementById('btnSafeW')?.textContent
      }));
      assert.equal(dpiStateEn.eff, 128);
      assert.equal(dpiStateEn.safe, 42);
      assert.match(dpiStateEn.line, /128 dpi/);
      assert.match(dpiStateEn.line, /PPTX/);
      assert.match(dpiStateEn.btnSafe, /42 mm/);

      // Switch to Chinese live and verify zero English residue in #dpiLine
      await p.evaluate(() => I18N.set('zh'));
      const dpiLineZh = await p.locator('#dpiLine').textContent();
      assert.match(dpiLineZh, /原图有效清晰度.*128 dpi/);
      assert.match(dpiLineZh, /改为 42 mm/);
      assert.doesNotMatch(dpiLineZh, /Effective gel|Use 42|Shrink to/);

      // Click Export PNG -> pre-flight dialog opens with both "改为 42 mm" and "改导可编辑 PPTX"
      await p.locator('#btnPNG').click();
      await p.waitForSelector('#preflightDlg:not(.hidden)');
      const pfTextZh = await p.locator('#preflightDlg').textContent();
      assert.match(pfTextZh, /128 dpi/);
      assert.match(pfTextZh, /改为 42 mm/);
      assert.match(pfTextZh, /改导可编辑 PPTX/);
      assert.doesNotMatch(pfTextZh, /Pre-flight check|Export anyway|Export editable PPTX/);

      // Switch to English while pre-flight dialog is open -> instant bilingual update
      await p.evaluate(() => I18N.set('en'));
      const pfTextEn = await p.locator('#preflightDlg').textContent();
      assert.match(pfTextEn, /Pre-flight check/);
      assert.match(pfTextEn, /Use 42 mm/);
      assert.match(pfTextEn, /Export editable PPTX/);
      assert.doesNotMatch(pfTextEn, /导出前检查|仍然导出|改导可编辑/);

      // Click "Export editable PPTX" inside preflight -> downloads .pptx directly & closes dialog (no PNG!)
      const dlPromise = p.waitForEvent('download');
      await p.locator('#pfList [data-pf-pptx]').first().click();
      const dl = await dlPromise;
      assert(dl.suggestedFilename().endsWith('_figure.pptx'), 'expected .pptx download, got ' + dl.suggestedFilename());
      assert(await p.locator('#preflightDlg').evaluate(el => el.classList.contains('hidden')), 'preflight dialog closes after PPTX shortcut');

      // QA-02: Clicking Export -> PowerPoint (#btnPPTX) under low DPI must NOT render duplicate PPTX button
      // and must show honest vector/non-upscaled PPTX guidance with clean zh <-> en live switching
      await p.evaluate(() => I18N.set('zh'));
      await p.locator('#btnExportMenu').click();
      await p.locator('#btnPPTX').click();
      await p.waitForSelector('#preflightDlg:not(.hidden)');
      assert.equal(await p.locator('#pfList [data-pf-pptx]').count(), 0, 'btnPPTX preflight must never render duplicate PPTX shortcut button');
      assert.equal(await p.locator('#pfList [data-fix]').count(), 1, 'btnPPTX preflight keeps optional 300 dpi print-width shortcut');
      const pptxPfZh = await p.locator('#preflightDlg').textContent();
      assert.match(pptxPfZh, /PPTX 中文字与线条全矢量清晰/);
      assert.match(pptxPfZh, /不插值放大/);
      assert.match(pptxPfZh, /改为 42 mm/);
      assert.doesNotMatch(pptxPfZh, /改导可编辑 PPTX|并非 300 dpi 导出把图弄糊|Pre-flight check|Export anyway/);

      await p.evaluate(() => I18N.set('en'));
      assert.equal(await p.locator('#pfList [data-pf-pptx]').count(), 0, 'btnPPTX preflight after language switch keeps zero duplicate PPTX button');
      const pptxPfEn = await p.locator('#preflightDlg').textContent();
      assert.match(pptxPfEn, /PPTX keeps all text and lines as crisp vectors/);
      assert.match(pptxPfEn, /without upscaling/);
      assert.match(pptxPfEn, /Use 42 mm/);
      assert.doesNotMatch(pptxPfEn, /Export editable PPTX|cannot add missing detail|导出前检查|仍然导出|矢量/);

      const pptxDirectDl = p.waitForEvent('download');
      await p.locator('#pfGo').click();
      assert((await pptxDirectDl).suggestedFilename().endsWith('_figure.pptx'));

      // QA-02: Clicking Export -> SVG (#btnSVG) under low DPI uses honest vector SVG copy without bitmap phrasing
      await p.evaluate(() => I18N.set('zh'));
      await p.locator('#btnExportMenu').click();
      await p.locator('#btnSVG').click();
      await p.waitForSelector('#preflightDlg:not(.hidden)');
      assert.equal(await p.locator('#pfList [data-pf-pptx]').count(), 0);
      const svgPfZh = await p.locator('#preflightDlg').textContent();
      assert.match(svgPfZh, /SVG 中文字与线条全矢量清晰/);
      assert.doesNotMatch(svgPfZh, /并非 300 dpi 导出把图弄糊|改导可编辑 PPTX/);
      await p.evaluate(() => I18N.set('en'));
      const svgPfEn = await p.locator('#preflightDlg').textContent();
      assert.match(svgPfEn, /SVG keeps all text and lines as crisp vectors/);
      assert.doesNotMatch(svgPfEn, /cannot add missing detail|Export editable PPTX|矢量/);
      await p.locator('#pfBack').click();

      // Default App.preflight() without arguments stays backward-compatible ('png' block + altPptx)
      const defaultCompat = await p.evaluate(() => {
        const d = App.preflight().find(i => i.code === 'lowDpi');
        const t = App.preflight('tiff').find(i => i.code === 'lowDpi');
        return { dLevel: d?.level, dAlt: d?.altPptx, tLevel: t?.level, tAlt: t?.altPptx };
      });
      assert.deepEqual(defaultCompat, { dLevel: 'block', dAlt: true, tLevel: 'block', tAlt: true });

      // Open preflight again via PNG and test one-click width fix inside preflight
      await p.locator('#btnPNG').click();
      await p.waitForSelector('#preflightDlg:not(.hidden)');
      await p.locator('#pfList [data-fix]').first().click();
      const afterFix = await p.evaluate(() => ({
        gelW: App.gelWidthMm(),
        eff: Math.round(App.effectiveDpi()),
        fixedRow: !!document.querySelector('#pfList .pf-item.is-fixed'),
        goText: document.getElementById('pfGo').textContent
      }));
      assert.equal(afterFix.gelW, 42);
      assert(afterFix.eff >= 300);
      assert(afterFix.fixedRow, 'fixed item turns into calm green confirmation card');
      await p.locator('#pfBack').click();

      // 3. Ultra-narrow source crop (< 10 mm safe width): omits impossible width-fix button and recommends PPTX / SVG
      const ultraNarrow = await p.evaluate(() => {
        App.S.crop.w = 72; // maxSafeWidthMm(300) = floor(72 / 300 * 25.4) = 6 mm < 10 mm
        App.S.style.gelWidthMm = 30;
        App.commit();
        const pf = App.preflight().find(i => i.code === 'lowDpi');
        return {
          safe: App.maxSafeWidthMm(300),
          hasSafeBtnInPanel: !!document.getElementById('btnSafeW'),
          lineText: document.getElementById('dpiLine').textContent,
          pfFix: pf?.fix,
          pfAltPptx: pf?.altPptx,
          pfText: pf?.text
        };
      });
      assert(ultraNarrow.safe < 10);
      assert.equal(ultraNarrow.hasSafeBtnInPanel, false, 'must not show impossible <10 mm width button');
      assert.equal(ultraNarrow.pfFix, null);
      assert.equal(ultraNarrow.pfAltPptx, true);
      assert.match(ultraNarrow.pfText, /PPTX/);
    });

    await check('1280px narrow desktop and 390px phone layouts keep box popover, #dpiLine and preflight dialog unclipped', async () => {
      // Narrow desktop 1280x800
      await p.setViewportSize({ width: 1280, height: 800 });
      await ready('zh');
      await p.evaluate(() => {
        const S = App.S, c = S.crop, fl = App.figureLanes();
        S.style.autoWidth = false; S.style.gelWidthMm = 140; // triggers low DPI on demo gel
        S.boxes = [{ x: S.lanes[fl[2]].x - 15, y: c.y + c.h * 0.3, w: 100, h: 60, text: '窄屏测试', zoom: 2, insetPos: 'bottom', insetDx: 8, insetDy: 4 }];
        App.commit();
        FigEdit.annoPopover('box', 0, document.querySelector('#preview g[data-edit="box"][data-inset="1"]'));
      });
      const narrowBounds = await p.evaluate(() => {
        const pop = document.getElementById('popover').getBoundingClientRect();
        const dpi = document.getElementById('dpiLine').getBoundingClientRect();
        const exp = document.getElementById('btnExportMenu').getBoundingClientRect();
        return {
          vw: innerWidth, vh: innerHeight,
          popIn: pop.left >= 0 && pop.top >= 50 && pop.right <= innerWidth && pop.bottom <= innerHeight,
          dpiIn: dpi.width > 180 && dpi.right <= 320,
          exportRightEdge: innerWidth - exp.right < 24
        };
      });
      assert(narrowBounds.popIn, 'box popover fits inside 1280x800 viewport');
      assert(narrowBounds.dpiIn, '#dpiLine fits cleanly inside sidebar');
      assert(narrowBounds.exportRightEdge, 'export button stays anchored at right edge on 1280px desktop');
      await p.evaluate(() => FigEdit.closePop());

      // Phone layout 390x664 (iPhone 13 browser viewport height — regression guard for QA-01)
      const mctx = await browser.newContext({ viewport: { width: 390, height: 664 }, hasTouch: true, ...(engine === 'firefox' ? {} : { isMobile: true }) });
      try {
        const mp = await mctx.newPage();
        await mp.goto(`${base}/index.html?demo=1&lang=zh`);
        await mp.waitForFunction(() => document.title.startsWith('READY '), null, { timeout: 120000 });
        await mp.evaluate(() => {
          App.setPref('preflight', true);
          const S = App.S, c = S.crop, fl = App.figureLanes();
          S.style.autoWidth = false; S.style.gelWidthMm = 140; // triggers bottom #warnings banner
          S.boxes = [{ x: S.lanes[fl[1]].x - 10, y: c.y + c.h * 0.3, w: 90, h: 55, text: '手机放大框', zoom: 2, insetPos: 'bottom' }];
          App.commit();
          FigEdit.annoPopover('box', 0, document.querySelector('#preview g[data-edit="box"][data-inset="1"]'));
        });
        const phonePop = await mp.evaluate(() => {
          const r = document.getElementById('popover').getBoundingClientRect();
          return { left: r.left, right: r.right, bottom: r.bottom, vw: innerWidth, vh: innerHeight };
        });
        assert(phonePop.left >= 0 && phonePop.right <= phonePop.vw + 1 && phonePop.bottom <= phonePop.vh, 'phone box popover fits viewport: ' + JSON.stringify(phonePop));
        await mp.evaluate(() => FigEdit.closePop());

        // QA-01: On 390x664 phone with bottom #warnings + active #modeBanner (Add group line),
        // top lane names must sit clear of #modeBanner and remain directly tappable
        await mp.locator('#mNav button[data-view="panel"]').tap();
        await mp.locator('#btnAddGroup').tap();
        await mp.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        const bannerClear = await mp.evaluate(() => {
          const banner = document.getElementById('modeBanner').getBoundingClientRect();
          const lane = document.querySelectorAll('#preview g[data-edit="lane"]')[1].getBoundingClientRect();
          const hit = document.elementFromPoint(lane.left + lane.width / 2, lane.top + lane.height / 2);
          return {
            bannerBottom: banner.bottom,
            laneTop: lane.top,
            hitInLane: !!hit?.closest('g[data-edit="lane"]'),
            hitId: hit?.id || hit?.tagName
          };
        });
        assert(bannerClear.laneTop >= bannerClear.bannerBottom && bannerClear.hitInLane, '390x664 phone lane names must stay clear of #modeBanner: ' + JSON.stringify(bannerClear));
        await mp.locator('#preview g[data-edit="lane"]').nth(1).tap();
        await mp.locator('#preview g[data-edit="lane"]').nth(3).tap();
        assert.equal(await mp.evaluate(() => App.S.groups.length), 1);
        await mp.keyboard.press('Escape');

        await mp.locator('#mExport').tap();
        await mp.locator('#exportSheet [data-x="png"]').tap();
        await mp.waitForSelector('#preflightDlg:not(.hidden)');
        const phonePf = await mp.evaluate(() => {
          const dlg = document.querySelector('#preflightDlg .dlg-body').getBoundingClientRect();
          const btn = document.querySelector('#pfList [data-pf-pptx]').getBoundingClientRect();
          return { dlgIn: dlg.left >= 0 && dlg.right <= innerWidth + 1, btnVisible: btn.width > 80 && btn.height >= 30 };
        });
        assert(phonePf.dlgIn && phonePf.btnVisible, 'phone preflight dialog and PPTX shortcut fit cleanly');
        await mp.close();
      } finally {
        await mctx.close();
      }
    });

    assert.deepEqual(pageErrors, []);
  } finally {
    await ctx.close();
  }
  return out;
}

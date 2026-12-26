import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readPptx } from './pptx.mjs';

// Comprehensive regression suite for Contract 20261213-gel-reuse-lanes-and-marker-delete:
//   A. Unified annotation reuse: replace image keeping annotations (same-size exposure bar +
//      different-size re-detection & semantic mapping + 2-choice dialog + undo) & Reuse recent project
//   B. Smooth lane naming: PrefStorage recent-name memory + suggestions (mouse/keyboard/delete/clear,
//      IME-safe, Tab/Enter-safe, blocked-storage fallback) & prefilled 1-lane-per-line bulk paste
//   C. Direct custom Marker deletion in model chooser, library manager & lab presets with automatic
//      in-use fallback, preset/star cleanup & undo restoration
//   D. Real 4-format export verification (PNG/TIFF/SVG/PPTX), multi-viewport bilingual switching,
//      and offline single-file file:// operation with zero outbound requests.
export async function reuseLanesMarkerChecks(browser, base, root, engine) {
  const out = [];
  const dir = path.join(root, 'test-results/reuse-lanes-marker-delete', engine);
  fs.mkdirSync(dir, { recursive: true });

  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  const pageErrors = [];
  p.on('pageerror', e => pageErrors.push(e.message));

  const check = async (name, fn) => {
    try { await fn(); out.push(['ok', 'Reuse / Lanes / Marker delete: ' + name]); }
    catch (e) { out.push(['FAIL', 'Reuse / Lanes / Marker delete: ' + name, e.stack]); }
  };
  const ready = async (lang = 'zh', query = 'demo=1') => {
    await p.goto(`${base}/index.html?${query}&lang=${lang}`);
    await p.waitForFunction(() => document.title.startsWith('READY '), null, { timeout: 120000 });
  };

  try {
    await ready('zh');

    // 1. Untouched gel opens a new image silently; annotated gel shows 2-choice dialog & same-size keeps 100%
    await check('untouched gel opens replacement silently; same-size replacement merges into exposure strip keeping 100% annotations & undo', async () => {
      // Fresh demo gel has only automatic 'M' and automatic marker -> hasUserAnnotations() must be false
      const initialHas = await p.evaluate(() => App.hasUserAnnotations());
      assert.equal(initialHas, false, 'fresh auto-detected gel must not count as user-annotated');

      // Dropping/loading another image via interactive prompt path when untouched must NOT open #replaceChoiceDlg
      await p.evaluate(async () => {
        const g = Demo.makeGel({ tilt: 0.9, seed: 13 });
        const f = new File([Demo.encodeTiff16(g)], 'silent_fresh.tif', { type: 'image/tiff' });
        await UI.load([f], 'prompt');
      });
      assert(await p.locator('#replaceChoiceDlg').evaluate(el => el.classList.contains('hidden')), 'no dialog on untouched gel');
      assert.equal(await p.evaluate(() => App.S.file.name), 'silent_fresh.tif');

      // Now add rich user annotations: formatted lane names (italic + sup + red + custom nameStyle),
      // group, condition row, manual marker calibration anchor, band arrow, zoom-inset box, bracket, side label, note
      const before = await p.evaluate(() => {
        const S = App.S, fl = App.figureLanes(), c = S.crop;
        NameText.write(S.lanes[fl[1]], [
          { text: 'lacZ', italic: true },
          { text: '+', script: 'sup', color: 'red' }
        ]);
        S.lanes[fl[1]].nameStyle = { pt: 9.5, angle: '30' };
        S.lanes[fl[1]].weight = 600;
        S.lanes[fl[2]].name = 'WT-1';
        S.lanes[fl[3]].name = 'KO-1';
        S.lanes[fl[4]].name = 'NTC';
        S.groups = [{ from: fl[1], to: fl[3], text: ' Treatment A ', pt: 8, color: 'red' }];
        S.conditions = [{ name: 'IPTG', values: S.lanes.map((_, i) => (i === fl[1] || i === fl[2] ? '+' : i === fl[3] ? '−' : '')) }];
        const mk = S.markers[0];
        mk.userAssigned = true;
        mk.ladderLocked = true;
        const b0 = mk.bands.find(b => b.matched) || mk.bands[0];
        b0.manual = true;
        b0.y = Math.round(b0.y * 10) / 10;
        S.arrows = [{ y: b0.y + 12, text: 'Target 1.5 kb', size: true, side: 'right' }];
        S.boxes = [{
          x: S.lanes[fl[2]].x - 16, y: c.y + 30, w: 80, h: 48,
          text: 'ROI-1', dash: true, zoom: 2, insetPos: 'bottom', insetDx: 6, insetDy: 4
        }];
        S.brackets = [{ y1: c.y + 40, y2: c.y + 120, text: 'Smear', side: 'right' }];
        S.labels = [{ text: 'EtBr', pos: 'left', at: 0.4 }];
        S.notes = [{ x: c.x + 60, y: c.y + 70, kind: 'text', text: '5% input', angle: 0, arrow: true, arrowAngle: -90, arrowLen: 0.16, bg: 'white', border: true, align: 'center' }];
        App.setRotation(S.rotation + 0.5);
        App.afterRotation();
        App.commit();
        return {
          hasAnno: App.hasUserAnnotations(),
          sha: S.file.sha256,
          crop: JSON.parse(JSON.stringify(S.crop)),
          rotation: S.rotation,
          lanes: JSON.parse(JSON.stringify(S.lanes)),
          groups: JSON.parse(JSON.stringify(S.groups)),
          conditions: JSON.parse(JSON.stringify(S.conditions)),
          markers: JSON.parse(JSON.stringify(S.markers)),
          arrows: JSON.parse(JSON.stringify(S.arrows)),
          boxes: JSON.parse(JSON.stringify(S.boxes)),
          brackets: JSON.parse(JSON.stringify(S.brackets)),
          labels: JSON.parse(JSON.stringify(S.labels)),
          notes: JSON.parse(JSON.stringify(S.notes))
        };
      });
      assert.equal(before.hasAnno, true);

      // Trigger real window drop with a same-size brighter exposure -> 2-choice dialog must pop up
      await p.evaluate(() => {
        const raw = App.rawSrc;
        const d = new Float32Array(raw.data.length);
        for (let i = 0; i < d.length; i++) d[i] = Math.min(1, raw.data[i] * 1.35);
        const f = new File([Demo.encodeTiff16({ width: raw.w, height: raw.h, data: d })], 'same_gel_high_contrast.tif', { type: 'image/tiff' });
        const ev = new Event('drop', { bubbles: true, cancelable: true });
        Object.defineProperty(ev, 'dataTransfer', { value: { files: [f], types: ['Files'] } });
        window.dispatchEvent(ev);
      });
      await p.locator('#replaceChoiceDlg:not(.hidden)').waitFor({ timeout: 10000 });
      await p.screenshot({ path: path.join(dir, 'replace-choice-zh.png') });
      const rcRatio = await p.locator('#rcCancel').evaluate(e => {
        const rgb = getComputedStyle(e).color.match(/\d+/g).slice(0, 3).map(Number).map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
        return 1.05 / (.2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2] + .05);
      });
      assert(rcRatio >= 4.5, `Cancel button must have readable contrast (got ${rcRatio})`);
      await p.locator('#rcKeep').click();
      await p.waitForFunction(() => App.S?.file?.name === 'same_gel_high_contrast.tif');

      const afterSame = await p.evaluate(() => ({
        fileName: App.S.file.name,
        sha: App.S.file.sha256,
        expoCount: App.exposures ? App.exposures.length : 0,
        expIdx: App.expIdx,
        stripDomCount: document.querySelectorAll('#expoStrip:not(.hidden) .expo-item').length,
        crop: App.S.crop,
        rotation: App.S.rotation,
        lanes: App.S.lanes,
        groups: App.S.groups,
        conditions: App.S.conditions,
        markers: App.S.markers,
        arrows: App.S.arrows,
        boxes: App.S.boxes,
        brackets: App.S.brackets,
        labels: App.S.labels,
        notes: App.S.notes
      }));

      assert.equal(afterSame.fileName, 'same_gel_high_contrast.tif');
      assert.notEqual(afterSame.sha, before.sha);
      assert.equal(afterSame.expoCount, 2, 'old and new exposures both sit in exposure strip');
      assert.equal(afterSame.expIdx, 1);
      assert.equal(afterSame.stripDomCount, 2);
      assert.deepEqual(afterSame.crop, before.crop, 'crop 100% kept');
      assert.equal(afterSame.rotation, before.rotation, 'rotation 100% kept');
      assert.deepEqual(afterSame.lanes, before.lanes, 'lanes, nameRuns & nameStyle 100% kept');
      assert.deepEqual(afterSame.groups, before.groups, 'groups 100% kept');
      assert.deepEqual(afterSame.conditions, before.conditions, 'conditions 100% kept');
      assert.deepEqual(afterSame.markers, before.markers, 'markers & manual anchors 100% kept');
      assert.deepEqual(afterSame.arrows, before.arrows, 'arrows 100% kept');
      assert.deepEqual(afterSame.boxes, before.boxes, 'zoom-inset boxes 100% kept');
      assert.deepEqual(afterSame.brackets, before.brackets, 'brackets 100% kept');
      assert.deepEqual(afterSame.labels, before.labels, 'side labels 100% kept');
      assert.deepEqual(afterSame.notes, before.notes, 'in-gel notes 100% kept');

      // Clicking the 1st exposure item switches back to the original image seamlessly
      await p.locator('#expoStrip .expo-item[data-k="0"]').click();
      await p.waitForFunction(() => App.S.file.name === 'silent_fresh.tif');
      await p.locator('#expoStrip .expo-item[data-k="1"]').click();
      await p.waitForFunction(() => App.S.file.name === 'same_gel_high_contrast.tif');

      // Undo 3 times (2 exposure switches + 1 same-size replacement)
      await p.evaluate(() => { App.undo(); App.undo(); App.undo(); });
      const undone = await p.evaluate(() => ({
        fileName: App.S.file.name,
        sha: App.S.file.sha256,
        exposures: App.exposures,
        stripHidden: document.getElementById('expoStrip').classList.contains('hidden'),
        lane1Runs: App.S.lanes[App.figureLanes()[1]].nameRuns
      }));
      assert.equal(undone.fileName, 'silent_fresh.tif');
      assert.equal(undone.sha, before.sha);
      assert.equal(undone.exposures, null);
      assert.equal(undone.stripHidden, true);
      assert.equal(undone.lane1Runs.length, 2);

      // Redo brings back the replaced exposure state
      await p.evaluate(() => App.redo());
      assert.equal(await p.evaluate(() => App.S.file.name), 'same_gel_high_contrast.tif');
      assert.equal(await p.evaluate(() => App.exposures?.length), 2);
    });

    // 2. Different-size gel replacement: auto-detects new crop/lanes, carries semantic labels, drops pixel-bound boxes/arrows with honest toast, supports undo
    await check('different-size gel replacement auto-detects new crop & lanes, maps names/groups/conditions/marker model without forcing pixel boxes, and undoes cleanly', async () => {
      const prevSnap = await p.evaluate(() => ({
        fileName: App.S.file.name,
        sha: App.S.file.sha256,
        w: App.src.w,
        h: App.src.h,
        boxesCount: App.S.boxes.length,
        arrowsCount: App.S.arrows.length
      }));

      // Set a distinct preferred DNA ladder & style on the old gel before replacing with a larger 1640x1120 gel
      await p.evaluate(() => {
        App.S.markers[0].ladderId = 'gr1kb';
        App.S.markers[0].unit = 'kb';
        App.S.style.fontFamily = 'Times New Roman';
        App.S.style.frame = true;
        App.commit();
      });

      const repRes = await p.evaluate(async () => {
        const g2 = Demo.makeGel({ w: 1640, h: 1120, lanes: 12, tilt: 0.4, ladder: 'gr1kb', seed: 29 });
        const f2 = new File([Demo.encodeTiff16(g2)], 'rerun_larger_gel.tif', { type: 'image/tiff' });
        await UI.replaceWithAnnotations([f2]);
        const fl = App.figureLanes();
        return {
          fileName: App.S.file.name,
          w: App.src.w,
          h: App.src.h,
          crop: App.S.crop,
          figLaneCount: fl.length,
          names: fl.slice(0, 5).map(i => App.S.lanes[i].name),
          lane1Runs: App.S.lanes[fl[1]].nameRuns,
          lane1Style: App.S.lanes[fl[1]].nameStyle,
          groups: App.S.groups.map(g => ({ fromRel: fl.indexOf(g.from), toRel: fl.indexOf(g.to), text: g.text, color: g.color })),
          condName: App.S.conditions[0]?.name,
          condVals: fl.slice(0, 5).map(i => App.S.conditions[0]?.values[i]),
          markerLadder: App.S.markers[0]?.ladderId,
          markerUnit: App.S.markers[0]?.unit,
          fontFamily: App.S.style.fontFamily,
          frame: App.S.style.frame,
          arrows: App.S.arrows.length,
          boxes: App.S.boxes.length,
          brackets: App.S.brackets.length,
          notes: App.S.notes.length,
          toasts: [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent).join(' | ')
        };
      });

      assert.equal(repRes.fileName, 'rerun_larger_gel.tif');
      assert.equal(repRes.w, 1640);
      assert.equal(repRes.h, 1120);
      assert(repRes.figLaneCount >= 10, 'new gel keeps its own full detected lane range');
      assert.equal(repRes.names[1], 'lacZ+');
      assert.equal(repRes.names[2], 'WT-1');
      assert.equal(repRes.names[3], 'KO-1');
      assert.equal(repRes.names[4], 'NTC');
      assert.equal(repRes.lane1Runs[0].italic, true);
      assert.equal(repRes.lane1Runs[1].script, 'sup');
      assert.equal(repRes.lane1Runs[1].color, 'red');
      assert.deepEqual(repRes.lane1Style, { pt: 9.5, angle: '30' });
      assert.deepEqual(repRes.groups, [{ fromRel: 1, toRel: 3, text: ' Treatment A ', color: 'red' }]);
      assert.equal(repRes.condName, 'IPTG');
      assert.deepEqual(repRes.condVals.slice(1, 4), ['+', '+', '−']);
      assert.equal(repRes.markerLadder, 'gr1kb');
      assert.equal(repRes.markerUnit, 'kb');
      assert.equal(repRes.fontFamily, 'Times New Roman');
      assert.equal(repRes.frame, true);
      assert.equal(repRes.arrows, 0, 'pixel-bound arrows must not be pasted onto different-sized gel');
      assert.equal(repRes.boxes, 0, 'pixel-bound zoom boxes must not be pasted onto different-sized gel');
      assert.equal(repRes.brackets, 0);
      assert.equal(repRes.notes, 0);
      assert.match(repRes.toasts, /箭头|区域放大框|band arrows|region boxes/, 'toast honestly states skipped pixel annotations');

      // Single Ctrl+Z undo restores the previous 1400x1000 gel, its pixels, and its zoom box + arrow!
      const restoredOld = await p.evaluate(() => {
        App.undo();
        return {
          fileName: App.S.file.name,
          sha: App.S.file.sha256,
          w: App.src.w,
          h: App.src.h,
          boxesCount: App.S.boxes.length,
          arrowsCount: App.S.arrows.length
        };
      });
      assert.equal(restoredOld.fileName, prevSnap.fileName);
      assert.equal(restoredOld.sha, prevSnap.sha);
      assert.equal(restoredOld.w, prevSnap.w);
      assert.equal(restoredOld.h, prevSnap.h);
      assert.equal(restoredOld.boxesCount, 1);
      assert.equal(restoredOld.arrowsCount, 1);

      // Redo returns to the rerun gel so it is saved in IndexedDB history for the next test
      await p.evaluate(async () => { App.redo(); await App.saveDraft(); });
    });

    // 3. "Reuse recent project" toolbar dropdown: metadata-only (zero image decoding), crop/lanes untouched, cross-gelType safe, undoable
    await check('Reuse recent project reads history metadata without decoding images, preserves crop & lane lines, and supports undo + empty/blocked states', async () => {
      // Open a brand new fresh gel so the previous annotated projects sit in IndexedDB history
      await ready('zh');
      const baseState = await p.evaluate(() => ({
        crop: JSON.parse(JSON.stringify(App.S.crop)),
        laneXs: App.S.lanes.map(l => l.x),
        snap: App.snapshot()
      }));

      // Instrument TIFF.decodeBuffer to prove Reuse recent NEVER decodes historical source images
      await p.evaluate(() => {
        window.__decodeCalls = 0;
        const orig = TIFF.decodeBuffer;
        TIFF.decodeBuffer = async function (...args) {
          window.__decodeCalls++;
          return orig.apply(this, args);
        };
      });

      await p.locator('#reuseRecentMenu summary').click();
      await p.locator('#reuseRecentList .reuse-item').first().waitFor({ state: 'visible', timeout: 10000 });
      await p.screenshot({ path: path.join(dir, 'reuse-recent-dropdown-zh.png') });

      const menuInfo = await p.evaluate(() => ({
        decodeCalls: window.__decodeCalls,
        itemCount: document.querySelectorAll('#reuseRecentList .reuse-item').length,
        firstText: document.querySelector('#reuseRecentList .reuse-item')?.textContent || ''
      }));
      assert.equal(menuInfo.decodeCalls, 0, 'listing recent projects must never decode historical image bytes');
      assert(menuInfo.itemCount >= 1);
      assert.match(menuInfo.firstText, /WT-1|lacZ/);

      await p.locator('#reuseRecentList .reuse-item').first().click();
      await p.waitForFunction(() => !document.getElementById('reuseRecentMenu').open);

      const afterReuse = await p.evaluate(() => {
        const fl = App.figureLanes();
        return {
          decodeCalls: window.__decodeCalls,
          crop: App.S.crop,
          laneXs: App.S.lanes.map(l => l.x),
          names: fl.slice(0, 5).map(i => App.S.lanes[i].name),
          runs1: App.S.lanes[fl[1]].nameRuns,
          groupCount: App.S.groups.length,
          condCount: App.S.conditions.length,
          markerLadder: App.S.markers[0]?.ladderId
        };
      });
      assert.equal(afterReuse.decodeCalls, 0, 'applying history annotations must never decode historical image bytes');
      assert.deepEqual(afterReuse.crop, baseState.crop, 'crop must remain 100% untouched');
      assert.deepEqual(afterReuse.laneXs, baseState.laneXs, 'lane lines must remain 100% untouched');
      assert.equal(afterReuse.names[1], 'lacZ+');
      assert.equal(afterReuse.names[2], 'WT-1');
      assert.equal(afterReuse.runs1[0].italic, true);
      assert.equal(afterReuse.groupCount, 1);
      assert.equal(afterReuse.condCount, 1);
      assert.equal(afterReuse.markerLadder, 'gr1kb');

      // Single Ctrl+Z undoes the history reuse
      await p.evaluate(() => App.undo());
      assert.equal(await p.evaluate(() => App.snapshot()), baseState.snap);
      await p.evaluate(() => App.redo());

      // Cross-gelType safety: applying a DNA history project onto a protein gel keeps protein marker ladder
      await ready('en', 'demo=protein');
      const protLadderBefore = await p.evaluate(() => App.S.markers[0].ladderId);
      await p.locator('#reuseRecentMenu summary').click();
      await p.locator('#reuseRecentList .reuse-item').first().waitFor({ state: 'visible', timeout: 10000 });
      await p.locator('#reuseRecentList .reuse-item').first().click();
      await p.waitForFunction(() => !document.getElementById('reuseRecentMenu').open);
      const protAfter = await p.evaluate(() => ({
        kind: App.gelKind(),
        ladderId: App.S.markers[0].ladderId,
        ladderKind: Ladders.kindOf(Ladders.get(App.S.markers[0].ladderId)),
        lane1Name: App.S.lanes[App.figureLanes()[1]].name
      }));
      assert.equal(protAfter.kind, 'protein');
      assert.equal(protAfter.ladderId, protLadderBefore, 'mismatched DNA ladder must not overwrite protein gel marker');
      assert.equal(protAfter.ladderKind, 'protein');
      assert.equal(protAfter.lane1Name, 'lacZ+');
    });

    // 4. Real 4-format export verification (SVG / PNG / TIFF / PPTX) after annotation reuse
    await check('SVG, PNG, TIFF and editable PPTX exports accurately reflect reused annotations and formatting', async () => {
      await ready('en');
      await p.locator('#reuseRecentMenu summary').click();
      await p.locator('#reuseRecentList .reuse-item').first().waitFor({ state: 'visible', timeout: 10000 });
      await p.locator('#reuseRecentList .reuse-item').first().click();
      await p.waitForFunction(() => !document.getElementById('reuseRecentMenu').open);

      const exp = await p.evaluate(async () => {
        const S = App.S, f = App.buildFigure(false);
        const pngCanvas = await Export.svgToCanvas(f.svg, f.w, f.h, 300);
        const ctx2 = pngCanvas.getContext('2d');
        const px = ctx2.getImageData(0, 0, pngCanvas.width, pngCanvas.height).data;
        let darkPixels = 0, redPixels = 0;
        for (let i = 0; i < px.length; i += 16) {
          if (px[i] < 120 && px[i + 1] < 120 && px[i + 2] < 120) darkPixels++;
          if (px[i] > 170 && px[i + 1] < 70 && px[i + 2] < 70) redPixels++;
        }
        let tiffBlob = null, pptxBlob = null;
        const prevDeliver = Export.deliver;
        Export.deliver = blob => { if (!tiffBlob) tiffBlob = blob; else pptxBlob = blob; return true; };
        try {
          await Export.exportTIFF(f.svg, f.w, f.h, 300, 'reused.tif', S);
          await PPTX.exportFile('reused.pptx');
        } finally {
          Export.deliver = prevDeliver;
        }
        const tiffDecoded = await TIFF.decodeBuffer(await tiffBlob.arrayBuffer(), 'reused.tif');
        return {
          svgHasText: f.svg.includes('lacZ') && f.svg.includes('WT-1') && f.svg.includes('Treatment A') && f.svg.includes('IPTG'),
          pngSize: [pngCanvas.width, pngCanvas.height],
          darkPixels,
          redPixels,
          tiffSize: [tiffDecoded.width, tiffDecoded.height],
          pptxBytes: [...new Uint8Array(await pptxBlob.arrayBuffer())]
        };
      });

      assert(exp.svgHasText, 'exported SVG contains reused formatted lane names, group and condition');
      assert(exp.darkPixels > 500, 'exported PNG rendered gel & text pixels');
      assert(exp.redPixels > 5, 'exported PNG rendered red superscript / group label');
      assert.deepEqual(exp.tiffSize, exp.pngSize, 'TIFF dimensions match 300 dpi raster');
      const pptx = readPptx(Buffer.from(exp.pptxBytes));
      const slideXml = pptx.get('ppt/slides/slide1.xml').toString('utf8');
      assert(slideXml.includes('lacZ') && slideXml.includes('WT-1') && slideXml.includes('Treatment A'), 'PPTX contains editable text shapes');
      assert(/baseline="[1-9]\d*"/.test(slideXml), 'PPTX preserves positive superscript run baseline');
      assert(slideXml.includes('<a:srcRect'), 'PPTX preserves native image crop');
    });

    // 5. Recent lane-name suggestions (mouse click, keyboard ↑/↓ + Enter, single delete, clear all, IME safety, Tab/Enter jump safety)
    await check('recent lane-name suggestions remember submissions, filter, support click & keyboard fill, delete/clear, and never break IME or Tab/Enter lane jumping', async () => {
      await ready('zh');
      await p.evaluate(() => App.clearRecentLaneNames());
      assert.deepEqual(await p.evaluate(() => App.recentLaneNames()), []);

      const fl = await p.evaluate(() => UI.figLanes());

      // Type and submit 3 names via Enter jumping across lanes (verifies Enter jump works seamlessly)
      await p.evaluate(i => FigEdit.openEd('lane', i), fl[1]);
      await p.locator('#floatEd:not(.hidden)').waitFor();
      await p.locator('#floatEd').fill('Input-5%');
      await p.locator('#floatEd').press('Enter');
      // Now automatically on fl[2]
      await p.waitForFunction(expected => document.getElementById('floatEd').placeholder.includes(String(expected + 1)), fl[2]);
      await p.locator('#floatEd').fill('Anti-Flag');
      // Apply italic formatting to Anti-Flag before pressing Tab to fl[3]
      await p.locator('#fedItalic').click();
      await p.locator('#floatEd').press('Tab');
      await p.waitForFunction(expected => document.getElementById('floatEd').placeholder.includes(String(expected + 1)), fl[3]);
      await p.locator('#floatEd').fill('IgG-Ctrl');
      await p.locator('#floatEd').press('Enter');

      // Check memory order (most recent first, deduplicated)
      const remembered = await p.evaluate(() => App.recentLaneNames());
      assert.deepEqual(remembered.map(x => x.text), ['IgG-Ctrl', 'Anti-Flag', 'Input-5%']);
      assert.equal(remembered[1].runs?.[0]?.italic, true, 'formatted run is remembered with recent name');

      // Open fl[4]: suggestion panel appears inside #fedBar without overlapping text tools
      await p.evaluate(i => FigEdit.openEd('lane', i), fl[4]);
      await p.locator('#fedSuggest:not(.hidden)').waitFor();
      await p.screenshot({ path: path.join(dir, 'lane-suggest-zh.png') });

      const noOverlap = await p.evaluate(() => {
        const s = document.getElementById('fedSuggest').getBoundingClientRect();
        const t = document.getElementById('fedTextTools').getBoundingClientRect();
        const ed = document.getElementById('floatEd').getBoundingClientRect();
        return s.bottom <= t.top + 1 && (s.top >= ed.bottom - 1 || document.getElementById('fedBar').getBoundingClientRect().bottom <= ed.top + 1);
      });
      assert(noOverlap, 'suggestion list never overlaps formatting buttons or input field');

      // IME composition safety: ArrowDown & Enter during composition must NOT pick a suggestion or jump lanes
      await p.evaluate(() => {
        const fed = document.getElementById('floatEd');
        fed.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
        fed.value = 'an';
        fed.dispatchEvent(new Event('input', { bubbles: true }));
        fed.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', isComposing: true, keyCode: 229, bubbles: true, cancelable: true }));
        fed.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, keyCode: 229, bubbles: true, cancelable: true }));
      });
      assert(await p.locator('#floatEd').isVisible(), 'IME Enter did not close editor');
      assert.equal(await p.locator('#floatEd').inputValue(), 'an');
      await p.evaluate(() => {
        const fed = document.getElementById('floatEd');
        fed.value = 'Anti';
        fed.dispatchEvent(new Event('input', { bubbles: true }));
        fed.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
      });

      // Filtered to "Anti-Flag"; select via ArrowDown + Enter -> fills "Anti-Flag" with italic runs!
      assert.equal(await p.locator('#fedSuggest [data-recent-pick]').count(), 1);
      await p.locator('#floatEd').press('ArrowDown');
      assert(await p.locator('#fedSuggest .fed-suggest-row.is-active').count() === 1);
      await p.locator('#floatEd').press('Enter');
      assert.equal(await p.locator('#floatEd').inputValue(), 'Anti-Flag');
      // Another Enter commits fl[4] and jumps to fl[5]
      await p.locator('#floatEd').press('Enter');
      await p.waitForFunction(expected => document.getElementById('floatEd').placeholder.includes(String(expected + 1)), fl[5]);
      assert.equal(await p.evaluate(i => App.S.lanes[i].nameRuns?.[0]?.italic, fl[4]), true, 'italic runs restored from keyboard suggestion');

      // Mouse click on suggestion & single-item delete + clear all on fl[5]
      await p.locator('#fedSuggest [data-recent-del="0"]').click(); // deletes most recent ('Anti-Flag')
      assert.deepEqual(await p.evaluate(() => App.recentLaneNames().map(x => x.text)), ['IgG-Ctrl', 'Input-5%']);
      await p.locator('#fedSuggest [data-recent-pick="1"]').click(); // clicks 'Input-5%'
      assert.equal(await p.locator('#floatEd').inputValue(), 'Input-5%');

      // Re-type empty to show remaining items, then click Clear all
      await p.locator('#floatEd').fill('');
      p.once('dialog', d => d.accept());
      await p.locator('#fedSuggest [data-recent-clear]').click();
      assert.deepEqual(await p.evaluate(() => App.recentLaneNames()), []);
      assert(await p.locator('#fedSuggest').evaluate(el => el.classList.contains('hidden')));
      await p.locator('#floatEd').press('Escape');

      // Cap at 50 items check
      const capLen = await p.evaluate(() => {
        for (let i = 1; i <= 62; i++) App.rememberLaneNames(`Sample-${i}`);
        return App.recentLaneNames().length;
      });
      assert.equal(capLen, 50, 'recent lane names capped at 50 entries');
    });

    // 6. Prefilled 1-lane-per-line bulk paste box preserving untouched lane formatting & undo
    await check('bulk paste box prefills current 1-lane-per-line names, preserves untouched nameRuns/nameStyle on tweak, and undoes in one step', async () => {
      await ready('zh');
      const setup = await p.evaluate(() => {
        const fl = App.figureLanes();
        NameText.write(App.S.lanes[fl[1]], [{ text: 'galK', italic: true }, { text: '2', script: 'sub' }]);
        App.S.lanes[fl[1]].nameStyle = { pt: 10, angle: '45' };
        App.S.lanes[fl[2]].name = 'Old-Name';
        App.S.lanes[fl[4]].name = 'Keep-Me';
        App.commit();
        return { fl, snapBefore: App.snapshot() };
      });

      await p.locator('#btnBulkNames').click();
      await p.locator('#figureNames:not(.hidden)').waitFor();
      const prefilled = await p.locator('#laneBulk').inputValue();
      const lines = prefilled.split('\n');
      assert.equal(lines.length, setup.fl.length, 'one line per visible figure lane, including empty lanes');
      assert.equal(lines[1], 'galK2');
      assert.equal(lines[2], 'Old-Name');
      assert.equal(lines[3], '', 'unnamed lane preserved as empty line');
      assert.equal(lines[4], 'Keep-Me');

      // Tweak only line 2 ('Old-Name' -> 'Tweaked-WT') and fill line 3 ('Inserted-KO'), leaving line 1 ('galK2') untouched
      lines[2] = 'Tweaked-WT';
      lines[3] = 'Inserted-KO';
      await p.locator('#laneBulk').fill(lines.join('\n'));
      await p.locator('#btnBulkApply').click();

      const afterBulk = await p.evaluate(fl => ({
        names: fl.slice(0, 5).map(i => App.S.lanes[i].name),
        lane1Runs: App.S.lanes[fl[1]].nameRuns,
        lane1Style: App.S.lanes[fl[1]].nameStyle,
        recentTop: App.recentLaneNames().slice(0, 2).map(x => x.text)
      }), setup.fl);

      assert.equal(afterBulk.names[1], 'galK2');
      assert.equal(afterBulk.names[2], 'Tweaked-WT');
      assert.equal(afterBulk.names[3], 'Inserted-KO');
      assert.equal(afterBulk.names[4], 'Keep-Me');
      assert.equal(afterBulk.lane1Runs[0].italic, true, 'untouched lane keeps italic run');
      assert.equal(afterBulk.lane1Runs[1].script, 'sub', 'untouched lane keeps subscript run');
      assert.deepEqual(afterBulk.lane1Style, { pt: 10, angle: '45' }, 'untouched lane keeps individual nameStyle');
      assert(afterBulk.recentTop.includes('Tweaked-WT') && afterBulk.recentTop.includes('Inserted-KO'));

      // Single Ctrl+Z reverts the bulk edit completely
      await p.evaluate(() => App.undo());
      assert.equal(await p.evaluate(() => App.snapshot()), setup.snapBefore);
    });

    // 7. Custom Marker direct deletion (model chooser + library manager + in-use fallback + star/preset cleanup + undo)
    await check('custom Marker can be deleted directly in chooser & library manager (built-ins have no delete button); in-use deletion falls back cleanly and supports undo', async () => {
      await ready('zh');

      // Create two custom DNA ladders; apply Custom-InUse to lane 1 marker, star it, and set in prefs
      const customIds = await p.evaluate(async () => {
        await Ladders.ready;
        Ladders.setFavorites(['gr1kb']); // starred fallback candidate
        const c1 = Ladders.saveCustom('Lab Custom InUse', [6000, 3000, 1500, 750, 250], 'dna');
        const c2 = Ladders.saveCustom('Lab Custom Unused', [4000, 2000, 1000, 500], 'dna');
        Ladders.toggleFavorite(c1.id);
        Ladders.toggleFavorite(c2.id);
        MarkerUI.applyModel(App.S.markers[0], c1.id);
        App.setPref('ladderId', c1.id);
        await Ladders.flush();
        return { c1: c1.id, c2: c2.id };
      });

      // Open model chooser: verify built-in rows have 0 delete buttons while custom rows have delete buttons
      await p.locator('[data-mi="0"] [data-f="ladder"]').click();
      await p.locator('#markerModelDlg:not(.hidden)').waitFor();
      await p.screenshot({ path: path.join(dir, 'marker-chooser-custom-del-zh.png') });

      const chooserCheck = await p.evaluate(({ c1, c2 }) => {
        const rows = [...document.querySelectorAll('#markerModelResults .marker-model-row')];
        const builtInWithDel = rows.filter(r => {
          const id = r.querySelector('[data-model-id]')?.dataset.modelId;
          return id && !Ladders.get(id)?.custom && r.querySelector('[data-del-custom]');
        });
        const customDelBtns = [...document.querySelectorAll('#markerModelResults [data-del-custom]')].map(b => b.dataset.delCustom);
        const previewHasDelForCustom = !!document.getElementById('markerModelDeleteCustom');
        return { builtInWithDel: builtInWithDel.length, customDelBtns, previewHasDelForCustom, hasC1: customDelBtns.includes(c1), hasC2: customDelBtns.includes(c2) };
      }, customIds);

      assert.equal(chooserCheck.builtInWithDel, 0, 'built-in markers must NEVER show a delete button');
      assert(chooserCheck.hasC1 && chooserCheck.hasC2, 'custom markers show direct delete button in chooser rows');
      assert(chooserCheck.previewHasDelForCustom, 'selected custom marker shows Delete button in preview pane');

      // QA-06a: #markerModelDeleteCustom must carry clear red danger styling with readable contrast
      const dangerStyle = await p.locator('#markerModelDeleteCustom').evaluate(el => {
        const cs = getComputedStyle(el);
        const fg = cs.color.match(/\d+/g).slice(0, 3).map(Number);
        const bg = cs.backgroundColor.match(/\d+/g).slice(0, 3).map(Number);
        const lum = rgb => {
          const c = rgb.map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
          return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
        };
        const l1 = lum(fg), l2 = lum(bg);
        const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        return { fg, bg, ratio };
      });
      assert(dangerStyle.fg[0] >= 170 && dangerStyle.fg[0] > dangerStyle.fg[1] + 80 && dangerStyle.fg[0] > dangerStyle.fg[2] + 80,
        `Delete ladder button must look visibly red (${JSON.stringify(dangerStyle.fg)})`);
      assert(dangerStyle.ratio >= 4.5, `Delete ladder button contrast >= 4.5 (${dangerStyle.ratio})`);

      // Select a built-in ladder in preview -> preview Delete button disappears
      await p.locator('#markerModelResults [data-model-id="gr1kbplus"]').click();
      assert.equal(await p.locator('#markerModelDeleteCustom').count(), 0, 'built-in preview has no delete button');

      // Directly delete the IN-USE custom marker c1 right from its chooser row!
      await p.locator(`#markerModelResults [data-del-custom="${customIds.c1}"]`).click();

      const afterInUseDel = await p.evaluate(c1 => ({
        dlgStillOpen: !document.getElementById('markerModelDlg').classList.contains('hidden'),
        existsInLib: !!Ladders.get(c1),
        inFavorites: Ladders.favorites().includes(c1),
        prefLadderId: App.prefs().ladderId || null,
        appPrefLadder: App.prefLadder,
        activeMarkerLadder: App.S.markers[0].ladderId,
        activeBandsCount: App.S.markers[0].bands.length,
        toasts: [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent).join(' | ')
      }), customIds.c1);

      assert.equal(afterInUseDel.dlgStillOpen, true, 'chooser stays open and responsive after deleting a row');
      assert.equal(afterInUseDel.existsInLib, false, 'deleted custom marker removed from catalogue');
      assert.equal(afterInUseDel.inFavorites, false, 'deleted custom marker cleaned from starred list');
      assert.notEqual(afterInUseDel.prefLadderId, customIds.c1, 'deleted custom marker cleaned from saved prefs');
      assert.notEqual(afterInUseDel.appPrefLadder, customIds.c1);
      assert.equal(afterInUseDel.activeMarkerLadder, 'gr1kb', 'in-use lane automatically fell back to available starred ladder');
      assert(afterInUseDel.activeBandsCount > 5, 'fallback ladder bands matched automatically');
      assert.match(afterInUseDel.toasts, /已删除自定义 Marker|自动切换/);

      await p.locator('#markerModelCancel').click();

      // Undo restores c1 definition AND lane 1's custom marker assignment!
      const undoneCustom = await p.evaluate(c1 => {
        App.undo();
        return {
          restoredDef: Ladders.get(c1)?.name || null,
          activeLadder: App.S.markers[0].ladderId
        };
      }, customIds.c1);
      assert.equal(undoneCustom.restoredDef, 'Lab Custom InUse');
      assert.equal(undoneCustom.activeLadder, customIds.c1);
      await p.evaluate(() => App.redo());
      assert.equal(await p.evaluate(c1 => !!Ladders.get(c1), customIds.c1), false);

      // Now delete the second custom marker c2 from Marker Library management (#customList) without confirm blocking
      await p.locator('#btnMarkerLib').click();
      await p.locator('#markerLibDlg:not(.hidden)').waitFor();
      await p.locator('#customLadderAdv').evaluate(d => { d.open = true; });
      assert.equal(await p.locator(`#customList [data-cdel="${customIds.c2}"]`).count(), 1);
      await p.locator(`#customList [data-cdel="${customIds.c2}"]`).click();
      assert.equal(await p.evaluate(c2 => !!Ladders.get(c2), customIds.c2), false);
      assert.equal(await p.locator(`#customList [data-cdel="${customIds.c2}"]`).count(), 0);
      await p.locator('#btnMarkerLibDone').click();
    });

    // 8. Bilingual round-trip (zh <-> en), responsive viewports (1440 / 1280 / 390 phone), blocked storage & file:// offline build
    await check('bilingual dynamic toggle, 1440/1280/390px viewport bounds, blocked-storage graceful fallback, and single-file file:// offline check', async () => {
      await ready('zh');
      // Toggle zh -> en -> zh in the same session and check dynamic text without engineering jargon
      await p.locator('#btnLang').click();
      assert.equal(await p.locator('#reuseRecentMenu summary').innerText(), 'Reuse recent');
      assert.match(await p.locator('#menuReplaceKeep span').innerText(), /Replace image \(keep labels\)/);

      await p.locator('#btnLang').click();
      assert.equal(await p.locator('#reuseRecentMenu summary').innerText(), '沿用最近项目');
      assert.match(await p.locator('#menuReplaceKeep span').innerText(), /保留标注，更换底图/);

      // Narrow desktop 1280x800 check
      await p.setViewportSize({ width: 1280, height: 800 });
      await p.locator('#reuseRecentMenu summary').click();
      await p.waitForTimeout(80);
      const box1280 = await p.locator('#reuseRecentFields').boundingBox();
      assert(box1280.x >= 0 && box1280.x + box1280.width <= 1280, 'dropdown stays inside 1280px viewport');
      await p.screenshot({ path: path.join(dir, 'narrow-1280-zh.png') });
      await p.keyboard.press('Escape');

      // Mobile 390x844 check (both languages)
      const mCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const mp = await mCtx.newPage();
      const mErrs = [];
      mp.on('pageerror', e => mErrs.push(e.message));
      await mp.goto(`${base}/index.html?demo=1&lang=zh`);
      await mp.waitForFunction(() => document.title.startsWith('READY '), null, { timeout: 120000 });
      await mp.locator('#reuseRecentMenu summary').click();
      await mp.waitForTimeout(100);
      const mBox = await mp.locator('#reuseRecentFields').boundingBox();
      assert(mBox.x >= 0 && mBox.x + mBox.width <= 390, `phone reuse dropdown fits 390px (${JSON.stringify(mBox)})`);
      await mp.screenshot({ path: path.join(dir, 'mobile-390-reuse-zh.png') });
      await mp.keyboard.press('Escape');
      await mp.locator('#btnMore').click();
      assert(await mp.locator('#moreSheet [data-m="replaceKeep"]').isVisible(), 'phone More sheet exposes Replace image (keep labels)');
      await mp.keyboard.press('Escape');

      // QA-03: Mobile 390x844 recent lane-name suggestions touch header & unclipped × delete button
      await mp.evaluate(() => {
        App.clearRecentLaneNames();
        App.rememberLaneNames([
          'Anti-Phospho-ERK1/2 (Thr202/Tyr204)',
          'WT-Control-Rep1',
          'KO-Clone-A2',
          'Input-5%',
          'IgG-Mock',
          'NTC-Blank'
        ]);
        if (window.Mobile) Mobile.setView('fig');
        const fl = UI.figLanes();
        FigEdit.openEd('lane', fl[1]);
      });
      await mp.locator('#fedSuggest:not(.hidden)').waitFor();
      await mp.screenshot({ path: path.join(dir, 'mobile-390-suggest-zh.png') });
      const mSuggestMetrics = await mp.evaluate(() => {
        const headText = document.querySelector('#fedSuggest .fed-suggest-head span')?.textContent || '';
        const barRect = document.getElementById('fedBar').getBoundingClientRect();
        const listRect = document.querySelector('#fedSuggest .fed-suggest-list').getBoundingClientRect();
        const del = document.querySelector('#fedSuggest .fed-suggest-del');
        const delRect = del.getBoundingClientRect();
        const cs = getComputedStyle(del);
        const contentW = delRect.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        return {
          headText,
          barH: barRect.height,
          barRight: barRect.right,
          listRight: listRect.right,
          delW: delRect.width,
          delH: delRect.height,
          contentW,
          delRight: delRect.right
        };
      });
      assert(mSuggestMetrics.headText.includes('点选填入') && !mSuggestMetrics.headText.includes('↑↓'),
        `touch suggestion header should be touch-specific (${mSuggestMetrics.headText})`);
      assert(mSuggestMetrics.delW >= 30 && mSuggestMetrics.contentW >= 28,
        `mobile × button must not be crushed by #fedBar button padding (${JSON.stringify(mSuggestMetrics)})`);
      assert(mSuggestMetrics.delRight <= mSuggestMetrics.listRight + 1 && mSuggestMetrics.barRight <= 390,
        `mobile × button must stay inside list & 390px viewport (${JSON.stringify(mSuggestMetrics)})`);
      assert(mSuggestMetrics.barH <= 375, `mobile #fedBar stays compact for soft keyboard (${mSuggestMetrics.barH})`);
      await mp.locator('#fedSuggest [data-recent-del="0"]').click();
      assert.equal(await mp.evaluate(() => App.recentLaneNames().length), 5, 'tapping mobile × removes item cleanly');
      assert.deepEqual(mErrs, []);
      await mCtx.close();

      // Blocked localStorage + blocked IndexedDB context: empty/fallback states work with zero unhandled errors
      const bCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const bp = await bCtx.newPage();
      const bErrs = [];
      bp.on('pageerror', e => bErrs.push(e.message));
      await bp.addInitScript(() => {
        const deny = () => { throw new DOMException('Blocked', 'SecurityError'); };
        Object.defineProperty(window, 'localStorage', { get: deny });
        Object.defineProperty(window, 'indexedDB', { get: deny });
      });
      await bp.goto(`${base}/index.html?demo=1&lang=zh`);
      await bp.waitForFunction(() => document.title.startsWith('READY '), null, { timeout: 120000 });
      // Memory fallback for recent lane names works even when localStorage throws
      const memNames = await bp.evaluate(() => {
        App.rememberLaneNames(['WT-Mem', 'KO-Mem']);
        return App.recentLaneNames().map(x => x.text);
      });
      assert.deepEqual(memNames, ['WT-Mem', 'KO-Mem']);
      // Reuse recent menu degrades gracefully when IndexedDB is blocked
      await bp.locator('#reuseRecentMenu summary').click();
      await bp.waitForFunction(() => /限制了本地缓存|unavailable/.test(document.getElementById('reuseRecentList').textContent));
      assert.deepEqual(bErrs, []);
      await bCtx.close();

      // Offline single-file dist/GelFigure.html over file:// with zero external network requests
      const oneFile = path.join(root, 'dist', 'GelFigure.html');
      assert(fs.existsSync(oneFile), 'dist/GelFigure.html exists');
      const fCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const fp = await fCtx.newPage();
      const fErrs = [], extReqs = [];
      fp.on('pageerror', e => fErrs.push(e.message));
      fp.on('request', req => { if (/^https?:/i.test(req.url())) extReqs.push(req.url()); });
      await fp.goto(pathToFileURL(oneFile).href);
      await fp.locator('#btnDemo').click();
      await fp.waitForFunction(() => !!window.App?.S && App.S.lanes.length > 0, null, { timeout: 60000 });
      await fp.locator('#btnBulkNames').click();
      const bulkLines = (await fp.locator('#laneBulk').inputValue()).split('\n');
      assert(bulkLines.length >= 8, 'offline file:// prefilled bulk names');
      assert.deepEqual(extReqs, [], 'zero external HTTP(S) requests from offline single-file');
      assert.deepEqual(fErrs, []);
      await fCtx.close();
    });

    // 9. Round-1 QA adversarial regressions (QA-01, QA-02, QA-04, QA-05, QA-06b)
    await check('QA-01 & QA-06b: bulk paste handles Excel/comma trailing newlines without wiping trailing lanes, and toggling #figureNames rescales preview', async () => {
      await p.setViewportSize({ width: 1280, height: 800 });
      await ready('zh');
      const fl = await p.evaluate(() => {
        const lanes = UI.figLanes();
        App.S.lanes[lanes[6]].name = 'Keep-Lane7';
        App.commit();
        return lanes;
      });
      const svgHClosed0 = await p.locator('#preview svg').evaluate(el => el.getBoundingClientRect().height);

      // Open bulk box -> preview shrinks to fit smaller #previewBox; closing restores full preview height (QA-06b)
      await p.locator('#btnBulkNames').click();
      await p.locator('#figureNames:not(.hidden)').waitFor();
      await p.waitForTimeout(40);
      const svgHOpen = await p.locator('#preview svg').evaluate(el => el.getBoundingClientRect().height);
      assert(svgHOpen < svgHClosed0, `preview shrinks while bulk box is open (${svgHOpen} < ${svgHClosed0})`);

      // QA-01a: Excel single-row paste with trailing \n
      await p.locator('#laneBulk').fill('M\tWT-1\tKO-1\tKO-2\tNTC\n');
      await p.locator('#btnBulkApply').click();
      await p.waitForTimeout(40);
      const svgHRestored = await p.locator('#preview svg').evaluate(el => el.getBoundingClientRect().height);
      assert(Math.abs(svgHRestored - svgHClosed0) <= 4, `closing bulk box rescales preview back (${svgHRestored} vs ${svgHClosed0})`);

      let laneNames = await p.evaluate(idx => idx.map(i => App.S.lanes[i].name), fl);
      assert.deepEqual(laneNames.slice(0, 5), ['M', 'WT-1', 'KO-1', 'KO-2', 'NTC']);
      assert.equal(laneNames[6], 'Keep-Lane7', 'Excel single-row paste must not wipe lanes beyond pasted columns');

      // QA-01b: 2-row Excel table paste with trailing \n
      await p.locator('#btnBulkNames').click();
      await p.locator('#laneBulk').fill('M\tA1\tA2\nA3\tA4\n');
      await p.locator('#btnBulkApply').click();
      laneNames = await p.evaluate(idx => idx.map(i => App.S.lanes[i].name), fl);
      assert.deepEqual(laneNames.slice(0, 5), ['M', 'A1', 'A2', 'A3', 'A4']);
      assert.equal(laneNames[6], 'Keep-Lane7', '2-row tab paste preserves untouched trailing lanes');

      // QA-01c: Comma/semicolon single-line paste with trailing \n
      await p.locator('#btnBulkNames').click();
      await p.locator('#laneBulk').fill('M, S1, S2；S3\n');
      await p.locator('#btnBulkApply').click();
      laneNames = await p.evaluate(idx => idx.map(i => App.S.lanes[i].name), fl);
      assert.deepEqual(laneNames.slice(0, 5), ['M', 'S1', 'S2', 'S3', 'A4']);
      assert.equal(laneNames[6], 'Keep-Lane7', 'comma paste with trailing newline preserves lane 5 and lane 7');
    });

    await check('QA-02: Reuse recent never resurrects deleted custom ladders across gel types, clears stale names from longer prior projects, and guards async state identity', async () => {
      // 2a: Create custom DNA ladder -> archive DNA project -> delete custom DNA ladder -> apply on protein gel
      await ready('zh');
      const dnaHist = await p.evaluate(async () => {
        await Ladders.ready;
        const c = Ladders.saveCustom('QA-Deleted-DNA-Ladder', [8000, 4000, 2000, 1000, 500], 'dna');
        MarkerUI.applyModel(App.S.markers[0], c.id);
        const fl = App.figureLanes();
        for (let k = 1; k < fl.length; k++) App.S.lanes[fl[k]].name = `ProjA-${k}`;
        App.commit();
        await App.saveDraft();
        const projAId = App.projectId;
        UI.deleteCustomLadder(c.id);
        await Ladders.flush();
        return { customDnaId: c.id, projAId, existsAfterDel: !!Ladders.get(c.id) };
      });
      assert.equal(dnaHist.existsAfterDel, false);

      // Switch to a protein gel and reuse the DNA project's annotations
      await ready('zh', 'demo=protein');
      const afterCrossApply = await p.evaluate(async ({ customDnaId, projAId }) => {
        const r = await App.applyHistoryAnnotations(projAId);
        return {
          ok: r.ok,
          resurrected: !!Ladders.get(customDnaId),
          allDnaIds: Ladders.all('dna').map(l => l.id),
          lane1Name: App.S.lanes[App.figureLanes()[1]].name,
          markerKind: Ladders.kindOf(Ladders.get(App.S.markers[0].ladderId))
        };
      }, dnaHist);
      assert.equal(afterCrossApply.ok, true);
      assert.equal(afterCrossApply.lane1Name, 'ProjA-1');
      assert.equal(afterCrossApply.markerKind, 'protein');
      assert.equal(afterCrossApply.resurrected, false, 'deleted custom DNA ladder must NEVER be resurrected when applying onto a protein gel');
      assert(!afterCrossApply.allDnaIds.includes(dnaHist.customDnaId));

      // 2b: Create a shorter 5-lane project B, then on an 11-lane gel apply 11-lane project A followed by 5-lane project B
      await ready('zh');
      const projBId = await p.evaluate(async () => {
        const fl = App.figureLanes();
        App.setLaneRange(fl[0], fl[4]); // 5 visible lanes
        const fl5 = App.figureLanes();
        App.S.lanes[fl5[0]].name = 'M';
        for (let k = 1; k < fl5.length; k++) App.S.lanes[fl5[k]].name = `ProjB-${k}`;
        App.commit();
        await App.saveDraft();
        return App.projectId;
      });

      await ready('zh');
      const shortOverLong = await p.evaluate(async ({ projAId, projBId }) => {
        await App.applyHistoryAnnotations(projAId);
        const namesAfterA = App.figureLanes().map(i => App.S.lanes[i].name);
        await App.applyHistoryAnnotations(projBId);
        const namesAfterB = App.figureLanes().map(i => App.S.lanes[i].name);
        App.undo();
        const namesAfterUndo = App.figureLanes().map(i => App.S.lanes[i].name);
        return { namesAfterA, namesAfterB, namesAfterUndo };
      }, { projAId: dnaHist.projAId, projBId });

      assert.equal(shortOverLong.namesAfterA[5], 'ProjA-5');
      assert.deepEqual(shortOverLong.namesAfterB.slice(0, 5), ['M', 'ProjB-1', 'ProjB-2', 'ProjB-3', 'ProjB-4']);
      assert(shortOverLong.namesAfterB.slice(5).every(n => n === ''),
        `lanes 6..N must be cleared of ProjA stale names (${JSON.stringify(shortOverLong.namesAfterB)})`);
      assert.equal(shortOverLong.namesAfterUndo[5], 'ProjA-5', 'undo restores ProjA names cleanly');

      // 2c: Async state identity guard when App.S is replaced mid-flight
      const raceCheck = await p.evaluate(async projBId => {
        const pending = App.applyHistoryAnnotations(projBId);
        const fresh = JSON.parse(JSON.stringify(App.S));
        fresh.lanes.forEach((l, i) => { l.name = i === 0 ? 'M' : `Fresh-${i}`; });
        App.S = fresh;
        const res = await pending;
        return { res, lane1: App.S.lanes[1].name };
      }, projBId);
      assert.equal(raceCheck.res.ok, false);
      assert.equal(raceCheck.res.stale, true);
      assert.equal(raceCheck.lane1, 'Fresh-1', 'in-flight applyHistoryAnnotations must not mutate replaced App.S');
    });

    await check('QA-04 & QA-05: recent suggestions preserve literal asterisks (2*3*4, *ctrl*), and same-size replacement refreshes #histo cache immediately', async () => {
      await ready('zh');
      await p.evaluate(() => App.clearRecentLaneNames());
      const fl = await p.evaluate(() => UI.figLanes());

      // QA-04: Enter literal "2*3*4" and "*ctrl*" without italic, then pick them from suggestions on subsequent lanes
      await p.evaluate(i => FigEdit.openEd('lane', i), fl[1]);
      await p.locator('#floatEd:not(.hidden)').waitFor();
      await p.locator('#floatEd').fill('2*3*4');
      await p.locator('#floatEd').press('Enter');
      await p.waitForFunction(expected => document.getElementById('floatEd').placeholder.includes(String(expected + 1)), fl[2]);
      await p.locator('#floatEd').fill('*ctrl*');
      await p.locator('#floatEd').press('Enter');
      await p.waitForFunction(expected => document.getElementById('floatEd').placeholder.includes(String(expected + 1)), fl[3]);

      // On fl[3], pick '*ctrl*' (index 0); commit; on fl[4], pick '2*3*4' (index 1); commit
      await p.locator('#fedSuggest [data-recent-pick="0"]').click();
      assert.equal(await p.locator('#floatEd').inputValue(), '*ctrl*');
      await p.locator('#floatEd').press('Enter');
      await p.waitForFunction(expected => document.getElementById('floatEd').placeholder.includes(String(expected + 1)), fl[4]);
      await p.locator('#fedSuggest [data-recent-pick="1"]').click();
      assert.equal(await p.locator('#floatEd').inputValue(), '2*3*4');
      await p.locator('#floatEd').press('Enter');
      await p.locator('#floatEd').press('Escape');

      const starCheck = await p.evaluate(idx => [1, 2, 3, 4].map(k => ({
        name: App.S.lanes[idx[k]].name,
        hasItalic: (App.S.lanes[idx[k]].nameRuns || []).some(r => r.italic)
      })), fl);
      assert.deepEqual(starCheck, [
        { name: '2*3*4', hasItalic: false },
        { name: '*ctrl*', hasItalic: false },
        { name: '*ctrl*', hasItalic: false },
        { name: '2*3*4', hasItalic: false }
      ]);

      // QA-05: Open manual contrast details (#contrastManual) so #histo is visible, then replace with same-size image
      const histDiff = await p.evaluate(async () => {
        const det = document.getElementById('contrastManual');
        if (det) det.open = true;
        App.emit('change');
        await new Promise(r => requestAnimationFrame(r));
        const histSignature = () => {
          const cv = document.getElementById('histo');
          const px = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
          let grayCount = 0, sumX = 0;
          for (let y = 0; y < cv.height; y++) {
            for (let x = 0; x < cv.width; x++) {
              const i = (y * cv.width + x) * 4;
              // grey histogram bars (#c3cad4, optionally under translucent blue level fill -> alpha > 200 & R > 140)
              if (px[i + 3] > 200 && px[i] > 140) { grayCount++; sumX += x; }
            }
          }
          return { grayCount, meanX: grayCount ? +(sumX / grayCount).toFixed(2) : 0 };
        };
        const savedLevels = Object.assign({}, App.S.levels);
        const beforeSig = histSignature();

        const raw = App.rawSrc;
        const shifted = new Float32Array(raw.data.length);
        for (let i = 0; i < shifted.length; i++) shifted[i] = Math.min(1, 0.55 + raw.data[i] * 0.42);
        const f = new File([Demo.encodeTiff16({ width: raw.w, height: raw.h, data: shifted })], 'histo_shifted_same.tif', { type: 'image/tiff' });
        await App.replaceImageKeepAnnotations([f]);
        Object.assign(App.S.levels, savedLevels);
        App.emit('change');
        await new Promise(r => requestAnimationFrame(r));
        const afterSig = histSignature();
        return { beforeSig, afterSig };
      });
      assert(histDiff.beforeSig.grayCount > 0 && histDiff.afterSig.grayCount > 0);
      assert(Math.abs(histDiff.afterSig.meanX - histDiff.beforeSig.meanX) > 15,
        `#histo must update immediately after same-size image replacement (${JSON.stringify(histDiff)})`);
    });

    await check('zero uncaught page errors across suite', async () => {
      assert.deepEqual(pageErrors, []);
    });
  } finally {
    await ctx.close();
  }
  return out;
}

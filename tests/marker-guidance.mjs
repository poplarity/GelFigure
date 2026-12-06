import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export async function markerGuidanceChecks(browser, base, root, engine) {
  const results = [], ctx = await browser.newContext({ viewport: { width: 1500, height: 1000 } }), p = await ctx.newPage(), errors = [];
  p.on('pageerror', e => errors.push(e.message));
  const check = async (name, fn) => {
    try { await fn(); results.push(['ok', 'marker guidance: ' + name]); }
    catch (e) { results.push(['FAIL', 'marker guidance: ' + name, e.stack]); }
  };
  const dir = path.join(root, 'test-results', 'marker-guidance', engine);
  fs.mkdirSync(dir, { recursive: true });
  const load = async (lang = 'en') => {
    await p.goto(`${base}/index.html?demo=1&lang=${lang}`);
    await p.waitForFunction(() => document.title.startsWith('READY '), null, { timeout: 120000 });
  };
  try {
    await load('zh');
    await check('starred favourites prioritise matching marker lane over crowded sample lane', async () => {
      const r = await p.evaluate(async () => {
        // Synthetic 8-lane DNA gel: lane 1 has Tiangen D2000 (6 bands + 1 extra peak = 7 peaks),
        // lane 4 is a crowded 11-band sample lane that scores strongly against a larger unstarred ladder.
        const W = 800, H = 700, data = new Float32Array(W * H).fill(0.1);
        const xs = [100, 180, 260, 340, 420, 500, 580, 660];
        const yOf = bp => 110 + 460 * Math.log(5000 / bp) / Math.log(50);
        const addBand = (cx, cy, amp, sig = 5) => {
          for (let y = Math.max(0, Math.round(cy - 20)); y <= Math.min(H - 1, Math.round(cy + 20)); y++) {
            const gy = Math.exp(-0.5 * ((y - cy) / sig) ** 2);
            for (let x = Math.max(0, Math.round(cx - 20)); x <= Math.min(W - 1, Math.round(cx + 20)); x++)
              data[y * W + x] += amp * gy * Math.exp(-0.5 * ((x - cx) / 11) ** 2);
          }
        };
        const d2000 = Ladders.get('tiangen2000').sizes;
        d2000.forEach(bp => addBand(xs[1], yOf(bp), 0.75));
        addBand(xs[1], 75, 0.35); // extra well-edge peak on marker lane
        // Crowded sample lane with 11 bands from gr100plus
        Ladders.get('gr100plus').sizes.slice(0, 11).forEach(bp => addBand(xs[4], yOf(bp), 0.78));
        // Other sample lanes with 1-2 bands
        [0, 2, 3, 5, 6, 7].forEach(k => addBand(xs[k], yOf(750), 0.65));

        const favBefore = Ladders.favorites(), prefBefore = App.prefs().onlyFavLadders;
        try {
          Ladders.setFavorites([]); App.setPref('onlyFavLadders', false);
          await App.load({ name: 'synthetic-fav-priority.tif', buffer: Demo.encodeTiff16({ width: W, height: H, data, bright: true, bits: 16 }) });
          const unstarred = App.S.markers.map(m => ({ lane: m.lane, ladder: m.ladderId }));
          Ladders.setFavorites(['tiangen2000']);
          App.autoMarkers();
          const starred = App.S.markers.map(m => ({ lane: m.lane, ladder: m.ladderId }));
          return { unstarred, starred };
        } finally {
          Ladders.setFavorites(favBefore); App.setPref('onlyFavLadders', !!prefBefore);
        }
      });
      assert(r.starred.some(m => m.lane === 1 && m.ladder === 'tiangen2000'), 'expected starred tiangen2000 on lane 1, got ' + JSON.stringify(r));
    });

    await check('two-marker gel anchors starred marker lane first and still detects companion marker', async () => {
      const r = await p.evaluate(async () => {
        const W = 1000, H = 760, data = new Float32Array(W * H);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++)
          data[y * W + x] = 0.04 + (x > 90 && x < 910 && y > 60 && y < 700 ? 0.04 : 0);
        const xs = [190, 275, 360, 445, 530, 615, 700, 785];
        const yOf = bp => 120 + 500 * Math.log(10000 / bp) / Math.log(100);
        const addBand = (cx, cy, amp, sig = 4) => {
          for (let y = Math.max(0, Math.round(cy - 18)); y <= Math.min(H - 1, Math.round(cy + 18)); y++) {
            const gy = Math.exp(-0.5 * ((y - cy) / sig) ** 2);
            for (let x = Math.max(0, Math.round(cx - 22)); x <= Math.min(W - 1, Math.round(cx + 22)); x++)
              data[y * W + x] += amp * gy * Math.exp(-0.5 * ((x - cx) / 14) ** 2);
          }
        };
        xs.forEach(cx => addBand(cx, 85, 0.07, 5)); // faint wells across all lanes
        Ladders.get('yeasen100plus').sizes.forEach(bp => addBand(xs[0], yOf(bp), 0.78));
        Ladders.get('neb1kb').sizes.forEach(bp => addBand(xs[7], yOf(bp), 0.78));
        [1, 2, 3, 4, 5, 6].forEach(k => addBand(xs[k], yOf(1000), 0.65));

        const favBefore = Ladders.favorites(), prefBefore = App.prefs().onlyFavLadders;
        try {
          Ladders.setFavorites(['yeasen100plus']); App.setPref('onlyFavLadders', false);
          await App.load({ name: 'synthetic-two-markers.tif', buffer: Demo.encodeTiff16({ width: W, height: H, data, bright: true, bits: 16 }) });
          return App.S.markers.map(m => ({ lane: m.lane, ladder: m.ladderId }));
        } finally {
          Ladders.setFavorites(favBefore); App.setPref('onlyFavLadders', !!prefBefore);
        }
      });
      assert.equal(r.length, 2, 'expected 2 markers, got ' + JSON.stringify(r));
      assert.equal(r[0].ladder, 'yeasen100plus');
      assert.equal(r[1].ladder, 'neb1kb');
    });

    await load('zh');
    await check('starred-marker guidance bar, direct star button in chooser and re-detect work cleanly', async () => {
      assert(await p.locator('#markerFavBar').isVisible());
      assert(await p.locator('#btnFavManage').isVisible());
      await p.locator('#btnFavManage').click();
      await p.locator('#markerLibDlg').waitFor({ state: 'visible' });
      assert(await p.locator('#favAdv').evaluate(e => e.open), 'Starred list should open directly');
      await p.locator('#btnMarkerLibDone').click();

      const truth = await p.evaluate(() => App.S.markers[0].ladderId);
      const before = await p.evaluate(() => App.snapshot());
      await p.locator('[data-mi="0"] [data-f="ladder"]').click();
      await p.locator('#markerModelDlg').waitFor({ state: 'visible' });
      await p.locator(`[data-star-id="${truth}"]`).click();
      assert.equal(await p.evaluate(() => App.snapshot()), before, 'starring in chooser must not mutate figure');
      assert(await p.evaluate(id => Ladders.isFavorite(id), truth));
      await p.locator('#markerModelCancel').click();
      assert((await p.locator('#markerFavText').textContent()).includes('★'));
      assert(await p.locator('#btnRedetectFav').isVisible());
      await p.locator('#btnRedetectFav').click();
      assert.equal(await p.evaluate(() => App.S.markers[0].ladderId), truth);
      await p.evaluate(() => Ladders.setFavorites([]));
    });

    await load('en');
    await check('2-point quick align guides top -> bottom and auto-aligns all remaining bands', async () => {
      // Corrupt band positions on purpose to simulate a poorly aligned marker
      const truth = await p.evaluate(() => {
        const m = App.S.markers[0];
        const map = new Map(m.bands.filter(b => b.matched).map(b => [b.bp, b.y]));
        const lad = Ladders.get(m.ladderId);
        // Pick a top band and bottom band that actually exist as matched bands on the demo gel
        const matched = lad.sizes.filter(bp => map.has(bp));
        const first = matched[0], last = matched[matched.length - 1], mid = matched[Math.floor(matched.length / 2)];
        // Sabotage all bands: shift them down/wrong and mark unmatched so fit is low
        m.bands.forEach((b, i) => { b.y = App.S.crop.y + 30 + i * 5; b.matched = i < 2; b.manual = false; b.show = i < 2; });
        m.score = 0.25;
        App.commit();
        return { first, last, mid, yFirst: map.get(first), yLast: map.get(last), yMid: map.get(mid), totalMatched: matched.length };
      });
      assert(await p.locator('.mk-card[data-mi="0"] .marker-align-tip').isVisible(), 'low-fit card should show 2-point guide tip');
      await p.locator('[data-mi="0"] [data-f="guide"]').click();
      await p.waitForSelector('#markerReference:not(.hidden)');
      const refBox = await p.locator('#markerReference').boundingBox();
      assert(refBox.width <= 180, 'reference card width must stay <= 180px');
      assert(await p.locator('#markerTwoPointStart').isVisible());

      await p.locator('#markerTwoPointStart').click();
      assert.equal(await p.evaluate(() => MarkerUI.twoStep()), 1);
      assert(await p.locator('.marker-quick-box.is-active').isVisible());
      // Explicitly select the top visible matched band (even if it matches sizes[0] or another top band)
      await p.locator(`#markerReference [data-size="${truth.first}"]`).click();
      assert.equal(await p.evaluate(() => MarkerUI.twoStep()), 1, 'picking top band keeps step 1 ready');

      const pt1 = await p.evaluate(y => {
        const r = document.getElementById('editor').getBoundingClientRect();
        const q = Editor.toScr(App.S.lanes[App.S.markers[0].lane].x, y);
        return { x: r.left + q.x, y: r.top + q.y };
      }, truth.yFirst);
      await p.mouse.move(pt1.x, pt1.y);
      await p.mouse.click(pt1.x, pt1.y);

      assert.equal(await p.evaluate(() => MarkerUI.twoStep()), 2, 'must advance automatically to step 2');
      assert(await p.evaluate(() => MarkerUI.pendingSize()));

      // Select the bottom matched band if sizes.at(-1) isn't the one visible
      await p.locator(`#markerReference [data-size="${truth.last}"]`).click();
      const pt2 = await p.evaluate(y => {
        const r = document.getElementById('editor').getBoundingClientRect();
        const q = Editor.toScr(App.S.lanes[App.S.markers[0].lane].x, y);
        return { x: r.left + q.x, y: r.top + q.y };
      }, truth.yLast);
      await p.mouse.move(pt2.x, pt2.y);
      await p.mouse.click(pt2.x, pt2.y);

      assert.equal(await p.evaluate(() => MarkerUI.twoStep()), 'done');
      assert.equal(await p.evaluate(() => MarkerUI.pendingSize()), false);
      assert(await p.locator('.marker-quick-box.is-done').isVisible());

      const aligned = await p.evaluate(mid => {
        const m = App.S.markers[0], b = m.bands.find(x => x.bp === mid);
        return { matched: m.bands.filter(x => x.matched || x.manual).length, shown: m.bands.filter(x => x.show).length, midMatched: b.matched, midShow: b.show, midY: b.y };
      }, truth.mid);
      assert(aligned.matched >= truth.totalMatched - 1, 'expected remaining bands to align: ' + JSON.stringify(aligned));
      assert(aligned.midMatched && aligned.midShow, 'intermediate band should be matched and shown');
      assert(Math.abs(aligned.midY - truth.yMid) < 6, `intermediate band off: ${aligned.midY} vs ${truth.yMid}`);

      await p.screenshot({ path: path.join(dir, 'two-point-done.png') });
      await p.locator('#markerReferenceClose').click();
    });

    await check('explicitly hidden band stays hidden when 2-point alignment reveals other bands, and undo works', async () => {
      const r = await p.evaluate(() => {
        const m = App.S.markers[0], target = m.bands.find(b => b.matched && b.show && !b.manual);
        const cb = document.querySelector(`[data-mi="0"] details[data-section="bands"] [data-band="${m.bands.indexOf(target)}"]`);
        document.querySelector('[data-mi="0"] details[data-section="bands"]').open = true;
        cb.click();
        const hidBefore = !App.S.markers[0].bands.find(b => b.bp === target.bp).show;
        const first = App.S.markers[0].bands[0];
        App.matchMarkers(false, [App.S.markers[0]]);
        const hidAfter = !App.S.markers[0].bands.find(b => b.bp === target.bp).show;
        App.undo();
        const restored = App.S.markers[0].bands.find(b => b.bp === target.bp).show;
        return { hidBefore, hidAfter, restored, bp: first.bp };
      });
      assert.deepEqual({ hidBefore: r.hidBefore, hidAfter: r.hidAfter, restored: r.restored }, { hidBefore: true, hidAfter: true, restored: true });
    });

    await check('phone viewport keeps compact reference card with 2-point guide inside bounds', async () => {
      await p.setViewportSize({ width: 390, height: 844 });
      await p.locator('#mNav [data-view="panel"]').click();
      await p.locator('[data-mi="0"] [data-f="guide"]').click();
      await p.waitForSelector('#markerReference:not(.hidden)');
      const ref = await p.locator('#markerReference').boundingBox();
      assert(ref.width <= 140, 'phone reference card width must stay <= 140');
      assert(await p.locator('#markerTwoPointStart').isVisible());
      await p.locator('#markerReferenceClose').click();
      await p.setViewportSize({ width: 1500, height: 1000 });
    });

    await check('mixed-marker gel with dense 100bp and compressed top bands detects all 3 markers with fav chips', async () => {
      const r = await p.evaluate(async () => {
        const W = 900, H = 500, data = new Float32Array(W * H).fill(0.08);
        const xs = [110, 195, 280, 365, 450, 535, 620, 705, 790];
        const yOf = bp => 65 + 370 * Math.pow(Math.log(10000 / bp) / Math.log(100), 1.08);
        const addBand = (cx, cy, amp, sig = 5.5) => {
          for (let y = Math.max(0, Math.round(cy - 22)); y <= Math.min(H - 1, Math.round(cy + 22)); y++) {
            const gy = Math.exp(-0.5 * ((y - cy) / sig) ** 2);
            for (let x = Math.max(0, Math.round(cx - 20)); x <= Math.min(W - 1, Math.round(cx + 20)); x++)
              data[y * W + x] += amp * gy * Math.exp(-0.5 * ((x - cx) / 11) ** 2);
          }
        };
        const y100 = Ladders.get('yeasen100plus').sizes;
        // Dense mid cluster (500..1200) sits partially merged in outer lanes, yet outer markers + middle 1kb agree
        [0, 8].forEach(idx => y100.forEach(bp => addBand(xs[idx], yOf(bp), bp >= 500 && bp <= 1200 ? 0.55 : 0.78, bp >= 500 && bp <= 1200 ? 7.5 : 5)));
        const y1k = Ladders.get('yeasen1kb').sizes;
        y1k.forEach(bp => addBand(xs[3], bp >= 4000 ? yOf(5000) : yOf(bp), 0.78, 5.5));
        [1, 2, 4, 5, 6, 7].forEach(k => addBand(xs[k], yOf(750), 0.65, 5));

        const favBefore = Ladders.favorites(), prefBefore = App.prefs().onlyFavLadders;
        try {
          Ladders.setFavorites(['yeasen100plus', 'yeasen1kb']); App.setPref('onlyFavLadders', false);
          await App.load({ name: 'synthetic-mixed-ladders.tif', buffer: Demo.encodeTiff16({ width: W, height: H, data, bright: true, bits: 16 }) });
          const detected = App.S.markers.map(m => ({ lane: m.lane, ladder: m.ladderId, matched: m.bands.filter(b => b.matched).length }));
          const chips = [...document.querySelectorAll('.mk-card[data-mi="0"] .marker-fav-chip')].map(el => el.dataset.favChip);
          const mergeHints = document.querySelectorAll('.marker-merge-hint').length;
          // 1-click quick chip switch on marker 0
          const inactive = document.querySelector('.mk-card[data-mi="0"] .marker-fav-chip:not(.on)');
          if (inactive) inactive.click();
          const switched = App.S.markers[0]?.ladderId;
          return { detected, chips, mergeHints, switched };
        } finally {
          Ladders.setFavorites(favBefore); App.setPref('onlyFavLadders', !!prefBefore);
        }
      });
      assert.deepEqual(r.detected.map(m => [m.lane, m.ladder]), [[0, 'yeasen100plus'], [3, 'yeasen1kb'], [8, 'yeasen100plus']], 'got ' + JSON.stringify(r.detected));
      assert.deepEqual(r.chips, ['yeasen100plus', 'yeasen1kb']);
      assert(r.mergeHints >= 1, 'expected merged-band hint on compressed-top marker');
      assert.equal(r.switched, 'yeasen1kb');
    });

    await check('no unhandled errors in marker guidance checks', async () => assert.deepEqual(errors, []));
  } finally {
    await ctx.close();
  }

  await check('first-time lab preset onboarding saves custom marker + style persistently across reload and auto-applies to imports', async () => {
    const c = await browser.newContext({ viewport: { width: 1440, height: 960 } });
    try {
      const page = await c.newPage();
      const errs = [];
      page.on('pageerror', e => errs.push(e.message));
      await page.goto(`${base}/index.html?lang=zh`);
      await page.waitForSelector('#presetCard.is-new');
      assert(await page.locator('#presetDlg').evaluate(el => el.classList.contains('hidden')), 'first visit must not block with a modal');
      await page.locator('#btnStartPreset').click();
      await page.locator('#presetDlg').waitFor({ state: 'visible' });

      // Fork a close built-in model ("Customise"), add one band visually via pill button, rename and save!
      await page.locator('[data-pfork="dl2000"]').click();
      assert.equal(await page.locator('#presetCustomAdv').evaluate(e => e.open), true, 'Customise button should open visual band builder');
      await page.locator('#presetBandPalette [data-pband="1500"]').click(); // add 1500 bp -> 7-band custom DL2000!
      assert(await page.locator('#presetMiniDiagram svg line').count() === 7, 'mini diagram should render 7 preview bands');
      await page.locator('#presetCustomName').fill('LabCustom7');
      await page.locator('#btnPresetAddCustom').click();
      await page.waitForFunction(() => document.querySelector('#presetFavChips')?.textContent.includes('LabCustom7'));

      // Also verify searching an absent brand auto-opens the visual builder with name pre-filled
      await page.locator('#presetLadderSearch').fill('NoSuchBrand');
      assert.equal(await page.locator('#presetCustomAdv').evaluate(e => e.open), true, 'missing search match should auto-open visual builder');
      assert.equal(await page.locator('#presetCustomName').inputValue(), 'NoSuchBrand');
      await page.locator('#presetLadderSearch').fill('');

      await page.locator('#presetFont').selectOption('Times New Roman');
      await page.locator('#presetFontPt').fill('8');
      await page.locator('#presetDpi').selectOption('300');
      await page.locator('#presetDnaUnit').selectOption('bp-inline');
      await page.locator('#presetLaneNum').selectOption('sample');
      await page.locator('#presetFrame').check();
      await page.locator('#btnPresetSave').click();
      await page.waitForSelector('#presetCard.is-saved');

      // Reload completely to prove durable browser persistence
      await page.reload();
      await page.waitForSelector('#presetCard.is-saved');
      const cardText = await page.locator('#presetCard').textContent();
      assert(cardText.includes('LabCustom7') && cardText.includes('Times New Roman'), 'preset card must persist across reload: ' + cardText);

      // Import a synthetic gel matching the 7-band custom ladder and verify automatic detection + styling
      const applied = await page.evaluate(async () => {
        const W = 860, H = 680, data = new Float32Array(W * H);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++)
          data[y * W + x] = 0.04 + (x > 60 && x < 800 && y > 55 && y < 625 ? 0.04 : 0);
        const xs = [130, 225, 320, 415, 510, 605, 700];
        const yOf = bp => 105 + 430 * Math.log(3000 / bp) / Math.log(40);
        const addBand = (cx, cy, amp, sig = 4.5) => {
          for (let y = Math.max(0, Math.round(cy - 18)); y <= Math.min(H - 1, Math.round(cy + 18)); y++) {
            const gy = Math.exp(-0.5 * ((y - cy) / sig) ** 2);
            for (let x = Math.max(0, Math.round(cx - 20)); x <= Math.min(W - 1, Math.round(cx + 20)); x++)
              data[y * W + x] += amp * gy * Math.exp(-0.5 * ((x - cx) / 12) ** 2);
          }
        };
        xs.forEach(cx => addBand(cx, 78, 0.07, 5));
        [2000, 1500, 1000, 750, 500, 250, 100].forEach(bp => addBand(xs[0], yOf(bp), 0.78));
        [1500, 750, 300, 1200, 500, 200].forEach((bp, idx) => addBand(xs[idx + 1], yOf(bp), 0.65));
        await App.load({ name: 'preset-auto.tif', buffer: Demo.encodeTiff16({ width: W, height: H, data, bright: true, bits: 16 }) });
        const m0 = App.S.markers[0];
        return {
          ladderName: m0 && Ladders.get(m0.ladderId)?.name,
          unit: m0?.unit,
          font: App.S.style.fontFamily,
          pt: App.S.style.fontPt,
          dpi: App.S.style.dpi,
          laneNumbers: App.S.style.laneNumbers,
          laneNumberMode: App.S.style.laneNumberMode,
          frame: App.S.style.frame
        };
      });
      assert.deepEqual(applied, {
        ladderName: 'LabCustom7',
        unit: 'bp-inline',
        font: 'Times New Roman',
        pt: 8,
        dpi: 300,
        laneNumbers: true,
        laneNumberMode: 'sample',
        frame: true
      });
      assert.deepEqual(errs, []);
    } finally {
      await c.close();
    }
  });

  await check('offline single HTML includes starred guidance and 2-point alignment without network', async () => {
    const c = await browser.newContext();
    try {
      await c.setOffline(true);
      const page = await c.newPage();
      await page.goto(pathToFileURL(path.join(root, 'dist/GelFigure.html')).href + '?demo=1&lang=zh');
      await page.waitForFunction(() => document.title.startsWith('READY '), null, { timeout: 120000 });
      assert(await page.locator('#markerFavBar').isVisible());
      await page.evaluate(() => MarkerUI.open(0));
      assert(await page.locator('#markerTwoPointStart').isVisible());
    } finally {
      await c.close();
    }
  });
  return results;
}

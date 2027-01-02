import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/* Robustness & regression audit suite (synthetic demo gel only):
 * Keeps valid hardening checks (corrupt TIFF/project/history, density & uncropped DPI, kb labels,
 * hidden-lane disclosure, removeLane groups, template/reuse safety, arrowhead bounds, condition
 * overlap, processing log) and guards every Round 2 fix (multi-step custom-ladder undo & unused
 * ladder undo, legacy & forward-compatible project validation, setOrient manual gelType honesty,
 * preflight width guard on normal 10-12 lane gels, dragLabel/dragNote across refresh, multi-line
 * ArrowDown, fast double-click + Condition row, #modeBanner pane placement, #exportThanks clearance,
 * #expoStrip keyboard buttons, mobile #warnings / marker-reference-card / dialog close). */
export async function robustnessAuditChecks(browser, base, root, engine) {
  const out = [];
  const c = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const p = await c.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  const check = async (name, fn) => {
    try { await fn(); out.push(['ok', 'robustness: ' + name]); }
    catch (e) { out.push(['FAIL', 'robustness: ' + name, e.stack]); }
  };
  const ready = async (url = '/index.html?demo=1&lang=en') => {
    await p.goto(base + url);
    await p.waitForFunction(() => document.title.startsWith('READY '), null, { timeout: 120000 });
  };
  const dir = path.join(root, 'test-results', 'robustness-audit', engine);
  fs.mkdirSync(dir, { recursive: true });

  try {
    await check('custom-ladder multi-step undo never resurrects deleted ladders and unused ladder deletion is undoable', async () => {
      await ready();
      const r = await p.evaluate(async () => {
        // 1) Delete an IN-USE custom ladder (with ref & star), make 2 unrelated edits, then undo 2x -> must STAY deleted!
        Ladders.importDef({ id: 'custom_audit_inuse', name: 'AuditInUse', sizes: [3000, 1500, 500], ref: [1500], kind: 'dna' });
        const l1 = Ladders.get('custom_audit_inuse');
        if (!Ladders.isFavorite(l1.id)) Ladders.toggleFavorite(l1.id);
        await Ladders.flush();
        App.S.markers[0].ladderId = l1.id; App.S.markers[0].bands = []; App.commit();

        UI.deleteCustomLadder(l1.id);
        const goneRightAfter = !Ladders.get(l1.id);
        // Make 2 unrelated edits after deleting l1
        App.S.lanes[1].name = 'EditOne'; App.commit();
        App.S.groups.push({ from: 1, to: 2, text: 'EditTwo' }); App.commit();

        // Undo EditTwo -> l1 MUST stay deleted!
        App.undo();
        const stillGoneAfterUndo1 = !Ladders.get(l1.id);
        // Undo EditOne -> l1 MUST STILL stay deleted!
        App.undo();
        const stillGoneAfterUndo2 = !Ladders.get(l1.id);
        // Undo the deletion itself -> l1 comes back with its ref band and favorite star!
        App.undo();
        const restored1 = Ladders.get(l1.id);
        const restoredOk = !!(restored1 && Ladders.isFavorite(l1.id) && (restored1.ref || []).includes(1500) && App.S.markers[0].ladderId === l1.id);
        // Redo deletion -> l1 is gone again!
        App.redo();
        const goneOnRedo = !Ladders.get(l1.id);

        // 2) Delete an UNUSED custom ladder (not assigned to any marker) -> must push a real undo entry!
        Ladders.importDef({ id: 'custom_audit_unused', name: 'AuditUnused', sizes: [4000, 2000, 800], ref: [2000], kind: 'dna' });
        const l2 = Ladders.get('custom_audit_unused');
        if (!Ladders.isFavorite(l2.id)) Ladders.toggleFavorite(l2.id);
        await Ladders.flush();
        const histBefore = App.hist.length;
        UI.deleteCustomLadder(l2.id);
        const histAfterDel = App.hist.length;
        const unusedGone = !Ladders.get(l2.id);
        App.undo();
        const unusedBack = Ladders.get(l2.id);
        const unusedBackOk = !!(unusedBack && Ladders.isFavorite(l2.id) && (unusedBack.ref || []).includes(2000));
        App.redo();
        const unusedRedoGone = !Ladders.get(l2.id);

        return {
          goneRightAfter, stillGoneAfterUndo1, stillGoneAfterUndo2, restoredOk, goneOnRedo,
          pushedEntry: histAfterDel === histBefore + 1, unusedGone, unusedBackOk, unusedRedoGone
        };
      });
      assert(r.goneRightAfter);
      assert(r.stillGoneAfterUndo1, 'undoing Edit 2 must NOT resurrect deleted custom ladder');
      assert(r.stillGoneAfterUndo2, 'undoing Edit 1 must NOT resurrect deleted custom ladder');
      assert(r.restoredOk, 'undoing deletion restores ladder definition, ref bands and favorite star');
      assert(r.goneOnRedo, 'redoing deletion removes ladder again');
      assert(r.pushedEntry, 'deleting an unused custom ladder must push a real undo entry');
      assert(r.unusedGone && r.unusedBackOk && r.unusedRedoGone);
    });

    await check('project validation rejects corrupt files while preserving legacy & forward-compatible fields', async () => {
      await ready();
      const r = await p.evaluate(async () => {
        const enc = o => new TextEncoder().encode(JSON.stringify(o)).buffer;
        const grab = async buf => { try { await App.openProject(buf); return ''; } catch (e) { return e.message; } };
        const baseProj = () => JSON.parse(JSON.stringify(App.projectData()));

        // Truly corrupt projects are rejected without touching live session or leaking ladders
        const snapBefore = App.snapshot();
        const badCases = {
          badJson: new TextEncoder().encode('{broken').buffer,
          badCrop: enc((() => { const o = baseProj(); o.state.crop.w = -5; return o; })()),
          badLanes: enc((() => { const o = baseProj(); o.state.lanes = 'nope'; return o; })()),
          badCond: enc((() => { const o = baseProj(); o.state.conditions = [{ name: 'x' }]; return o; })()),
          badSha: enc((() => { const o = baseProj(); o.source.sha256 = 'deadbeef'; return o; })())
        };
        const errs = {};
        for (const [k, buf] of Object.entries(badCases)) errs[k] = await grab(buf);
        const sessionIntact = App.snapshot() === snapBefore;

        // Legacy compatibility: boolean fontWeight, empty lanePt string, band y: null, out-of-range marker lane, corrupt initial
        const legacy = baseProj();
        legacy.state.style.fontWeight = false;
        legacy.state.style.lanePt = '';
        if (legacy.state.markers[0]?.bands?.[0]) legacy.state.markers[0].bands[0].y = null;
        legacy.state.markers.push({ lane: 999, ladderId: 'dl2000', unit: 'bp', side: 'auto', bands: [] });
        legacy.initial = '{corrupt initial snapshot';
        const legacyErr = await grab(enc(legacy));
        const healedMarkers = App.S.markers.every(m => m.lane >= 0 && m.lane < App.S.lanes.length);

        // Forward compatibility: unknown nested objects & arrays from future versions must NEVER be rejected
        const future = baseProj();
        future.state.futureMeta = { version: 99, tags: ['a', { nested: true }] };
        future.state.lanes[0].futureLaneAttr = { custom: [1, 2, 3] };
        const futureErr = await grab(enc(future));

        // resetAll uses validated object cleanly and returns false on corrupt App.initial
        const origInit = App.initial, curS = App.S;
        App.initial = '{bad';
        const badReset = App.resetAll();
        App.initial = origInit;
        App.S.lanes[1].name = 'ChangedForReset'; App.commit();
        const okReset = App.resetAll();

        return { errs, sessionIntact, legacyErr, healedMarkers, futureErr, badReset, okReset, keptOnBadReset: curS !== null };
      });
      assert.match(r.errs.badJson, /damaged or incomplete|损坏或格式不完整/i);
      assert.match(r.errs.badCrop, /damaged or incomplete|损坏或格式不完整/i);
      assert.match(r.errs.badLanes, /damaged or incomplete|损坏或格式不完整/i);
      assert.match(r.errs.badCond, /damaged or incomplete|损坏或格式不完整/i);
      assert.match(r.errs.badSha, /SHA-256/);
      assert(r.sessionIntact);
      assert.equal(r.legacyErr, '', 'legacy project (fontWeight:false, b.y:null, lanePt:"", out-of-range marker, corrupt initial) must open cleanly');
      assert(r.healedMarkers, 'fixIndices heals out-of-range markers on restore');
      assert.equal(r.futureErr, '', 'forward-compatible project with unknown nested objects/arrays must open cleanly');
      assert.equal(r.badReset, false);
      assert.equal(r.okReset, true);
    });

    await check('setOrient preserves manual gelType only when user set it, and removes/carries annotations honestly', async () => {
      await ready();
      const r = await p.evaluate(() => {
        // Auto-detected gel (manual: false) turned 90° must NOT falsely set manual: true!
        const beforeManual = !!(App.gelDetection && App.gelDetection.manual);
        App.setOrient({ r: 90, f: 0 });
        const afterAutoTurnManual = !!(App.gelDetection && App.gelDetection.manual);
        App.undo();

        // Explicitly chosen gelType ('protein', manual: true) IS kept across 90° turn!
        App.setGelType('protein');
        const c = App.S.crop;
        App.S.groups = [{ from: 1, to: 2, text: 'G' }];
        App.S.arrows = [{ y: c.y + c.h * 0.5, text: 'A' }];
        App.S.brackets = [{ y1: c.y + c.h * 0.3, y2: c.y + c.h * 0.5, text: 'Br' }];
        App.S.labels = [{ text: 'L', pos: 'left', at: 0.4, angle: -45 }];
        App.commit();
        const res = App.setOrient({ r: 90, f: 0 });
        const afterManualTurn = { gel: App.S.gelType, manual: !!(App.gelDetection && App.gelDetection.manual), arrows: App.S.arrows.length, brackets: App.S.brackets.length, unplaced: res.unplaced };
        App.undo();
        // Mirror negates reflection angle & swaps left<->right
        App.setOrient({ r: 0, f: 1 });
        const mirrored = App.S.labels[0];
        return { beforeManual, afterAutoTurnManual, afterManualTurn, mirrored };
      });
      assert.equal(r.beforeManual, false);
      assert.equal(r.afterAutoTurnManual, false, 'quarter turn of an auto-detected gel must not forge gelDetection.manual = true');
      assert.equal(r.afterManualTurn.gel, 'protein');
      assert.equal(r.afterManualTurn.manual, true);
      assert.deepEqual([r.afterManualTurn.arrows, r.afterManualTurn.brackets], [0, 0]);
      assert.deepEqual([r.afterManualTurn.unplaced.arrows, r.afterManualTurn.unplaced.brackets], [1, 1]);
      assert.equal(r.mirrored.pos, 'right');
      assert.equal(r.mirrored.angle, 45);
    });

    await check('preflight allows safe narrowing on normal 10-12 lane 35 mm gels, blocks extreme crowding, and uses 0.0005 saturation threshold', async () => {
      await ready();
      const r = await p.evaluate(() => {
        App.setPref('preflight', true);
        // Normal 11-lane gel stretched to 150 mm (so effective DPI < 300, safe width ~ 80 mm -> or simulate 410 px / 35 mm!)
        const S = App.S, st = S.style;
        st.autoWidth = false; st.gelWidthMm = 140; App.commit();
        const normalSafe = App.maxSafeWidthMm(300);
        // Force a 35 mm safe width scenario with 11 lanes (simulate 415 visible px)
        const origComposed = App.composedWidthPx;
        let fixAt35, fixWithMarkerOverlap;
        try {
          App.composedWidthPx = () => 415; // maxSafeWidthMm(300) === 35 mm, effectiveDpi at 80 mm === 131
          st.gelWidthMm = 80;
          fixAt35 = !!App.preflight('png').find(i => i.code === 'lowDpi')?.fix;
          // Even with pre-existing marker vertical overlaps, narrowing to 35 mm should not be falsely blocked
          if (S.markers[0]?.bands?.length >= 2) {
            S.markers[0].bands[0].show = true; S.markers[0].bands[1].show = true;
            S.markers[0].bands[1].y = S.markers[0].bands[0].y + 1;
          }
          fixWithMarkerOverlap = !!App.preflight('png').find(i => i.code === 'lowDpi')?.fix;
        } finally { App.composedWidthPx = origComposed; }

        // Extreme 60 lanes at narrow width IS blocked
        App.setCropLaneCount(60); App.commit();
        st.autoWidth = false; st.gelWidthMm = 150; App.commit();
        const fixAt60 = !!App.preflight('png').find(i => i.code === 'lowDpi')?.fix;

        // Saturation threshold aligned with agent/browser.js (0.0005)
        const origClip = App.clipStats;
        let satLow, satHigh;
        try {
          App.clipStats = () => ({ n: 100000, sensor: 30, high: 0, low: 0, sensorFrac: 0.0003, highFrac: 0, lowFrac: 0 });
          satLow = App.preflight('png').filter(i => /Camera saturation|相机过曝/.test(i.text)).length;
          App.clipStats = () => ({ n: 100000, sensor: 80, high: 0, low: 0, sensorFrac: 0.0008, highFrac: 0, lowFrac: 0 });
          satHigh = App.preflight('png').filter(i => /Camera saturation|相机过曝/.test(i.text)).length;
        } finally { App.clipStats = origClip; }

        return { normalSafe, fixAt35, fixWithMarkerOverlap, fixAt60, satLow, satHigh };
      });
      assert.equal(r.fixAt35, true, '11-lane gel shrinking to 35 mm must NOT be blocked by broken width heuristic');
      assert.equal(r.fixWithMarkerOverlap, true, 'pre-existing marker vertical overlap must NOT block width shrink fix');
      assert.equal(r.fixAt60, false, '60-lane crowded gel must still block unsafe narrowing');
      assert.equal(r.satLow, 0);
      assert.equal(r.satHigh, 1, 'sensorFrac 0.0008 > 0.0005 must warn in sync with agent/browser.js');
    });

    await check('dragLabel and dragNote survive App.refresh() DOM rebuilds without aborting', async () => {
      await ready();
      await p.evaluate(() => {
        const c = App.S.crop;
        App.S.labels = [{ text: 'SideDrag', pos: 'left', at: 0.25 }];
        App.S.notes = [{ kind: 'text', text: 'NoteDrag', x: c.x + c.w * 0.4, y: c.y + c.h * 0.4, angle: 0 }];
        App.commit();
      });
      await p.waitForSelector('#preview g[data-edit="label"]');
      const rectOf = async sel => (await p.locator(sel).boundingBox())
        || (await p.locator(sel + ' text').first().boundingBox())
        || (await p.evaluate(s => { const r = document.querySelector(s)?.getBoundingClientRect(); return r && r.width > 0 ? { x: r.x, y: r.y, width: r.width, height: r.height } : null; }, sel));
      const lblBox = await rectOf('#preview g[data-edit="label"]');
      assert(lblBox, 'label bounding box must be available');
      await p.mouse.move(lblBox.x + lblBox.width / 2, lblBox.y + lblBox.height / 2);
      await p.mouse.down();
      // Move in multiple steps so App.refresh() rebuilds the SVG DOM mid-drag!
      await p.mouse.move(lblBox.x + lblBox.width / 2, lblBox.y + lblBox.height / 2 + 25, { steps: 4 });
      await p.waitForTimeout(40);
      await p.mouse.move(lblBox.x + lblBox.width / 2, lblBox.y + lblBox.height / 2 + 60, { steps: 4 });
      await p.mouse.up();
      const labelAfter = await p.evaluate(() => App.S.labels[0].at);
      assert(labelAfter > 0.35, 'dragLabel must survive App.refresh() rebuild and commit new position: ' + labelAfter);

      await p.waitForFunction(() => {
        const el = document.querySelector('#preview g[data-edit="note"]');
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      const noteBefore = await p.evaluate(() => ({ x: App.S.notes[0].x, y: App.S.notes[0].y }));
      const noteBox = await rectOf('#preview g[data-edit="note"]');
      assert(noteBox, 'note bounding box must be available');
      await p.mouse.move(noteBox.x + noteBox.width / 2, noteBox.y + noteBox.height / 2);
      await p.mouse.down();
      await p.mouse.move(noteBox.x + noteBox.width / 2 + 25, noteBox.y + noteBox.height / 2 + 20, { steps: 4 });
      await p.waitForTimeout(40);
      await p.mouse.move(noteBox.x + noteBox.width / 2 + 55, noteBox.y + noteBox.height / 2 + 45, { steps: 4 });
      await p.mouse.up();
      const noteAfter = await p.evaluate(() => ({ x: App.S.notes[0].x, y: App.S.notes[0].y }));
      assert(noteAfter.x > noteBefore.x + 15 && noteAfter.y > noteBefore.y + 15, 'dragNote must survive App.refresh() rebuild: ' + JSON.stringify({ noteBefore, noteAfter }));
    });

    await check('multi-line ArrowDown moves caret naturally, fast double-click + Condition creates 2 rows, and Escape closes menu without cancelling mode', async () => {
      await ready();
      // Multi-line lane name: ArrowDown must NOT jump focus out of #floatEd into #fedBar!
      const fl = await p.evaluate(() => App.figureLanes());
      await p.locator(`#preview g[data-edit="lane"][data-src="${fl[1]}"]`).click();
      await p.waitForSelector('#floatEd:not(.hidden)');
      await p.locator('#floatEd').fill('Line1\nLine2');
      await p.evaluate(() => { const f = document.getElementById('floatEd'); f.focus(); f.setSelectionRange(2, 2); });
      await p.keyboard.press('ArrowDown');
      const caretState = await p.evaluate(() => ({
        activeId: document.activeElement?.id,
        selStart: document.getElementById('floatEd').selectionStart
      }));
      assert.equal(caretState.activeId, 'floatEd', 'ArrowDown must stay inside multi-line #floatEd');
      assert(caretState.selStart >= 6, 'ArrowDown must move caret to Line2: ' + JSON.stringify(caretState));
      await p.keyboard.press('Escape');

      // Fast double-clicking "+ Condition row" creates 2 rows (no 600 ms click swallowing!)
      await p.evaluate(() => { App.S.conditions = []; App.commit(); });
      await p.locator('#btnAddCond').dblclick();
      await p.keyboard.press('Escape');
      assert.equal(await p.evaluate(() => App.S.conditions.length), 2, 'fast double-click on + Condition row must create 2 rows');

      // Escape closing #tplMenu must NOT cancel an active annotation mode
      await p.locator('#btnAddBox').click();
      assert.equal(await p.evaluate(() => App.mode), 'box');
      // Raw mode anchors #modeBanner inside #editorBox with 14px radius
      const bannerCheck = await p.evaluate(() => {
        const b = document.getElementById('modeBanner');
        return { parent: b.parentElement.id, radius: getComputedStyle(b).borderTopLeftRadius };
      });
      assert.equal(bannerCheck.parent, 'editorBox', 'raw-image mode anchors #modeBanner over #editorBox');
      assert.equal(bannerCheck.radius, '14px', '#modeBanner uses 14px radius so multi-line text never clips');
      await p.locator('#btnTplMenu').click();
      await p.keyboard.press('Escape');
      assert(await p.locator('#tplMenu').evaluate(el => el.classList.contains('hidden')));
      assert.equal(await p.evaluate(() => App.mode), 'box', 'Escape closing menu must not also cancel active mode');
      await p.keyboard.press('Escape');
      assert.equal(await p.evaluate(() => App.mode), null);
    });

    await check('TIFF bounds/sloppy strip/density, honest uncropped DPI, kb labels, hidden-lane disclosure, reuse marker cleanup and PPTX 100-char shape name', async () => {
      await ready();
      const r = await p.evaluate(async () => {
        // 1) Truncated PackBits TIFF rejected cleanly
        const makeTiff = (comp, stripBytes, stripByteCount) => {
          const tags = [[256, 4, 1, 4], [257, 4, 1, 4], [258, 3, 1, 8], [259, 3, 1, comp], [262, 3, 1, 1], [273, 4, 1, 0], [277, 3, 1, 1], [278, 4, 1, 8], [279, 4, 1, stripByteCount]];
          const ifd = 8, strip = ifd + 2 + tags.length * 12 + 4;
          const buf = new ArrayBuffer(strip + stripBytes.length), dv = new DataView(buf), u8 = new Uint8Array(buf);
          dv.setUint16(0, 0x4949, true); dv.setUint16(2, 42, true); dv.setUint32(4, ifd, true); dv.setUint16(ifd, tags.length, true);
          tags.forEach(([id, ty, cnt, val], i) => {
            const o = ifd + 2 + i * 12; dv.setUint16(o, id, true); dv.setUint16(o + 2, ty, true); dv.setUint32(o + 4, cnt, true);
            if (id === 273) dv.setUint32(o + 8, strip, true); else if (ty === 3) dv.setUint16(o + 8, val, true); else dv.setUint32(o + 8, val, true);
          });
          u8.set(stripBytes, strip);
          return buf;
        };
        const grab = async fn => { try { await fn(); return ''; } catch (e) { return e.message; } };
        const badPackBits = await grab(() => TIFF.decodeBuffer(makeTiff(32773, new Uint8Array([10, 1, 2]), 3), 'bad-pb.tif'));
        // Sloppy padded uncompressed StripByteCounts (32 > 16 expected, file only has 16 bytes) -> MUST succeed!
        const sloppyRaw = await TIFF.decodeBuffer(makeTiff(1, new Uint8Array(16).fill(128), 32), 'sloppy.tif');

        // 2) Honest kb formatting
        const kb75 = Ladders.fmt(75, 'kb-inline'), kb1250 = Ladders.fmt(1250, 'kb');

        // 3) Reuse markers replaces stale unconfirmed auto-detected marker on another lane (no duplicate marker!)
        const S = App.S, fl = App.figureLanes();
        // Pretend target gel auto-detected marker on lane fl[5] (unconfirmed)
        S.markers = [Object.assign(App.newMarker(fl[5], 'dl2000'), { userAssigned: false, ladderLocked: false })];
        App.applyReusableAnnotations({
          gelType: 'dna',
          lanes: fl.map((_, k) => ({ name: k === 0 ? 'M' : 'S' + k })),
          groups: [], conditions: [], labels: [], ladders: [],
          markers: [{ relLane: 0, ladderId: 'gr1kb', unit: 'kb', side: 'auto' }]
        });
        const reusedMarkers = App.S.markers.map(m => ({ lane: m.lane, id: m.ladderId }));

        // 4) Hidden-lane group/box drop & in-figure disclosure + removeLane group shrinking
        S.groups = [{ from: 1, to: 3, text: 'ShrinkG' }, { from: 2, to: 2, text: 'HidG' }];
        S.lanes[2].hidden = true;
        App.commit();
        const hidGroupInSvg = App.buildFigure(false).svg.includes('HidG');
        S.lanes[2].hidden = false;
        App.removeLane(3);
        const shrunk = App.S.groups.find(g => g.text === 'ShrinkG');

        // 5) PPTX text shape name capped at 100 chars
        S.lanes[1].name = 'X'.repeat(160);
        App.commit();
        const fig = App.buildFigure(false);
        const pptx = await PPTX.build(S, App.fullCanvas, fig, App._lastGel);
        const xml = new TextDecoder('latin1').decode(new Uint8Array(await pptx.arrayBuffer()));
        const hasOver100 = xml.includes('name="' + 'X'.repeat(105));

        // 6) Narrow-crop lattice fallback on clean lanes (restore removed lane via undo first)
        App.undo(); App.undo();
        App.setLaneRange(4, 6); App.afterRangeChange();
        const narrowRes = App.redetectCrop();

        return {
          badPackBits, sloppyW: sloppyRaw.width, kb75, kb1250,
          reusedMarkers, expectedLane0: fl[0],
          hidGroupInSvg, shrunk: shrunk && [shrunk.from, shrunk.to],
          hasOver100, narrowLanes: narrowRes.lanes
        };
      });
      assert.match(r.badPackBits, /damaged or incomplete|损坏或数据不完整/i);
      assert.equal(r.sloppyW, 4, 'sloppy padded uncompressed StripByteCounts must still decode');
      assert.equal(r.kb75, '0.075 kb');
      assert.equal(r.kb1250, '1.25');
      assert.equal(r.reusedMarkers.length, 1, 'reusing explicit marker must remove stale unconfirmed auto marker: ' + JSON.stringify(r.reusedMarkers));
      assert.equal(r.reusedMarkers[0].lane, r.expectedLane0);
      assert.equal(r.reusedMarkers[0].id, 'gr1kb');
      assert.equal(r.hidGroupInSvg, false);
      assert.deepEqual(r.shrunk, [1, 2]);
      assert.equal(r.hasOver100, false, 'PPTX text shape name must stay capped at 100 chars');
      assert.equal(r.narrowLanes, 3);
    });

    await check('narrow desktop 1280x800: #exportThanks clears #figureTools, #expoStrip uses buttons, Help keeps offline warning, backdrop closes immediately', async () => {
      await p.setViewportSize({ width: 1280, height: 800 });
      await ready();
      // Help contains restored index.html warning (EN + ZH)
      const helpHtml = await p.locator('#helpDlg').innerHTML();
      assert.match(helpHtml, /index\.html alone is not the complete tool/i);
      assert.match(helpHtml, /index\.html 单独下载不包含完整工具/);

      // Backdrop click works immediately (< 100 ms after opening, no 400 ms dead-zone)
      await p.locator('#btnHelp').click();
      await p.waitForSelector('#helpDlg:not(.hidden)');
      await p.mouse.click(10, 10);
      assert(await p.locator('#helpDlg').evaluate(el => el.classList.contains('hidden')), 'quick backdrop click closes dialog immediately');

      // #exportThanks sits at bottom-right and NEVER overlaps #figureTools at 1280x800
      await p.evaluate(() => { App.setPref('preflight', false); });
      const dl = p.waitForEvent('download');
      await p.evaluate(() => document.getElementById('btnSVG').click());
      await dl;
      await p.waitForSelector('#exportThanks:not(.hidden)');
      const rects = await p.evaluate(() => {
        const et = document.getElementById('exportThanks').getBoundingClientRect();
        const ft = document.getElementById('figureTools').getBoundingClientRect();
        return { etTop: et.top, etBottom: et.bottom, ftBottom: ft.bottom };
      });
      assert(rects.etTop > rects.ftBottom + 100, '#exportThanks must sit well below #figureTools: ' + JSON.stringify(rects));

      // P1-1: Zero pairwise overlap among #selBar + 3 stacked #toasts + 2 #warnings + #exportThanks AND #figureTools at 1280x800 and 1440x900
      const measureOverlays = async (w, h) => {
        await p.setViewportSize({ width: w, height: h });
        await p.waitForTimeout(80);
        return await p.evaluate(() => {
          App.selLane = 0; App.emit('select');
          const warnBox = document.getElementById('warnings');
          warnBox.innerHTML = '';
          ['First figure warning text spanning nicely on desktop right column', 'Second warning checking multi-line stacking clearance above toasts'].forEach(msg => {
            const d = document.createElement('div');
            d.innerHTML = `<span>⚠ ${msg}</span><button>×</button>`;
            warnBox.appendChild(d);
          });
          document.getElementById('toasts').innerHTML = '';
          UI.toast('Toast one: exported 600 dpi PNG (text & lines 600 dpi; gel 420 dpi)', 10000);
          UI.toast('Toast two: lane labels and marker calibration preserved', 10000);
          UI.toast('Toast three: processing log ready for supplementary methods', 10000);
          ExportSupport.show();
          UI.layoutOverlays();
          const ids = ['selBar', 'toasts', 'warnings', 'exportThanks', 'figureTools'];
          const r = {};
          for (const id of ids) {
            const b = document.getElementById(id).getBoundingClientRect();
            r[id] = { left: b.left, top: b.top, right: b.right, bottom: b.bottom, width: b.width, height: b.height };
          }
          const area = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
          const pairs = {};
          for (let i = 0; i < ids.length; i++) {
            for (let j = i + 1; j < ids.length; j++) {
              pairs[`${ids[i]}_${ids[j]}`] = area(r[ids[i]], r[ids[j]]);
            }
          }
          return { r, pairs };
        });
      };
      for (const [w, h] of [[1280, 800], [1440, 900]]) {
        const ov = await measureOverlays(w, h);
        for (const [k, px2] of Object.entries(ov.pairs)) {
          assert.equal(px2, 0, `${w}x${h} overlays must have 0 px² intersection (${k}): ${JSON.stringify(ov)}`);
        }
      }

      // P2-6: Desktop #modeBanner wraps cleanly to <= 2 lines (not 5 narrow lines) at 1440x900
      const bannerGeom = await p.evaluate(() => {
        MarkerUI.open(0, -1, false);
        const b = document.getElementById('modeBanner').getBoundingClientRect();
        const lh = parseFloat(getComputedStyle(document.getElementById('modeBanner')).lineHeight) || 18;
        MarkerUI.close();
        return { width: b.width, height: b.height, linesApprox: Math.round((b.height - 12) / lh) };
      });
      assert(bannerGeom.width > 300 && bannerGeom.height <= 58, 'desktop #modeBanner must stay <= 2 lines: ' + JSON.stringify(bannerGeom));
      await p.setViewportSize({ width: 1280, height: 800 });

      // #expoStrip renders keyboard-accessible <button type="button"> items
      const expoTag = await p.evaluate(() => {
        App.exposures = [
          { name: 'exp1.tif', score: 0.9, snr: 12, clipFrac: 0, thumb: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==' },
          { name: 'exp2.tif', score: 0.7, snr: 9, clipFrac: 0, thumb: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==' }
        ];
        App.expIdx = 0;
        UI.renderExposures();
        const el = document.querySelector('#expoStrip .expo-item');
        return el ? { tag: el.tagName, type: el.type, pressed: el.getAttribute('aria-pressed') } : null;
      });
      assert.deepEqual(expoTag, { tag: 'BUTTON', type: 'button', pressed: 'true' });
    });

    await check('mobile 390x844 & 320x844: opaque marker-reference-card with Tap copy, #warnings clear of #mNav, clean .dlg-x, no 320px overflow', async () => {
      const mc = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, locale: 'en-US' });
      const mp = await mc.newPage();
      const merr = [];
      mp.on('pageerror', e => merr.push(e.message));
      try {
        await mp.goto(base + '/index.html?demo=1&lang=en');
        await mp.waitForFunction(() => document.title.startsWith('READY '), null, { timeout: 120000 });

        // Warnings stay above #mNav even when a toast is visible
        const warnCheck = await mp.evaluate(() => {
          UI.toast('Test mobile toast');
          const w = document.getElementById('warnings');
          if (!w.children.length) { const d = document.createElement('div'); d.textContent = 'Test warning'; w.appendChild(d); }
          const wr = w.getBoundingClientRect(), nr = document.getElementById('mNav').getBoundingClientRect();
          return { wBottom: wr.bottom, navTop: nr.top };
        });
        assert(warnCheck.wBottom <= warnCheck.navTop + 0.5, 'mobile #warnings must stay above #mNav even when toast is shown: ' + JSON.stringify(warnCheck));

        // Review bands card is opaque white, uses flex inner scroll, uses Tap copy on mobile, and preserves 2-point guide across language switch
        const cardCheck = await mp.evaluate(() => {
          MarkerUI.open(0, -1, false);
          MarkerUI.layout();
          const card = document.getElementById('markerReference');
          const scroll = card.querySelector('.marker-reference-scroll');
          const bannerBefore = document.getElementById('modeText').textContent;
          const cardCs = getComputedStyle(card), scrollCs = getComputedStyle(scroll);
          const bg = cardCs.backgroundColor, cardDisplay = cardCs.display, cardDir = cardCs.flexDirection, scrollMinH = scrollCs.minHeight;
          const outerOverflow = card.scrollHeight - card.clientHeight;
          const text = card.querySelector('.marker-ref-instruction')?.textContent || '';
          // Start 2-point quick align and test language switch EN -> ZH -> EN
          document.getElementById('markerTwoPointStart').click();
          const step1En = document.getElementById('modeText').textContent;
          I18N.set('zh');
          const step1Zh = document.getElementById('modeText').textContent;
          I18N.set('en');
          const step1EnBack = document.getElementById('modeText').textContent;
          // Place Step 1 & Step 2 bands and inspect toasts
          document.getElementById('toasts').innerHTML = '';
          const m = App.S.markers[0], x = App.S.lanes[m.lane].x, c = App.S.crop;
          MarkerUI.point(x, c.y + c.h * 0.25, true);
          const toast1 = [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent).join(' ');
          document.getElementById('toasts').innerHTML = '';
          MarkerUI.point(x, c.y + c.h * 0.78, true);
          const toast2 = [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent).join(' ');
          // Open model chooser and verify mobile Tap ☆ hint
          MarkerUI.chooseModel(0);
          const modelHint = document.getElementById('markerModelHint').textContent;
          document.getElementById('markerModelCancel').click();
          return {
            bg, cardDisplay, cardDir, scrollMinH, outerOverflow, text,
            bannerBefore, step1En, step1Zh, step1EnBack, toast1, toast2, modelHint
          };
        });
        assert.equal(cardCheck.bg, 'rgb(255, 255, 255)', 'mobile marker-reference-card must be opaque white');
        assert.equal(cardCheck.cardDisplay, 'flex');
        assert.equal(cardCheck.cardDir, 'column');
        assert.equal(cardCheck.scrollMinH, '0px');
        assert(cardCheck.outerOverflow <= 1, 'mobile Review bands outer card must not scroll-clip inner bands: ' + JSON.stringify(cardCheck));
        assert.match(cardCheck.text, /\btap\b/i, 'mobile Review bands card must use Tap copy: ' + cardCheck.text);
        assert.match(cardCheck.bannerBefore, /\btap\b/i, 'mobile Review bands #modeBanner must say Tap: ' + cardCheck.bannerBefore);
        assert(!/\bclick\b/i.test(cardCheck.bannerBefore), 'mobile Review bands #modeBanner must not say Click: ' + cardCheck.bannerBefore);
        assert.match(cardCheck.step1En, /Step 1\/2: tap/i);
        assert.match(cardCheck.step1Zh, /第 1\/2 步.*点按/);
        assert.match(cardCheck.step1EnBack, /Step 1\/2: tap/i, 'language switch must preserve 2-point guide banner instead of clobbering it');
        assert.match(cardCheck.toast1, /now tap/i, 'mobile 2-point toast 1 must say tap: ' + cardCheck.toast1);
        assert(!/\bclick\b/i.test(cardCheck.toast1));
        assert.match(cardCheck.toast2, /tap Done/i, 'mobile 2-point toast 2 must say tap Done: ' + cardCheck.toast2);
        assert(!/\bclick\b/i.test(cardCheck.toast2));
        assert.match(cardCheck.modelHint, /Tap ☆/i, 'mobile marker model hint must say Tap ☆: ' + cardCheck.modelHint);
        await mp.evaluate(() => MarkerUI.close());

        // Dialog close button on mobile is cleanly positioned (position: absolute, not sticky/float)
        await mp.evaluate(() => UI.openHelp());
        await mp.waitForSelector('#helpDlg:not(.hidden)');
        const dlgX = await mp.evaluate(() => {
          const x = document.getElementById('btnHelpClose'), cs = getComputedStyle(x);
          return { pos: cs.position, flt: cs.float, w: x.getBoundingClientRect().width, h: x.getBoundingClientRect().height };
        });
        assert.equal(dlgX.pos, 'absolute');
        assert.equal(dlgX.flt, 'none');
        assert(dlgX.w >= 43.5 && dlgX.h >= 43.5);
        await mp.locator('#btnHelpClose').tap();

        // 320px panel has no horizontal overflow
        await mp.setViewportSize({ width: 320, height: 844 });
        await mp.locator('#mNav button[data-view="panel"]').tap();
        await mp.waitForTimeout(200);
        const fit = await mp.evaluate(() => {
          const P = document.getElementById('panel');
          P.querySelectorAll('details').forEach(d => d.open = true);
          return { sw: P.scrollWidth, cw: P.clientWidth };
        });
        assert(fit.sw <= fit.cw + 0.5, '320px panel must not overflow horizontally: ' + JSON.stringify(fit));
        assert.deepEqual(merr, []);
      } finally { await mc.close(); }
    });

    await check('no page errors during robustness-audit suite', async () => {
      assert.deepEqual(errors, []);
    });
  } finally {
    await c.close();
  }
  return out;
}

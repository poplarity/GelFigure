import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readPptx } from './pptx.mjs';

// Current dev review: regression cases found by exercising the new controls and exports.
// All images and annotations are synthetic.
export async function devAuditChecks(browser, base, root, engine) {
  const out = [], c = await browser.newContext({ viewport: { width: 1600, height: 960 } }), p = await c.newPage();
  const check = async (name, fn) => {
    try { await fn(); out.push(['ok', 'Dev review: ' + name]); }
    catch (e) { out.push(['FAIL', 'Dev review: ' + name, e.stack]); }
  };
  const ready = async () => {
    await p.goto(base + '/index.html?demo=1&lang=en');
    await p.waitForFunction(() => document.title.startsWith('READY '), null, { timeout: 120000 });
  };
  try {
    await ready();
    await check('weight selection stays legible and updates the text editor', async () => {
      await p.evaluate(async () => {
        App.S.lanes[1].name = 'Weight preview'; App.commit();
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        FigEdit.openEd('lane', 1);
      });
      await p.locator('#fedWeight').selectOption('600');
      const r = await p.evaluate(() => {
        const el = document.getElementById('fedWeight'), style = getComputedStyle(el);
        return { color: style.color, bg: style.backgroundColor, arrow: style.backgroundImage, text: el.selectedOptions[0].textContent,
          editorWeight: getComputedStyle(document.getElementById('floatEd')).fontWeight, stored: App.S.lanes[1].weight };
      });
      const dir = path.join(root, 'test-results/dev-review', engine); fs.mkdirSync(dir, { recursive: true });
      await p.locator('#fedBar').screenshot({ path: path.join(dir, 'weight-toolbar.png') });
      assert.notEqual(r.color, r.bg, 'selected weight is white text on a white background');
      assert.notEqual(r.arrow, 'none', 'weight menus need the same visible dropdown arrow as other menus');
      assert.match(r.text, /Semibold.*600/, 'the selected option must name its numeric weight');
      assert.equal(r.editorWeight, '600'); assert.equal(r.stored, 600);
      await p.evaluate(() => FigEdit.flush());
      await p.evaluate(() => FigEdit.openEd('lane', 1));
      assert.equal(await p.locator('#fedWeight').inputValue(), '600');
      await p.evaluate(() => FigEdit.flush());
    });

    await check('all item weight menus offer the same visible choices', async () => {
      const r = await p.evaluate(() => {
        FigEdit.flush();
        const options = id => [...document.getElementById(id).options].map(o => [o.value, o.textContent]);
        const inline = options('fedWeight');
        const c = App.S.crop; App.S.notes = [{ kind: 'text', text: 'Weight', x: c.x + c.w / 2, y: c.y + c.h / 2, weight: 500 }];
        FigEdit.annoPopover('note', 0); const note = options('qWeight'), selected = document.getElementById('qWeight').value;
        document.getElementById('qOk').click();
        MarkerUI.labelPopover(0, 0); const marker = options('markerPopWeight');
        document.getElementById('markerPopClose').click();
        return { inline, note, marker, selected };
      });
      assert.deepEqual(r.inline, r.note); assert.deepEqual(r.inline, r.marker);
      assert.deepEqual(r.inline.map(([v]) => v), ['400', '500', '600', '700']);
      r.inline.forEach(([v, t]) => assert(t.includes(v), t)); assert.equal(r.selected, '500');
    });

    await check('templates preserve automatic side-text angles and explicit zero', async () => {
      const r = await p.evaluate(() => {
        App.S.labels = [{ text: 'left', pos: 'left', angle: null }, { text: 'right', pos: 'right' }, { text: 'flat', pos: 'left', angle: 0 }];
        const t = App.template(); App.applyTemplate(t);
        return { saved: t.labels.map(l => l.angle), loaded: App.S.labels.map(l => l.angle) };
      });
      assert.deepEqual(r.saved, [null, null, 0]); assert.deepEqual(r.loaded, [null, null, 0]);
    });
    await check('box and bracket weights reach preview, export and saved styles', async () => {
      const r = await p.evaluate(async () => {
        const s = App.S, c = s.crop, bands = s.markers[0].bands.filter(b => b.matched).sort((a, b) => a.y - b.y);
        s.boxes = [{ x: c.x + c.w * .3, y: c.y + c.h * .3, w: c.w * .12, h: c.h * .15, text: 'Weighted box', weight: 700, zoom: 2 }];
        s.brackets = [{ y1: bands[1].y, y2: bands[3].y, text: 'Weighted bracket', weight: 600, side: 'right' }];
        const preview = new DOMParser().parseFromString(App.buildFigure(true).svg, 'image/svg+xml');
        const weights = { box: [...preview.querySelectorAll('g[data-edit="box"] text')].map(t => t.getAttribute('font-weight')),
          bracket: preview.querySelector('g[data-edit="bracket"] text').getAttribute('font-weight') };
        const xml = App.buildFigure(false).svg, style = App.template(); App.applyTemplate(style);
        const restored = s.brackets[0]?.weight;
        const b = new Uint8Array(await (await PPTX.build()).arrayBuffer()); let data = '';
        for(let i=0;i<b.length;i+=32768) data += String.fromCharCode(...b.subarray(i,i+32768));
        return { weights, restored, saved: style.brackets[0]?.weight, xml, pptx: btoa(data) };
      });
      assert.deepEqual(r.weights.box, ['700', '700']); assert.equal(r.weights.bracket, '600');
      assert.equal(r.saved, 600); assert.equal(r.restored, 600);
      const xml = readPptx(Buffer.from(r.pptx, 'base64')).get('ppt/slides/slide1.xml').toString();
      const shape = [...xml.matchAll(/<p:sp>.*?<\/p:sp>/gs)].map(m => m[0]).find(s => s.includes('Weighted bracket'));
      assert.match(shape, / b="1"/);
    });

    await check('units cannot mix DNA and protein or silently scale Da incorrectly', async () => {
      const r = await p.evaluate(() => {
        const error = (s, k) => { try { Ladders.parseSizes(s, k); return ''; } catch (e) { return e.message; } };
        return { mixed: error('5000bp, 100kDa', 'protein'), wrong: error('5000bp, 3000bp', 'protein'),
          dalton: Ladders.parseSizes('100000Da, 70000Da', 'protein') };
      });
      assert.match(r.mixed, /mix|混用/i); assert.match(r.wrong, /DNA/);
      assert.deepEqual(r.dalton.sizes, [100, 70]); assert.equal(r.dalton.unit, 'kDa');
    });
    await check('whitespace-separated sizes accept spaced units', async () => {
      const r = await p.evaluate(() => ({ dna: Ladders.parseSizes('5000 bp 3000 bp 1000 bp', 'dna'),
        protein: Ladders.parseSizes('100 kDa 70 kDa', 'protein'), bare: Ladders.parseSizes('5000 3000 1000', 'dna') }));
      assert.deepEqual(r.dna.sizes, [5000, 3000, 1000]); assert.deepEqual(r.bare.sizes, r.dna.sizes);
      assert.deepEqual(r.protein.sizes, [100, 70]);
    });

    await ready();
    await check('two mirrors restore crop, names, marker bands and text boxes', async () => {
      const r = await p.evaluate(() => {
        const c = App.S.crop;
        App.S.notes = [{ kind: 'text', text: 'Mirror', x: c.x + c.w * .3, y: c.y + c.h * .4, arrow: true, arrowAngle: 35, angle: 15 }];
        App.S.lanes.forEach((l, i) => l.name = 'L' + i);
        App.commit();
        const take = () => JSON.parse(JSON.stringify({ rotation: App.S.rotation, autoRotation: App.autoRotation, crop: App.S.crop, lanes: App.S.lanes.map(l => [l.x, l.name]),
          markers: App.S.markers.map(m => [m.lane, m.bands.map(b => b.y)]), notes: App.S.notes }));
        const before = take(), w = App.src.w;
        App.setOrient({ r: 0, f: 1 }); const once = take();
        App.setOrient({ r: 0, f: 1 }); const after = take();
        App.undo(); const undoAuto = App.autoRotation; App.redo(); const redoAuto = App.autoRotation;
        return { before, once, after, undoAuto, redoAuto, w };
      });
      assert(Math.abs(r.once.notes[0].x - (r.w - 1 - r.before.notes[0].x)) < .001, 'note must follow its image');
      assert(Math.abs(r.once.notes[0].arrowAngle - 145) < .001);
      assert.equal(r.once.autoRotation, -r.before.autoRotation, 'automatic deskew must follow the mirror too');
      assert.equal(r.undoAuto, r.once.autoRotation); assert.equal(r.redoAuto, r.before.autoRotation);
      const rounded = o => JSON.parse(JSON.stringify(o, (_, v) => typeof v === 'number' ? Math.round(v * 1e7) / 1e7 : v));
      assert.deepEqual(rounded(r.after), rounded(r.before));
    });
    await check('deskew carries note anchors and arrow directions', async () => {
      const r = await p.evaluate(() => {
        const s = App.S, c = s.crop, old = s.rotation, n = { kind: 'text', text: 'Deskew', x: c.x + c.w * .25, y: c.y + c.h * .35, angle: 15, arrow: true, arrowAngle: 20 };
        s.notes = [n, { kind: 'arrow', x: n.x, y: n.y, angle: -30 }];
        const cx = (App.src.w - 1) / 2, cy = (App.src.h - 1) / 2, d = 5 * Math.PI / 180;
        const expected = { x: Math.cos(d) * (n.x - cx) - Math.sin(d) * (n.y - cy) + cx,
          y: Math.sin(d) * (n.x - cx) + Math.cos(d) * (n.y - cy) + cy };
        App.setRotation(old + 5);
        return { notes: s.notes, expected };
      });
      for (const n of r.notes) { assert(Math.abs(n.x - r.expected.x) < .001); assert(Math.abs(n.y - r.expected.y) < .001); }
      assert.equal(r.notes[0].angle, 15, 'readable text keeps its chosen angle');
      assert(Math.abs(r.notes[0].arrowAngle - 25) < .001); assert(Math.abs(r.notes[1].angle + 25) < .001);
    });
    await check('a quarter turn retains free text boxes and their arrow targets', async () => {
      const r = await p.evaluate(() => {
        App.setRotation(0);
        const w = App.src.w, h = App.src.h, n = { kind: 'text', text: 'Keep me', x: w * .3, y: h * .4, angle: 10, arrow: true, arrowAngle: 0, arrowLen: .2, weight: 600 };
        App.S.notes = [n];
        App.S.lanes[1].weight = 700;
        App.S.conditions = [{ name: 'Weight retained', values: App.S.lanes.map(() => '+'), weight: 500 }];
        const expected = Engine.orientPoint(Engine.orientCode('r90'), n.x, n.y, w, h);
        App.setOrient('r90');
        const a = App.S.rotation * Math.PI / 180, cx = (App.src.w - 1) / 2, cy = (App.src.h - 1) / 2;
        return { notes: App.S.notes, expected: { x: Math.cos(a) * (expected.x - cx) - Math.sin(a) * (expected.y - cy) + cx,
          y: Math.sin(a) * (expected.x - cx) + Math.cos(a) * (expected.y - cy) + cy }, arrowAngle: 90 + App.S.rotation,
          laneWeight: App.S.lanes[1]?.weight, conditionWeight: App.S.conditions[0]?.weight };
      });
      assert.equal(r.notes.length, 1, 'rotating the image must not delete free text');
      assert.equal(r.notes[0].text, 'Keep me'); assert.equal(r.notes[0].angle, 10); assert.equal(r.notes[0].weight, 600);
      assert(Math.abs(r.notes[0].x - r.expected.x) < .001); assert(Math.abs(r.notes[0].y - r.expected.y) < .001);
      assert(Math.abs(r.notes[0].arrowAngle - r.arrowAngle) < .001);
      assert.equal(r.laneWeight, 700); assert.equal(r.conditionWeight, 500);
    });

    await ready();
    await check('missing compression globals save plain JSON and explain gzip limits', async () => {
      const r = await p.evaluate(async () => {
        const saved = {}, gzip = await (await App.projectBlob()).arrayBuffer();
        for (const k of ['CompressionStream', 'DecompressionStream']) { saved[k] = Object.getOwnPropertyDescriptor(window, k); delete window[k]; }
        try {
          let saveError = '', loadError = '', plain = false, reopened = false;
          try { const b = await App.projectBlob(); plain = JSON.parse(await b.text()).gelfigProject === 1; await App.openProject(await b.arrayBuffer()); reopened = true; }
          catch (e) { saveError = e.message; }
          try { await App.openProject(gzip); } catch (e) { loadError = e.message; }
          return { saveError, loadError, plain, reopened };
        } finally { for (const [k, d] of Object.entries(saved)) if (d) Object.defineProperty(window, k, d); }
      });
      assert.equal(r.saveError, ''); assert(r.plain && r.reopened);
      assert.match(r.loadError, /cannot decompress|解不开/); assert.doesNotMatch(r.loadError, /not defined/);
      const error = await p.evaluate(async () => { try { await App.openProject(new Uint8Array([31, 139, 0, 0]).buffer); return ''; } catch (e) { return e.message; } });
      assert.match(error, /damaged|损坏/);
    });

    await check('white text-box backgrounds keep visible text in raster exports', async () => {
      const r = await p.evaluate(async () => {
        const c = App.S.crop; App.S.style.invert = false; App.S.displayMode = 'gray';
        App.S.notes = [{ kind: 'text', text: 'Visible ink', x: c.x + c.w / 2, y: c.y + c.h / 2, bg: 'white', pt: 12 }];
        const f = App.buildFigure(true), doc = new DOMParser().parseFromString(f.svg, 'image/svg+xml'), n = doc.querySelector('g[data-edit="note"]');
        const fill = n.querySelector('text').getAttribute('fill');
        // Isolate the actual renderer output on white; this catches invisible white-on-white glyphs.
        const isolated = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="80" viewBox="-100 -40 200 80"><rect x="-100" y="-40" width="200" height="80" fill="white"/>${n.querySelector('g').innerHTML}</svg>`;
        const canvas = await Export.svgToCanvas(isolated, 200, 80, 144), data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        let ink = 0; for (let i = 0; i < data.length; i += 4) if (data[i] < 100 && data[i+1] < 100 && data[i+2] < 100 && data[i+3] > 200) ink++;
        App.S.notes[0].color = 'red';
        const red = new DOMParser().parseFromString(App.buildFigure(true).svg, 'image/svg+xml').querySelector('g[data-edit="note"] text').getAttribute('fill');
        return { fill, ink, red, png: canvas.toDataURL() };
      });
      const dir = path.join(root, 'test-results/dev-review', engine); fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'white-textbox.png'), Buffer.from(r.png.split(',')[1], 'base64'));
      assert.equal(r.fill, '#000'); assert(r.ink > 100, `only ${r.ink} visible text pixels`); assert.equal(r.red, '#d32f2f');
    });
    await check('multiline notes remain a single editable PowerPoint text box', async () => {
      const b64 = await p.evaluate(async () => {
        App.S.notes[0].text = 'Audit first line\nAudit second line';
        const bytes = new Uint8Array(await (await PPTX.build()).arrayBuffer());
        let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s);
      });
      const xml = readPptx(Buffer.from(b64, 'base64')).get('ppt/slides/slide1.xml').toString();
      const shapes = [...xml.matchAll(/<p:sp>.*?<\/p:sp>/gs)].map(m => m[0]).filter(s => /Audit (first|second) line/.test(s));
      assert.equal(shapes.length, 1, 'one text box must not become separate line shapes');
      assert.match(shapes[0], /Audit first line/); assert.match(shapes[0], /Audit second line/);
      assert.equal((shapes[0].match(/<a:p>/g) || []).length, 2);
    });

    await ready();
    await check('step indicators highlight Marker accurately and coach stays visible at 1100px desktop', async () => {
      const s = await p.evaluate(() => {
        App.S.lanes.forEach(l => { l.name = ''; });
        App.commit();
        const mkDoneWithUnnamed = document.querySelectorAll('#sections .sec')[2].classList.contains('done');
        const saved = App.S.markers.slice();
        App.S.markers = [];
        App.commit();
        const mkTodo = document.querySelectorAll('#sections .sec')[2].classList.contains('todo');
        App.S.markers = saved;
        App.commit();
        return { mkDoneWithUnnamed, mkTodo };
      });
      assert(s.mkDoneWithUnnamed, 'Marker section must show done when markers fit even before lanes are named');
      assert(s.mkTodo, 'Marker section must show todo when markers are absent');

      await p.setViewportSize({ width: 1100, height: 900 });
      const vis = await p.evaluate(() => {
        const mc = document.getElementById('mCoach').getBoundingClientRect();
        const top = document.querySelector('.topbar').getBoundingClientRect();
        return { mCoachVisible: mc.height > 10 && mc.width > 200, topH: top.height };
      });
      assert(vis.mCoachVisible, 'sub-topbar coach must stay visible at 1100px');
      assert(vis.topH <= 54, 'topbar must remain single-row: ' + vis.topH);
      await p.setViewportSize({ width: 1600, height: 960 });
    });

    await check('arrow weight renders in SVG/PPTX/templates and popover is draggable on desktop', async () => {
      await p.evaluate(() => {
        const c = App.S.crop;
        App.S.arrows = [{ y: c.y + c.h * 0.5, text: 'TargetBand', size: false, side: 'right' }];
        App.commit();
        FigEdit.arrowPopover(0, document.getElementById('preview'));
      });
      const grip = p.locator('#popover .marker-pop-grip');
      await grip.waitFor({ state: 'visible' });
      const before = await p.locator('#popover').boundingBox(), gbox = await grip.boundingBox();
      await p.mouse.move(gbox.x + gbox.width / 2, gbox.y + gbox.height / 2);
      await p.mouse.down();
      await p.mouse.move(gbox.x + gbox.width / 2 - 80, gbox.y + gbox.height / 2 + 45, { steps: 4 });
      await p.mouse.up();
      const after = await p.locator('#popover').boundingBox();
      assert(Math.abs(after.x - before.x) > 30, `expected popover drag movement: ${before.x} -> ${after.x}`);

      await p.locator('#pWeight').selectOption('700');
      await p.locator('#pOk').click();

      const res = await p.evaluate(async () => {
        const svg = App.buildFigure(true).svg;
        const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
        const arrowTxt = [...doc.querySelectorAll('g[data-edit="arrow"] text')].map(el => ({ t: el.textContent, w: el.getAttribute('font-weight') }));
        const tpl = JSON.parse(JSON.stringify(App.template()));
        App.S.arrows[0].weight = 400;
        App.applyTemplate(tpl);
        const restored = App.S.arrows[0].weight;
        const bytes = new Uint8Array(await (await PPTX.build()).arrayBuffer());
        let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
        return { arrowTxt, tplWeight: tpl.arrows[0]?.weight, restored, b64: btoa(s) };
      });
      assert(res.arrowTxt.some(a => a.t.includes('TargetBand') && a.w === '700'), 'SVG arrow must carry font-weight=700: ' + JSON.stringify(res.arrowTxt));
      assert.equal(res.tplWeight, 700);
      assert.equal(res.restored, 700);
      const xml = readPptx(Buffer.from(res.b64, 'base64')).get('ppt/slides/slide1.xml').toString();
      assert.match(xml, /b="1"[^>]*>.*TargetBand|<a:rPr[^>]*b="1"[^>]*\/>[\s\S]{0,120}TargetBand/);
    });

    await check('desktop raw-image selection reveals contextual #selBar actions', async () => {
      await p.evaluate(() => { App.selLane = 1; App.selArrow = -1; App.emit('select'); });
      assert(await p.locator('#selBar').isVisible(), 'desktop #selBar should open for selected lane');
      await p.locator('#selBar [data-s="hide"]').click();
      assert.equal(await p.evaluate(() => App.S.lanes[1].hidden), true);
      await p.locator('#selBar [data-s="hide"]').click();
      await p.locator('#selBar [data-s="none"]').click();
      assert.equal(await p.locator('#selBar').isVisible(), false);
    });

    await ready();
    await check('lane names support manual line breaks via Shift+Enter and fedBr in SVG, PPTX and templates', async () => {
      await p.evaluate(() => { FigEdit.openEd('lane', 1); });
      assert(await p.locator('#fedBr').isVisible(), '#fedBr must be visible when editing a lane name');
      await p.locator('#floatEd').fill('WT');
      await p.keyboard.press('Shift+Enter');
      await p.keyboard.type('10 ug');
      await p.locator('#fedBr').click();
      await p.keyboard.type('rep1');
      await p.evaluate(() => FigEdit.flush());

      const r = await p.evaluate(async () => {
        const stored = App.S.lanes[1].name;
        const svg = App.buildFigure(false).svg;
        const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
        const laneTexts = [...doc.querySelectorAll('g[data-pptx-lines="1"] text[data-lane-name="1"]')].map(t => t.textContent);
        const tpl = JSON.parse(JSON.stringify(App.template()));
        App.S.lanes[1].name = 'temp';
        App.applyTemplate(tpl);
        const restored = App.S.lanes[1].name;
        const bytes = new Uint8Array(await (await PPTX.build()).arrayBuffer());
        let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
        return { stored, laneTexts, restored, b64: btoa(s) };
      });
      assert.equal(r.stored, 'WT\n10 ug\nrep1');
      assert.deepEqual(r.laneTexts, ['WT', '10 ug', 'rep1']);
      assert.equal(r.restored, 'WT\n10 ug\nrep1');
      const xml = readPptx(Buffer.from(r.b64, 'base64')).get('ppt/slides/slide1.xml').toString();
      const shapes = [...xml.matchAll(/<p:sp>.*?<\/p:sp>/gs)].map(m => m[0]).filter(s => s.includes('10 ug') && s.includes('rep1'));
      assert.equal(shapes.length, 1, 'multiline lane name must export as a single editable PowerPoint text box');
      assert.equal((shapes[0].match(/<a:p>/g) || []).length, 3);
    });

    await check('group drag covers through the last lane for horizontal and 45-degree rotated names', async () => {
      await p.evaluate(() => { FigEdit.flush(); App.S.groups = []; App.S.lanes.forEach(l => { l.name = ''; }); App.commit(); });
      const lanes1 = await p.evaluate(() => [...document.querySelectorAll('#preview g[data-edit="lane"]')].map(el => ({ src: +el.dataset.src, box: el.getBoundingClientRect() })));
      const a1 = lanes1[0].box, z1 = lanes1.at(-1).box;
      await p.mouse.move(a1.x + a1.width / 2, a1.y + a1.height / 2);
      await p.mouse.down();
      await p.mouse.move(z1.x + z1.width + 18, a1.y + a1.height / 2, { steps: 10 });
      await p.mouse.up();
      const g1 = await p.evaluate(() => App.S.groups.map(g => [g.from, g.to]));
      assert.deepEqual(g1, [[lanes1[0].src, lanes1.at(-1).src]], 'horizontal group drag must reach the last lane: ' + JSON.stringify(g1));

      await p.evaluate(() => {
        FigEdit.flush(); App.S.groups = [];
        App.S.lanes.forEach((l, i) => { l.name = 'Sample_' + (i + 1); });
        App.S.style.labelAngle = '45';
        App.commit();
      });
      const lanes2 = await p.evaluate(() => [...document.querySelectorAll('#preview g[data-edit="lane"]')].map(el => ({ src: +el.dataset.src, box: (el.querySelector('rect') || el).getBoundingClientRect() })));
      const a2 = lanes2[0].box, z2 = lanes2.at(-1).box;
      await p.mouse.move(a2.x + a2.width / 2, a2.y + a2.height / 2);
      await p.mouse.down();
      await p.mouse.move(z2.x + z2.width + 18, a2.y + a2.height / 2, { steps: 10 });
      await p.mouse.up();
      const g2 = await p.evaluate(() => App.S.groups.map(g => [g.from, g.to]));
      assert.deepEqual(g2, [[lanes2[0].src, lanes2.at(-1).src]], 'rotated group drag must reach the last lane: ' + JSON.stringify(g2));
    });

    await check('target-band arrow clicks through overlapping region boxes and opens popover; crop move handle shifts fixed box', async () => {
      await p.evaluate(() => {
        FigEdit.flush();
        App.S.groups = [];
        const c = App.S.crop;
        App.S.boxes = [{ x: c.x + 8, y: c.y + 8, w: c.w - 16, h: c.h - 16, text: 'Overlay', dash: true, zoom: 0 }];
        App.S.arrows = [];
        App.commit();
      });
      await p.locator('#btnAddArrow').click();
      const gelImg = p.locator('#preview image[data-edit="gel"]');
      await gelImg.waitFor({ state: 'visible' });
      const gelBox = await gelImg.evaluate(el => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; });
      await p.mouse.click(gelBox.x + gelBox.width / 2, gelBox.y + gelBox.height / 2);
      const arrowState = await p.evaluate(() => ({ n: App.S.arrows.length, popOpen: !document.getElementById('popover').classList.contains('hidden') }));
      assert.equal(arrowState.n, 1);
      assert.equal(arrowState.popOpen, true, 'arrow popover should open right after placement');
      await p.locator('#pOk').click();

      // Drag visible crop-move grip vertically without Shift
      const cropInfo = await p.evaluate(() => {
        App.S.boxes = []; App.S.arrows = [];
        App.S.crop = { x: App.S.crop.x, y: 20, w: App.S.crop.w, h: Math.round(App.rot.h * 0.45) };
        App.commit(); Editor.fitFull();
        const r = document.getElementById('editor').getBoundingClientRect();
        const c = App.S.crop, a = Editor.toScr(c.x, c.y), b = Editor.toScr(c.x + c.w, c.y + c.h);
        return { c0: { ...c }, gx: r.left + (a.x + b.x) / 2, gy: r.top + a.y + 16 };
      });
      await p.mouse.move(cropInfo.gx, cropInfo.gy);
      await p.mouse.down();
      await p.mouse.move(cropInfo.gx, cropInfo.gy + 60, { steps: 6 });
      await p.mouse.up();
      const cropAfter = await p.evaluate(() => ({ ...App.S.crop }));
      assert(cropAfter.y > cropInfo.c0.y + 15, `expected crop move handle to shift crop.y: ${cropInfo.c0.y} -> ${cropAfter.y}`);
      assert(Math.abs(cropAfter.h - cropInfo.c0.h) < 1 && Math.abs(cropAfter.w - cropInfo.c0.w) < 1, 'crop dimensions must stay fixed when translating');
    });

    await check('direct custom-ladder button opens custom form and sample numbering skips markers', async () => {
      await p.locator('#btnCustomLadder').click();
      await p.locator('#markerLibDlg').waitFor({ state: 'visible' });
      const customState = await p.evaluate(() => ({ open: document.getElementById('customLadderAdv').open, focused: document.activeElement?.id }));
      assert.equal(customState.open, true);
      assert.equal(customState.focused, 'customName');
      await p.locator('#btnMarkerLibDone').click();

      const nums = await p.evaluate(() => {
        App.S.lanes.forEach(l => { l.name = ''; });
        App.S.style.laneNumbers = true;
        App.S.style.laneNumberMode = 'sample';
        App.commit();
        const svg = App.buildFigure(false).svg;
        const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
        const visCount = UI.figLanes().length;
        const mkCount = App.S.markers.filter(m => UI.figLanes().includes(m.lane)).length;
        const topNums = [...doc.querySelectorAll('text')].filter(t => /^\d+$/.test(t.textContent.trim()) && parseFloat(t.getAttribute('y')) < 0).map(t => t.textContent.trim());
        const tpl = JSON.parse(JSON.stringify(App.template()));
        App.S.style.laneNumberMode = 'well';
        App.applyTemplate(tpl);
        return { topNums, expected: visCount - mkCount, restoredMode: App.S.style.laneNumberMode };
      });
      assert.equal(nums.topNums.length, nums.expected, 'sample numbering must skip marker lanes: ' + JSON.stringify(nums));
      assert.equal(nums.topNums[0], '1');
      assert.equal(nums.topNums.at(-1), String(nums.expected));
      assert.equal(nums.restoredMode, 'sample');
    });

    await check('overexposed blooming smears, gel-edge glare and empty-gel dust keep true pitch and faint lanes', async () => {
      const res = await p.evaluate(async () => {
        const mkRng = s => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
        // Case 1: alternating overexposed smears + faint smears + dual markers + bright left gel-edge glare + top glare blob + empty-gel dust
        const runCase1 = async () => {
          const w = 1400, h = 1000, d = new Float32Array(w * h), rnd = mkRng(41);
          const gx0 = 280, gx1 = 1080, gy0 = 140, gy1 = 880, pitch = 56, laneW = 34, x0 = 340, wellY = 185;
          for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            let v = 0.008 + (rnd() - 0.5) * 0.004;
            if (x >= gx0 && x <= gx1 && y >= gy0 && y <= gy1) v += 0.14;
            d[y * w + x] = v;
          }
          // bright vertical left cut-edge glare + bright outside glare blob above the gel
          for (let y = gy0; y <= gy1; y++) for (let x = gx0 - 8; x <= gx0 + 6; x++) d[y * w + x] = Math.min(1, d[y * w + x] + 0.72 * Math.exp(-((x - gx0) ** 2) / 14));
          for (let y = 25; y <= 65; y++) for (let x = 900; x <= 945; x++) d[y * w + x] = Math.min(1, d[y * w + x] + 0.9 * Math.exp(-(((x - 922) ** 2 + (y - 45) ** 2) / 140)));
          const addBand = (cx, cy, amp, sy, hw) => {
            const ry = Math.ceil(sy * 3.5);
            for (let y = Math.max(0, Math.floor(cy - ry)); y < Math.min(h, Math.ceil(cy + ry)); y++) {
              const wy = Math.exp(-((y - cy) ** 2) / (2 * sy * sy));
              for (let x = Math.max(0, Math.floor(cx - hw - 4)); x < Math.min(w, Math.ceil(cx + hw + 4)); x++) {
                const wx = 1 / (1 + Math.exp((Math.abs(x - cx) - hw) / 1.5));
                d[y * w + x] = Math.min(1, d[y * w + x] + amp * wx * wy);
              }
            }
          };
          const yOf = bp => 250 + (720 - 250) * (Math.log(10000) - Math.log(bp)) / (Math.log(10000) - Math.log(100));
          const l100 = Ladders.get('gr100plus'), l1k = Ladders.get('gr1kb');
          for (let L = 0; L < 11; L++) {
            const cx = x0 + L * pitch;
            // double-rimmed well walls
            addBand(cx - laneW * 0.45, wellY, 0.25, 6, 2);
            addBand(cx + laneW * 0.45, wellY, 0.25, 6, 2);
            if (L === 0 || L === 2 || L === 5 || L === 6) addBand(cx, 540, 0.10, 95, laneW / 2);
            else if (L === 1 || L === 3) addBand(cx, 380, 1.4, 90, laneW * 0.62); // saturated blooming smear
            else if (L === 4) l100.sizes.forEach(bp => addBand(cx, yOf(bp), l100.ref.includes(bp) ? 0.95 : 0.6, 3.2, laneW / 2));
            else if (L === 7) l1k.sizes.forEach(bp => addBand(cx, yOf(bp), l1k.ref.includes(bp) ? 0.95 : 0.6, 3.2, laneW / 2));
          }
          // bright dust specks on empty right side of gel
          [[830, 420], [895, 510], [955, 470]].forEach(([bx, by]) => addBand(bx, by, 0.9, 5, 4));
          await App.load(new File([Demo.encodeTiff16({ width: w, height: h, data: d })], 'overexposed_alt.tif', { type: 'image/tiff' }));
          const c = App.S.crop, inC = App.S.lanes.filter(l => l.x >= c.x && l.x <= c.x + c.w).map(l => l.x);
          const maxErr = inC.length === 8 ? Math.max(...inC.map((x, i) => Math.abs(x - (x0 + i * pitch)))) : 999;
          return { crop: c, pitch: App.S.lanePitch, inC: inC.length, maxErr, markers: App.S.markers.map(m => m.ladderId).sort() };
        };

        // Case 2: wide-comb gel with bright side edges, overexposed lanes, two faint diffuse smears, wide empty wells & dust specks
        const runCase2 = async () => {
          const w = 1400, h = 1000, d = new Float32Array(w * h), rnd = mkRng(73);
          const gx0 = 180, gx1 = 1240, gy0 = 120, gy1 = 880, pitch = 130, laneW = 86, x0 = 340, wellY = 168;
          for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            let v = 0.006 + (rnd() - 0.5) * 0.004;
            if (x >= gx0 && x <= gx1 && y >= gy0 && y <= gy1) v += 0.14;
            d[y * w + x] = v;
          }
          for (let y = gy0; y <= gy1; y++) {
            for (let x = gx0 - 10; x <= gx0 + 8; x++) d[y * w + x] = Math.min(1, d[y * w + x] + 0.8 * Math.exp(-((x - gx0) ** 2) / 18));
            for (let x = gx1 - 8; x <= gx1 + 10; x++) d[y * w + x] = Math.min(1, d[y * w + x] + 0.8 * Math.exp(-((x - gx1) ** 2) / 18));
          }
          const addBand = (cx, cy, amp, sy, hw) => {
            const ry = Math.ceil(sy * 3.5);
            for (let y = Math.max(0, Math.floor(cy - ry)); y < Math.min(h, Math.ceil(cy + ry)); y++) {
              const wy = Math.exp(-((y - cy) ** 2) / (2 * sy * sy));
              for (let x = Math.max(0, Math.floor(cx - hw - 4)); x < Math.min(w, Math.ceil(cx + hw + 4)); x++) {
                const wx = 1 / (1 + Math.exp((Math.abs(x - cx) - hw) / 2));
                d[y * w + x] = Math.min(1, d[y * w + x] + amp * wx * wy);
              }
            }
          };
          const yOf = bp => 260 + (780 - 260) * (Math.log(3000) - Math.log(bp)) / (Math.log(3000) - Math.log(100));
          const l100 = Ladders.get('gr100plus');
          for (let L = 0; L < 7; L++) {
            const cx = x0 + L * pitch;
            addBand(cx - laneW * 0.45, wellY, 0.35, 8, 3);
            addBand(cx + laneW * 0.45, wellY, 0.35, 8, 3);
            if (L === 0) l100.sizes.forEach(bp => addBand(cx, yOf(bp), l100.ref.includes(bp) ? 1.2 : 0.75, 4.5, laneW / 2));
            else if (L === 1) { addBand(cx, 540, 1.5, 95, laneW * 0.55); addBand(cx, 720, 1.3, 18, laneW / 2); }
            else if (L === 2 || L === 3) addBand(cx, 540, 0.11, 130, laneW / 2); // faint diffuse smears
          }
          // dust/bubbles on empty right gel spaced ~65px apart (half pitch)
          [[890, 440], [955, 510], [1020, 480]].forEach(([bx, by]) => addBand(bx, by, 0.9, 6, 5));
          await App.load(new File([Demo.encodeTiff16({ width: w, height: h, data: d })], 'overexposed_wide.tif', { type: 'image/tiff' }));
          const c = App.S.crop, inC = App.S.lanes.filter(l => l.x >= c.x && l.x <= c.x + c.w).map(l => l.x);
          return { crop: c, pitch: App.S.lanePitch, inC: inC.length, xs: inC.map(Math.round) };
        };

        return { c1: await runCase1(), c2: await runCase2() };
      });
      assert(res.c1.crop.x > 290 && res.c1.crop.y >= 100 && res.c1.crop.h < 680, 'case1 crop must exclude left cut-edge glare and top glare blob: ' + JSON.stringify(res.c1));
      assert(Math.abs(res.c1.pitch - 56) < 4, 'case1 pitch must stay ~56 px (not 1.5x/2x harmonic): ' + JSON.stringify(res.c1));
      assert.equal(res.c1.inC, 8, 'case1 must detect all 8 faint+overexposed lanes: ' + JSON.stringify(res.c1));
      assert(res.c1.maxErr < 7, 'case1 lane centres must stay aligned: ' + JSON.stringify(res.c1));
      assert(res.c1.markers.includes('gr100plus') && res.c1.markers.includes('gr1kb'), 'case1 must detect both markers: ' + JSON.stringify(res.c1));

      assert(res.c2.crop.x > 220, 'case2 crop must exclude bright left gel cut-edge: ' + JSON.stringify(res.c2));
      assert(Math.abs(res.c2.pitch - 130) < 12, 'case2 pitch must stay ~130 px (not halved by well walls or dust specks): ' + JSON.stringify(res.c2));
      assert.equal(res.c2.inC, 4, 'case2 must keep both faint smear lanes alongside overexposed lanes: ' + JSON.stringify(res.c2));
    });

    await check('JPEG PNG/TIFF exports composite gel and insets directly without SVG <image> rasterisation', async () => {
      const res = await p.evaluate(async () => {
        // 1. Build a realistic synthetic colour JPEG (protein-like dark bands on light background + noise)
        const mkJpeg = async (w, h, noisy) => {
          const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
          const ctx = cv.getContext('2d'), id = ctx.createImageData(w, h), d = id.data;
          let s = 42;
          const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
          for (let i = 0; i < w * h; i++) {
            const n = noisy ? Math.floor(rnd() * 140) : Math.floor(rnd() * 18);
            d[i * 4] = 18 + n; d[i * 4 + 1] = 28 + n; d[i * 4 + 2] = 44 + n; d[i * 4 + 3] = 255;
          }
          ctx.putImageData(id, 0, 0);
          ctx.fillStyle = '#f0f0ff';
          for (let k = 0; k < 6; k++) {
            const cx = Math.round(w * (0.18 + k * 0.125)), bw = Math.max(8, Math.round(w * 0.04));
            for (const r of (k === 0 ? [0.22, 0.34, 0.46, 0.58, 0.7, 0.82] : [0.42, 0.66])) {
              ctx.fillRect(cx - bw / 2, Math.round(h * r), bw, Math.max(5, Math.round(h * 0.02)));
            }
          }
          const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.92));
          return new File([blob], `synthetic_${w}x${h}.jpeg`, { type: 'image/jpeg' });
        };

        await App.load(await mkJpeg(960, 720, false));
        const S = App.S;
        S.crop = { x: 40, y: 40, w: 880, h: 640 };
        App.figureLanes().forEach((i, k) => { S.lanes[i].name = k === 0 ? 'M' : `S${k}`; });
        if (S.lanes.length > 3) S.lanes[2].hidden = true;
        S.style.frame = true;
        S.boxes = [{ x: S.crop.x + 20, y: S.crop.y + 30, w: 220, h: 200, text: 'ROI', zoom: 2 }];
        S.notes = [{ kind: 'text', x: S.crop.x + 520, y: S.crop.y + 320, text: 'Band', bg: 'white', border: true, arrow: true, arrowAngle: -90 }];
        App.commit();

        const measure = (canvas, fig) => {
          const ctx = canvas.getContext('2d'), sx = canvas.width / fig.w, sy = canvas.height / fig.h;
          const frac = (x0, y0, w0, h0) => {
            const x = Math.max(0, Math.round((x0 - fig.vx) * sx) + 3);
            const y = Math.max(0, Math.round((y0 - fig.vy) * sy) + 3);
            const w = Math.max(1, Math.min(canvas.width - x, Math.round(w0 * sx) - 6));
            const h = Math.max(1, Math.min(canvas.height - y, Math.round(h0 * sy) - 6));
            const d = ctx.getImageData(x, y, w, h).data;
            let nw = 0, samp = 0;
            for (let i = 0; i < w * h; i += Math.max(1, Math.floor(w * h / 6000))) {
              if (d[i * 4] < 248 || d[i * 4 + 1] < 248 || d[i * 4 + 2] < 248) nw++;
              samp++;
            }
            return nw / samp;
          };
          const ay = Math.max(0, Math.round((0 - fig.vy) * sy) - Math.round(14 * sy));
          const ah = Math.max(1, Math.min(canvas.height - ay, Math.round(12 * sy)));
          const gx = Math.max(0, Math.round((0 - fig.vx) * sx));
          const gw = Math.max(1, Math.min(canvas.width - gx, Math.round(fig.gelW * sx)));
          const ad = ctx.getImageData(gx, ay, gw, ah).data;
          let anno = 0;
          for (let i = 0; i < gw * ah; i += Math.max(1, Math.floor(gw * ah / 4000))) {
            if (ad[i * 4] < 230 || ad[i * 4 + 1] < 230 || ad[i * 4 + 2] < 230) anno++;
          }
          return {
            gel: frac(0, 0, fig.gelW, fig.gelH),
            inset: frac(fig.gelW + 6, 0, fig.w + fig.vx - fig.gelW - 10, fig.gelH),
            anno
          };
        };

        const OrigBlob = window.Blob, svgBlobs = [];
        window.Blob = function (parts, opts) {
          if (opts && /svg\+xml/.test(opts.type)) svgBlobs.push(String(parts[0]));
          return new OrigBlob(parts, opts);
        };
        window.Blob.prototype = OrigBlob.prototype;
        const oldDeliver = Export.deliver;
        const files = {};
        Export.deliver = (blob, name) => { files[name] = blob; return true; };

        try {
          const fig = App.buildFigure(false);
          await Export.exportPNG(fig.svg, fig.w, fig.h, 300, 'out.png', S);
          await Export.exportTIFF(fig.svg, fig.w, fig.h, 300, 'out.tif', S);

          // Decode exported PNG back through an <img>
          const pngUrl = URL.createObjectURL(files['out.png']);
          const pngImg = new Image();
          await new Promise((r, j) => { pngImg.onload = r; pngImg.onerror = j; pngImg.src = pngUrl; });
          URL.revokeObjectURL(pngUrl);
          const pc = document.createElement('canvas'); pc.width = pngImg.naturalWidth; pc.height = pngImg.naturalHeight;
          pc.getContext('2d').drawImage(pngImg, 0, 0);
          const pngMetrics = measure(pc, fig);

          // Decode exported TIFF back through TIFF.decode
          const tifDec = await TIFF.decode(await files['out.tif'].arrayBuffer());
          let tifNonWhite = 0, tifSamp = 0;
          for (let i = 0; i < tifDec.data.length; i += Math.max(1, Math.floor(tifDec.data.length / 8000))) {
            if (tifDec.data[i] < 0.96) tifNonWhite++;
            tifSamp++;
          }

          // Fallback path: detached SVG whose href !== App._gelHref still composites raster directly
          const savedHref = App._gelHref;
          App._gelHref = 'detached';
          const fc = await Export.svgToCanvas(fig.svg, fig.w, fig.h, 150);
          App._gelHref = savedHref;
          const fallbackMetrics = measure(fc, fig);

          // Large noisy colour JPEG (multi-MB SVG that previously hung Firefox): must finish quickly
          await App.load(await mkJpeg(2000, 1400, true));
          App.S.crop = { x: 0, y: 0, w: App.ensureRot().w, h: App.ensureRot().h };
          if (App.hasColour()) App.setDisplayMode('colour');
          App._display = null; App._gelKey = null;
          const bigFig = App.buildFigure(false);
          const t0 = performance.now();
          const bc = await Export.svgToCanvas(bigFig.svg, bigFig.w, bigFig.h, 300);
          const bigMs = Math.round(performance.now() - t0);
          const bigMetrics = measure(bc, bigFig);

          return {
            blobCount: svgBlobs.length,
            anyImageTagInSvgBlob: svgBlobs.some(s => /<image\b/i.test(s)),
            maxSvgBlobKB: Math.round(Math.max(...svgBlobs.map(s => s.length)) / 1024),
            pngMetrics,
            tifSpp: tifDec.spp,
            tifNonWhite: tifNonWhite / tifSamp,
            fallbackMetrics,
            bigSvgKB: Math.round(bigFig.svg.length / 1024),
            bigMs,
            bigGel: bigMetrics.gel
          };
        } finally {
          window.Blob = OrigBlob;
          Export.deliver = oldDeliver;
        }
      });
      assert.equal(res.anyImageTagInSvgBlob, false, 'vector overlay SVG blob must never contain <image> tags: ' + JSON.stringify(res));
      assert(res.blobCount >= 4 && res.maxSvgBlobKB < 30, 'overlay SVG blobs must stay lightweight: ' + JSON.stringify(res));
      assert(res.pngMetrics.gel > 0.5 && res.pngMetrics.inset > 0.3 && res.pngMetrics.anno > 20, 'exported PNG must retain gel, inset and annotations: ' + JSON.stringify(res.pngMetrics));
      assert.equal(res.tifSpp, 1, 'grayscale figure without red annotations must stay 1-channel TIFF: ' + JSON.stringify(res));
      assert(res.tifNonWhite > 0.25, 'exported TIFF must retain gel pixels: ' + JSON.stringify(res));
      assert(res.fallbackMetrics.gel > 0.5 && res.fallbackMetrics.inset > 0.3, 'detached SVG fallback must still composite raster and inset: ' + JSON.stringify(res.fallbackMetrics));
      assert(res.bigSvgKB > 5000 && res.bigMs < 5000 && res.bigGel > 0.8, 'large noisy colour JPEG must export fast with pixels intact: ' + JSON.stringify(res));
    });
  } finally { await c.close(); }
  return out;
}

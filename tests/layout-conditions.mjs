import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/* Feature suite:
 * 1. Peer group horizontal alignment: same-tier groups stay strictly aligned on one horizontal
 *    baseline across the figure (publication standard) in both stacking orders, clearing rotated
 *    lane names cleanly while multi-tier groups stack without overlap and stay inside viewBox.
 * 2. Condition row custom text: single-click + / - / blank cycle preserved, double-click & Shift+click
 *    edit custom text (e.g. 5x, 50x, 24 h) without polluting undo, Tab advances condname -> Lane 1..N,
 *    #fedBar quick buttons work on desktop & mobile, and SVG/PPTX/project/template round-trip cleanly. */
export async function layoutConditionsChecks(browser, base, root, engine) {
  const out = [];
  const c = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const p = await c.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  const check = async (name, fn) => {
    try { await fn(); out.push(['ok', 'layout-conditions: ' + name]); }
    catch (e) { out.push(['FAIL', 'layout-conditions: ' + name, e.stack]); }
  };
  const ready = async (url = '/index.html?demo=1&lang=en') => {
    await p.goto(base + url);
    await p.waitForFunction(() => document.title.startsWith('READY '), null, { timeout: 120000 });
  };
  const dir = path.join(root, 'test-results', 'layout-conditions', engine);
  fs.mkdirSync(dir, { recursive: true });

  try {
    await check('peer groups stay horizontally aligned on one tier above rotated lane names and stay inside viewBox', async () => {
      await ready();
      const r = await p.evaluate(() => {
        const S = App.S, fl = App.figureLanes();
        S.style.labelAngle = '45';
        S.style.groupTicks = true;
        S.conditions = [];
        fl.forEach((li, k) => {
          S.lanes[li].name = k === 0 ? 'M' : k === 1 ? 'WT' : k === 2 ? 'KO' : k === 3 ? 'Ctrl' : k === 4 ? 'A' : k === 5 ? 'B' : 'S' + k;
        });
        S.lanes[fl[6]].name = 'VeryLongTreatmentConditionAlphaBetaGammaDelta';
        S.groups = [
          { from: fl[1], to: fl[2], text: 'ShortGrp' },
          { from: fl[6], to: fl[8], text: 'LongGrp' }
        ];
        App.commit();
        const readGroupY = label => {
          const g = [...document.querySelectorAll('#preview g[data-edit="group"]')].find(el => el.textContent.includes(label));
          if (!g) return null;
          const t = g.querySelector('text');
          return t ? parseFloat(t.getAttribute('y')) : null;
        };
        const shortAfterY = readGroupY('ShortGrp');
        const longAfterY = readGroupY('LongGrp');

        // Multi-tier overlapping groups on lanes 1-2 (Inner) and 1-4 (Outer) plus peer lanes 7-8 (Side)
        S.lanes[fl[6]].name = 'S6';
        S.lanes[fl[7]].name = 'VeryLongRightSideTreatmentLabelForHeight';
        S.groups = [
          { from: fl[1], to: fl[2], text: 'InnerGrp' },
          { from: fl[1], to: fl[4], text: 'OuterGrp' },
          { from: fl[7], to: fl[8], text: 'SideGrp' }
        ];
        App.commit();
        const innerY = readGroupY('InnerGrp'), outerY = readGroupY('OuterGrp'), sideY = readGroupY('SideGrp');

        // Export SVG viewBox bounds
        const fig = App.buildFigure(false);
        const host = document.createElement('div');
        host.style.cssText = 'position:fixed;left:-100000px;top:0';
        host.innerHTML = fig.svg;
        document.body.appendChild(host);
        let outOfBounds = 0;
        try {
          const svg = host.querySelector('svg'), sr = svg.getBoundingClientRect();
          for (const t of svg.querySelectorAll('text')) {
            const tr = t.getBoundingClientRect();
            if (tr.left < sr.left - 1 || tr.right > sr.right + 1 || tr.top < sr.top - 1 || tr.bottom > sr.bottom + 1) outOfBounds++;
          }
        } finally { host.remove(); }

        return { shortAfterY, longAfterY, innerY, outerY, sideY, outOfBounds };
      });
      assert(r.shortAfterY != null && r.longAfterY != null);
      assert(Math.abs(r.shortAfterY - r.longAfterY) < 0.05, 'peer groups must stay strictly aligned on one horizontal baseline: ' + JSON.stringify(r));
      assert(r.outerY < r.innerY - 8, 'OuterGrp must stack strictly above InnerGrp: ' + JSON.stringify(r));
      assert(Math.abs(r.sideY - r.innerY) < 0.05, 'Tier-0 peer groups stay aligned across the figure: ' + JSON.stringify(r));
      assert.equal(r.outOfBounds, 0, 'all exported SVG text stays inside viewBox');
    });

    await check('condition rows + groups stay aligned in both stacking orders without collision', async () => {
      await ready();
      const r = await p.evaluate(() => {
        const S = App.S, fl = App.figureLanes();
        S.style.labelAngle = '45';
        S.lanes[fl[1]].name = 'WT';
        S.lanes[fl[6]].name = 'VeryLongTiltedNameWithConditions';
        S.conditions = [{ name: 'Dox', values: S.lanes.map((_, i) => i % 2 ? '+' : '−') }];
        S.groups = [
          { from: fl[1], to: fl[2], text: 'G1' },
          { from: fl[6], to: fl[7], text: 'G2' }
        ];
        S.style.laneNamesAboveConditions = false;
        App.commit();
        const getY = sel => { const el = document.querySelector(sel); return el ? parseFloat(el.getAttribute('y')) : null; };
        const condY_default = getY('#preview g[data-edit="condname"] text');
        const g1_default = [...document.querySelectorAll('#preview g[data-edit="group"]')].find(e => e.textContent.includes('G1')).querySelector('text').getAttribute('y');
        const g2_default = [...document.querySelectorAll('#preview g[data-edit="group"]')].find(e => e.textContent.includes('G2')).querySelector('text').getAttribute('y');

        S.style.laneNamesAboveConditions = true;
        App.commit();
        const g1_legacy = parseFloat([...document.querySelectorAll('#preview g[data-edit="group"]')].find(e => e.textContent.includes('G1')).querySelector('text').getAttribute('y'));
        const g2_legacy = parseFloat([...document.querySelectorAll('#preview g[data-edit="group"]')].find(e => e.textContent.includes('G2')).querySelector('text').getAttribute('y'));
        return { condY_default, g1_default: +g1_default, g2_default: +g2_default, g1_legacy, g2_legacy };
      });
      assert(r.g1_default < r.condY_default - 6 && r.g2_default < r.condY_default - 6, 'groups sit above condition row: ' + JSON.stringify(r));
      assert(Math.abs(r.g1_default - r.g2_default) < 0.5, 'groups above condition row stay aligned: ' + JSON.stringify(r));
      assert(Math.abs(r.g1_legacy - r.g2_legacy) < 0.5, 'groups in laneNamesAboveConditions mode stay aligned: ' + JSON.stringify(r));
    });

    await check('condition row custom text: single-click cycle, double-click/Shift+click edit, Tab flow, Escape revert and #fedBar quick buttons', async () => {
      await ready();
      const fl = await p.evaluate(() => App.figureLanes());

      // Click "+ Condition row" -> auto-opens #floatEd on condname!
      await p.locator('#btnAddCond').click();
      await p.waitForSelector('#floatEd:not(.hidden)');
      assert(await p.locator('#fedCondNav').isVisible(), 'Lane values button is visible when editing condname');
      assert(await p.locator('#fedCondQuick').isHidden(), 'Quick fill buttons stay hidden on condname');

      // Type row name and press Tab -> jumps straight to Lane 1 condcell!
      await p.locator('#floatEd').fill('Conc');
      await p.locator('#floatEd').press('Tab');
      await p.waitForSelector('#fedCondQuick:not(.hidden)');
      assert.equal(await p.evaluate(() => App.S.conditions[0].name), 'Conc');

      // Fill Lane 1 with "100 nM", press Enter -> advances to Lane 2
      await p.locator('#floatEd').fill('100 nM');
      await p.locator('#floatEd').press('Enter');
      await p.waitForSelector('#floatEd:not(.hidden)');
      // Use quick-fill '+' button on Lane 2, then Tab to Lane 3
      await p.locator('#fedCondQuick button[data-cond-val="+"]').click();
      assert.equal(await p.locator('#floatEd').inputValue(), '+');
      await p.locator('#floatEd').press('Tab');
      await p.waitForSelector('#floatEd:not(.hidden)');
      // Type "5×" on Lane 3, Tab to Lane 4, type "50×", Shift+Tab back to Lane 3, edit and Escape to revert
      await p.locator('#floatEd').fill('5×');
      await p.locator('#floatEd').press('Tab');
      await p.waitForSelector('#floatEd:not(.hidden)');
      await p.locator('#floatEd').fill('50×');
      await p.locator('#floatEd').press('Shift+Tab');
      await p.waitForSelector('#floatEd:not(.hidden)');
      assert.equal(await p.locator('#floatEd').inputValue(), '5×');
      await p.locator('#floatEd').fill('REVERT_ME');
      await p.locator('#floatEd').press('Escape');
      await p.waitForFunction(() => document.getElementById('floatEd').classList.contains('hidden'));
      assert.equal(await p.evaluate(s => App.S.conditions[0].values[s], fl[2]), '5×', 'Escape reverts condcell edit');

      // Single-click on empty cell (Lane 5) still instant-cycles '' -> '+' -> '−' -> ''
      const cell5 = p.locator(`#preview g[data-edit="cond"][data-r="0"][data-src="${fl[4]}"]`);
      await cell5.click();
      assert.equal(await p.evaluate(s => App.S.conditions[0].values[s], fl[4]), '+');
      await cell5.click();
      assert.equal(await p.evaluate(s => App.S.conditions[0].values[s], fl[4]), '−');
      await cell5.click();
      assert.equal(await p.evaluate(s => App.S.conditions[0].values[s], fl[4]), '');

      // Double-click on empty cell (Lane 5) opens editor on '' (not '+') and Escape leaves undo stack clean!
      const histBefore = await p.evaluate(() => ({ h: App.hist.length, f: App.future.length }));
      await cell5.dblclick();
      await p.waitForSelector('#floatEd:not(.hidden)');
      assert.equal(await p.locator('#floatEd').inputValue(), '', 'double-click must restore pre-click-1 value into editor');
      await p.locator('#floatEd').press('Escape');
      await p.waitForFunction(() => document.getElementById('floatEd').classList.contains('hidden'));
      const histAfterEsc = await p.evaluate(s => ({ h: App.hist.length, f: App.future.length, v: App.S.conditions[0].values[s] }), fl[4]);
      assert.equal(histAfterEsc.v, '');
      assert.equal(histAfterEsc.h, histBefore.h, 'aborted double-click must not pollute undo stack');
      assert.equal(histAfterEsc.f, histBefore.f, 'aborted double-click must not pollute redo stack');

      // Double-click again and type "24 h" -> commits cleanly in 1 undo step
      await cell5.dblclick();
      await p.waitForSelector('#floatEd:not(.hidden)');
      await p.locator('#floatEd').fill('24 h');
      await p.locator('#floatEd').press('Enter');
      await p.locator('#floatEd').press('Escape');
      assert.equal(await p.evaluate(s => App.S.conditions[0].values[s], fl[4]), '24 h');

      // Single-clicking an already-custom cell ('50×' on Lane 4) opens editor directly instead of wiping it!
      const cell4 = p.locator(`#preview g[data-edit="cond"][data-r="0"][data-src="${fl[3]}"]`);
      await cell4.click();
      await p.waitForSelector('#floatEd:not(.hidden)');
      assert.equal(await p.locator('#floatEd').inputValue(), '50×');
      await p.locator('#floatEd').press('Escape');

      // Shift+click on a '+' cell (Lane 2) opens editor directly without cycling!
      const cell2 = p.locator(`#preview g[data-edit="cond"][data-r="0"][data-src="${fl[1]}"]`);
      await cell2.click({ modifiers: ['Shift'] });
      await p.waitForSelector('#floatEd:not(.hidden)');
      assert.equal(await p.locator('#floatEd').inputValue(), '+');
      // Quick Clear button clears the cell
      await p.locator('#fedCondQuick button[data-cond-val=""]').click();
      await p.locator('#floatEd').press('Enter');
      await p.locator('#floatEd').press('Escape');
      assert.equal(await p.evaluate(s => App.S.conditions[0].values[s], fl[1]), '');

      // #fedCondNav button from condname jumps to Lane 1 condcell
      await p.locator('#preview g[data-edit="condname"][data-r="0"]').click();
      await p.waitForSelector('#fedCondNav:not(.hidden)');
      await p.locator('#fedCondNav').click();
      await p.waitForSelector('#fedCondQuick:not(.hidden)');
      assert.equal(await p.locator('#floatEd').inputValue(), '100 nM');
      await p.locator('#floatEd').press('Escape');
    });

    await check('P1/P2: condition double-click undo at 100-entry hist cap, live ZH/EN placeholder, wide condcell input, and untouched Ctrl+Z after Enter', async () => {
      await ready();
      const fl = await p.evaluate(() => App.figureLanes());
      await p.evaluate(() => {
        App.S.conditions = [{ name: 'Dose', values: App.S.lanes.map(() => '') }];
        App.commit();
      });

      // 1) Wide condcell #floatEd (>= 156px) + live ZH <-> EN placeholder update while open
      const cell0 = p.locator(`#preview g[data-edit="cond"][data-r="0"][data-src="${fl[0]}"]`);
      await cell0.click({ modifiers: ['Shift'] });
      await p.waitForSelector('#floatEd:not(.hidden)');
      const phCheck = await p.evaluate(() => {
        const fed = document.getElementById('floatEd');
        const cs = getComputedStyle(fed);
        const cv = document.createElement('canvas').getContext('2d');
        cv.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        const enPh = fed.placeholder;
        const enTextW = cv.measureText(enPh).width;
        const innerW = fed.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        const enW = fed.getBoundingClientRect().width;
        I18N.set('zh');
        const zhPh = fed.placeholder;
        I18N.set('en');
        const enPhBack = fed.placeholder;
        return { enW, innerW, enTextW, enPh, zhPh, enPhBack };
      });
      assert(phCheck.enW >= 156, 'condcell #floatEd width must be >= 156px: ' + JSON.stringify(phCheck));
      assert(phCheck.enTextW <= phCheck.innerW + 2, 'EN condcell placeholder must fit without clipping: ' + JSON.stringify(phCheck));
      assert.equal(phCheck.enPh, 'e.g. +, −, 5×, 24 h');
      assert.equal(phCheck.zhPh, '如 +、−、5×、24 h');
      assert.equal(phCheck.enPhBack, 'e.g. +, −, 5×, 24 h');
      await p.locator('#floatEd').press('Escape');

      // 2) Untouched Ctrl+Z right after Enter in condcell AND lane undoes previous edit immediately
      const cell1 = p.locator(`#preview g[data-edit="cond"][data-r="0"][data-src="${fl[1]}"]`);
      await cell1.click({ modifiers: ['Shift'] });
      await p.waitForSelector('#floatEd:not(.hidden)');
      await p.locator('#floatEd').fill('99 nM');
      await p.locator('#floatEd').press('Enter');
      await p.waitForSelector('#floatEd:not(.hidden)');
      assert.equal(await p.evaluate(s => App.S.conditions[0].values[s], fl[1]), '99 nM');
      await p.locator('#floatEd').press('Control+z');
      await p.waitForFunction(() => document.getElementById('floatEd').classList.contains('hidden'));
      assert.equal(await p.evaluate(s => App.S.conditions[0].values[s], fl[1]), '', 'Ctrl+Z on untouched next condcell undoes previous cell immediately');

      const lane1 = p.locator(`#preview g[data-edit="lane"][data-src="${fl[1]}"]`);
      const prevLaneName = await p.evaluate(s => App.S.lanes[s].name, fl[1]);
      await lane1.click();
      await p.waitForSelector('#floatEd:not(.hidden)');
      await p.locator('#floatEd').fill('TypedLaneTmp');
      await p.locator('#floatEd').press('Enter');
      await p.waitForSelector('#floatEd:not(.hidden)');
      assert.equal(await p.evaluate(s => App.S.lanes[s].name, fl[1]), 'TypedLaneTmp');
      await p.locator('#floatEd').press('Control+z');
      await p.waitForFunction(() => document.getElementById('floatEd').classList.contains('hidden'));
      assert.equal(await p.evaluate(s => App.S.lanes[s].name, fl[1]), prevLaneName, 'Ctrl+Z on untouched next lane undoes previous lane immediately');

      // Dirty condcell keeps native textarea undo (does NOT close #floatEd or call App.undo)
      const beforeDirtyVal = await p.evaluate(s => App.S.conditions[0].values[s], fl[2]);
      const cell2 = p.locator(`#preview g[data-edit="cond"][data-r="0"][data-src="${fl[2]}"]`);
      await cell2.click({ modifiers: ['Shift'] });
      await p.waitForSelector('#floatEd:not(.hidden)');
      await p.locator('#floatEd').type('12x');
      await p.locator('#floatEd').press('Control+z');
      assert(await p.locator('#floatEd').isVisible(), 'Ctrl+Z in dirty condcell must keep #floatEd open for native text undo');
      await p.locator('#floatEd').press('Escape');
      assert.equal(await p.evaluate(s => App.S.conditions[0].values[s], fl[2]), beforeDirtyVal);

      // 3) Double-clicking a condition cell at the 100-entry App.hist ring cap leaves ZERO ghost '+' in undo history!
      await p.evaluate(s => {
        for (let k = 0; k < 105; k++) {
          App.S.lanes[s].name = 'Cap' + k;
          App.commit();
        }
      }, fl[fl.length - 1]);
      assert.equal(await p.evaluate(() => App.hist.length), 100, 'App.hist should be at its 100-entry cap');
      const cellCap = p.locator(`#preview g[data-edit="cond"][data-r="0"][data-src="${fl[4]}"]`);
      await cellCap.dblclick();
      await p.waitForSelector('#floatEd:not(.hidden)');
      assert.equal(await p.locator('#floatEd').inputValue(), '', 'at 100-entry cap, double-click opens on original blank value');
      await p.locator('#floatEd').fill('48 h');
      await p.locator('#floatEd').press('Enter');
      await p.waitForSelector('#floatEd:not(.hidden)');
      await p.locator('#floatEd').press('Escape');
      assert.equal(await p.evaluate(s => App.S.conditions[0].values[s], fl[4]), '48 h');
      // Undo once -> must jump straight back to '', NEVER a ghost '+'!
      await p.evaluate(() => App.undo());
      assert.equal(await p.evaluate(s => App.S.conditions[0].values[s], fl[4]), '', 'undo after double-click edit at 100-entry cap must have no ghost "+"');
      // And aborting a double-click at 100-entry cap also leaves zero ghost '+' on undo!
      await p.evaluate(s => { App.S.lanes[s].name = 'CapFill'; App.commit(); }, fl[fl.length - 1]);
      assert.equal(await p.evaluate(() => App.hist.length), 100);
      await cellCap.dblclick();
      await p.waitForSelector('#floatEd:not(.hidden)');
      await p.locator('#floatEd').press('Escape');
      await p.evaluate(() => App.undo());
      const afterCapEsc = await p.evaluate(s => ({ val: App.S.conditions[0].values[s], topHistHasPlus: App.hist[App.hist.length - 1].includes('"+"') }), fl[4]);
      assert.equal(afterCapEsc.val, '', 'aborted double-click at 100-entry cap leaves no ghost "+"');
    });

    await check('custom condition text stays within SVG viewBox and round-trips through PPTX, project and template', async () => {
      await ready();
      const res = await p.evaluate(async () => {
        const S = App.S, fl = App.figureLanes();
        const vals = S.lanes.map(() => '');
        vals[fl[0]] = '100 nM';
        vals[fl[1]] = '5×';
        vals[fl[2]] = '50×';
        vals[fl[fl.length - 1]] = '24 h';
        S.conditions = [{ name: 'Dose', values: vals }];
        App.commit();

        const fig = App.buildFigure(false);
        const host = document.createElement('div');
        host.style.cssText = 'position:fixed;left:-100000px;top:0';
        host.innerHTML = fig.svg;
        document.body.appendChild(host);
        let clipped = 0;
        try {
          const svg = host.querySelector('svg'), sr = svg.getBoundingClientRect();
          for (const t of svg.querySelectorAll('text')) {
            const tr = t.getBoundingClientRect();
            if (tr.left < sr.left - 1 || tr.right > sr.right + 1 || tr.top < sr.top - 1 || tr.bottom > sr.bottom + 1) clipped++;
          }
        } finally { host.remove(); }

        // PPTX build contains custom strings
        const pptxBlob = await PPTX.build(S, App.fullCanvas, fig, App._lastGel);
        const pptxBytes = new Uint8Array(await pptxBlob.arrayBuffer());
        const pptxStr = new TextDecoder('latin1').decode(pptxBytes);

        // Template round-trip
        const tpl = JSON.parse(JSON.stringify(App.template()));
        S.conditions = [];
        App.commit();
        App.applyTemplate(tpl);
        const tplVals = [fl[0], fl[1], fl[2], fl[fl.length - 1]].map(i => App.S.conditions[0]?.values[i]);

        // Project round-trip
        const blob = await App.projectBlob();
        S.conditions = [];
        App.commit();
        await App.openProject(await blob.arrayBuffer());
        const fl2 = App.figureLanes();
        const projVals = [fl2[0], fl2[1], fl2[2], fl2[fl2.length - 1]].map(i => App.S.conditions[0]?.values[i]);

        return {
          clipped,
          svgHas: ['100 nM', '5×', '50×', '24 h'].every(tok => fig.svg.includes(tok)),
          pptxHas: pptxBlob.size > 2000 && pptxStr.includes('100 nM') && pptxStr.includes('24 h'),
          tplVals, projVals
        };
      });
      assert.equal(res.clipped, 0, 'wide outer-lane custom condition values must not clip SVG viewBox');
      assert(res.svgHas, 'SVG contains all custom condition values');
      assert(res.pptxHas, 'PPTX contains custom condition values');
      assert.deepEqual(res.tplVals, ['100 nM', '5×', '50×', '24 h']);
      assert.deepEqual(res.projVals, ['100 nM', '5×', '50×', '24 h']);
    });

    await check('mobile condition-row flow opens editor and exposes Lane values & quick fill buttons', async () => {
      const mc = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, locale: 'en-US' });
      const mp = await mc.newPage();
      const merr = [];
      mp.on('pageerror', e => merr.push(e.message));
      try {
        await mp.goto(base + '/index.html?demo=1&lang=en');
        await mp.waitForFunction(() => document.title.startsWith('READY '), null, { timeout: 120000 });
        await mp.locator('#mNav button[data-view="panel"]').tap();
        await mp.waitForTimeout(200);
        const addBtn = mp.locator('#btnAddCond');
        await addBtn.scrollIntoViewIfNeeded();
        await addBtn.tap();
        await mp.waitForSelector('#floatEd:not(.hidden)');
        const mToast = await mp.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent).join(' '));
        assert.match(mToast, /Lane values →/i, 'mobile + Condition row toast mentions Lane values →: ' + mToast);
        assert(!/\bTab\b|Shift\+click/i.test(mToast), 'mobile + Condition row toast must not mention desktop Tab / Shift+click: ' + mToast);
        assert(await mp.locator('#fedCondNav').isVisible(), 'mobile condname shows Lane values button');
        await mp.locator('#floatEd').fill('Time');
        await mp.locator('#fedCondNav').tap();
        await mp.waitForSelector('#fedCondQuick:not(.hidden)');
        await mp.locator('#floatEd').fill('12 h');
        await mp.locator('#floatEd').press('Enter');
        await mp.locator('#floatEd').press('Escape');
        const mRes = await mp.evaluate(() => ({
          name: App.S.conditions[0]?.name,
          firstVal: App.S.conditions[0]?.values[App.figureLanes()[0]],
          view: document.body.classList.contains('view-fig')
        }));
        assert.equal(mRes.view, true);
        assert.equal(mRes.name, 'Time');
        assert.equal(mRes.firstVal, '12 h');
        assert.deepEqual(merr, []);
      } finally { await mc.close(); }
    });

    await check('no page errors during layout-conditions suite', async () => {
      assert.deepEqual(errors, []);
    });
  } finally {
    await c.close();
  }
  return out;
}

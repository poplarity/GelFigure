/* Local project history, adapted from BlotFigure's library. Original bytes are addressed by SHA-256;
 * metadata, migration and garbage collection use atomic transactions in the existing draft store. */
(function (G) {
  'use strict';
  const App = G.App, L = G.L, STORE = 'drafts';
  const range = prefix => IDBKeyRange.bound(prefix, prefix + '\uffff');
  const clone = x => JSON.parse(JSON.stringify(x));
  let dbPromise, queue = Promise.resolve(), timer = 0, generation = 0;
  const callbackErrors = new WeakMap();
  // Request callbacks run after transaction() returns. Catch synchronous write errors there too,
  // so quota/clone failures abort atomically instead of becoming unhandled page exceptions.
  function success(rq, fn) {
    rq.onsuccess = () => {
      try { fn(); } catch (e) { callbackErrors.set(rq.transaction, e); try { rq.transaction.abort(); } catch (_) { /* already aborted */ } }
    };
  }
  function database() {
    if (!dbPromise) {
      const pending = new Promise((resolve, reject) => {
        let done = false, rq;
        const fail = e => { if (done) return; done = true; clearTimeout(timeout); reject(e); };
        const timeout = setTimeout(() => fail(new Error('IndexedDB timeout')), 3000);
        try { rq = G.indexedDB.open('gelfigure', 1); } catch (e) { fail(e); return; }
        rq.onupgradeneeded = () => { if (!rq.result.objectStoreNames.contains(STORE)) rq.result.createObjectStore(STORE); };
        rq.onsuccess = () => {
          if (done) { rq.result.close(); return; }
          done = true; clearTimeout(timeout);
          rq.result.onversionchange = () => { rq.result.close(); dbPromise = null; };
          resolve(rq.result);
        };
        rq.onerror = rq.onblocked = () => fail(rq.error || new Error('IndexedDB blocked'));
      });
      dbPromise = pending;
      pending.catch(() => { if (dbPromise === pending) dbPromise = null; });
    }
    return dbPromise;
  }
  async function transaction(mode, fn) {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode); let result;
      tx.oncomplete = () => resolve(result && result.result);
      tx.onabort = tx.onerror = () => reject(callbackErrors.get(tx) || tx.error || new Error('Storage transaction aborted'));
      try { result = fn(tx.objectStore(STORE)); } catch (e) { tx.abort(); reject(e); }
    });
  }
  const enqueue = fn => { const next = queue.catch(() => {}).then(fn); queue = next; return next; };
  function status(value, error) {
    App.cacheStatus = value; App.cacheError = error ? error.message : '';
    G.dispatchEvent(new Event('gelfigure-cache'));
  }
  // Safari throws away script-written storage after seven days without a visit (ITP). Asking for
  // persistence is the only way project history survives a week away; it fails silently elsewhere.
  let persistAsked = false;
  function requestPersistence() {
    if (persistAsked) return;
    persistAsked = true;
    try {
      if (!navigator.storage || !navigator.storage.persist) return;
      navigator.storage.persisted()
        .then(p => { if (!p) navigator.storage.persist().catch(() => {}); })
        .catch(() => {});
    } catch (_) { /* storage manager unavailable */ }
  }
  function migrate(st, next) {
    const rq = st.get('meta');
    success(rq, () => {
      const old = rq.result;
      if (!old || old.projectId) { next(); return; }
      const src = st.get('src');
      success(src, () => {
        const meta = { ...old, projectId: 'legacy_' + old.savedAt, projectName: old.name,
          sources: [{ name: old.name, sha256: old.sha256 }], summary: { images: 1 } };
        if (src.result) st.put(src.result, 'img:' + old.sha256);
        st.put(meta, 'project:' + meta.projectId); st.put(meta, 'meta'); st.delete('src');
        next();
      });
    });
  }
  function withMigration(fn) { return transaction('readwrite', st => migrate(st, () => fn(st))); }
  App.newCachedProject = function (projectId, name) {
    clearTimeout(timer); generation++;
    App.projectId = projectId || 'project_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
    App.projectName = name || ''; App.cachedSnapshot = null;
    status('pending');
  };
  App.saveDraftSoon = function () {
    if (!App.S || !App.srcBuffer) return;
    clearTimeout(timer); status('pending');
    timer = setTimeout(() => App.saveDraft(), 800);
  };
  App.saveDraft = async function () {
    clearTimeout(timer);
    if (!App.S || !App.srcBuffer) return true;
    requestPersistence();
    if (!App.projectId) App.newCachedProject();
    // Capture before awaiting. A queued save must never read the next project's pixels or settings.
    const state = App.snapshot(), projectId = App.projectId, gen = generation;
    const records = App.exposures ? App.exposures.slice() : [{ name: App.S.file.name, sha256: App.S.file.sha256, buffer: App.srcBuffer }];
    if (!records.some(r => r.sha256 === App.S.file.sha256)) records.push({ name: App.S.file.name, sha256: App.S.file.sha256, buffer: App.srcBuffer });
    const buffers = records.map(r => r.buffer);
    const sources = records.map(({ buffer, ...rec }) => clone(rec));
    const meta = { projectId, projectName: App.projectName || App.S.file.name, name: App.S.file.name,
      sha256: App.S.file.sha256, state, initial: App.initial, autoRotation: App.autoRotation,
      savedAt: Date.now(), app: 'GelFigure ' + App.VERSION,
      ladders: clone(G.Ladders.defsFor(App.S.markers.map(m => m.ladderId))), sources,
      expIdx: App.exposures ? App.expIdx : null,
      detection: App.gelDetection ? clone({ kind: App.gelDetection.kind, confidence: App.gelDetection.confidence || 0, reasons: App.gelDetection.reasons || [], manual: !!App.gelDetection.manual }) : null,
      summary: { images: sources.length, lanes: App.figureLanes().length, gelType: App.gelKind() } };
    status('pending');
    try {
      await enqueue(() => withMigration(st => {
        sources.forEach((s, i) => {
          const key = 'img:' + s.sha256, rq = st.getKey(key);
          success(rq, () => { if (rq.result === undefined) st.put(buffers[i], key); });
        });
        const existing = st.get('project:' + projectId);
        success(existing, () => {
          // A rename may have been queued while this snapshot was being captured.
          const saved = { ...meta, projectName: existing.result?.projectName || meta.projectName };
          st.put(saved, 'project:' + projectId); st.put(saved, 'meta');
        });
      }));
      if (gen === generation) {
        App.cachedSnapshot = state;
        status(App.snapshot() === state ? 'saved' : 'pending');
      }
      return true;
    } catch (e) { if (gen === generation) status('error', e); return false; }
  };
  App.listHistory = () => enqueue(async () => {
    await withMigration(() => {});
    const all = await transaction('readonly', st => st.getAll(range('project:')));
    return all.sort((a, b) => b.savedAt - a.savedAt).map(({ state, initial, sources, ladders, ...meta }) => meta);
  });
  // Metadata-only lookup for "Reuse recent project": never touches img:* blobs or decodes pixels.
  App.listRecentAnnotations = (limit = 12) => enqueue(async () => {
    try {
      await withMigration(() => {});
      const all = await transaction('readonly', st => st.getAll(range('project:')));
      const items = [];
      for (const p of all.slice().sort((a, b) => b.savedAt - a.savedAt)) {
        if (!p || !p.state || p.projectId === App.projectId) continue;
        let st;
        try { st = App.validateProjectState(JSON.parse(p.state)); } catch (_) { continue; }
        if (!st || !App.hasUserAnnotations(st)) continue;
        const payload = App.extractReusableAnnotations(st, p.ladders);
        if (!payload) continue;
        const nonEmpty = payload.lanes.map(l => l.name.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);
        const mk0 = payload.markers[0];
        const ladDefs = new Map((p.ladders || []).map(d => [d.id, d]));
        const liveLad = mk0 && G.Ladders.get(mk0.ladderId);
        const mkLad = mk0 && (liveLad || ladDefs.get(mk0.ladderId));
        items.push({
          projectId: p.projectId,
          projectName: p.projectName || p.name || L('未命名项目', 'Untitled project'),
          savedAt: p.savedAt,
          gelType: payload.gelType,
          laneCount: payload.lanes.length,
          namedCount: nonEmpty.length,
          previewNames: nonEmpty.slice(0, 5),
          groupCount: payload.groups.length,
          condCount: payload.conditions.length,
          markerName: mkLad ? mkLad.name : '',
          markerDeleted: !!(mk0 && !liveLad)
        });
        if (items.length >= limit) break;
      }
      return { unavailable: false, items };
    } catch (_) {
      return { unavailable: true, items: [] };
    }
  });
  App.applyHistoryAnnotations = async projectId => {
    if (!App.S) throw new Error(L('请先打开一张凝胶图', 'Open a gel image first'));
    const targetState = App.S;
    const meta = await enqueue(async () => {
      await withMigration(() => {});
      return transaction('readonly', st => st.get('project:' + projectId));
    });
    if (!App.S || App.S !== targetState) return { ok: false, stale: true };
    if (!meta || !meta.state) throw new Error(L('找不到这个历史项目的标注记录', 'Annotations not found in local history'));
    const badAnnotations = L('该历史记录的标注数据已损坏，无法复用', 'The annotations in this history record are damaged and cannot be reused');
    let srcState;
    try { srcState = JSON.parse(meta.state); } catch (_) { throw new Error(badAnnotations); }
    srcState = App.validateProjectState(srcState);
    if (!srcState) throw new Error(badAnnotations);
    const payload = App.extractReusableAnnotations(srcState, meta.ladders);
    if (!payload) throw new Error(badAnnotations);
    const summary = App.applyReusableAnnotations(payload, { keepStyle: false });
    App.commit();
    return Object.assign({ ok: true, projectName: meta.projectName || meta.name || '' }, summary);
  };
  App.peekDraft = async () => {
    try { await queue.catch(() => {}); return await transaction('readonly', st => st.get('meta')); }
    catch (e) { return null; }
  };
  App.restoreHistory = async projectId => {
    const saved = await enqueue(async () => {
      await withMigration(() => {});
      let meta, buffers;
      await transaction('readonly', st => {
        const rq = st.get('project:' + projectId);
        success(rq, () => {
          meta = rq.result; if (!meta) return;
          if (!Array.isArray(meta.sources)) return;
          buffers = new Array(meta.sources.length);
          meta.sources.forEach((s, i) => { const b = st.get('img:' + s.sha256); success(b, () => { buffers[i] = b.result; }); });
        });
      });
      return { meta, buffers };
    });
    const { meta, buffers } = saved;
    const damaged = L('该历史记录已损坏，无法打开', 'This history record is damaged and cannot be opened');
    if (!meta) throw new Error(L('找不到这个历史项目', 'Project not found in local history'));
    if (!Array.isArray(meta.sources) || !meta.state) throw new Error(damaged);
    if (buffers.some(b => !b)) throw new Error(L('缓存图片缺失，请打开保存的项目文件', 'A cached image is missing; open the saved project file'));
    // Undo can restore an earlier exposure's file metadata. Resolve its bytes by the saved hash,
    // rather than assuming the exposure picker still points at the same file.
    const at = meta.expIdx != null && meta.sources[meta.expIdx]?.sha256 === meta.sha256
      ? meta.expIdx : meta.sources.findIndex(s => s.sha256 === meta.sha256);
    const rec = meta.sources[at], raw = buffers[at];
    if (!rec || !raw) throw new Error(L('缓存项目不完整', 'Incomplete cached project'));
    let state;
    try { state = JSON.parse(meta.state); } catch (_) { throw new Error(damaged); }
    // Decode and validate everything before replacing the working session. Restoring never re-runs
    // detection; a corrupt record must not replace the live project or leave imported ladders behind.
    let input;
    try { input = await App.readInput({ name: rec.name, buffer: raw }); } catch (_) { throw new Error(damaged); }
    if (input.sha256 !== meta.sha256) throw new Error(L('缓存原图校验失败', 'Cached image checksum mismatch'));
    const dims = { width: input.img.width, height: input.img.height };
    const cleanState = App.validateProjectState(state, dims);
    if (!cleanState) throw new Error(damaged);
    const initial = typeof meta.initial === 'string' && App.parseInitialSnapshot(meta.initial, dims) ? meta.initial : null;
    const autoRot = meta.autoRotation != null && typeof meta.autoRotation !== 'boolean' && Number.isFinite(+meta.autoRotation) ? +meta.autoRotation : null;
    if (meta.ladders !== undefined && meta.ladders !== null && !Array.isArray(meta.ladders)) throw new Error(damaged);
    const projectName = typeof meta.projectName === 'string' ? meta.projectName.trim().slice(0, 160) : '';
    const exposures = meta.expIdx == null ? null : meta.sources.map((s, i) => ({ ...s, buffer: buffers[i] }));
    App.withProjectRollback(meta.ladders, meta.projectId, projectName, () => {
      App.restoreSnapshot(input, cleanState, initial, autoRot, exposures, exposures ? at : null, meta.detection || null);
    }, damaged);
    App.cachedSnapshot = App.snapshot();
    await App.saveDraft();
  };
  App.restoreDraft = async () => {
    const meta = await App.peekDraft();
    if (!meta) throw new Error(L('没有可恢复的项目', 'No project to restore'));
    return App.restoreHistory(meta.projectId || 'legacy_' + meta.savedAt);
  };
  App.renameHistory = (projectId, name) => enqueue(async () => {
    const cleaned = name.trim().slice(0, 160); if (!cleaned) return;
    await withMigration(st => {
      const rq = st.get('project:' + projectId);
      success(rq, () => {
        if (!rq.result) return;
        const meta = { ...rq.result, projectName: cleaned }; st.put(meta, 'project:' + projectId);
        const latest = st.get('meta'); success(latest, () => { if (latest.result?.projectId === projectId) st.put(meta, 'meta'); });
      });
    });
    if (App.projectId === projectId) App.projectName = cleaned;
  });
  App.deleteHistory = projectId => {
    if (projectId === App.projectId) clearTimeout(timer);
    return enqueue(() => withMigration(st => {
      const rq = st.getAll(range('project:'));
      success(rq, () => {
        const keep = rq.result.filter(p => p.projectId !== projectId);
        const refs = new Set(keep.flatMap(p => p.sources.map(s => 'img:' + s.sha256)));
        st.delete('project:' + projectId);
        const latest = st.get('meta'); success(latest, () => {
          if (latest.result?.projectId === projectId) {
            const last = keep.sort((a, b) => b.savedAt - a.savedAt)[0];
            if (last) st.put(last, 'meta'); else st.delete('meta');
          }
        });
        const cursor = st.openCursor(range('img:'));
        success(cursor, () => { const c = cursor.result; if (c) { if (!refs.has(c.key)) c.delete(); c.continue(); } });
      });
    }));
  };
  App.dropDraft = async () => { clearTimeout(timer); const meta = await App.peekDraft(); if (meta) await App.deleteHistory(meta.projectId || 'legacy_' + meta.savedAt); };
  App.on(what => {
    if (what === 'loaded' || (what === 'refresh' && App.S && App.cachedSnapshot !== App.snapshot())) App.saveDraftSoon();
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && App.S) App.saveDraft(); });
})(window);

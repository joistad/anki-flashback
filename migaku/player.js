/* Extension player host. Receives a year + optional sample flag, or raw SQLite bytes.
 * The Migaku database is opened read-only inside this page; nothing is uploaded.
 */
(function () {
  'use strict';

  const boot = document.getElementById('boot');
  const msg = document.getElementById('boot-msg');
  const root = document.getElementById('aw-root');
  let booted = false;

  function fail(text) {
    boot.hidden = false;
    msg.className = 'err';
    msg.textContent = text;
    try { parent.postMessage({ type: 'flashback-error', message: text }, '*'); } catch (e) { /* */ }
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error('Could not load ' + src));
      document.body.appendChild(s);
    });
  }

  function asBytes(bytes) {
    if (!bytes) return null;
    if (bytes instanceof Uint8Array) return bytes;
    if (bytes instanceof ArrayBuffer) return new Uint8Array(bytes);
    if (bytes.buffer) return new Uint8Array(bytes.buffer, bytes.byteOffset || 0, bytes.byteLength);
    return new Uint8Array(bytes);
  }

  async function play(data) {
    data.settings = Object.assign({
      music: true,
      volume: 0.7,
      overlay: true,
      kofi: 'https://ko-fi.com/joistad',
    }, data.settings || {});
    window.AW_DATA = data;
    window.AW_ASSET_BASE = new URL('web/', location.href).href;
    boot.hidden = true;
    root.hidden = false;
    await loadScript('web/music.js');
    await loadScript('web/wrapped.js');
    try { parent.postMessage({ type: 'flashback-playing' }, '*'); } catch (e) { /* */ }
  }

  async function openSql(bytes) {
    if (typeof initSqlJs !== 'function') await loadScript('vendor/sql-wasm.js');
    const SQL = await MigakuFlashbackDb.withTimeout(
      initSqlJs({ locateFile: (f) => new URL('vendor/' + f, location.href).href }),
      20000,
      'Starting the SQLite reader'
    );
    return new SQL.Database(asBytes(bytes));
  }

  function fromWorker(bytes, year) {
    return new Promise((resolve, reject) => {
      let worker;
      try { worker = new Worker('src/stats-worker.js'); }
      catch (e) { fromBytes(bytes, year).then(resolve, reject); return; }
      const timer = setTimeout(() => { worker.terminate(); reject(new Error('Reading the Migaku database timed out')); }, 40000);
      worker.onmessage = (ev) => {
        clearTimeout(timer);
        worker.terminate();
        if (ev.data && ev.data.ok) resolve(ev.data.data);
        else reject(new Error((ev.data && ev.data.error) || 'Could not read the Migaku database'));
      };
      worker.onerror = () => {
        clearTimeout(timer);
        worker.terminate();
        fromBytes(bytes, year).then(resolve, reject);
      };
      const copy = asBytes(bytes);
      worker.postMessage({ bytes: copy, year }, [copy.buffer]);
    });
  }

  async function fromBytes(bytes, year) {
    if (typeof initSqlJs !== 'function') {
      await loadScript('vendor/sql-wasm.js');
    }
    const plain = await MigakuFlashbackDb.gunzip(asBytes(bytes));
    const db = await openSql(plain);
    try {
      const snap = MigakuFlashbackDb.snapshotFromDb(db);
      const years = MigakuFlashbackStats.yearsFromReviews(snap.reviews);
      const y = year || years[0] || new Date().getFullYear();
      await new Promise((resolve) => setTimeout(resolve, 0));
      const data = MigakuFlashbackStats.compute(snap, y);
      data.years = years;
      data.schema = snap.schema;
      return data;
    } finally {
      db.close();
    }
  }

  async function start(payload) {
    if (booted) return;
    booted = true;
    try {
      const year = payload && payload.year ? Number(payload.year) : new Date().getFullYear();
      if (payload && payload.sample) {
        await play(MigakuFlashbackSample.computeSample(year));
        return;
      }
      if (payload && payload.bytes) {
        msg.textContent = 'Opening your Migaku database…';
        await play(await fromWorker(payload.bytes, year));
        return;
      }
      const params = new URLSearchParams(location.search);
      if (params.get('fixture') === 'retest') {
        await play(MigakuFlashbackSample.computeRetest(Number(params.get('year')) || year));
        return;
      }
      if (params.get('sample') === '1' || location.protocol === 'file:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
        await play(MigakuFlashbackSample.computeSample(Number(params.get('year')) || year));
        return;
      }
      booted = false;
      fail('Open Flashback from study.migaku.com.');
    } catch (e) {
      console.error(e);
      fail(e && e.message ? e.message : String(e));
    }
  }

  async function schemaOnly(bytes) {
    const plain = await MigakuFlashbackDb.gunzip(asBytes(bytes));
    const db = await openSql(plain);
    try {
      return {
        tables: MigakuFlashbackDb.schemaReport(db),
        reviewAudit: MigakuFlashbackDb.reviewAudit(db),
        cardTypeFields: MigakuFlashbackDb.fieldFillReport(db),
        courseBlobShape: await MigakuFlashbackDb.courseBlobShape(db),
      };
    } finally {
      db.close();
    }
  }

  window.addEventListener('message', (ev) => {
    const data = ev.data;
    if (!data) return;
    if (data.type === 'flashback-payload') start(data);
    if (data.type === 'flashback-schema') {
      schemaOnly(data.bytes).then(
        (result) => parent.postMessage({ type: 'flashback-schema-result', tables: result.tables, reviewAudit: result.reviewAudit, cardTypeFields: result.cardTypeFields, courseBlobShape: result.courseBlobShape }, '*'),
        (e) => parent.postMessage({ type: 'flashback-schema-result', error: e && e.message ? e.message : String(e) }, '*')
      );
    }
  });

  try { parent.postMessage({ type: 'flashback-ready' }, '*'); } catch (e) { /* */ }

  if (window.parent === window) {
    const fixture = new URLSearchParams(location.search).get('fixture');
    start(fixture === 'retest' ? {} : { sample: true });
  }
})();

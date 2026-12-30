/* Off the page thread: decompress, query SQLite, compute the recap, then exit. */
'use strict';

importScripts('../vendor/sql-wasm.js', 'db.js', 'stats.js');

self.onmessage = async (ev) => {
  const msg = ev.data || {};
  let db = null;
  try {
    const raw = msg.bytes instanceof Uint8Array ? msg.bytes : new Uint8Array(msg.bytes);
    const plain = await MigakuFlashbackDb.gunzip(raw);
    const SQL = await initSqlJs({ locateFile: (f) => new URL('../vendor/' + f, self.location.href).href });
    db = new SQL.Database(plain);
    const snap = MigakuFlashbackDb.snapshotFromDb(db);
    const years = MigakuFlashbackStats.yearsFromReviews(snap.reviews);
    const year = msg.year || years[0] || new Date().getFullYear();
    const data = MigakuFlashbackStats.compute(snap, year);
    data.years = years;
    self.postMessage({ ok: true, data });
  } catch (e) {
    self.postMessage({ ok: false, error: e && e.message ? e.message : String(e) });
  } finally {
    if (db) db.close();
  }
};

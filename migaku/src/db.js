/* Read-only access to Migaku Memory's local SQLite database.
 * Never writes IndexedDB, never calls sync or media upload APIs.
 *
 * Layout confirmed from the study.migaku.com sqljs worker and host bundle:
 *   IndexedDB name: "srs", or "srs_<instanceId>"
 *   object store: "data" (keyPath "path")
 *   record: { path, data } where data is gzip-compressed SQLite
 *   path: "core.db", or "core_<uid>.db"
 * OPFS on that origin is used for the reader library, not the SRS database.
 * Dictionary tables may live in a separate wa-sqlite OPFS pool; those files
 * are listed by diagnostics but are not the review database.
 */
(function (root) {
  'use strict';

  const OPEN_MS = 8000;
  const READ_MS = 25000;
  const GUNZIP_MS = 20000;

  function withTimeout(promise, ms, label) {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(label + ' timed out after ' + Math.round(ms / 1000) + 's')), ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  }

  function requestAsPromise(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB request failed'));
    });
  }

  async function listDatabases() {
    if (!indexedDB.databases) return null;
    return withTimeout(indexedDB.databases(), OPEN_MS, 'Listing IndexedDB databases');
  }

  function openExisting(name) {
    return withTimeout(new Promise((resolve, reject) => {
      const req = indexedDB.open(name);
      req.onerror = () => reject(req.error || new Error('Could not open IndexedDB ' + name));
      req.onblocked = () => reject(new Error('IndexedDB ' + name + ' is blocked by another tab'));
      req.onupgradeneeded = () => {
        // Opening a missing name creates it. Abort so Flashback never writes.
        try { req.transaction.abort(); } catch (e) { /* */ }
        reject(new Error('IndexedDB database "' + name + '" does not exist yet'));
      };
      req.onsuccess = () => resolve(req.result);
    }), OPEN_MS, 'Opening IndexedDB ' + name);
  }

  async function bytesOf(value) {
    if (!value) return null;
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (typeof Blob !== 'undefined' && value instanceof Blob) {
      return new Uint8Array(await value.arrayBuffer());
    }
    if (value.buffer instanceof ArrayBuffer && typeof value.byteLength === 'number') {
      return new Uint8Array(value.buffer, value.byteOffset || 0, value.byteLength);
    }
    return null;
  }

  async function gunzip(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (u8.length >= 2 && u8[0] === 0x1f && u8[1] === 0x8b) {
      if (typeof DecompressionStream !== 'function') {
        throw new Error('This browser cannot decompress Migaku’s database.');
      }
      const stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'));
      const buf = await withTimeout(new Response(stream).arrayBuffer(), GUNZIP_MS, 'Decompressing the Migaku database');
      return new Uint8Array(buf);
    }
    return u8;
  }

  function sqliteMagic(u8) {
    const sig = 'SQLite format 3';
    if (!u8 || u8.length < sig.length) return false;
    for (let i = 0; i < sig.length; i++) if (u8[i] !== sig.charCodeAt(i)) return false;
    return true;
  }

  function payloadOf(record) {
    if (!record) return null;
    if (record.data) return record.data;
    return record;
  }

  async function sqliteFromPayload(payload) {
    const raw = await bytesOf(payload);
    if (!raw || !raw.byteLength) return null;
    const plain = await gunzip(raw);
    return sqliteMagic(plain) ? plain : null;
  }

  function srsDatabaseName(name) {
    return name === 'srs' || (typeof name === 'string' && name.indexOf('srs_') === 0);
  }

  async function candidateDbNames() {
    const listed = await listDatabases();
    if (listed && listed.length) {
      const names = listed.map((d) => d && d.name).filter(srsDatabaseName);
      if (names.length) return names;
    }
    // databases() can be empty in some browsers. Probe the known name only if
    // it already exists; openExisting refuses to create a missing database.
    return ['srs'];
  }

  async function readStoreRecords(idb, storeName) {
    if (!idb.objectStoreNames.contains(storeName)) return [];
    const tx = idb.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const rows = await withTimeout(requestAsPromise(store.getAll()), READ_MS, 'Reading IndexedDB store ' + storeName);
    const keys = await withTimeout(requestAsPromise(store.getAllKeys()), READ_MS, 'Reading IndexedDB keys in ' + storeName);
    return rows.map((value, i) => ({ key: keys[i], value }));
  }

  async function findSqliteInIndexedDb() {
    const names = await candidateDbNames();
    const misses = [];
    for (const name of names) {
      let idb;
      try {
        idb = await openExisting(name);
      } catch (e) {
        misses.push(name + ': ' + (e && e.message ? e.message : e));
        continue;
      }
      try {
        const stores = Array.from(idb.objectStoreNames);
        const storeName = stores.includes('data') ? 'data' : stores[0];
        if (!storeName) {
          misses.push(name + ': no object stores');
          continue;
        }
        const records = await readStoreRecords(idb, storeName);
        // Prefer the live SRS files: core.db or core_<uid>.db.
        records.sort((a, b) => rankPath(a) - rankPath(b));
        for (const rec of records) {
          const plain = await sqliteFromPayload(payloadOf(rec.value));
          if (plain) {
            return { bytes: plain, database: name, store: storeName, key: rec.key == null ? null : String(rec.key) };
          }
        }
        misses.push(name + '/' + storeName + ': ' + records.length + ' records, none were gzip SQLite');
      } finally {
        idb.close();
      }
    }
    const err = new Error('No Migaku SQLite database found in IndexedDB. ' + misses.join(' · '));
    err.misses = misses;
    throw err;
  }

  function rankPath(rec) {
    const key = String((rec.value && rec.value.path) || rec.key || '');
    if (key === 'core.db' || /^core_.+\.db$/.test(key)) return 0;
    if (key.indexOf('core') === 0) return 1;
    return 2;
  }

  async function walkOpfs(dir, prefix, out, depth) {
    if (depth > 4) return;
    for await (const [name, handle] of dir.entries()) {
      const path = prefix ? prefix + '/' + name : name;
      if (handle.kind === 'file') {
        const file = await handle.getFile();
        out.push({ path, size: file.size, handle });
      } else if (handle.kind === 'directory') {
        await walkOpfs(handle, path, out, depth + 1);
      }
    }
  }

  async function listOpfs() {
    if (!navigator.storage || !navigator.storage.getDirectory) return [];
    const rootDir = await withTimeout(navigator.storage.getDirectory(), OPEN_MS, 'Opening OPFS');
    const files = [];
    await withTimeout(walkOpfs(rootDir, '', files, 0), READ_MS, 'Listing OPFS files');
    return files;
  }

  async function findSqliteInOpfs() {
    let files = [];
    try { files = await listOpfs(); } catch (e) { return null; }
    for (const file of files) {
      // Dictionary pools are not the review database. Still accept a file if
      // it really is gzip SQLite with the SRS tables; the caller checks tables.
      if (file.size < 100 || file.size > 400 * 1024 * 1024) continue;
      try {
        const buf = new Uint8Array(await file.handle.getFile().then((f) => f.arrayBuffer()));
        const plain = await gunzip(buf);
        if (sqliteMagic(plain)) return { bytes: plain, database: 'opfs', store: null, key: file.path };
      } catch (e) { /* not sqlite */ }
    }
    return null;
  }

  async function loadRawRecord() {
    const names = await candidateDbNames();
    for (const name of names) {
      let idb;
      try { idb = await openExisting(name); } catch (e) { continue; }
      try {
        const stores = Array.from(idb.objectStoreNames);
        const storeName = stores.includes('data') ? 'data' : stores[0];
        if (!storeName) continue;
        const records = await readStoreRecords(idb, storeName);
        records.sort((a, b) => rankPath(a) - rankPath(b));
        for (const rec of records) {
          const raw = await bytesOf(payloadOf(rec.value));
          if (raw && raw.byteLength) return { bytes: raw, database: name, store: storeName, key: rec.key == null ? null : String(rec.key) };
        }
      } finally {
        idb.close();
      }
    }
    throw new Error('No Migaku database record found in IndexedDB.');
  }

  async function loadSqliteRecord() {
    try {
      return await findSqliteInIndexedDb();
    } catch (idbError) {
      const opfs = await findSqliteInOpfs();
      if (opfs) return opfs;
      throw idbError;
    }
  }

  async function loadSqliteBytes() {
    const found = await loadSqliteRecord();
    return found.bytes;
  }

  function tableNames(db) {
    const res = db.exec("SELECT name FROM sqlite_master WHERE type='table'");
    if (!res.length) return [];
    return res[0].values.map((r) => r[0]);
  }

  function columns(db, table) {
    const res = db.exec('PRAGMA table_info("' + String(table).replace(/"/g, '') + '")');
    if (!res.length) return [];
    return res[0].values.map((r) => r[1]);
  }

  function rows(db, sql) {
    const res = db.exec(sql);
    if (!res.length) return [];
    const cols = res[0].columns;
    return res[0].values.map((vals) => {
      const o = {};
      cols.forEach((c, i) => { o[c] = vals[i]; });
      return o;
    });
  }

  function requireCols(have, need, table) {
    const missing = need.filter((c) => !have.includes(c));
    if (missing.length) throw new Error('Migaku table “' + table + '” is missing columns: ' + missing.join(', '));
  }

  function schemaReport(db) {
    const tables = tableNames(db).filter((n) => n.indexOf('sqlite_') !== 0);
    return tables.map((name) => {
      let count = null;
      try {
        const res = db.exec('SELECT COUNT(*) FROM "' + name.replace(/"/g, '') + '"');
        count = res.length ? res[0].values[0][0] : null;
      } catch (e) { count = null; }
      return { name, columns: columns(db, name), rows: count };
    });
  }

  function snapshotFromDb(db) {
    const tables = tableNames(db);
    const need = ['deck', 'card', 'review'];
    const missing = need.filter((t) => !tables.includes(t));
    if (missing.length) throw new Error('Migaku database is missing tables: ' + missing.join(', '));
    requireCols(columns(db, 'review'), ['id', 'day', 'cardId', 'type'], 'review');
    requireCols(columns(db, 'card'), ['id', 'deckId', 'primaryField'], 'card');
    requireCols(columns(db, 'deck'), ['id', 'name'], 'deck');

    const reviewCols = columns(db, 'review');
    const cardCols = columns(db, 'card');
    const deckCols = columns(db, 'deck');
    // sql.js returns INTEGER as a double. IDs above 2^53 lose digits, and a TEXT
    // cardId then no longer equals the rounded card id. Read every id as text.
    const reviews = rows(db, 'SELECT CAST(id AS TEXT) AS id, day, CAST(cardId AS TEXT) AS cardId, type, ' + (reviewCols.includes('duration') ? 'duration' : '0 AS duration') + ', ' + (reviewCols.includes('deckId') ? 'CAST(deckId AS TEXT) AS deckId' : 'NULL AS deckId') + ', ' + (reviewCols.includes('del') ? 'del' : '0 AS del') + ' FROM review');
    const cards = rows(db, 'SELECT CAST(id AS TEXT) AS id, CAST(deckId AS TEXT) AS deckId, ' + (cardCols.includes('cardTypeId') ? 'CAST(cardTypeId AS TEXT) AS cardTypeId' : 'NULL AS cardTypeId') + ', ' + (cardCols.includes('primaryField') ? 'primaryField' : "'' AS primaryField") + ', ' + (cardCols.includes('secondaryField') ? 'secondaryField' : "'' AS secondaryField") + ', ' + (cardCols.includes('fields') ? 'fields' : "'' AS fields") + ', ' + (cardCols.includes('words') ? 'words' : "'' AS words") + ', ' + (cardCols.includes('interval') ? 'interval' : '0 AS interval') + ', ' + (cardCols.includes('failCount') ? 'failCount' : '0 AS failCount') + ', ' + (cardCols.includes('reviewCount') ? 'reviewCount' : '0 AS reviewCount') + ', ' + (cardCols.includes('del') ? 'del' : '0 AS del') + ' FROM card');
    const decks = rows(db, 'SELECT CAST(id AS TEXT) AS id, name, ' + (deckCols.includes('lang') ? 'lang' : "'' AS lang") + ', ' + (deckCols.includes('del') ? 'del' : '0 AS del') + ' FROM deck');
    let cardTypes = [];
    if (tables.includes('card_type')) {
      cardTypes = rows(db, 'SELECT CAST(id AS TEXT) AS id, lang, name, config, del FROM card_type').map((t) => {
        let fields = [];
        let front = [];
        let back = [];
        try {
          const cfg = typeof t.config === 'string' ? JSON.parse(t.config) : (t.config || {});
          fields = Array.isArray(cfg.fields) ? cfg.fields.map((field) => {
            if (typeof field === 'string') return { name: field, type: 'TEXT' };
            return { name: field.name || field.label || field.role || '', type: field.type || '', role: field.role || '' };
          }) : [];
          front = Array.isArray(cfg.front) ? cfg.front : [];
          back = Array.isArray(cfg.back) ? cfg.back : [];
        } catch (e) { fields = []; }
        return { id: t.id, lang: t.lang, name: t.name, del: t.del, fields, front, back };
      });
    }
    return {
      decks, cards, reviews, cardTypes,
      schema: { tables, review: reviewCols, card: cardCols, deck: deckCols },
    };
  }

  function valueShape(value) {
    if (value == null) return { type: String(value), byteLength: 0 };
    if (value instanceof Uint8Array || value instanceof ArrayBuffer) {
      return { type: value instanceof Uint8Array ? 'Uint8Array' : 'ArrayBuffer', byteLength: value.byteLength };
    }
    if (typeof Blob !== 'undefined' && value instanceof Blob) return { type: 'Blob', byteLength: value.size };
    if (typeof value === 'object') {
      const keys = Object.keys(value);
      const data = value.data;
      const shape = { type: 'object', keys: keys.slice(0, 12) };
      if (data) Object.assign(shape, valueShape(data), { dataType: valueShape(data).type });
      return shape;
    }
    return { type: typeof value, byteLength: 0 };
  }

  function dayFromMs(ms) {
    const n = Number(ms);
    if (!Number.isFinite(n) || n < 1e11) return null;
    const shifted = new Date(n - 4 * 3600000);
    const utc = Date.UTC(shifted.getFullYear(), shifted.getMonth(), shifted.getDate());
    return Math.round((utc - Date.UTC(2020, 0, 1)) / 86400000);
  }

  function bump(map, key) {
    map[key] = (map[key] || 0) + 1;
  }

  function columnAudit(db, table) {
    const info = db.exec('PRAGMA table_info("' + String(table).replace(/"/g, '') + '")');
    const cols = info.length ? info[0].values.map((r) => ({ name: r[1], type: String(r[2] || '').toUpperCase() })) : [];
    return cols.map((col) => {
      const safe = String(col.name).replace(/"/g, '');
      const numeric = /INT|REAL|FLOA|DOUB|NUM|DEC/.test(col.type);
      const res = db.exec('SELECT COUNT(DISTINCT "' + safe + '"), MIN("' + safe + '"), MAX("' + safe + '"), SUM(CASE WHEN "' + safe + '" IS NULL THEN 1 ELSE 0 END) FROM "' + table + '"');
      const row = res.length ? res[0].values[0] : [0, null, null, 0];
      const out = { column: col.name, distinct: row[0], nulls: row[3] || 0 };
      if (numeric) {
        out.min = row[1];
        out.max = row[2];
      }
      return out;
    });
  }

  function reviewAudit(db) {
    const tables = tableNames(db);
    if (!tables.includes('review') || !tables.includes('card')) {
      return { error: 'review or card table missing' };
    }
    const reviewCols = columns(db, 'review');
    const cardCols = columns(db, 'card');
    const deckCols = tables.includes('deck') ? columns(db, 'deck') : [];
    const reviews = rows(db, 'SELECT CAST(id AS TEXT) AS id, day, CAST(cardId AS TEXT) AS cardId, type, ' +
      (reviewCols.includes('duration') ? 'duration' : 'NULL AS duration') + ', ' +
      (reviewCols.includes('deckId') ? 'CAST(deckId AS TEXT) AS deckId' : 'NULL AS deckId') + ', ' +
      (reviewCols.includes('del') ? 'del' : '0 AS del') + ' FROM review');
    const cards = rows(db, 'SELECT CAST(id AS TEXT) AS id, CAST(deckId AS TEXT) AS deckId, ' +
      (cardCols.includes('created') ? 'created' : 'NULL AS created') + ', ' +
      (cardCols.includes('del') ? 'del' : '0 AS del') + ' FROM card');
    const decks = tables.includes('deck')
      ? rows(db, 'SELECT CAST(id AS TEXT) AS id, name, ' + (deckCols.includes('lang') ? 'lang' : "'' AS lang") + ', ' + (deckCols.includes('del') ? 'del' : '0 AS del') + ' FROM deck')
      : [];

    const cardsById = {};
    for (const c of cards) cardsById[String(c.id)] = c;
    const decksById = {};
    for (const d of decks) decksById[String(d.id)] = d;

    const byType = {};
    const duration = { zero: 0, under1s: 0, from1to5s: 0, from5to60s: 0, over60s: 0, missing: 0 };
    let before = 0;
    let after = 0;
    let deletedRows = 0;
    let sameDay = 0;
    let laterDay = 0;
    let unknownCreated = 0;
    let onDeletedCard = 0;
    let onDeletedDeck = 0;
    const perCard = new Map();
    const perSecond = new Map();
    const perMinute = new Map();
    const deckBefore = {};
    const deckAfter = {};
    const monthBefore = {};
    const monthAfter = {};

    function counted(r) {
      const del = r.del;
      if (!(del == null || del === false || del === 0 || del === '0')) return false;
      const typ = Number(r.type);
      if (typ !== 0 && typ !== 1 && typ !== 2) return false;
      const dur = Number(r.duration);
      return Number.isFinite(dur) && dur >= 1;
    }

    for (const r of reviews) {
      const del = !(r.del == null || r.del === false || r.del === 0 || r.del === '0');
      if (del) deletedRows += 1;
      bump(byType, String(r.type));
      const dur = Number(r.duration);
      if (r.duration == null || r.duration === '') duration.missing += 1;
      else if (dur === 0) duration.zero += 1;
      else if (dur < 1) duration.under1s += 1;
      else if (dur < 5) duration.from1to5s += 1;
      else if (dur <= 60) duration.from5to60s += 1;
      else duration.over60s += 1;

      before += 1;
      const card = cardsById[String(r.cardId)];
      const deckId = String(r.deckId || (card && card.deckId) || 'unknown');
      bump(deckBefore, deckId);
      const keep = counted(r);
      if (keep) {
        after += 1;
        bump(deckAfter, deckId);
        perCard.set(String(r.cardId), (perCard.get(String(r.cardId)) || 0) + 1);
      }
      const createdMs = card && card.created != null ? card.created : (card && Number(card.id) > 1e11 ? card.id : null);
      const createdDay = dayFromMs(createdMs);
      if (createdDay == null) unknownCreated += 1;
      else if (Number(r.day) === createdDay) sameDay += 1;
      else laterDay += 1;
      if (card && !(card.del == null || card.del === false || card.del === 0 || card.del === '0')) onDeletedCard += 1;
      const deck = decksById[deckId];
      if (deck && !(deck.del == null || deck.del === false || deck.del === 0 || deck.del === '0')) onDeletedDeck += 1;
      const ms = Number(r.id);
      if (Number.isFinite(ms)) {
        bumpCount(perSecond, Math.floor(ms / 1000));
        bumpCount(perMinute, Math.floor(ms / 60000));
      }
    }

    function monthKey(day) {
      const utc = new Date(Date.UTC(2020, 0, 1) + Number(day) * 86400000);
      return utc.getUTCFullYear() + '-' + String(utc.getUTCMonth() + 1).padStart(2, '0');
    }
    for (const r of reviews) {
      const key = monthKey(r.day);
      bump(monthBefore, key);
      if (counted(r)) bump(monthAfter, key);
    }

    const hist = { '0': 0, '1': 0, '2-5': 0, '6-20': 0, '21-50': 0, '51+': 0 };
    let cardsWithZero = 0;
    for (const c of cards) {
      const n = perCard.get(String(c.id)) || 0;
      if (n === 0) { cardsWithZero += 1; hist['0'] += 1; }
      else if (n === 1) hist['1'] += 1;
      else if (n <= 5) hist['2-5'] += 1;
      else if (n <= 20) hist['6-20'] += 1;
      else if (n <= 50) hist['21-50'] += 1;
      else hist['51+'] += 1;
    }

    const secondN = 5;
    const minuteN = 20;
    let burstSecond = 0;
    let burstMinute = 0;
    for (const r of reviews) {
      const ms = Number(r.id);
      if (!Number.isFinite(ms)) continue;
      if ((perSecond.get(Math.floor(ms / 1000)) || 0) > secondN) burstSecond += 1;
      if ((perMinute.get(Math.floor(ms / 60000)) || 0) > minuteN) burstMinute += 1;
    }

    const deckRows = Object.keys(deckBefore).map((id) => {
      const deck = decksById[id];
      return {
        deckId: id,
        name: deck ? deck.name : null,
        lang: deck ? deck.lang : null,
        before: deckBefore[id] || 0,
        after: deckAfter[id] || 0,
      };
    }).sort((a, b) => b.before - a.before);

    return {
      note: 'Aggregate only. No card text.',
      rule: 'Count a review when del = 0, type is 0 LEARN, 1 FAIL, or 2 PASS, and duration is at least 1 second.',
      types: { '0': 'LEARN', '1': 'FAIL', '2': 'PASS' },
      rows: reviews.length,
      deletedRows,
      beforeFilter: before,
      afterFilter: after,
      byType,
      duration,
      creationDay: { sameDay, laterDay, unknownCreated },
      reviewsPerCard: hist,
      cardsWithZeroReviews: cardsWithZero,
      bursts: {
        secondThreshold: secondN,
        minuteThreshold: minuteN,
        reviewsInSecondBursts: burstSecond,
        reviewsInMinuteBursts: burstMinute,
        shareInSecondBursts: reviews.length ? burstSecond / reviews.length : 0,
        shareInMinuteBursts: reviews.length ? burstMinute / reviews.length : 0,
      },
      deleted: {
        cards: cards.filter((c) => !(c.del == null || c.del === false || c.del === 0 || c.del === '0')).length,
        decks: decks.filter((d) => !(d.del == null || d.del === false || d.del === 0 || d.del === '0')).length,
        reviewsOnDeletedCards: onDeletedCard,
        reviewsOnDeletedDecks: onDeletedDeck,
      },
      decks: deckRows,
      months: Object.keys(monthBefore).sort().map((month) => ({ month, before: monthBefore[month], after: monthAfter[month] || 0 })),
      columns: {
        review: columnAudit(db, 'review'),
        card: columnAudit(db, 'card'),
      },
    };
  }

  function bumpCount(map, key) {
    map.set(key, (map.get(key) || 0) + 1);
  }

  async function diagnoseStructure() {
    const report = {
      generatedAt: new Date().toISOString(),
      note: 'Structure only. No card text, review contents, or account identifiers.',
      indexedDB: [],
      opfs: [],
      sqlite: null,
      errors: [],
    };
    let listed = [];
    try {
      listed = (await listDatabases()) || [];
    } catch (e) {
      report.errors.push('indexedDB.databases: ' + (e && e.message ? e.message : e));
    }
    const names = listed.length ? listed.map((d) => d.name) : ['srs'];
    for (const name of names) {
      const entry = { name, version: null, stores: [], error: null };
      let idb;
      try {
        idb = await openExisting(name);
        entry.version = idb.version;
        for (const storeName of Array.from(idb.objectStoreNames)) {
          const tx = idb.transaction(storeName, 'readonly');
          const store = tx.objectStore(storeName);
          const keys = await withTimeout(requestAsPromise(store.getAllKeys()), READ_MS, 'Diagnostic keys');
          const values = await withTimeout(requestAsPromise(store.getAll()), READ_MS, 'Diagnostic values');
          entry.stores.push({
            name: storeName,
            keyPath: store.keyPath || null,
            autoIncrement: !!store.autoIncrement,
            count: keys.length,
            records: keys.slice(0, 40).map((key, i) => ({
              key: key == null ? null : String(key),
              value: valueShape(values[i]),
            })),
          });
        }
      } catch (e) {
        entry.error = e && e.message ? e.message : String(e);
      } finally {
        if (idb) idb.close();
      }
      report.indexedDB.push(entry);
    }
    try {
      const files = await listOpfs();
      report.opfs = files.map((f) => ({ path: f.path, size: f.size }));
    } catch (e) {
      report.errors.push('OPFS: ' + (e && e.message ? e.message : e));
    }
    try {
      const found = await loadSqliteRecord();
      report.sqlite = {
        found: true,
        database: found.database,
        store: found.store,
        key: found.key,
        byteLength: found.bytes.byteLength,
      };
      report._sqliteBytes = found.bytes;
    } catch (e) {
      report.sqlite = { found: false, error: e && e.message ? e.message : String(e) };
    }
    return report;
  }

  function fieldFillReport(db) {
    const tables = tableNames(db);
    if (!tables.includes('card')) return [];
    const cardCols = columns(db, 'card');
    const types = {};
    if (tables.includes('card_type')) {
      rows(db, 'SELECT CAST(id AS TEXT) AS id, lang, name, config FROM card_type').forEach((t) => {
        let fields = [];
        try {
          const cfg = typeof t.config === 'string' ? JSON.parse(t.config) : (t.config || {});
          fields = Array.isArray(cfg.fields) ? cfg.fields : [];
        } catch (e) { fields = []; }
        types[String(t.id)] = { lang: t.lang || '', name: t.name || '', fields };
      });
    }
    const cards = rows(db, 'SELECT ' + (cardCols.includes('cardTypeId') ? 'CAST(cardTypeId AS TEXT) AS cardTypeId' : "'' AS cardTypeId") + ', ' + (cardCols.includes('primaryField') ? 'primaryField' : "'' AS primaryField") + ', ' + (cardCols.includes('secondaryField') ? 'secondaryField' : "'' AS secondaryField") + ', ' + (cardCols.includes('fields') ? 'fields' : "'' AS fields") + ', ' + (cardCols.includes('words') ? 'words' : "'' AS words") + ' FROM card');
    const groups = {};
    cards.forEach((card) => {
      const id = String(card.cardTypeId || '');
      if (!groups[id]) groups[id] = [];
      groups[id].push(card);
    });
    function valuesOf(card) {
      const raw = card.fields;
      if (typeof raw === 'string' && raw.trim().charAt(0) === '[') {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) return parsed;
        } catch (e) { /* fall through */ }
      }
      if (raw) return String(raw).split('\u001f');
      return [];
    }
    return Object.keys(groups).sort().map((id) => {
      const info = types[id] || { lang: '', name: '', fields: [] };
      const list = groups[id];
      const width = Math.max(info.fields.length, ...list.map((card) => valuesOf(card).length), 0);
      const fields = [];
      for (let i = 0; i < width; i++) {
        const meta = info.fields[i] || {};
        const name = typeof meta === 'string' ? meta : (meta.name || meta.label || meta.role || ('field ' + i));
        let filled = 0;
        let length = 0;
        list.forEach((card) => {
          const value = valuesOf(card)[i];
          const text = value == null ? '' : String(value).trim();
          if (text) { filled += 1; length += text.length; }
        });
        fields.push({
          name,
          role: typeof meta === 'object' ? (meta.role || meta.type || '') : '',
          filledShare: list.length ? Math.round((filled / list.length) * 1000) / 1000 : 0,
          avgLength: filled ? Math.round(length / filled) : 0,
        });
      }
      const wordFilled = list.filter((card) => String(card.words || '').trim()).length;
      return {
        id,
        lang: info.lang,
        name: info.name,
        cards: list.length,
        fields,
        wordsShare: list.length ? Math.round((wordFilled / list.length) * 1000) / 1000 : 0,
      };
    });
  }

  function courseBlobShape(db) {
    const tables = tableNames(db);
    const report = {
      encoded: true,
      note: 'Course fields are encoded and not read.',
      types: [],
    };
    if (!tables.includes('card')) return report;
    const cardCols = columns(db, 'card');
    const typeNames = {};
    if (tables.includes('card_type')) {
      rows(db, 'SELECT CAST(id AS TEXT) AS id, name FROM card_type').forEach((t) => { typeNames[String(t.id)] = t.name || ''; });
    }
    const cards = rows(db, 'SELECT ' + (cardCols.includes('cardTypeId') ? 'CAST(cardTypeId AS TEXT) AS cardTypeId' : "'' AS cardTypeId") + ', ' + (cardCols.includes('words') ? 'words' : "'' AS words") + ', ' + (cardCols.includes('lessonId') ? 'lessonId' : "'' AS lessonId") + ' FROM card');
    const groups = {};
    cards.forEach((card) => {
      const id = String(card.cardTypeId || '');
      const name = typeNames[id] || '';
      if (!(/^(1|2|4)$/.test(id) || /^course\b/i.test(name))) return;
      if (!groups[id]) groups[id] = { id, name, cards: [] };
      groups[id].cards.push(card);
    });
    Object.keys(groups).sort().forEach((id) => {
      const group = groups[id];
      const sample = group.cards.slice(0, 50);
      let lessonFilled = 0;
      let wordsFilled = 0;
      sample.forEach((card) => {
        if (String(card.lessonId || '').trim()) lessonFilled += 1;
        if (String(card.words || '').trim()) wordsFilled += 1;
      });
      const n = sample.length || 1;
      report.types.push({
        id,
        name: group.name,
        cards: group.cards.length,
        sampled: sample.length,
        lessonIdShare: Math.round((lessonFilled / n) * 1000) / 1000,
        wordsShare: Math.round((wordsFilled / n) * 1000) / 1000,
      });
    });
    return report;
  }

  const api = {
    loadSqliteBytes, loadSqliteRecord, loadRawRecord, snapshotFromDb, schemaReport, reviewAudit, fieldFillReport, courseBlobShape, diagnoseStructure,
    gunzip, withTimeout,
  };
  root.MigakuFlashbackDb = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

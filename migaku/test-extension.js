/* Load the built extension in Chrome against a fake study.migaku.com page
 * whose IndexedDB holds a gzip SQLite fixture, then open the real-data recap.
 *
 *   python3 build.py && node migaku/test-extension.js
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const https = require('https');
const { execFileSync } = require('child_process');
let puppeteer;
try { puppeteer = require(process.env.PUPPETEER_CORE || 'puppeteer-core'); }
catch (e) { puppeteer = require('/tmp/fb-test/node_modules/puppeteer-core'); }

const ROOT = path.resolve(__dirname, '..');
const EXT = path.join(ROOT, 'dist', 'migaku-extension');
const PORT = 8443;

function dayNumber(date) {
  const utc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((utc - Date.UTC(2020, 0, 1)) / 86400000);
}

function encodedCourseFields() {
  return '~' + 'QmFzZTY0RXhhbXBsZUVuY29kZWRQYXlsb2FkMTIzNDU2Nzg5MA'.repeat(12);
}

function makeFixture(dir) {
  const dbPath = path.join(dir, 'core.db');
  const day = dayNumber(new Date());
  const sql = `
    CREATE TABLE deck (id INTEGER, name TEXT, lang TEXT, del INTEGER);
    CREATE TABLE card (id INTEGER, deckId INTEGER, cardTypeId INTEGER, primaryField TEXT, secondaryField TEXT, fields TEXT, words TEXT, lessonId TEXT, interval INTEGER, failCount INTEGER, reviewCount INTEGER, del INTEGER);
    CREATE TABLE card_type (id INTEGER, lang TEXT, name TEXT, config TEXT, del INTEGER);
    CREATE TABLE review (id INTEGER, day INTEGER, cardId INTEGER, deckId INTEGER, duration INTEGER, type INTEGER, del INTEGER);
    CREATE TABLE lesson (id TEXT, title TEXT, chapter TEXT, learningMaterialId TEXT, del INTEGER);
    INSERT INTO deck VALUES (1, 'Fixture deck', 'zh', 0);
    INSERT INTO deck VALUES (2, 'Mandarin Academy - Level 1', 'zh', 0);
    INSERT INTO card_type VALUES (1, 'zh', 'Word', '{"fields":[{"name":"Word","type":"SYNTAX"},{"name":"Sentence","type":"SYNTAX"},{"name":"Definitions","type":"TEXT"}],"front":[0],"back":[0,1,2]}', 0);
    INSERT INTO card_type VALUES (4, 'es', 'Course Word', '{"fields":[{"name":"","type":"TEXT"}],"front":[0],"back":[0]}', 0);
    INSERT INTO card VALUES (11, 1, 1, '建议[jian4 yi4;n]', '我建议你休息。', '["建议[jian4 yi4;n]","我建议你休息，因为这条句子故意写得很长，用来确认卡片文字会被截断并且带上省略号。","to suggest"]', '', '', 28, 3, 4, 0);
    INSERT INTO card VALUES (12, 2, 4, '设备[she4 bei4;n]', '这些设备很好买。', '${encodedCourseFields().replace(/'/g, "''")}', '设备[she4 bei4;n]', 'lesson-1', 40, 6, 8, 0);
    INSERT INTO lesson VALUES ('lesson-1', 'Lesson title', 'Chapter', '2', 0);
  `;
  const reviews = [];
  let id = 1000;
  const add = (date, type) => {
    reviews.push(`INSERT INTO review VALUES (${id++}, ${dayNumber(date)}, 11, 1, 8, ${type}, 0);`);
  };
  for (let dt = new Date(2025, 11, 24); dt <= new Date(2026, 1, 26); dt = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + 1)) add(dt, 2);
  add(new Date(), 1);
  add(new Date(), 1);
  add(new Date(), 1);
  for (let n = 0; n < 6; n++) reviews.push(`INSERT INTO review VALUES (${id++}, ${day}, 12, 2, 8, 1, 0);`);
  execFileSync('sqlite3', [dbPath, sql + reviews.join('\n')]);
  return zlib.gzipSync(fs.readFileSync(dbPath));
}

function ensureCert(dir) {
  const key = path.join(dir, 'key.pem');
  const cert = path.join(dir, 'cert.pem');
  if (!fs.existsSync(cert)) {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-keyout', key, '-out', cert, '-days', '1', '-nodes', '-subj', '/CN=study.migaku.com']);
  }
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
}

function pageHtml(gzipB64) {
  return `<!DOCTYPE html><html><body>
    <button id="migaku-corner" style="position:fixed;top:8px;right:8px">Settings</button>
    <button id="migaku-bottom" style="position:fixed;left:50%;bottom:16px;transform:translateX(-50%)">Add New Deck</button>
    <script>
      const raw = Uint8Array.from(atob(${JSON.stringify(gzipB64)}), (c) => c.charCodeAt(0));
      const req = indexedDB.open('srs', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('data');
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('data', 'readwrite');
        tx.objectStore('data').put({ path: 'core.db', data: raw }, 'core.db');
        tx.oncomplete = () => { document.body.dataset.ready = '1'; };
      };
    </script>
  </body></html>`;
}

async function main() {
  if (!fs.existsSync(path.join(EXT, 'manifest.json'))) throw new Error('Build the extension first: python3 build.py');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-ext-'));
  const gzip = makeFixture(tmp);
  const tls = ensureCert(tmp);
  const server = https.createServer(tls, (_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(pageHtml(gzip.toString('base64')));
  });
  await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));

  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || '/tmp/cft/chrome-linux64/chrome',
    headless: false,
    ignoreDefaultArgs: ['--disable-extensions'],
    pipe: true,
    args: [
      '--no-sandbox',
      '--ignore-certificate-errors',
      '--enable-unsafe-extension-debugging',
      '--host-resolver-rules=MAP study.migaku.com 127.0.0.1',
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
    ],
  });

  try {
    // Branded Chrome ignores --load-extension. Chrome for Testing honors it.
    // The DevTools call covers the branded build used in this environment.
    const session = await browser.target().createCDPSession();
    await session.send('Extensions.loadUnpacked', { path: EXT }).catch(() => {});
    const page = await browser.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error') console.error('page', msg.text());
    });
    await page.goto('https://study.migaku.com:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('body[data-ready="1"]', { timeout: 10000 });
    await page.waitForSelector('#flashback-migaku-banner', { timeout: 10000 });

    const overlap = await page.evaluate(() => {
      const banner = document.getElementById('flashback-migaku-banner').getBoundingClientRect();
      return ['migaku-corner', 'migaku-bottom'].some((id) => {
        const other = document.getElementById(id).getBoundingClientRect();
        return !(banner.right < other.left || banner.left > other.right || banner.bottom < other.top || banner.top > other.bottom);
      });
    });
    if (overlap) {
      const boxes = await page.evaluate(() => ['flashback-migaku-banner', 'migaku-corner', 'migaku-bottom'].map((id) => {
        const r = document.getElementById(id).getBoundingClientRect();
        return id + ' ' + [r.left, r.top, r.right, r.bottom].map(Math.round).join(',');
      }).join(' | '));
      throw new Error('Banner overlaps a Migaku control: ' + boxes);
    }

    await page.click('#flashback-migaku-banner');
    const deadline = Date.now() + 20000;
    let slide = '';
    let status = '';
    while (Date.now() < deadline) {
      status = await page.$eval('#flashback-migaku-status', (el) => el.textContent).catch(() => '');
      for (const frame of page.frames()) {
        slide = await frame.$eval('.slide', (el) => el.textContent).catch(() => '');
        if (slide) break;
      }
      if (slide) break;
      if (/MigakuFlashbackDb is not defined/.test(status)) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    if (!slide) throw new Error('Real-data recap did not render. Overlay: ' + (status || '(empty)'));
    if (!/Migaku|review/i.test(slide)) throw new Error('First slide text was unexpected: ' + slide.slice(0, 180));
    let data = null;
    for (const frame of page.frames()) {
      data = await frame.evaluate(() => window.AW_DATA || null).catch(() => null);
      if (data && data.cards) break;
    }
    const shot = data && data.cards && (data.cards.nemesis || data.cards.first);
    if (!shot || !String(shot.q || '').includes('设备') || !String(shot.q || '').includes('这些设备很好买')) throw new Error('Course card plain text was missing: ' + (shot && shot.q));
    const rendered = JSON.stringify(data && data.cards || {});
    if (rendered.includes('QmFzZTY0') || rendered.includes(encodedCourseFields())) throw new Error('Encoded course field was shown on a card');
    if (!rendered.includes('to suggest')) throw new Error('Meaning from the Definitions field was missing');
    if (!shot.css || !/-webkit-line-clamp:3/.test(shot.css) || !/text-overflow:ellipsis/.test(shot.css)) throw new Error('Card text is missing line-clamp ellipsis');
    if (!data.streak || data.streak.longest !== 65) throw new Error('Year-boundary streak was ' + (data.streak && data.streak.longest));
    const bootHidden = await page.frames().reduce(async (prev, frame) => {
      if (await prev) return true;
      return frame.$eval('#boot', (el) => el.hidden || getComputedStyle(el).display === 'none').catch(() => false);
    }, Promise.resolve(false));
    if (!bootHidden) throw new Error('Loading screen stayed visible after the recap started');

    const swTarget = await browser.waitForTarget((target) => target.type() === 'service_worker', { timeout: 10000 });
    const worker = await swTarget.worker();
    const diagnosed = await worker.evaluate(async () => {
      const tabs = await chrome.tabs.query({ url: 'https://study.migaku.com/*' });
      if (!tabs[0]) throw new Error('Migaku tab missing');
      return chrome.tabs.sendMessage(tabs[0].id, { type: 'flashback-diagnose' });
    });
    const shape = diagnosed && diagnosed.report && diagnosed.report.courseBlobShape;
    if (!shape || shape.encoded !== true || !Array.isArray(shape.types) || !shape.types.length) throw new Error('Diagnostics download omitted courseBlobShape');
    const courseType = shape.types.find((item) => String(item.id) === '4');
    if (!courseType || !(courseType.cards > 0) || !(courseType.wordsShare > 0)) throw new Error('courseBlobShape omitted course card counts: ' + JSON.stringify(courseType));
    const dumped = JSON.stringify(diagnosed.report);
    if (dumped.includes('这些设备') || dumped.includes('QmFzZTY0') || /prefixPattern|decodedFormat|decodeShare|firstCharClass/.test(dumped)) throw new Error('Diagnostics included card text or decode details');
    console.log('ok real-data slide rendered');
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});

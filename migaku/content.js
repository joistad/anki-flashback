/* Flashback banner + in-tab overlay for study.migaku.com.
 * Reads the local Migaku database; never writes it.
 */
(function () {
  'use strict';
  if (window.__flashbackMigaku) return;
  window.__flashbackMigaku = true;

  const YEAR = new Date().getFullYear();
  const LOAD_MS = 45000;

  function extUrl(path) {
    return chrome.runtime.getURL(path);
  }

  function isAuthPage() {
    const p = location.pathname;
    return p === '/login' || p === '/register' || p.startsWith('/login') || p.startsWith('/register');
  }

  let dbLoad = null;
  function loadDb() {
    if (globalThis.MigakuFlashbackDb) return Promise.resolve();
    if (dbLoad) return dbLoad;
    // Ask the service worker to inject the reader into this isolated world.
    // A page <script> tag runs in the site's world, and eval is blocked here.
    dbLoad = new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type: 'flashback-load-db' }, (res) => {
        const err = chrome.runtime.lastError;
        if (err) reject(new Error(err.message));
        else if (!res || !res.ok) reject(new Error((res && res.error) || 'Could not load the Migaku reader'));
        else if (!globalThis.MigakuFlashbackDb) reject(new Error('Migaku reader did not start'));
        else resolve();
      });
    }).catch((err) => {
      dbLoad = null;
      throw err;
    });
    return dbLoad;
  }

  function dismissed() {
    try { return localStorage.getItem('flashback-migaku-hide-' + YEAR) === '1'; } catch (e) { return false; }
  }

  function ensureBanner() {
    if (isAuthPage() || dismissed()) {
      const old = document.getElementById('flashback-migaku-banner');
      if (old) old.remove();
      return;
    }
    if (document.getElementById('flashback-migaku-banner')) return;
    const el = document.createElement('div');
    el.id = 'flashback-migaku-banner';
    el.innerHTML = `<div class="fb-in">
      <div class="fb-ico">✦</div>
      <div class="fb-txt"><div class="fb-t">Flashback ${YEAR}</div>
      <div class="fb-s">Your year in Migaku Memory, with music. Turn the sound on.</div></div>
      <div class="fb-cta">Open ▶</div>
      <a class="fb-x" href="#" title="Hide">×</a>
    </div>`;
    el.addEventListener('click', (e) => {
      if (e.target.closest('.fb-x')) {
        e.preventDefault();
        e.stopPropagation();
        el.remove();
        try { localStorage.setItem('flashback-migaku-hide-' + YEAR, '1'); } catch (err) { /* */ }
        return;
      }
      openRecap({ year: YEAR, sample: false });
    });
    const host = document.body || document.documentElement;
    host.insertBefore(el, host.firstChild);
  }

  function closeOverlay() {
    const ov = document.getElementById('flashback-migaku-overlay');
    if (ov) ov.remove();
    window.removeEventListener('keydown', onEsc, true);
  }

  function onEsc(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeOverlay();
    }
  }

  function setStatus(text, isError) {
    const el = document.getElementById('flashback-migaku-status');
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('err', !!isError);
  }

  function mountOverlay() {
    closeOverlay();
    const ov = document.createElement('div');
    ov.id = 'flashback-migaku-overlay';
    ov.innerHTML = '<button type="button" id="flashback-migaku-close" title="Close (Esc)">×</button><div id="flashback-migaku-status">Rewinding your year…</div>';
    const iframe = document.createElement('iframe');
    iframe.allow = 'autoplay; fullscreen';
    iframe.src = extUrl('player.html');
    ov.appendChild(iframe);
    document.documentElement.appendChild(ov);
    ov.querySelector('#flashback-migaku-close').onclick = (e) => {
      e.stopPropagation();
      closeOverlay();
    };
    window.addEventListener('keydown', onEsc, true);
    return iframe;
  }

  function withTimeout(promise, ms, label) {
    return MigakuFlashbackDb.withTimeout(promise, ms, label);
  }

  async function openRecap(opts) {
    const iframe = mountOverlay();
    let sent = false;
    let frameReady = false;
    let payloadReady = !!opts.sample;
    const payload = { type: 'flashback-payload', year: opts.year || YEAR, sample: !!opts.sample };

    const send = () => {
      if (sent || !frameReady || !payloadReady || !iframe.contentWindow) return;
      sent = true;
      iframe.contentWindow.postMessage(payload, '*');
    };

    const onMessage = (ev) => {
      if (ev.source !== iframe.contentWindow) return;
      if (ev.data && ev.data.type === 'flashback-ready') {
        frameReady = true;
        send();
      }
      if (ev.data && ev.data.type === 'flashback-error') {
        setStatus(ev.data.message || 'Flashback could not start.', true);
      }
      if (ev.data && (ev.data.type === 'aw-close' || ev.data.type === 'flashback-playing')) {
        if (ev.data.type === 'aw-close') {
          closeOverlay();
          window.removeEventListener('message', onMessage);
        } else {
          const status = document.getElementById('flashback-migaku-status');
          if (status) status.remove();
        }
      }
    };
    window.addEventListener('message', onMessage);

    try {
      if (!payload.sample) {
        setStatus('Reading your Migaku database…');
        await loadDb();
        const found = await withTimeout(MigakuFlashbackDb.loadRawRecord(), LOAD_MS, 'Reading Migaku data');
        payload.bytes = found.bytes;
        payloadReady = true;
        setStatus('Opening your year…');
        send();
      } else {
        send();
      }
    } catch (e) {
      const reason = e && e.message ? e.message : String(e);
      console.error('[Flashback]', reason);
      setStatus(reason + ' You can close this and run Diagnostics from the extension popup.', true);
    }

    setTimeout(() => {
      const status = document.getElementById('flashback-migaku-status');
      if (status && status.textContent && !status.classList.contains('err')) {
        setStatus('Still waiting for the recap to start. Close this and try Diagnostics if it stays here.', true);
      }
    }, LOAD_MS);
  }

  function downloadJson(name, data) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  async function runDiagnostics() {
    console.info('[Flashback] diagnostics starting');
    await loadDb();
    const report = await MigakuFlashbackDb.diagnoseStructure();
    const bytes = report._sqliteBytes;
    delete report._sqliteBytes;
    if (bytes) {
      const schema = await schemaFromPlayer(bytes);
      report.sqlite.tables = schema.tables || schema;
      if (schema.reviewAudit) report.reviewAudit = schema.reviewAudit;
      if (schema.cardTypeFields) report.cardTypeFields = schema.cardTypeFields;
      if (schema.courseBlobShape) report.courseBlobShape = schema.courseBlobShape;
    }
    console.info('[Flashback] diagnostics', report);
    downloadJson('flashback-migaku-diagnostics.json', report);
    return report;
  }

  function schemaFromPlayer(bytes) {
    return new Promise((resolve, reject) => {
      const iframe = document.createElement('iframe');
      iframe.style.display = 'none';
      iframe.src = extUrl('player.html');
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error('Diagnostics timed out while reading the SQLite schema'));
      }, 20000);
      function cleanup() {
        clearTimeout(timer);
        window.removeEventListener('message', onMsg);
        iframe.remove();
      }
      function onMsg(ev) {
        if (ev.source !== iframe.contentWindow) return;
        if (ev.data && ev.data.type === 'flashback-ready') {
          iframe.contentWindow.postMessage({ type: 'flashback-schema', bytes }, '*');
        }
        if (ev.data && ev.data.type === 'flashback-schema-result') {
          cleanup();
          if (ev.data.error) reject(new Error(ev.data.error));
          else resolve({ tables: ev.data.tables || [], reviewAudit: ev.data.reviewAudit || null, cardTypeFields: ev.data.cardTypeFields || null, courseBlobShape: ev.data.courseBlobShape || null });
        }
      }
      window.addEventListener('message', onMsg);
      document.documentElement.appendChild(iframe);
    });
  }

  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (!msg) return;
    if (msg.type === 'flashback-open') {
      openRecap(msg).then(() => reply({ ok: true })).catch((e) => reply({ ok: false, error: String(e) }));
      return true;
    }
    if (msg.type === 'flashback-diagnose') {
      runDiagnostics().then((report) => reply({ ok: true, report })).catch((e) => reply({ ok: false, error: e && e.message ? e.message : String(e) }));
      return true;
    }
  });

  try {
    if (sessionStorage.getItem('flashback-migaku-ready-' + YEAR) === '1') ensureBanner();
    else ensureBanner();
    sessionStorage.setItem('flashback-migaku-ready-' + YEAR, '1');
  } catch (e) { ensureBanner(); }
  const push = history.pushState.bind(history);
  history.pushState = function () { push.apply(history, arguments); ensureBanner(); };
  window.addEventListener('popstate', ensureBanner);
})();

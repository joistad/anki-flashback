(function () {
  const yearSel = document.getElementById('year');
  const status = document.getElementById('status');
  const now = new Date().getFullYear();
  for (let y = now; y >= now - 6; y--) {
    const opt = document.createElement('option');
    opt.value = String(y);
    opt.textContent = String(y);
    yearSel.appendChild(opt);
  }

  async function migakuTab() {
    const tabs = await chrome.tabs.query({ url: 'https://study.migaku.com/*' });
    return tabs[0] || null;
  }

  async function open(sample) {
    status.textContent = 'Opening…';
    const tab = await migakuTab();
    if (!tab) {
      status.textContent = 'Open study.migaku.com in this browser, then try again.';
      return;
    }
    try {
      await chrome.tabs.sendMessage(tab.id, { type: 'flashback-open', year: Number(yearSel.value), sample: !!sample });
      status.textContent = sample ? 'Sample recap opened in the Migaku tab.' : 'Recap opened in the Migaku tab.';
      window.close();
    } catch (e) {
      status.textContent = 'Reload the Migaku tab, then try again.';
    }
  }

  const liteBox = document.getElementById('lite');
  try { liteBox.checked = localStorage.getItem('flashback-lite') === 'on'; } catch (e) { liteBox.checked = false; }
  liteBox.onchange = () => {
    try { localStorage.setItem('flashback-lite', liteBox.checked ? 'on' : 'off'); } catch (e) { /* */ }
  };

  document.getElementById('open').onclick = () => open(false);
  document.getElementById('sample').onclick = () => open(true);
  document.getElementById('diagnose').onclick = async () => {
    status.textContent = 'Collecting structure only…';
    const tab = await migakuTab();
    if (!tab) {
      status.textContent = 'Open study.migaku.com in this browser, then try again.';
      return;
    }
    try {
      const res = await chrome.tabs.sendMessage(tab.id, { type: 'flashback-diagnose' });
      if (!res || !res.ok) throw new Error((res && res.error) || 'Diagnostics failed');
      status.textContent = 'Diagnostics downloaded. The JSON has names, sizes, and schema only.';
    } catch (e) {
      status.textContent = e && e.message ? e.message : 'Reload the Migaku tab, then try again.';
    }
  };
})();

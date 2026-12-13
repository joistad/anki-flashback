/* Flashback — settings page */
(function () {
  'use strict';
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DAYS_IN = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const send = (m) => { const go = (n) => { if (typeof window.pycmd === 'function') window.pycmd(m); else if (n > 0) setTimeout(() => go(n - 1), 100); }; go(30); };

  function boot() {
    const S = window.AW_SET || {};
    const st = { month: S.month || 12, day: S.day || 1, music: S.music !== false, volume: S.volume == null ? 0.7 : S.volume, banner: S.banner !== false };
    const today = new Date(S.today ? S.today + 'T12:00:00' : Date.now());
    const root = document.getElementById('aw-set');
    let music = null;

    root.innerHTML = `
      <div class="bg"><i></i><i></i><i></i></div>
      <main>
        <div class="in" style="--d:.05s">
          <div class="brand"><b></b>FLASHBACK</div>
          <h1>${S.firstRun ? 'Your year in Anki,<br><span>once a year.</span>' : '<span>Settings</span>'}</h1>
        </div>
        ${S.firstRun ? `<p class="lead in" style="--d:.12s">Your real cards, streaks, nemesis card and study personality, with music. Pick the day it unlocks.</p>` : ''}
        <section class="panel in" style="--d:.2s">
          <div class="label">Unlocks every year on <button class="sugg" data-sugg>Use suggestion: 1 December</button></div>
          <div class="monthbar"><button class="nav" data-step="-1" title="Previous month">‹</button><div class="m"></div><button class="nav" data-step="1" title="Next month">›</button></div>
          <div class="days"></div>
          <p class="why">We suggest <b>1 December</b>, the same week the streaming apps release theirs, so it lands while the year is still fresh. It covers 1 January up to the day you open it, and stays on your home screen for 60 days.</p>
        </section>
        <section class="in" style="--d:.28s">
          <div class="label" style="margin-bottom:8px">Your home screen will show</div>
          <div class="preview"><div class="pin"><div class="ico">✦</div><div><div class="t"></div><div class="s"></div></div></div></div>
        </section>
        <section class="panel in" style="--d:.36s;padding-top:8px;padding-bottom:8px">
          <div class="row"><div><div class="rt">Music</div><div class="rs">An original soundtrack, generated live</div></div><button class="switch" data-k="music"></button></div>
          <div class="row" data-volrow><div class="rt">Volume</div><div class="vol"><input type="range" min="0" max="100" step="1"><button class="test">▶ Test</button></div></div>
          <div class="row"><div><div class="rt">Home-screen banner</div><div class="rs">Show “Your Flashback is ready” when it unlocks</div></div><button class="switch" data-k="banner"></button></div>
        </section>
        <div class="actions in" style="--d:.44s">
          <button class="btn primary" data-act="save"></button>
          ${S.firstRun ? '' : '<button class="btn" data-act="open">Open Flashback now</button>'}
          <button class="btn" data-act="cancel">${S.firstRun ? 'Not now' : 'Cancel'}</button>
          ${S.kofi && !S.firstRun ? '<button class="kofi" data-act="kofi">☕ Enjoying Flashback? Buy me a coffee</button>' : ''}
        </div>
      </main>`;

    const $ = (q) => root.querySelector(q);
    const range = $('input[type=range]');

    function render() {
      $('.monthbar .m').textContent = MONTHS[st.month - 1];
      const n = DAYS_IN[st.month - 1];
      st.day = Math.min(st.day, n);
      let html = '';
      for (let d = 1; d <= n; d++) html += `<button class="day ${d === st.day ? 'sel' : ''} ${st.month === 12 && d === 1 ? 'sug' : ''}" data-day="${d}">${d}</button>`;
      $('.days').innerHTML = html;
      const label = `${st.day} ${MONTHS[st.month - 1]}`;
      $('[data-act=save]').textContent = `Unlock on ${label}`;
      // preview banner (dates before July wrap the previous, complete year)
      const y = today.getFullYear();
      const early = st.month < 7;
      const thisYear = new Date(y, st.month - 1, Math.min(st.day, st.month === 2 && y % 4 ? 28 : st.day));
      const out = today >= thisYear && (today - thisYear) / 864e5 <= 60;
      const unlockYear = out || today < thisYear ? y : y + 1;
      const wrapYear = early ? unlockYear - 1 : unlockYear;
      $('.preview .t').textContent = `Your Flashback for ${wrapYear} is ready`;
      $('.preview .s').textContent = out ? 'Showing right now, as soon as you save.' : `Appears on ${label}${unlockYear !== y ? ` ${unlockYear}` : ''}.`;
      $('.why').innerHTML = early
        ? `Unlocking in the first half of the year wraps up <b>the whole previous year</b>. It stays on your home screen for 60 days.`
        : `<b>1 December</b> is the suggestion: the same week the streaming apps release theirs. It covers 1 January up to the day you open it.`;
      $('.preview').style.opacity = st.banner ? 1 : 0.35;
      root.querySelectorAll('.switch').forEach((s) => s.classList.toggle('on', !!st[s.dataset.k]));
      range.value = Math.round(st.volume * 100);
      range.style.setProperty('--p', `${range.value}%`);
      $('[data-volrow]').classList.toggle('dis', !st.music);
    }

    function testSound() {
      try {
        if (!music) { music = new window.AWMusic({ volume: st.volume, files: false }); music.ctx = new (window.AudioContext || window.webkitAudioContext)(); music._setup(); }
        music.volume = st.volume;
        music.master.gain.value = st.volume;
        if (music.ctx.state === 'suspended') music.ctx.resume();
        music.preview();
      } catch (e) { /* no audio */ }
    }

    function payload() { return JSON.stringify({ month: st.month, day: st.day, music: st.music, volume: Math.round(st.volume * 100) / 100, banner: st.banner }); }

    root.addEventListener('click', (e) => {
      const t = e.target.closest('button');
      if (!t) return;
      if (t.dataset.day) st.day = +t.dataset.day;
      else if (t.dataset.step) { st.month = ((st.month - 1 + +t.dataset.step + 12) % 12) + 1; }
      else if (t.hasAttribute('data-sugg')) { st.month = 12; st.day = 1; }
      else if (t.dataset.k) st[t.dataset.k] = !st[t.dataset.k];
      else if (t.classList.contains('test')) return testSound();
      else if (t.dataset.act === 'save') return send(`aw-set:save:${payload()}`);
      else if (t.dataset.act === 'open') return send(`aw-set:open:${payload()}`);
      else if (t.dataset.act === 'cancel') return send('aw-set:cancel');
      else if (t.dataset.act === 'kofi') return send('aw-set:kofi');
      render();
    });
    range.addEventListener('input', () => { st.volume = range.value / 100; range.style.setProperty('--p', `${range.value}%`); if (music) { music.volume = st.volume; music.master.gain.value = st.volume; } });
    range.addEventListener('change', testSound);
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); send(`aw-set:save:${payload()}`); }
      else if (e.key === 'Escape') send('aw-set:cancel');
    });
    render();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();

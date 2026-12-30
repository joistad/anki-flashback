/* Flashback — the player. */
(function () {
  'use strict';

  function boot() {
  const D = window.AW_DATA || {};
  const SET = D.settings || {};
  // Anki injects pycmd via its web channel, which may arrive after this script runs
  const IN_ANKI = !!SET.inAnki;
  // Hosted players (Anki dialog, Migaku overlay) get a Close control. Defaults keep the Anki copy.
  const HOSTED = IN_ANKI || !!SET.overlay;
  const COPY = Object.assign({
    yearIn: 'Your year in Anki',
    personalityLead: 'Your Anki personality is…',
    shareKicker: 'MY YEAR IN ANKI',
    sharePersonality: 'MY ANKI PERSONALITY',
    shareFooter: 'Flashback ✦ for Anki',
    failVerb: 'Again',
    failStamp: 'AGAIN',
    decksTitle: 'Your top decks',
    decksOne: 'Ride or die',
    topDeck: 'Top deck',
    unbreakable: 'Rain, holidays, bad days: none of it mattered. You opened Anki anyway, and your calendar shows it.',
    explorer: 'One subject was never going to be enough. You spread yourself across a whole map of decks.',
    explorerTrait: 'active decks',
    close: 'Close',
  }, D.copy || {});
  const py = (m) => {
    if (!IN_ANKI) return;
    const send = (tries) => {
      if (typeof window.pycmd === 'function') { try { window.pycmd(m); } catch (e) { /* */ } }
      else if (tries > 0) setTimeout(() => send(tries - 1), 100);
    };
    send(30);
  };

  // ------------------------------------------------------------------ utils
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const MON3 = MONTHS.map((m) => m.slice(0, 3));
  const WD = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const fmt = (n) => Math.round(n).toLocaleString('en-US');
  const fmt1 = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US');
  const pct = (x) => Math.round(x * 100);
  const sum = (a) => a.reduce((s, v) => s + Math.max(0, v), 0);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const parseD = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const dayMonth = (s) => { const d = parseD(s); return `${d.getDate()} ${MONTHS[d.getMonth()]}`; };
  const dayMonthY = (s) => { const d = parseD(s); return d.getFullYear() !== YEAR ? `${dayMonth(s)} ${d.getFullYear()}` : dayMonth(s); };
  const weekdayOf = (s) => WD[(parseD(s).getDay() + 6) % 7];
  const hex2rgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const deckParts = (name) => { const p = String(name).split('::'); return { leaf: p[p.length - 1], parent: p.slice(0, -1).join(' › ') }; };
  const article = (w) => (/^[aeiou]/i.test(w) ? 'an' : 'a');
  const hh = (h) => String(h).padStart(2, '0');

  // ------------------------------------------------------------------ data
  const T = D.totals || {};
  const YEAR = D.year;
  const reviews = T.reviews || 0;
  const hours = (T.seconds || 0) / 3600;
  const recall = T.retention != null ? T.retention : (T.passRate || 0);
  const cards = D.cards || {};
  const wallCards = cards.wall || [];
  const rangeLabel = D.rangeStart ? `${dayMonth(D.rangeStart)} – ${dayMonth(D.rangeEnd)} ${YEAR}` : '';

  function peakWindow() {
    const H = D.hours || new Array(24).fill(0);
    // The name follows the peak hour shown on screen, so the two always agree.
    // (It used to come from the busiest 3-hour window, which could disagree with the peak
    // hour for people with a sharp morning spike and a longer evening session.)
    const peakHour = H.indexOf(Math.max(...H));
    const c = peakHour;
    let p;
    if (c >= 22 || c < 4) p = { name: 'Night Owl', emoji: '🦉', night: true };
    else if (c < 8) p = { name: 'Early Bird', emoji: '🌅' };
    else if (c < 11) p = { name: 'Morning Person', emoji: '☕' };
    else if (c < 14) p = { name: 'Lunch-Break Learner', emoji: '🥪' };
    else if (c < 18) p = { name: 'Afternoon Grinder', emoji: '📚' };
    else p = { name: 'Evening Scholar', emoji: '🌆', night: true };
    const bh = (peakHour + 23) % 24; // the hours around the peak, for the clock slide
    const tot = sum(H) || 1;
    p.window = [bh, (bh + 1) % 24, (bh + 2) % 24];
    p.peakHour = peakHour;
    p.nightShare = (H[22] + H[23] + H[0] + H[1] + H[2] + H[3]) / tot;
    p.morningShare = (H[4] + H[5] + H[6] + H[7]) / tot;
    p.eveningShare = (H[18] + H[19] + H[20] + H[21]) / tot;
    return p;
  }
  const PERSONA = D.empty ? null : peakWindow();

  function archetype() {
    const cons = (T.daysStudied || 0) / (D.daysElapsed || 1);
    const busyMult = D.busiest ? D.busiest.count / Math.max(1, T.avgPerStudyDay) : 1;
    const st = D.streak || {};
    const A = {
      unbreakable: { n: 'IV', emo: '🛡️', title: 'The Unbreakable', pal: ['#22d3ee', '#6366f1', '#c7d2fe'],
        desc: COPY.unbreakable,
        traits: [`${pct(cons)}% of days`, `${st.longest || 0}-day streak`, `${fmt(T.avgPerDay)} a day`],
        score: cons >= 0.8 ? 0.7 + (cons - 0.8) * 2 : 0 },
      night: { n: 'XVIII', emo: '🦉', title: 'The Night Owl', pal: ['#312e81', '#7c3aed', '#f0abfc'],
        desc: 'While everyone else slept, you were quietly levelling up. Your brain does its best work after dark.',
        traits: [`${pct(PERSONA.nightShare)}% after 22:00`, `Peak ${hh(PERSONA.peakHour)}:00`, `${fmt(reviews)} reviews`],
        score: PERSONA.nightShare >= 0.3 && PERSONA.night ? 0.55 + PERSONA.nightShare : 0 }, // only if the peak is in the evening/night
      early: { n: 'XIX', emo: '🌅', title: 'The Early Bird', pal: ['#f97316', '#facc15', '#fb7185'],
        desc: 'First light, first reviews. Your cards are done before the world starts asking things of you.',
        traits: [`${pct(PERSONA.morningShare)}% before 08:00`, `Peak ${hh(PERSONA.peakHour)}:00`, `${fmt(reviews)} reviews`],
        score: PERSONA.morningShare >= 0.25 && PERSONA.peakHour >= 4 && PERSONA.peakHour < 11 ? 0.6 + PERSONA.morningShare : 0 }, // only if the peak is in the morning
      grinder: { n: 'VIII', emo: '⚙️', title: 'The Grinder', pal: ['#f43f5e', '#f97316', '#fde047'],
        desc: 'Hundreds of cards a day is not a phase, it is a lifestyle. The review queue fears you.',
        traits: [`${fmt(T.avgPerStudyDay)} per study day`, `${fmt(reviews)} reviews`, `${fmt(hours)} hours`],
        score: T.avgPerStudyDay >= 250 ? 0.6 + Math.min(0.6, T.avgPerStudyDay / 1000) : 0 },
      collector: { n: 'III', emo: '🧺', title: 'The Collector', pal: ['#84cc16', '#14b8a6', '#fef08a'],
        desc: 'New cards are your love language. You kept adding them all year, and your decks grew to match.',
        traits: [`${fmt(T.newCards)} new cards`, `${fmt(T.newCards / 52)} a week`, `${fmt(T.uniqueCards)} cards seen`],
        score: T.newCards >= 800 && T.newCards / Math.max(1, reviews) >= 0.08 ? 0.55 + Math.min(0.5, T.newCards / 6000) : 0 },
      sharp: { n: 'XI', emo: '🎯', title: 'The Sharpshooter', pal: ['#10b981', '#22d3ee', '#a7f3d0'],
        desc: 'Precision over everything. When a card comes up, you nail it. Your recall would make a memory champion nod.',
        traits: [`${pct(recall)}% recall`, `${fmt(reviews)} reviews`, `${st.longest || 0}-day streak`],
        score: recall >= 0.92 ? 0.6 + (recall - 0.92) * 5 : 0 },
      sprinter: { n: 'XVI', emo: '⚡', title: 'The Sprinter', pal: ['#facc15', '#a855f7', '#22d3ee'],
        desc: 'Slow and steady is not your style. You go in huge, glorious bursts, and they add up.',
        traits: [`${fmt(D.busiest.count)} in one day`, `${fmt1(busyMult)}× a normal day`, `${fmt(reviews)} reviews`],
        score: busyMult >= 4 && cons < 0.6 ? 0.65 + Math.min(0.4, busyMult / 20) : 0 },
      explorer: { n: 'X', emo: '🧭', title: 'The Explorer', pal: ['#06b6d4', '#84cc16', '#fde68a'],
        desc: COPY.explorer,
        traits: [`${T.decksActive} ${COPY.explorerTrait}`, `${fmt(T.uniqueCards)} cards seen`, `${fmt(reviews)} reviews`],
        score: T.decksActive >= 6 ? 0.55 + T.decksActive / 40 : 0 },
      marathon: { n: 'VII', emo: '🏃', title: 'The Marathoner', pal: ['#ec4899', '#8b5cf6', '#fcd34d'],
        desc: 'Tens of thousands of reviews. This was never a sprint, and you never stopped running.',
        traits: [`${fmt(reviews)} reviews`, `${fmt(hours)} hours`, `${T.daysStudied} days`],
        score: reviews >= 40000 ? 0.6 + Math.min(0.5, reviews / 200000) : 0 },
      steady: { n: 'I', emo: '📚', title: 'The Steady Scholar', pal: ['#8b5cf6', '#ec4899', '#fbcfe8'],
        desc: 'No drama, no burnout. Just a steady rhythm of reviews that quietly adds up to something big.',
        traits: [`${fmt(reviews)} reviews`, `${T.daysStudied} days`, `${pct(recall)}% recall`],
        score: 0.5 },
    };
    let best = 'steady';
    for (const k in A) if (A[k].score > A[best].score) best = k;
    return A[best];
  }
  const ARCH = D.empty ? null : archetype();

  // ------------------------------------------------------------------ themes
  const TH = {
    intro: ['#7c3aed', '#ec4899', '#f59e0b'],
    reviews: ['#0ea5e9', '#6366f1', '#a3e635'],
    time: ['#ef4444', '#f97316', '#facc15'],
    calendar: ['#059669', '#06b6d4', '#a3e635'],
    streak: ['#dc2626', '#ff7a00', '#ffd000'],
    busiest: ['#7a00ff', '#ff00a8', '#00e5ff'],
    clockDay: ['#0ea5e9', '#fb7185', '#fbbf24'],
    clockNight: ['#3730a3', '#7c3aed', '#f472b6'],
    decks: ['#e11d48', '#f97316', '#facc15'],
    months: ['#2563eb', '#818cf8', '#22d3ee'],
    fresh: ['#16a34a', '#14b8a6', '#bef264'],
    wall: ['#4f46e5', '#db2777', '#06b6d4'],
    nemesis: ['#7f1d1d', '#dc2626', '#fb7185'],
    glow: ['#a21caf', '#f0abfc', '#fde047'],
    acc: ['#0d9488', '#3b82f6', '#a78bfa'],
    pre: ['#1e1b4b', '#4c1d95', '#7c3aed'],
    summary: ['#7c3aed', '#ec4899', '#f59e0b'],
  };

  function setTheme(cols) {
    const r = document.documentElement.style;
    const rgb = cols.map(hex2rgb);
    cols.forEach((c, i) => r.setProperty(`--c${i + 1}`, c));
    const A = { 30: 0.3, 40: 0.4, 45: 0.45, 55: 0.55, 60: 0.6, 70: 0.7 };
    rgb.forEach((c, i) => { for (const k in A) r.setProperty(`--c${i + 1}-${k}`, rgba(c, A[k])); });
    const d = (c, f) => `rgb(${(c[0] * f) | 0},${(c[1] * f) | 0},${(c[2] * f) | 0})`;
    r.setProperty('--c1-d45', d(rgb[0], 0.45));
    r.setProperty('--c1-d85', d(rgb[0], 0.85));
    BG.setColors(rgb);
  }

  // ------------------------------------------------------------------ background
  const BG = (() => {
    const cv = document.createElement('canvas');
    cv.id = 'bg'; cv.className = 'layer';
    const ctx = cv.getContext('2d');
    const SCALE = 0.4;
    let W = 1, H = 1, pulse = 0, rings = [];
    let cols = TH.intro.map(hex2rgb), target = cols.map((c) => c.slice());
    const blobs = Array.from({ length: 7 }, (_, i) => ({ ci: i % 3, ph: Math.random() * 6.28, sp: 0.05 + Math.random() * 0.08, ax: 0.22 + Math.random() * 0.3, ay: 0.18 + Math.random() * 0.3, r: 0.32 + Math.random() * 0.22 }));
    const stars = Array.from({ length: 150 }, () => ({ x: Math.random(), y: Math.random(), z: Math.random() }));
    function resize() { W = cv.width = Math.ceil(innerWidth * SCALE); H = cv.height = Math.ceil(innerHeight * SCALE); }
    function draw(t, dt) {
      for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) cols[i][k] += (target[i][k] - cols[i][k]) * Math.min(1, dt * 1.4);
      pulse *= Math.pow(0.015, dt);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#07040f'; ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';
      const m = Math.max(W, H);
      for (const b of blobs) {
        const x = W * (0.5 + b.ax * Math.sin(t * b.sp * 2 + b.ph));
        const y = H * (0.5 + b.ay * Math.cos(t * b.sp * 1.6 + b.ph * 1.3));
        const r = m * b.r * (1 + pulse * 0.14);
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, rgba(cols[b.ci], 0.4 + pulse * 0.14));
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      }
      for (const s of stars) {
        s.y -= dt * (0.008 + 0.03 * s.z) * (1 + pulse * 3);
        if (s.y < 0) { s.y = 1; s.x = Math.random(); }
        ctx.fillStyle = `rgba(255,255,255,${0.2 + 0.5 * s.z + pulse * 0.3})`;
        const sz = (0.5 + s.z * 1.3) * (1 + pulse * 0.7);
        ctx.fillRect(s.x * W, s.y * H, sz, sz);
      }
      rings = rings.filter((r) => (r.t += dt) < 1.5);
      for (const r of rings) {
        const p = r.t / 1.5;
        ctx.strokeStyle = `rgba(255,255,255,${(1 - p) * 0.4})`;
        ctx.lineWidth = 3 * (1 - p) + 0.5;
        ctx.beginPath(); ctx.arc(W / 2, H / 2, Math.pow(p, 0.7) * m * 0.75, 0, 6.283); ctx.stroke();
      }
    }
    return {
      el: cv, resize, draw,
      setColors(c) { target = c.map((x) => x.slice()); },
      beat(s) { pulse = Math.min(1, pulse + s); },
      ring() { rings.push({ t: 0 }); },
      get pulse() { return pulse; },
    };
  })();

  // ------------------------------------------------------------------ confetti & card rain
  const FX = (() => {
    const cv = document.createElement('canvas');
    cv.id = 'fx'; cv.className = 'layer';
    const ctx = cv.getContext('2d');
    let W = 1, H = 1, dpr = 1, parts = [], rainUntil = 0, rainRate = 0, rainAcc = 0, clock = 0;
    let dirty = false;
    function resize() { dpr = Math.min(1.5, window.devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; }
    function themeCols() {
      const s = getComputedStyle(document.documentElement);
      return ['--c1', '--c2', '--c3'].map((v) => s.getPropertyValue(v).trim()).concat(['#ffffff', '#ffffff']);
    }
    function confetti(x, y, n, spread, dir) {
      const cs = themeCols();
      for (let i = 0; i < n; i++) {
        const a = (dir == null ? -Math.PI / 2 : dir) + (Math.random() - 0.5) * (spread || Math.PI * 2);
        const v = 500 + Math.random() * 900;
        parts.push({ k: 'c', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 14, w: 6 + Math.random() * 9, h: 4 + Math.random() * 6, c: cs[(Math.random() * cs.length) | 0], life: 2.2 + Math.random() * 1.6, t: 0, wob: Math.random() * 6 });
      }
    }
    function pop() {
      confetti(0, H, 90, 0.9, -Math.PI / 3.2);
      confetti(W, H, 90, 0.9, -Math.PI + Math.PI / 3.2);
    }
    function burst(x, y, n) { confetti(x == null ? W / 2 : x, y == null ? H / 2 : y, n || 140); }
    function rain(rate, secs) { rainRate = rate; rainUntil = clock + secs; }
    function stop() { rainUntil = 0; for (const p of parts) if (p.k === 'r') p.life = Math.min(p.life, p.t + 0.7); }
    function spawnCard() {
      const z = 0.4 + Math.random() * 0.9;
      parts.push({ k: 'r', x: Math.random() * W, y: -60, vx: (Math.random() - 0.5) * 40, vy: (120 + Math.random() * 180) * z, rot: (Math.random() - 0.5) * 1.2, vr: (Math.random() - 0.5) * 1.6, z, life: 99, t: 0 });
    }
    function rr(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
    function draw(dt) {
      clock += dt;
      if (clock < rainUntil) { rainAcc += dt * rainRate; while (rainAcc > 1) { spawnCard(); rainAcc--; } }
      if (!parts.length) { if (dirty) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); dirty = false; } return; }
      dirty = true;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      parts = parts.filter((p) => (p.t += dt) < p.life && p.y < H + 120);
      for (const p of parts) {
        p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        if (p.k === 'c') {
          p.vy += 1500 * dt; p.vx *= Math.pow(0.35, dt); p.vy *= Math.pow(0.55, dt);
          const fade = Math.min(1, (p.life - p.t) * 2);
          ctx.globalAlpha = fade;
          ctx.fillStyle = p.c;
          ctx.scale(1, Math.cos(p.t * 9 + p.wob));
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        } else {
          const w = 54 * p.z, h = 36 * p.z;
          ctx.globalAlpha = (0.18 + 0.55 * p.z) * Math.min(1, (p.life - p.t) * 1.5);
          ctx.fillStyle = '#fff'; rr(-w / 2, -h / 2, w, h, 5 * p.z); ctx.fill();
          ctx.fillStyle = 'rgba(30,20,60,.35)';
          ctx.fillRect(-w * 0.3, -h * 0.12, w * 0.6, 3 * p.z);
          ctx.fillRect(-w * 0.2, h * 0.12, w * 0.4, 2 * p.z);
        }
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    }
    return { el: cv, resize, draw, burst, pop, rain, stop };
  })();

  // ------------------------------------------------------------------ music
  const music = new window.AWMusic({ volume: SET.volume == null ? 0.7 : SET.volume, muted: SET.music === false });
  music.onBeat((b) => {
    const s = b.strong ? 0.55 : 0.28;
    BG.beat(s * (b.energy >= 2 ? 1 : b.energy === 1 ? 0.6 : 0.35));
  });

  // ------------------------------------------------------------------ card snapshots
  const CARD_BASE_CSS = `
    :host{all:initial;display:block;width:100%;height:100%}
    .aw-body{box-sizing:border-box;width:100%;height:100%;margin:0;padding:22px;overflow:hidden;background:#fff;color:#111;
      font-family:Arial,Helvetica,sans-serif;font-size:20px;text-align:center;overflow-wrap:break-word;display:flex;flex-direction:column}
    #qa{margin:auto 0;width:100%}
    img{max-width:100%;height:auto}
    hr#answer{margin:14px 0;border:0;border-top:1px solid rgba(0,0,0,.15)}
    .replay-button,.replaybutton{display:none!important}`;

  function sanitize(html) {
    const t = document.createElement('template');
    t.innerHTML = html || '';
    t.content.querySelectorAll('script,iframe,object,embed,audio,video,meta,base,link,form').forEach((n) => n.remove());
    t.content.querySelectorAll('*').forEach((n) => {
      for (const a of Array.from(n.attributes)) {
        if (/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value)) n.removeAttribute(a.name);
      }
    });
    return t.content;
  }

  function cardFor(key) {
    const [name, arg] = key.split(':');
    if (name === 'wall') { const w = wallCards[(+arg) % Math.max(1, wallCards.length)]; return w ? { html: w.html, css: w.css, ord: w.ord, deck: w.deck } : null; }
    const c = cards[name];
    if (!c) return null;
    return { html: arg === 'a' ? c.a : c.q, css: c.css, ord: c.ord, deck: c.deck, card: c };
  }

  function mountShot(el) {
    const info = cardFor(el.dataset.shot);
    const W = +el.dataset.w || 460, H = +el.dataset.h || 320, s = +el.dataset.s || 0.6;
    el.style.width = `${Math.round(W * s)}px`;
    el.style.height = `${Math.round(H * s)}px`;
    if (!info) { el.style.background = 'linear-gradient(135deg,var(--c1),var(--c2))'; return; }
    el.innerHTML = `<div class="scaler" style="width:${W}px;height:${H}px;transform:scale(${s})"><div class="host"></div></div><div class="gloss"></div>${el.dataset.deck ? `<div class="deckname">${esc(deckParts(info.deck).leaf)}</div>` : ''}`;
    const root = el.querySelector('.host').attachShadow({ mode: 'open' });
    const wallCss = String(el.dataset.shot || '').indexOf('wall:') === 0 ? '.mgk-card{padding-bottom:96px}.mgk-word{font-size:30px}.mgk-sent{font-size:20px;line-height:1.35;-webkit-line-clamp:2}.mgk-read{font-size:16px}.mgk-img{max-height:72px}' : '';
    root.innerHTML = `<style>${CARD_BASE_CSS}</style><style>${info.css || ''}</style><style>${wallCss}</style><div class="aw-body card card${(info.ord || 0) + 1}"><div id="qa"></div></div>`;
    root.getElementById('qa').appendChild(sanitize(info.html));
  }

  function flipShot(shot, side) {
    const flipper = shot.closest('.flipper');
    if (!flipper) return;
    flipper.classList.add('half');
    setTimeout(() => {
      shot.dataset.shot = shot.dataset.shot.split(':')[0] + ':' + side;
      mountShot(shot);
      flipper.classList.remove('half');
    }, 380);
  }

  function heroScale(W, H, fw, fh) {
    const maxH = innerHeight * 0.6;
    return clamp(Math.min((innerWidth * fw) / W, maxH / H, (innerHeight * fh) / H), 0.28, 1);
  }

  // ------------------------------------------------------------------ helpers for slides
  function countUps(el) {
    el.querySelectorAll('[data-count]').forEach((n) => {
      const to = +n.dataset.count, dur = +(n.dataset.dur || 1800), delay = +(n.dataset.delay || 0), dec = +(n.dataset.dec || 0);
      const out = (v) => (dec ? v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : fmt(v));
      if (document.body.classList.contains('lite')) {
        n.textContent = out(to);
        return;
      }
      n.textContent = out(0);
      later(() => {
        const t0 = performance.now();
        const tick = (t) => {
          const p = Math.min(1, (t - t0) / dur);
          const e = p >= 1 ? 1 : 1 - Math.pow(2, -10 * p);
          n.textContent = p >= 1 ? out(to) : out(to * e);
          if (p < 1 && n.isConnected) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }, delay);
    });
  }
  const cnt = (v, delay, dur, dec) => `<span data-count="${v}" data-delay="${delay || 0}" data-dur="${dur || 1800}" data-dec="${dec || 0}">0</span>`;

  const LANDMARKS = [[1.8, 'you'], [3.05, 'a basketball hoop'], [5.5, 'a giraffe'], [10, 'a three-storey house'], [46, 'the Statue of Liberty'], [96, 'Big Ben'], [330, 'the Eiffel Tower'], [828, 'the Burj Khalifa']];

  // ------------------------------------------------------------------ calendar heatmap (one canvas, not hundreds of nodes)
  function drawHeatmap(cv, theme, st) {
    const cell = +cv.dataset.cell, gap = +cv.dataset.gap, cols = +cv.dataset.cols;
    const n = D.nDays, jw = D.jan1Weekday, daily = D.daily;
    const W = cols * (cell + gap) - gap, H = 7 * (cell + gap) - gap;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px';
    const ctx = cv.getContext('2d');
    const [c1, c2, c3] = theme.map(hex2rgb);
    const nz = daily.filter((v) => v > 0).sort((a, b) => a - b);
    const q = (p) => nz[Math.floor(p * (nz.length - 1))] || 1;
    const q1 = q(0.25), q2 = q(0.5), q3 = q(0.8);
    const dark = (c, f) => `rgb(${(c[0] * f) | 0},${(c[1] * f) | 0},${(c[2] * f) | 0})`;
    const fills = ['rgba(255,255,255,.06)', dark(c1, 0.45), dark(c1, 0.85), rgba(c2, 1), rgba(c3, 1)];
    const cells = [];
    for (let i = 0; i < n; i++) {
      const k = i + jw, col = Math.floor(k / 7), row = k % 7, v = daily[i];
      const lvl = v < 0 ? -1 : v === 0 ? 0 : v <= q1 ? 1 : v <= q2 ? 2 : v <= q3 ? 3 : 4;
      const streak = st.longest >= 3 && i >= st.startIdx && i <= st.endIdx;
      cells.push({ x: col * (cell + gap), y: row * (cell + gap), lvl, delay: 0.6 + col * 0.028 + row * 0.014, streak, i, v });
    }
    const spring = (p) => (p >= 1 ? 1 : 1 - Math.pow(1 - p, 3) * Math.cos(p * 4.5));
    const t0 = performance.now();
    const r = Math.max(1.5, cell * 0.2);
    function frame(now) {
      if (!cv.isConnected) return;
      const t = document.body.classList.contains('lite') ? 4 : (now - t0) / 1000;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const glow = t > 2.9 ? 0.5 + 0.5 * Math.sin((t - 2.9) * 4) : -1;
      for (const c of cells) {
        const p = paused ? 1 : Math.max(0, Math.min(1, (t - c.delay) / 0.5));
        if (p <= 0) continue;
        const s = Math.max(0, spring(p)) * cell, o = (cell - s) / 2;
        if (c.lvl < 0) { ctx.strokeStyle = 'rgba(255,255,255,.08)'; ctx.setLineDash([2, 2]); ctx.strokeRect(c.x + o + 0.5, c.y + o + 0.5, s - 1, s - 1); ctx.setLineDash([]); continue; }
        ctx.fillStyle = fills[c.lvl];
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(c.x + o, c.y + o, s, s, r); else ctx.rect(c.x + o, c.y + o, s, s);
        ctx.fill();
        if (c.streak && glow >= 0) { ctx.strokeStyle = `rgba(255,255,255,${0.55 + 0.45 * glow})`; ctx.lineWidth = 1.5; ctx.stroke(); }
      }
      if (t < 3.2 || glow >= 0) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    // hover tooltip
    const tip = document.createElement('div'); tip.className = 'heattip'; cv.parentNode.appendChild(tip);
    cv.addEventListener('mousemove', (e) => {
      const b = cv.getBoundingClientRect();
      const col = Math.floor((e.clientX - b.left) / (cell + gap)), row = Math.floor((e.clientY - b.top) / (cell + gap));
      const i = col * 7 + row - jw;
      if (row < 0 || row > 6 || i < 0 || i >= n || daily[i] < 0) { tip.style.opacity = 0; return; }
      const d = new Date(YEAR, 0, 1 + i);
      tip.textContent = `${WD[(d.getDay() + 6) % 7].slice(0, 3)} ${d.getDate()} ${MON3[d.getMonth()]}: ${daily[i] ? fmt(daily[i]) + ' reviews' : 'no reviews'}`;
      tip.style.left = e.clientX + 12 + 'px'; tip.style.top = e.clientY - 34 + 'px'; tip.style.opacity = 1;
    });
    cv.addEventListener('mouseleave', () => { tip.style.opacity = 0; });
  }

  // ------------------------------------------------------------------ slides
  function buildSlides() {
    const S = [];
    if (D.empty) {
      S.push({ id: 'empty', theme: TH.intro, energy: 0, dur: 0, html: () => `
        <div class="eyebrow in">Flashback ${YEAR}</div>
        <div class="h1 in" style="--d:.2s">Nothing to wrap… yet.</div>
        <div class="lead in" style="--d:.4s">No reviews found for ${YEAR}. Do a few cards and come back. Your year is waiting.</div>` });
      return S;
    }
    const st = D.streak || {};
    const decks = D.decks || [];

    // ---- intro
    S.push({
      id: 'intro', theme: TH.intro, energy: 0, dur: 0,
      html: () => {
        const n = Math.min(5, wallCards.length);
        const angles = n === 5 ? [-26, -13, 0, 13, 26] : n === 4 ? [-20, -7, 7, 20] : n === 3 ? [-14, 0, 14] : n === 2 ? [-8, 8] : [0];
        const s = clamp(innerHeight / 1800, 0.24, 0.42);
        let fan = '';
        for (let i = 0; i < Math.max(1, n); i++) {
          const a = angles[i] || 0;
          fan += `<div class="fc" style="--d:${0.1 + i * 0.09}s;transform:translate(-50%,-50%) rotate(${a}deg) translateY(${Math.abs(a) * 1.1}px)"><div class="shot" data-shot="wall:${i}" data-w="420" data-h="290" data-s="${s}"></div></div>`;
        }
        return `
          <div class="fan">${fan}</div>
          <div class="eyebrow in" style="--d:.35s">${esc(COPY.yearIn)}</div>
          <div class="logo"><span class="in" style="--d:.5s">FLASH</span><span class="in grad" style="--d:.65s">BACK</span></div>
          <div class="yearbig zoom" style="--d:.95s">${YEAR}</div>
          <div class="lead in" style="--d:1.2s;margin-top:10px">${rangeLabel}</div>
          <button class="start" style="--d:1.5s" data-act="start">▶&nbsp; Play my year</button>
          <div class="lead in" style="--d:1.9s;font-size:13px;margin-top:16px">Sound on 🔊 &nbsp;·&nbsp; Click or → to advance &nbsp;·&nbsp; Hold to pause</div>`;
      },
    });

    // ---- total reviews
    S.push({
      id: 'reviews', theme: TH.reviews, energy: 1, dur: 9.5,
      html: () => {
        const tower = reviews * 0.00024;
        let lm = null;
        for (const [m, name] of LANDMARKS) if (tower >= m) lm = name;
        const towerTxt = tower >= 1 ? `${fmt1(tower)} m` : `${Math.round(tower * 100)} cm`;
        const prev = T.prevYearReviews || 0;
        let yoy = '';
        if (prev > 0) {
          const ch = reviews / prev - 1;
          const sign = ch >= 0 ? '+' : '−';
          yoy = `<div class="chip hot pop" style="--d:3.4s"><span class="v">${sign}${fmt(Math.abs(ch) * 100)}%</span><span class="k">vs ${YEAR - 1}${D.partial && ch < 0 ? ' (and the year isn’t over)' : ''}</span></div>`;
        }
        return `
          <div class="eyebrow in" style="--d:.15s">In ${YEAR} you answered</div>
          <div class="mega zoom" style="--d:.35s"><span class="beat grad">${cnt(reviews, 350, 2300)}</span></div>
          <div class="unit in" style="--d:.9s">flashcards</div>
          <div class="chips">
            <div class="chip pop" style="--d:2.6s"><span class="v">${fmt(T.avgPerDay)}</span><span class="k">a day, every day</span></div>
            <div class="chip pop" style="--d:3.0s"><span class="v">${towerTxt}</span><span class="k">as a stack of index cards${lm ? `, taller than ${lm}` : ''}</span></div>
            ${yoy}
          </div>`;
      },
      enter: () => { FX.rain(clamp(reviews / 4000, 5, 14), 6); later(() => FX.pop(), 2500); },
    });

    // ---- time
    if (T.seconds > 60) {
      S.push({
        id: 'time', theme: TH.time, energy: 1, dur: 9,
        html: () => {
          const big = hours >= 2;
          const films = hours / 2;
          const secPer = T.seconds / Math.max(1, reviews);
          let ticks = '';
          for (let i = 0; i < 60; i++) {
            const a = (i / 60) * Math.PI * 2, r1 = i % 5 ? 84 : 76;
            ticks += `<line x1="${100 + Math.sin(a) * r1}" y1="${100 - Math.cos(a) * r1}" x2="${100 + Math.sin(a) * 92}" y2="${100 - Math.cos(a) * 92}" stroke="rgba(255,255,255,${i % 5 ? 0.3 : 0.8})" stroke-width="${i % 5 ? 1.5 : 3}"/>`;
          }
          const end = ((hours % 12) / 12) * 360;
          return `
            <div class="eyebrow in" style="--d:.15s">You spent</div>
            <div style="display:flex;align-items:center;justify-content:center;gap:4vw;flex-wrap:wrap">
              <div class="dial pop" style="--d:.2s"><svg viewBox="0 0 200 200">
                <circle cx="100" cy="100" r="96" fill="rgba(0,0,0,.25)" stroke="rgba(255,255,255,.25)" stroke-width="2"/>${ticks}
                <g class="hand" style="--end:${end}deg"><line x1="100" y1="112" x2="100" y2="26" stroke="var(--c3)" stroke-width="5" stroke-linecap="round"/></g>
                <g class="hand" style="--end:${end * 12}deg;animation-duration:3.6s"><line x1="100" y1="114" x2="100" y2="14" stroke="#fff" stroke-width="3" stroke-linecap="round"/></g>
                <circle cx="100" cy="100" r="7" fill="#fff"/></svg></div>
              <div style="text-align:left">
                <div class="mega zoom" style="--d:.5s;margin:0"><span class="beat grad">${big ? cnt(hours, 500, 2600, hours < 100 ? 1 : 0) : cnt(T.seconds / 60, 500, 2200)}</span></div>
                <div class="unit in" style="--d:1s">${big ? 'hours' : 'minutes'} with your cards</div>
              </div>
            </div>
            <div class="chips">
              ${films >= 1 ? `<div class="chip pop" style="--d:2.8s"><span class="v">🎬 ${fmt(films)}</span><span class="k">feature films’ worth of time</span></div>` : ''}
              ${hours >= 24 ? `<div class="chip pop" style="--d:3.2s"><span class="v">${fmt1(hours / 24)} days</span><span class="k">if you’d done it all in one go, no sleep</span></div>` : ''}
              <div class="chip pop" style="--d:3.6s"><span class="v">${fmt1(secPer)} s</span><span class="k">per card, on average</span></div>
            </div>`;
        },
      });
    }

    // ---- calendar
    S.push({
      id: 'calendar', theme: TH.calendar, energy: 2, dur: 10,
      html: () => {
        const n = D.nDays, jw = D.jan1Weekday, daily = D.daily;
        const cols = Math.ceil((n + jw) / 7);
        const avail = Math.min(innerWidth * 0.9, 1100) - 36;
        const gap = 3;
        const cell = clamp(Math.floor((avail - gap * (cols - 1)) / cols), 6, 17);
        const ratio = T.daysStudied / D.daysElapsed;
        return `
          <div class="eyebrow in" style="--d:.1s">Showing up</div>
          <div class="h1 in" style="--d:.25s"><span class="accent">${cnt(T.daysStudied, 300, 1600)}</span> days of study</div>
          <div class="lead in" style="--d:.45s">You opened your cards on <b>${pct(ratio)}%</b> of the days in ${YEAR}${D.partial ? ' so far' : ''}.${ratio > 0.9 ? ' That is <b>elite</b> consistency.' : ratio > 0.7 ? ' Most people can’t say that.' : ''}</div>
          <canvas class="heatc" data-cell="${cell}" data-gap="${gap}" data-cols="${cols}"></canvas>
          <div class="months-lbl in" style="--d:1.2s;width:${cols * (cell + gap) + 36}px;margin:0 auto">${MON3.map((m) => `<span>${m}</span>`).join('')}</div>
          ${st.longest >= 3 ? `<div class="lead in" style="--d:3s;margin-top:14px;font-size:15px">The glowing stretch is your longest streak: <b>${st.longest} days</b> straight${st.startsBefore ? `, going back to ${parseD(st.start).getFullYear()}` : ''}.</div>` : ''}`;
      },
      enter: (el) => {
        drawHeatmap(el.querySelector('.heatc'), TH.calendar, st);
        if (st.longest >= 3) later(() => music.sparkle(), 2900);
      },
    });

    // ---- streak
    if (st.longest >= 3) {
      const quip = st.longest >= 100 ? 'That’s not a habit any more. That’s who you are.' : st.longest >= 30 ? 'A whole month and then some, without missing a beat.' : st.longest >= 7 ? 'A full week, no excuses.' : 'Every great streak starts somewhere.';
      S.push({
        id: 'streak', theme: TH.streak, energy: 2, dur: 8.5,
        html: () => `
          <div class="flame pop" style="--d:.1s"><div class="f1"></div><div class="f2"></div><div class="f3"></div></div>
          <div class="mega zoom" style="--d:.4s"><span class="beat grad">${cnt(st.longest, 400, 2000)}</span></div>
          <div class="unit in" style="--d:.9s">day streak</div>
          <div class="lead in" style="--d:1.6s;margin-top:14px">${dayMonthY(st.start)} → ${dayMonthY(st.end)}. ${quip}</div>
          ${st.current >= 2 ? `<div class="chips"><div class="chip hot pop" style="--d:2.6s"><span class="v">🔥 ${st.current} days</span><span class="k">and counting: your streak right now</span></div></div>` : ''}`,
        enter: () => later(() => FX.pop(), 2400),
      });
    }

    // ---- busiest day
    if (D.busiest && D.busiest.count > 0) {
      const b = D.busiest;
      const mult = b.count / Math.max(1, T.avgPerStudyDay);
      const quip = mult > 5 ? 'Absolutely unhinged (affectionately).' : mult > 3 ? 'Main-character energy.' : mult > 1.8 ? 'A personal-best kind of day.' : 'Steady even at your peak. Respect.';
      S.push({
        id: 'busiest', theme: TH.busiest, energy: 3, dur: 9.5,
        html: () => {
          const daily = D.daily, n = D.daysElapsed;
          const max = Math.max(1, ...daily);
          const Wd = 900, Hd = 120;
          let path = '';
          for (let i = 0; i < n; i++) {
            const x = (i / Math.max(1, n - 1)) * Wd, y = Hd - (Math.max(0, daily[i]) / max) * (Hd - 8);
            path += `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`;
          }
          const px = (b.idx / Math.max(1, n - 1)) * Wd, pyy = Hd - (b.count / max) * (Hd - 8);
          return `
            <div class="eyebrow in" style="--d:.1s">Your biggest day of the year</div>
            <div class="mega zoom date" style="--d:.3s;font-size:clamp(46px,10vw,150px)"><span class="beat grad">${dayMonth(b.date)}</span></div>
            <div class="lead in" style="--d:1.1s;margin-top:28px">A ${weekdayOf(b.date)}. You did <b>${cnt(b.count, 1100, 1500)} reviews</b>, ${fmt1(mult)}× your usual study day. ${quip}</div>
            <svg class="spark" viewBox="0 0 ${Wd} ${Hd}" preserveAspectRatio="none">
              <defs><linearGradient id="sg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--c2)" stop-opacity=".55"/><stop offset="1" stop-color="var(--c2)" stop-opacity="0"/></linearGradient></defs>
              <path class="area" d="${path}L${Wd},${Hd}L0,${Hd}Z" fill="url(#sg)"/>
              <path class="line" d="${path}" style="--d:1.4s"/>
              <line x1="${px}" y1="${pyy}" x2="${px}" y2="${Hd}" stroke="#fff" stroke-dasharray="3 4" class="pin" style="--d:3.4s"/>
              <circle cx="${px}" cy="${pyy}" r="6" fill="#fff" class="pin" style="--d:3.4s"/>
              <circle cx="${px}" cy="${pyy}" r="6" fill="none" stroke="#fff" class="pulse-dot"/>
            </svg>`;
        },
        enter: (el) => {
          const line = el.querySelector('.spark .line');
          if (line) { const L = line.getTotalLength ? line.getTotalLength() : 3000; line.style.setProperty('--len', L); }
          later(() => { music.impact(); el.querySelector('.wrap').classList.add('shake'); FX.burst(innerWidth / 2, innerHeight * 0.38, 160); BG.ring(); }, 820);
        },
      });
    }

    // ---- clock / persona
    {
      const P = PERSONA;
      const Hs = D.hours;
      const max = Math.max(1, ...Hs);
      const wk = D.weekdays || [0, 0, 0, 0, 0, 0, 0];
      const wmax = Math.max(1, ...wk), wTop = wk.indexOf(Math.max(...wk));
      const totalH = sum(Hs) || 1;
      let fact;
      if (P.name === 'Evening Scholar') fact = `<b>${pct(P.eveningShare)}%</b> of your reviews happened between 18:00 and 22:00${P.nightShare >= 0.05 ? `, and <b>${pct(P.nightShare)}%</b> after that` : ''}.`;
      else if (P.night) fact = `<b>${pct(P.nightShare)}%</b> of your reviews happened after 22:00.`;
      else if (P.name === 'Early Bird') fact = `<b>${pct(P.morningShare)}%</b> of your reviews happened before 08:00.`;
      else fact = `The hours around it (${hh(P.window[0])}:00–${hh((P.window[2] + 1) % 24)}:00) held <b>${pct((Hs[P.window[0]] + Hs[P.window[1]] + Hs[P.window[2]]) / totalH)}%</b> of everything you did.`;
      S.push({
        id: 'clock', theme: P.night ? TH.clockNight : TH.clockDay, energy: 1, dur: 10,
        html: () => {
          let bars = '';
          for (let h = 0; h < 24; h++) {
            const a0 = ((h / 24) * 360 - 90 + 1.2) * Math.PI / 180, a1 = (((h + 1) / 24) * 360 - 90 - 1.2) * Math.PI / 180;
            const r0 = 66, r1 = 66 + (Hs[h] / max) * 118 + 2;
            const p = (r, a) => `${(200 + Math.cos(a) * r).toFixed(1)},${(200 + Math.sin(a) * r).toFixed(1)}`;
            const hot = P.window.includes(h);
            const fill = hot ? 'url(#pg)' : `rgba(255,255,255,${(0.18 + 0.5 * Hs[h] / max).toFixed(2)})`;
            bars += `<path class="bar" style="--d:${(0.3 + h * 0.04).toFixed(2)}s" fill="${fill}" d="M${p(r0, a0)} L${p(r1, a0)} A${r1},${r1} 0 0 1 ${p(r1, a1)} L${p(r0, a1)} A${r0},${r0} 0 0 0 ${p(r0, a0)}Z"/>`;
          }
          const lbl = [0, 6, 12, 18].map((h) => { const a = ((h / 24) * 360 - 90) * Math.PI / 180; return `<text x="${200 + Math.cos(a) * 196}" y="${200 + Math.sin(a) * 196 + 4}" text-anchor="middle" fill="rgba(255,255,255,.6)" font-size="12" font-family="AW Text" font-weight="700">${hh(h)}</text>`; }).join('');
          const wkb = wk.map((v, i) => `<div><span class="${i === wTop ? 'top' : ''}" style="height:${Math.max(6, (v / wmax) * 100)}%;--d:${(1.6 + i * 0.07).toFixed(2)}s"></span><em>${WD[i].slice(0, 2)}</em></div>`).join('');
          return `<div class="clockwrap">
            <svg class="polar" viewBox="-10 -10 420 420"><defs><linearGradient id="pg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="var(--c3)"/><stop offset="1" stop-color="var(--c2)"/></linearGradient></defs>
              <circle cx="200" cy="200" r="186" fill="none" stroke="rgba(255,255,255,.08)"/>${bars}${lbl}
              <g class="center"><circle cx="200" cy="200" r="56" fill="rgba(0,0,0,.35)" stroke="rgba(255,255,255,.15)"/><text x="200" y="216" text-anchor="middle" font-size="48">${P.emoji}</text></g></svg>
            <div class="clocktext">
              <div class="eyebrow in" style="--d:.2s">Your hours</div>
              <div class="h1 in" style="--d:.6s">You’re ${article(P.name)} <span class="grad">${P.name}</span></div>
              <div class="lead in" style="--d:1.1s;margin:0">Your peak hour was <b>${hh(P.peakHour)}:00</b>. ${fact}</div>
              <div class="wk">${wkb}</div>
              <div class="lead in" style="--d:2.2s;font-size:14px;margin:10px 0 0">Favourite day: <b>${WD[wTop]}</b> (${pct(wk[wTop] / Math.max(1, sum(wk)))}% of your reviews)</div>
            </div></div>`;
        },
      });
    }

    // ---- decks
    if (decks.length) {
      const top = decks.slice(0, 5);
      S.push({
        id: 'decks', theme: TH.decks, energy: 2, dur: 10,
        html: () => {
          const max = top[0].reviews;
          const N = top.length;
          const rows = top.map((d, i) => {
            const p = deckParts(d.name);
            const delay = (0.7 + (N - 1 - i) * 0.5).toFixed(2);
            const width = Math.max(14, (d.reviews / max) * 100);
            return `<div class="row ${i === 0 ? 'first' : ''}" style="--d:${delay}s"><div class="rank">${i + 1}</div><div class="track" style="--w:${width}%"><div class="fill" style="--w:${width}%"></div>
              <div class="lbl"><b>${i === 0 ? '<span class="crown">👑</span>' : ''}${esc(p.leaf)}</b><small>${p.parent ? esc(p.parent) + ' · ' : ''}${d.seconds ? fmt1(d.seconds / 3600) + ' h' : ''}</small></div><div class="num">${fmt(d.reviews)}</div></div></div>`;
          }).join('');
          const share = top[0].reviews / Math.max(1, reviews);
          return `
            <div class="eyebrow in" style="--d:.1s">Where your time went</div>
            <div class="h1 in" style="--d:.25s">${N === 1 ? esc(COPY.decksOne) : esc(COPY.decksTitle)}</div>
            <div class="race">${rows}</div>
            <div class="lead in" style="--d:${(0.9 + N * 0.5).toFixed(2)}s;margin-top:20px;font-size:15px"><b>${esc(deckParts(top[0].name).leaf)}</b> got <b>${pct(share)}%</b> of your attention this year.</div>`;
        },
        enter: () => later(() => music.sparkle(), (0.9 + Math.min(5, decks.length) * 0.5) * 1000),
      });
    }

    // ---- languages (Migaku and any source that studies more than one)
    const langs = D.languages || [];
    if (langs.length > 1) {
      const topL = langs.slice(0, 5);
      S.push({
        id: 'langs', theme: TH.decks, energy: 2, dur: 10,
        html: () => {
          const max = topL[0].reviews;
          const N = topL.length;
          const rows = topL.map((d, i) => {
            const delay = (0.7 + (N - 1 - i) * 0.5).toFixed(2);
            const width = Math.max(14, (d.reviews / max) * 100);
            const inside = width >= 72;
            return `<div class="row ${i === 0 ? 'first' : ''}" style="--d:${delay}s"><div class="rank">${i + 1}</div><div class="track${inside ? ' inbar' : ''}" style="--w:${width}%"><div class="fill" style="--w:${width}%"></div>
              <div class="lbl"><b>${i === 0 ? '<span class="crown">👑</span>' : ''}${esc(d.name)}</b><small>${d.seconds ? fmt1(d.seconds / 3600) + ' h' : ''}</small></div><div class="num${inside ? ' inbar' : ''}">${fmt(d.reviews)}</div></div></div>`;
          }).join('');
          const share = topL[0].reviews / Math.max(1, reviews);
          return `
            <div class="eyebrow in" style="--d:.1s">Across your languages</div>
            <div class="h1 in" style="--d:.25s">${N === 1 ? 'One language' : 'Your top languages'}</div>
            <div class="race">${rows}</div>
            <div class="lead in" style="--d:${(0.9 + N * 0.5).toFixed(2)}s;margin-top:20px;font-size:15px"><b>${esc(topL[0].name)}</b> got <b>${pct(share)}%</b> of your reviews this year.</div>`;
        },
        enter: () => later(() => music.sparkle(), (0.9 + Math.min(5, langs.length) * 0.5) * 1000),
      });
    }

    // ---- months
    {
      const M = D.months;
      const lastMonth = parseD(D.rangeEnd).getMonth();
      const best = M.indexOf(Math.max(...M));
      let quiet = 0;
      for (let i = 0; i <= lastMonth; i++) if (M[i] < M[quiet]) quiet = i;
      S.push({
        id: 'months', theme: TH.months, energy: 2, dur: 9,
        html: () => {
          const max = Math.max(1, ...M);
          const bars = M.map((v, i) => {
            const fut = i > lastMonth;
            return `<div class="mbar ${i === best ? 'best' : ''} ${fut ? 'fut' : ''}"><span style="height:${fut ? 8 : Math.max(3, (v / max) * 100)}%;--d:${(0.6 + i * 0.09).toFixed(2)}s">${i === best ? `<b class="tip pop" style="--d:2s">${fmt(v)}</b>` : ''}</span><em>${MON3[i]}</em></div>`;
          }).join('');
          return `
            <div class="eyebrow in" style="--d:.1s">Month by month</div>
            <div class="h1 in" style="--d:.25s"><span class="grad">${MONTHS[best]}</span> was your month</div>
            <div class="lead in" style="--d:.5s">${fmt(M[best])} reviews, your busiest month of ${YEAR}.${quiet !== best ? ` ${MONTHS[quiet]} was the quietest. Everyone needs a breather.` : ''}</div>
            <div class="mbars">${bars}</div>`;
        },
      });
    }

    // ---- new cards + first card
    if (T.newCards > 0 || cards.first) {
      const f = cards.first;
      S.push({
        id: 'fresh', theme: TH.fresh, energy: 1, dur: f ? 10.5 : 7,
        html: () => {
          const W = 460, H = 310, s = heroScale(W, H, 0.4, 0.5);
          return `<div class="split${f ? '' : ' solo'}">
            <div class="txt">
              <div class="eyebrow in" style="--d:.1s">Fresh faces</div>
              <div class="mega zoom" style="--d:.3s;font-size:clamp(56px,10vw,150px)"><span class="beat grad">${cnt(T.newCards, 300, 2000)}</span></div>
              <div class="unit in" style="--d:.8s">new cards learned</div>
              <div class="lead in" style="--d:1.4s;margin:14px 0 0">That’s about <b>${fmt(T.newCards / Math.max(1, D.daysElapsed / 7))} a week</b>.${f ? ` ${f.wasNew ? 'It all started' : 'Your year started'} on <b>${dayMonth(f.date)}</b> with this one:` : ''}</div>
            </div>
            ${f ? `<div class="hero-card pop" style="--d:1.8s"><div class="halo"></div><div class="flipper"><div class="shot float" data-shot="first:q" data-deck="1" data-w="${W}" data-h="${H}" data-s="${s}"></div></div></div>` : ''}
          </div>`;
        },
        enter: (el) => { if (f) later(() => flipShot(el.querySelector('.shot'), 'a'), 5200); },
      });
    }

    // ---- the wall
    if (wallCards.length >= 3) {
      S.push({
        id: 'wall', theme: TH.wall, energy: 3, dur: 11, raw: true,
        html: () => {
          // fewer, larger snapshots: each one costs compositing time on machines without a GPU
          const s = clamp(innerHeight / 1500, 0.46, 0.58);
          const lite = document.body.classList.contains('lite') || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
          const ncol = lite ? clamp(Math.round(innerWidth / 240), 4, 6) : clamp(Math.round(innerWidth / 280), 4, 5);
          const per = lite && innerHeight < 700 ? 2 : 3;
          const wallScale = lite ? Math.min(s, 0.42) : s;
          let cols = '', k = 0;
          for (let c = 0; c < ncol; c++) {
            let items = '';
            const list = [];
            for (let i = 0; i < per; i++) list.push(k++ % wallCards.length);
            for (const idx of (lite ? list : list.concat(list))) items += `<div class="shot" data-shot="wall:${idx}" data-deck="1" data-w="420" data-h="290" data-s="${wallScale}"></div>`;
            cols += `<div class="col ${c % 2 ? 'down' : ''}" style="--t:${30 + (c % 3) * 9}s${lite ? ';animation:none' : ''}">${items}</div>`;
          }
          return `<div class="wall">${cols}</div><div class="wallfade"></div>
            <div class="wallmsg wrap">
              <div class="eyebrow in" style="--d:.8s">Your cards</div>
              <div class="mega zoom" style="--d:1.1s"><span class="beat grad">${cnt(T.uniqueCards, 1100, 2000)}</span></div>
              <div class="h2 in" style="--d:1.6s">different cards crossed your screen.</div>
              <div class="lead in" style="--d:2.2s">Here are a few of them, straight from your collection.</div>
            </div>`;
        },
      });
    }

    // ---- nemesis
    if (cards.nemesis) {
      const n = cards.nemesis;
      const quip = n.again >= 15 ? 'At this point it’s personal.' : n.again >= 8 ? 'It’s not you. It’s definitely the card.' : 'It put up a real fight.';
      S.push({
        id: 'nemesis', theme: TH.nemesis, energy: 1, dur: 10.5,
        html: () => {
          const W = 644, H = 434, s = heroScale(W, H, 0.42, 0.58);
          return `<div class="split">
            <div class="txt">
              <div class="eyebrow in" style="--d:.1s">Every hero needs a nemesis</div>
              <div class="h1 in" style="--d:.35s">Meet yours.</div>
              <div class="lead in" style="--d:2.3s;margin:10px 0 16px">You pressed <b>${esc(COPY.failVerb)}</b> on this card <b>${n.again} times</b> in ${YEAR}. ${quip}</div>
              <span class="pill in" style="--d:2.6s">${esc(deckParts(n.deck).leaf)}</span>
            </div>
            <div class="hero-card pop" style="--d:.7s"><div class="halo" style="background:radial-gradient(closest-side,rgba(255,30,60,.7),transparent)"></div>
              <div class="flipper"><div class="shot" data-shot="nemesis:q" data-w="${W}" data-h="${H}" data-s="${s}"></div></div>
              <div class="stamp">${esc(COPY.failStamp)} ×${n.again}</div></div>
          </div>`;
        },
        enter: (el) => {
          const stamp = el.querySelector('.stamp');
          if (document.body.classList.contains('lite')) stamp.classList.add('go');
          else later(() => { stamp.classList.add('go'); }, 1500);
          later(() => { music.impact(); music.setEnergy(2); el.querySelector('.hero-card').classList.add('shake'); BG.ring(); }, 1900);
          later(() => flipShot(el.querySelector('.shot'), 'a'), 5600);
        },
      });
    }

    // ---- glow-up
    if (cards.glowup && (!cards.nemesis || cards.glowup.cid !== cards.nemesis.cid)) {
      const g = cards.glowup;
      const iv = g.ivl >= 365 ? `${fmt1(g.ivl / 365)}-year` : g.ivl >= 60 ? `${Math.round(g.ivl / 30)}-month` : `${g.ivl}-day`;
      S.push({
        id: 'glowup', theme: TH.glow, energy: 2, dur: 10,
        html: () => {
          const W = 644, H = 434, s = heroScale(W, H, 0.42, 0.58);
          let sp = '';
          for (let i = 0; i < 14; i++) sp += `<i style="left:${(Math.random() * 110 - 5).toFixed(0)}%;top:${(Math.random() * 110 - 5).toFixed(0)}%;--d:${(Math.random() * 1.6).toFixed(2)}s"></i>`;
          return `<div class="split">
            <div class="hero-card pop" style="--d:.4s"><div class="halo"></div><div class="shot float" data-shot="glowup:a" data-deck="1" data-w="${W}" data-h="${H}" data-s="${s}"></div><div class="sparkles" style="position:absolute;inset:0">${sp}</div></div>
            <div class="txt">
              <div class="eyebrow in" style="--d:.1s">The glow-up</div>
              <div class="h1 in" style="--d:.3s">From nemesis to <span class="grad">no problem.</span></div>
              <div class="lead in" style="--d:1s;margin:10px 0 0">This one made you press ${esc(COPY.failVerb)} <b>${g.again} times</b> this year. Now you know it so well it’s on a <b>${iv}</b> interval.</div>
              <div class="glowrow" style="justify-content:flex-start">
                <div class="chip pop" style="--d:2s"><span class="v" style="color:#ff6b81">×${g.again}</span><span class="k">${esc(COPY.failVerb)}</span></div>
                <div class="arrow pop" style="--d:2.4s">→</div>
                <div class="chip hot pop" style="--d:2.8s"><span class="v">${g.ivl} days</span><span class="k">current interval</span></div>
              </div>
            </div></div>`;
        },
        enter: () => later(() => music.sparkle(), 2800),
      });
    }

    // ---- accuracy
    {
      const B = D.buttons || [], tb = sum(B) || 1;
      const names = D.buttonNames || ['Again', 'Hard', 'Good', 'Easy'];
      const colors = D.buttonColors || ['#ff4d6d', '#ffb347', '#3ddc97', '#4cc9f0'];
      const top = B.indexOf(Math.max(...B));
      const r = recall;
      const quip = r >= 0.92 ? 'Sharp as a tack.' : r >= 0.84 ? 'Right in the sweet spot for long-term memory.' : r >= 0.72 ? 'Pushing your limits. That’s where learning happens.' : 'Brave, ambitious, a little bit chaotic. We love it.';
      S.push({
        id: 'acc', theme: TH.acc, energy: 2, dur: 10,
        html: () => {
          const R = 150, len = Math.PI * R, f = clamp(r, 0, 1);
          const order = names.map((_, k) => k).filter((k) => k < B.length).sort((a, b) => B[b] - B[a]);
          const spots = order.length <= 2 ? [[34, 50], [74, 50]] : order.length === 3 ? [[30, 56], [78, 24], [80, 80]] : [[46, 52], [82, 24], [80, 78], [16, 20]];
          const box = Math.min(innerHeight * 0.42, 340);
          const bub = order.map((k, i) => {
            const share = B[k] / tb;
            const d = Math.max(58, Math.min(box * 0.58, Math.sqrt(share) * box * 0.72));
            const [x, y] = spots[i] || [50, 50];
            return `<div class="bub" style="--d:${(1.4 + i * 0.25).toFixed(2)}s;width:${d}px;height:${d}px;left:calc(${x}% - ${d / 2}px);top:calc(${y}% - ${d / 2}px);background:radial-gradient(circle at 35% 30%,#fff8,${colors[k] || '#fff'} 45%,${colors[k] || '#fff'});color:${k === 0 ? '#fff' : '#0b1020'}"><div><b>${pct(share)}%</b><small>${esc(names[k] || '')}</small></div></div>`;
          }).join('');
          return `
            <div class="eyebrow in" style="--d:.1s">Recall</div>
            <div class="h1 in" style="--d:.25s">You remembered <span class="grad">${pct(r)}%</span></div>
            <div class="acc">
              <div class="gaugewrap pop" style="--d:.3s"><svg class="gauge" viewBox="0 0 360 200"><defs><linearGradient id="gg" x1="0" x2="1"><stop offset="0" stop-color="var(--c1)"/><stop offset=".6" stop-color="var(--c2)"/><stop offset="1" stop-color="var(--c3)"/></linearGradient></defs>
                <path d="M30,180 A150,150 0 0 1 330,180" fill="none" stroke="rgba(255,255,255,.12)" stroke-width="24" stroke-linecap="round"/>
                <path class="arc" d="M30,180 A150,150 0 0 1 330,180" fill="none" stroke="url(#gg)" stroke-width="24" stroke-linecap="round" style="--len:${(f * len).toFixed(1)};stroke-dasharray:${(f * len).toFixed(1)} ${len.toFixed(1)}"/></svg>
                <div class="gaugeval"><b>${cnt(pct(r), 500, 2200)}%</b><small>of reviews passed</small></div></div>
              <div class="bubbles">${bub}</div>
            </div>
            <div class="lead in" style="--d:2.6s;margin-top:8px">${quip} You’re team <b style="color:${colors[top]}">${names[top]}</b>: ${pct(B[top] / tb)}% of your button presses.</div>`;
        },
      });
    }

    // ---- archetype
    S.push({
      id: 'arch', theme: TH.pre, energy: 1, dur: 12,
      html: () => `
        <div class="phase1">
          <div class="eyebrow in" style="--d:.1s">Based on everything you did in ${YEAR}…</div>
          <div class="h1 blur" style="--d:.5s">${esc(COPY.personalityLead)}</div>
        </div>
        <div class="phase2">
          <div class="tarot-wrap"><div class="rays"></div><div class="tarot"><div class="tarot-in">
            <div class="roman">${ARCH.n}</div>
            <div class="emo">${ARCH.emo}</div>
            <div class="ttl grad">${ARCH.title}</div>
            <p>${ARCH.desc}</p>
            <div class="traits">${ARCH.traits.map((t) => `<span>${esc(t)}</span>`).join('')}</div>
          </div></div></div>
        </div>`,
      enter: (el) => {
        const reveal = () => {
          el.querySelector('.wrap').classList.add('reveal');
          setTheme(ARCH.pal);
          music.impact(); music.setEnergy(3);
          FX.pop(); FX.burst(innerWidth / 2, innerHeight / 2, 120); BG.ring();
        };
        if (document.body.classList.contains('lite')) reveal();
        else {
          later(() => music.riser(2.1), 250);
          later(reveal, 2400);
        }
      },
    });

    // ---- summary
    S.push({
      id: 'summary', theme: TH.summary, energy: 2, dur: 0,
      html: () => {
        const td = decks[0] ? deckParts(decks[0].name) : null;
        return `
          <div class="eyebrow in" style="--d:.1s">${YEAR} · Flashback</div>
          <div class="h1 in" style="--d:.2s;margin-bottom:22px">That was your year.</div>
          <div class="poster">
            <div class="tile big" style="--d:.35s"><div class="k">Reviews</div><div class="v grad">${fmt(reviews)}</div><div class="s">${fmt1(hours)} hours across ${T.daysStudied} days</div></div>
            <div class="tile" style="--d:.5s"><div class="k">Longest streak</div><div class="v">${fmt(st.longest || 0)}<span class="u">${(st.longest || 0) === 1 ? 'day' : 'days'}</span></div><div class="s">${st.current >= 2 ? `${st.current} and counting` : 'best run of the year'}</div></div>
            <div class="tile" style="--d:.6s"><div class="k">New cards</div><div class="v">${fmt(T.newCards)}</div><div class="s">${fmt(T.uniqueCards)} cards seen</div></div>
            <div class="tile" style="--d:.7s"><div class="k">Recall</div><div class="v">${pct(recall)}%</div><div class="s">of reviews passed</div></div>
            <div class="tile" style="--d:.8s"><div class="k">Peak hour</div><div class="v">${hh(PERSONA.peakHour)}:00</div><div class="s">${PERSONA.emoji} ${PERSONA.name}</div></div>
            <div class="tile wide" style="--d:.9s"><div class="k">${esc(COPY.topDeck)}</div><div class="v">${td ? esc(td.leaf) : '—'}</div><div class="s">${decks[0] ? `${fmt(decks[0].reviews)} reviews` : ''}</div></div>
            <div class="tile wide" style="--d:1s"><div class="k">Personality</div><div class="v">${ARCH.emo} ${ARCH.title}</div><div class="s">Biggest day: ${D.busiest ? `${dayMonth(D.busiest.date)}, ${fmt(D.busiest.count)} reviews` : ''}</div></div>
          </div>
          <div class="actions in" style="--d:1.3s">
            <button class="act primary" data-act="save">⬇&nbsp; Save as image</button>
            <button class="act" data-act="replay">↺&nbsp; Replay</button>
            <button class="act" data-act="close">${HOSTED ? esc(COPY.close) : 'Back to start'}</button>
          </div>
          ${SET.kofi ? `<div class="in" style="--d:1.8s;margin-top:14px"><button class="kofi" data-act="kofi">☕ Enjoyed this? Buy me a coffee</button></div>` : ''}`;
      },
      enter: (el) => {
        later(() => FX.pop(), 400);
        // shrink any tile value that doesn't fit its box (long streaks, deck names, big numbers)
        const fitAll = () => el.querySelectorAll('.tile .v').forEach((v) => {
          v.style.fontSize = '';
          let size = parseFloat(getComputedStyle(v).fontSize);
          const min = size * 0.55;
          while (v.scrollWidth > v.clientWidth + 1 && size > min) { size -= 1; v.style.fontSize = size + 'px'; }
        });
        fitAll();
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitAll);
        const onR = () => { if (el.isConnected) fitAll(); else removeEventListener('resize', onR); };
        addEventListener('resize', onR);
      },
    });
    return S;
  }

  // ------------------------------------------------------------------ share image
  async function makeShareImage() {
    const W = 1080, H = 1920;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    try { await Promise.all(['900 80px "AW Display"', '800 40px "AW Display"', '700 30px "AW Text"', '500 30px "AW Text"'].map((f) => document.fonts.load(f))); } catch (e) { /* */ }
    const P = (ARCH ? ARCH.pal : TH.summary).map(hex2rgb);
    c.fillStyle = '#0a0618'; c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = 'lighter';
    [[0.15, 0.12, 0, 0.75], [0.9, 0.3, 1, 0.7], [0.3, 0.75, 2, 0.7], [0.85, 0.95, 0, 0.6]].forEach(([x, y, i, r]) => {
      const g = c.createRadialGradient(W * x, H * y, 0, W * x, H * y, W * r);
      g.addColorStop(0, rgba(P[i], 0.55)); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.fillRect(0, 0, W, H);
    });
    c.globalCompositeOperation = 'source-over';
    const L = 90;
    const fit = (txt, weight, fam, maxW, size) => { do { c.font = `${weight} ${size}px ${fam}`; size -= 2; } while (c.measureText(txt).width > maxW && size > 20); };
    c.fillStyle = '#fff';
    c.font = '700 30px "AW Text"'; c.globalAlpha = 0.75;
    c.fillText(COPY.shareKicker, L, 150); c.globalAlpha = 1;
    fit('FLASH', 900, '"AW Display"', W - 2 * L, 170);
    c.fillText('FLASH', L, 310);
    const g2 = c.createLinearGradient(L, 0, W - L, 0);
    g2.addColorStop(0, '#fff'); g2.addColorStop(0.4, rgba(P[2], 1)); g2.addColorStop(1, rgba(P[1], 1));
    c.fillStyle = g2; c.fillText('BACK', L, 460);
    c.lineWidth = 3; c.strokeStyle = '#fff'; c.font = '900 120px "AW Display"';
    c.strokeText(String(YEAR), L, 600);

    const st = D.streak || {};
    const decks = D.decks || [];
    const rows = [
      ['Reviews', fmt(reviews)],
      ['Hours studied', fmt1(hours)],
      ['Days studied', `${T.daysStudied}`],
      ['Longest streak', `${fmt(st.longest || 0)} days`],
      ['New cards', fmt(T.newCards)],
      ['Recall', `${pct(recall)}%`],
      [COPY.topDeck, decks[0] ? deckParts(decks[0].name).leaf : '—'],
      ['Biggest day', D.busiest ? `${dayMonth(D.busiest.date)} · ${fmt(D.busiest.count)}` : '—'],
    ];
    let y = 740;
    rows.forEach(([k, v], i) => {
      c.globalAlpha = 0.12; c.fillStyle = '#fff';
      c.fillRect(L, y + 26, W - 2 * L, 2); c.globalAlpha = 1;
      c.fillStyle = 'rgba(255,255,255,.7)'; c.font = '500 30px "AW Text"';
      c.fillText(k.toUpperCase(), L, y);
      c.fillStyle = '#fff'; c.font = `800 ${i === 0 ? 46 : 40}px "AW Display"`;
      let vv = v;
      while (c.measureText(vv).width > 560 && vv.length > 4) vv = vv.slice(0, -2);
      if (vv !== v) vv += '…';
      c.textAlign = 'right'; c.fillText(vv, W - L, y + 2); c.textAlign = 'left';
      y += 92;
    });
    // personality card
    if (ARCH) {
      const bx = L, by = y + 30, bw = W - 2 * L, bh = 260;
      const gg = c.createLinearGradient(bx, by, bx + bw, by + bh);
      gg.addColorStop(0, rgba(P[0], 0.9)); gg.addColorStop(1, rgba(P[1], 0.9));
      c.fillStyle = gg;
      c.beginPath(); if (c.roundRect) c.roundRect(bx, by, bw, bh, 36); else c.rect(bx, by, bw, bh); c.fill();
      c.fillStyle = '#fff'; c.font = '700 28px "AW Text"'; c.globalAlpha = 0.85;
      c.fillText(COPY.sharePersonality, bx + 50, by + 80); c.globalAlpha = 1;
      fit(ARCH.title, 900, '"AW Display"', bw - 230, 64);
      c.fillText(ARCH.title, bx + 50, by + 170);
      c.font = '110px sans-serif'; c.textAlign = 'right';
      c.fillText(ARCH.emo, bx + bw - 40, by + 190); c.textAlign = 'left';
    }
    c.fillStyle = 'rgba(255,255,255,.55)'; c.font = '500 26px "AW Text"';
    c.fillText(COPY.shareFooter, L, H - 56);
    return cv.toDataURL('image/png');
  }

  // ------------------------------------------------------------------ engine
  let SLIDES = [];
  let cur = -1, elapsed = 0, paused = false, started = false, lastT = performance.now();
  let slideStarted = performance.now(), pausedAccum = 0, pauseStarted = 0;
  let timers = [], beatEls = [];
  function later(fn, ms) { const id = setTimeout(fn, ms); timers.push(id); return id; }

  const stage = document.createElement('div'); stage.id = 'stage';
  const progress = document.createElement('div'); progress.id = 'progress';
  const controls = document.createElement('div'); controls.id = 'controls';
  const brand = document.createElement('div'); brand.id = 'brand'; brand.innerHTML = '<b></b>FLASHBACK';
  const pausebadge = document.createElement('div'); pausebadge.id = 'pausebadge'; pausebadge.textContent = 'PAUSED';
  const navhint = document.createElement('div'); navhint.id = 'navhint'; navhint.textContent = '← → navigate · space or hold to pause · M mute · F fullscreen';

  function go(i) {
    if (i < 0 || i >= SLIDES.length) return;
    timers.forEach(clearTimeout); timers = [];
    FX.stop();
    const old = stage.querySelector('.slide:not(.leaving)');
    if (old) {
      old.classList.add('leaving');
      if (document.body.classList.contains('lite')) old.remove();
      else setTimeout(() => old.remove(), 600);
    }
    cur = i; elapsed = 0;
    slideStarted = performance.now();
    pausedAccum = 0;
    pauseStarted = paused ? slideStarted : 0;
    const S = SLIDES[i];
    setTheme(S.theme);
    music.setEnergy(S.energy == null ? 1 : S.energy);
    if (started) { music.whoosh(); BG.ring(); }
    const el = document.createElement('section');
    el.className = 'slide';
    el.dataset.id = S.id;
    el.innerHTML = S.raw ? S.html() : `<div class="wrap">${S.html()}</div>`;
    stage.appendChild(el);
    el.querySelectorAll('.shot[data-shot]').forEach(mountShot);
    countUps(el);
    beatEls = Array.from(el.querySelectorAll('.beat'));
    if (S.enter) { try { S.enter(el); } catch (e) { console.error(e); } }
    navhint.style.opacity = i <= 1 ? 1 : 0;
  }

  function next() { if (!started) return start(); if (cur < SLIDES.length - 1) go(cur + 1); }
  function prev() { if (cur > 1) go(cur - 1); }
  function start() {
    if (started) return;
    started = true;
    setPaused(false);
    music.start();
    go(1);
  }
  const ICON_PAUSE = '<svg width="14" height="14" viewBox="0 0 14 14"><rect x="2" y="1.5" width="3.6" height="11" rx="1" fill="currentColor"/><rect x="8.4" y="1.5" width="3.6" height="11" rx="1" fill="currentColor"/></svg>';
  const ICON_PLAY = '<svg width="14" height="14" viewBox="0 0 14 14"><path d="M3.5 1.8v10.4a.8.8 0 0 0 1.2.7l8.2-5.2a.8.8 0 0 0 0-1.4L4.7 1.1a.8.8 0 0 0-1.2.7z" fill="currentColor"/></svg>';
  let pauseBtn;
  function setPaused(p) {
    if (p && !paused) pauseStarted = performance.now();
    if (!p && paused && pauseStarted) pausedAccum += performance.now() - pauseStarted;
    paused = p;
    if (!p) pauseStarted = 0;
    document.body.classList.toggle('paused', p);
    if (pauseBtn) { pauseBtn.innerHTML = p ? ICON_PLAY : ICON_PAUSE; pauseBtn.title = p ? 'Play (Space)' : 'Pause (Space)'; }
  }
  function toggleMute() {
    if (!music.started) { music.muted = !music.muted; } else music.setMuted(!music.muted);
    muteBtn.textContent = music.muted ? '🔇' : '🔊';
    py(`aw-ui:music:${music.muted ? 0 : 1}`);
  }
  function fullscreen() {
    if (IN_ANKI) return py('aw-ui:fullscreen');
    const d = document;
    if (d.fullscreenElement) d.exitFullscreen(); else if (d.documentElement.requestFullscreen) d.documentElement.requestFullscreen();
  }
  function close() {
    if (IN_ANKI) { stop(); py('aw-ui:close'); return; }
    if (SET.overlay) { stop(); try { window.parent.postMessage({ type: 'aw-close' }, '*'); } catch (e) { /* */ } return; }
    started = false; go(0);
  }
  async function save() {
    const btn = document.querySelector('[data-act="save"]');
    if (btn) btn.textContent = 'Rendering…';
    try {
      const url = await makeShareImage();
      if (IN_ANKI) py(`aw-ui:save:${url}`);
      else { const a = document.createElement('a'); a.href = url; a.download = `Flashback ${YEAR}.png`; document.body.appendChild(a); a.click(); a.remove(); }
    } catch (e) { console.error(e); }
    if (btn) btn.innerHTML = '⬇&nbsp; Save as image';
  }
  function stop() { try { music.stop(); } catch (e) { /* */ } }

  function act(name) {
    if (name === 'start') start();
    else if (name === 'replay') go(1);
    else if (name === 'save') save();
    else if (name === 'close') close();
    else if (name === 'kofi') { if (IN_ANKI) py('aw-ui:kofi'); else window.open(SET.kofi, '_blank', 'noopener'); }
  }

  // segment progress
  let segs = [];
  const LABELS = { reviews: 'Reviews', time: 'Time', calendar: 'Calendar', streak: 'Streak', busiest: 'Biggest day', clock: 'Your hours', decks: 'Top decks', langs: 'Languages', months: 'Months', fresh: 'New cards', wall: 'Your cards', nemesis: 'Nemesis', glowup: 'Glow-up', acc: 'Recall', arch: 'Personality', summary: 'Summary' };
  function buildProgress() {
    progress.innerHTML = '';
    segs = SLIDES.slice(1).map((S, k) => {
      const hit = document.createElement('div');
      hit.className = 'hit';
      hit.innerHTML = `<div class="seg"><i></i></div><span class="lbl">${esc(LABELS[S.id] || S.id)}</span>`;
      hit.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!started) { started = true; music.start(); }
        setPaused(false);
        go(k + 1);
      });
      progress.appendChild(hit);
      return hit.querySelector('i');
    });
  }
  function drawProgress() {
    segs.forEach((bar, k) => {
      const i = k + 1;
      const S = SLIDES[i];
      let w = 0;
      if (i < cur) w = 1;
      else if (i === cur) w = S.dur ? Math.min(1, elapsed / S.dur) : 1;
      bar.style.width = `${(w * 100).toFixed(2)}%`;
    });
    progress.style.opacity = cur <= 0 ? 0 : 1;
    if (pauseBtn) pauseBtn.style.display = cur <= 0 || !SLIDES[cur].dur ? 'none' : '';
  }

  function frame(t) {
    const dt = Math.min(0.1, Math.max(0, (t - lastT) / 1000));
    lastT = t;
    music.poll();
    if (started && !paused && cur > 0) {
      const S = SLIDES[cur];
      if (S.dur) {
        // Real elapsed time, so a slow frame cannot stretch the slide.
        elapsed = Math.max(0, (performance.now() - slideStarted - pausedAccum) / 1000);
        if (elapsed >= S.dur && cur < SLIDES.length - 1) go(cur + 1);
      }
    }
    drawProgress();
    if (!document.body.classList.contains('lite')) {
      BG.draw(t / 1000, dt);
      FX.draw(dt);
    }
    if (beatEls.length) {
      const sc = 1 + BG.pulse * 0.035;
      for (const b of beatEls) b.style.transform = `scale(${sc.toFixed(4)})`;
    }
    requestAnimationFrame(frame);
  }

  // ------------------------------------------------------------------ input
  let holdTimer = null, held = false;
  function onDown(e) {
    if (e.button !== 0 || e.target.closest('button, a, .act, #progress, .heatc')) return;
    held = false;
    holdTimer = setTimeout(() => { held = true; setPaused(true); }, 230);
  }
  function onUp(e) {
    if (e.button !== 0) return;
    clearTimeout(holdTimer);
    if (e.target.closest('[data-act], button, a, #progress')) return; // handled by click
    if (held) { held = false; setPaused(false); return; }
    if (!started) return start();
    if (SLIDES[cur] && SLIDES[cur].id === 'summary') return;
    if (e.clientX < innerWidth * 0.3) prev(); else next();
  }
  function onKey(e) {
    const k = e.key;
    if (k === 'ArrowRight' || k === 'PageDown' || k === 'Enter') { e.preventDefault(); next(); }
    else if (k === 'ArrowLeft' || k === 'PageUp') { e.preventDefault(); prev(); }
    else if (k === ' ') { e.preventDefault(); if (!started) start(); else setPaused(!paused); }
    else if (k === 'm' || k === 'M') toggleMute();
    else if (k === 'f' || k === 'F') fullscreen();
    else if (k === 'Escape' && HOSTED) close();
  }

  let muteBtn;
  function init() {
    const root = document.getElementById('aw-root') || document.body;
    root.append(BG.el, Object.assign(document.createElement('div'), { className: 'vignette' }), stage, FX.el, Object.assign(document.createElement('div'), { className: 'grain' }), progress, brand, controls, pausebadge, navhint);
    muteBtn = Object.assign(document.createElement('button'), { className: 'btn-ic', title: 'Music on/off (M)', textContent: music.muted ? '🔇' : '🔊' });
    muteBtn.onclick = (e) => { e.stopPropagation(); toggleMute(); };
    const fsBtn = Object.assign(document.createElement('button'), { className: 'btn-ic', title: 'Fullscreen (F)', textContent: '⛶' });
    fsBtn.onclick = (e) => { e.stopPropagation(); fullscreen(); };
    pauseBtn = Object.assign(document.createElement('button'), { className: 'btn-ic pausebtn', title: 'Pause (Space)', innerHTML: ICON_PAUSE });
    pauseBtn.onclick = (e) => { e.stopPropagation(); if (!started) start(); else setPaused(!paused); };
    const liteBtn = Object.assign(document.createElement('button'), { className: 'btn-ic', id: 'litebtn', title: 'Lite mode', textContent: 'L' });
    liteBtn.onclick = (e) => {
      e.stopPropagation();
      const on = !document.body.classList.contains('lite');
      try { localStorage.setItem('flashback-lite', on ? 'on' : 'off'); } catch (err) { /* */ }
      if (on) enableLite();
      else document.body.classList.remove('lite');
      liteBtn.classList.toggle('on', document.body.classList.contains('lite'));
    };
    controls.append(pauseBtn, muteBtn, fsBtn, liteBtn);
    const liteFlag = Object.assign(document.createElement('div'), { id: 'liteflag', textContent: 'Lite mode' });
    root.append(liteFlag);
    if (HOSTED) {
      const x = Object.assign(document.createElement('button'), { className: 'btn-ic', title: 'Close', textContent: '✕' });
      x.onclick = (e) => { e.stopPropagation(); close(); };
      controls.append(x);
    }
    const resize = () => { BG.resize(); FX.resize(); };
    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('keydown', onKey);
    document.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) { e.stopPropagation(); act(b.dataset.act); } });
    document.addEventListener('visibilitychange', () => { if (document.hidden && started) setPaused(true); else if (!document.hidden) music.resume(); });
    window.addEventListener('focus', () => music.resume());
    document.addEventListener('pointerdown', () => music.resume(), true);

    SLIDES = buildSlides();
    buildProgress();
    const cores = navigator.hardwareConcurrency || 8;
    const memory = navigator.deviceMemory || 8;
    function enableLite() {
      document.body.classList.add('lite');
      const btn = document.getElementById('litebtn');
      if (btn) btn.classList.add('on');
      document.querySelectorAll('[data-count]').forEach((n) => {
        const to = +n.dataset.count, dec = +(n.dataset.dec || 0);
        n.textContent = dec ? to.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : fmt(to);
      });
      document.querySelectorAll('.stamp').forEach((stamp) => stamp.classList.add('go'));
    }
    let litePref = '';
    try { litePref = localStorage.getItem('flashback-lite') || ''; } catch (e) { litePref = ''; }
    if (litePref === 'on' || (litePref !== 'off' && (cores <= 4 || memory <= 4))) enableLite();
    const begin = () => { go(0); requestAnimationFrame(frame); watchFps(); };
    function watchFps() {
      let n = 0; let t0 = performance.now();
      const tick = (t) => {
        if (document.body.classList.contains('lite') || litePref === 'off') return;
        n++;
        if (t - t0 < 700) requestAnimationFrame(tick);
        else {
          if (n / ((t - t0) / 1000) < 30) enableLite();
          n = 0;
          t0 = t;
          requestAnimationFrame(tick);
        }
      };
      requestAnimationFrame(tick);
    }
    watchFps();
    if (document.fonts && document.fonts.load) {
      Promise.race([Promise.all(['900 40px "AW Display"', '800 40px "AW Display"', '500 16px "AW Text"', '700 16px "AW Text"'].map((f) => document.fonts.load(f))), new Promise((r) => setTimeout(r, 1200))]).then(begin, begin);
    } else begin();
  }

  window.AW = { stop, go: (i) => { if (!started) { started = true; music.start(); } go(i); }, get slides() { return SLIDES.map((s) => s.id); }, pause: setPaused };
  init();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();

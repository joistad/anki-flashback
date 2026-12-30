/* Flashback — generative soundtrack.
 * An original synthwave loop built live with the Web Audio API (no audio files).
 * Energy 0..3 adds layers; beat callbacks drive the visuals.
 */
(function () {
  'use strict';

  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

  // Pre-rendered soundtrack (rendered offline with this same engine, see render/):
  // live synthesis costs 25-40% of a CPU core, buffer playback ~1%.
  const BASE = (window.AW_ASSET_BASE || ((document.currentScript && document.currentScript.src) || '').replace(/[^/]*$/, '')) + 'audio/';
  const FILES = ['loop0', 'loop1', 'loop2', 'loop3', 'whoosh', 'riser', 'impact', 'sparkle'];
  const FILE_GAIN = 2; // files are stored at half level (pre-compressor peaks exceed full scale)
  let fetched = null; // shared ArrayBuffer fetches, started as soon as the player loads
  function prefetch() {
    if (!fetched && window.fetch) {
      fetched = Promise.all(FILES.map((f) => fetch(BASE + f + '.ogg').then((r) => { if (!r.ok) throw new Error(f); return r.arrayBuffer(); })));
      fetched.catch(() => {});
    }
    return fetched;
  }

  // 8-bar form. pad = voicing, bass = root (octave 2), arp = chord tones up high
  const PROG = [
    { pad: [57, 60, 64], bass: 45, arp: [69, 72, 76, 81] }, // Am
    { pad: [57, 60, 65], bass: 41, arp: [69, 72, 77, 81] }, // F
    { pad: [55, 60, 64], bass: 48, arp: [67, 72, 76, 79] }, // C
    { pad: [55, 59, 62], bass: 43, arp: [67, 71, 74, 79] }, // G
    { pad: [57, 60, 65], bass: 41, arp: [65, 69, 72, 77] }, // F
    { pad: [55, 59, 62], bass: 43, arp: [67, 71, 74, 79] }, // G
    { pad: [55, 59, 64], bass: 40, arp: [64, 67, 71, 76] }, // Em
    { pad: [57, 60, 64], bass: 45, arp: [69, 72, 76, 84] }, // Am
  ];
  const ARP = [0, 1, 2, 3, 2, 1, 0, 2, 0, 1, 2, 3, 3, 2, 1, 2];
  const MELODY = [ // sparse hook for energy 3: [step, chordToneIdx, octave]
    [0, 3, 12], [6, 2, 12], [10, 1, 12], [14, 2, 12],
  ];

  class Music {
    constructor(opts) {
      opts = opts || {};
      this.bpm = 104;
      this.volume = opts.volume == null ? 0.7 : opts.volume;
      this.muted = !!opts.muted;
      this.energy = 0;
      this.pending = 0;
      this.queue = [];
      this.listeners = [];
      this.started = false;
      this.step = 0;
      this.useFiles = opts.files !== false;
      this.buf = null;      // decoded AudioBuffers by name, once ready
      this.loopsOn = false; // loop playback has taken over from live synthesis
      if (this.useFiles) prefetch();
    }

    _decode() {
      const p = prefetch();
      if (!p || !this.ctx) return;
      const c = this.ctx;
      p.then((abs) => Promise.all(abs.map((ab) => new Promise((ok, no) => {
        const r = c.decodeAudioData(ab.slice(0), ok, no); if (r && r.catch) r.catch(no);
      })))).then((bufs) => {
        const b = {}; FILES.forEach((f, i) => { b[f] = bufs[i]; });
        this.buf = b; this.loopsOn = false;
      }).catch((e) => { console.warn('music: using live synthesis', e); });
    }

    // Start the four energy loops in sync, aligned to the step grid at bar `bar` (time t).
    _startLoops(t, bar) {
      const c = this.ctx, barLen = this.spb * 4, L = barLen * 8;
      this.loopGains = []; this.loopLevel = [0, 0, 0, 0]; this.loopSrcs = [];
      for (let E = 0; E < 4; E++) {
        const src = c.createBufferSource(); src.buffer = this.buf['loop' + E];
        src.loop = true; src.loopStart = 0; src.loopEnd = Math.min(L, src.buffer.duration);
        const g = c.createGain(); g.gain.value = 0;
        src.connect(g); g.connect(this.bus);
        src.start(t, ((bar % 8) * barLen) % src.loopEnd);
        this.loopGains.push(g); this.loopSrcs.push(src);
      }
      this.loopsOn = true;
    }

    _loopStep(step, t) {
      const s = step % 16, bar = Math.floor(step / 16);
      // reverb/echo are baked into the files: once the live tails have died out, switch them off
      // (a delay feedback loop keeps the audio thread busy forever otherwise)
      if (step === this.handoff + 64 && !this.fxOff) {
        this.fxOff = true;
        for (const n of [this.verbIn, this.verb, this.dlyIn, this.dly]) { try { n.disconnect(); } catch (e) { /* */ } }
      }
      if (s === 0) {
        this.energy = this.pending;
        for (let E = 0; E < 4; E++) {
          const want = E === this.energy ? FILE_GAIN : 0;
          if (want === this.loopLevel[E]) continue;
          const g = this.loopGains[E].gain;
          g.cancelScheduledValues(t); g.setValueAtTime(this.loopLevel[E], t); g.linearRampToValueAtTime(want, t + 0.04);
          this.loopLevel[E] = want;
        }
      }
      if (s % 4 === 0) this.queue.push({ t, beat: s / 4, bar, strong: s === 0, energy: this.energy });
    }

    _fx(name, t) {
      if (!this.buf || !this.buf[name]) return false;
      const src = this.ctx.createBufferSource(); src.buffer = this.buf[name];
      const g = this.ctx.createGain(); g.gain.value = FILE_GAIN;
      src.connect(g); g.connect(this.master); src.start(t);
      return true;
    }

    get spb() { return 60 / this.bpm; }

    onBeat(fn) { this.listeners.push(fn); }

    now() { return this.ctx ? this.ctx.currentTime : performance.now() / 1000; }

    start() {
      if (this.started) return;
      this.started = true;
      const AC = window.AudioContext || window.webkitAudioContext;
      try { this.ctx = AC ? new AC() : null; } catch (e) { this.ctx = null; }
      if (!this.ctx) return this._fallbackClock();
      this._setup();
      if (this.useFiles) this._decode();
      this.nextTime = this.ctx.currentTime + 0.1;
      this.rebuilds = 0;
      this._lastCT = -1; this._lastMove = performance.now(); this._lastResume = 0;
      this._startTimer();
      if (this.ctx.state === 'suspended') this.ctx.resume();
    }

    // Two clocks: a worker (not throttled when the window is in the background)
    // plus a plain interval in case workers are blocked. Ticks are idempotent.
    _startTimer() {
      const tick = () => this._tick();
      try {
        const src = 'let i=null;onmessage=e=>{clearInterval(i);if(e.data>0)i=setInterval(()=>postMessage(0),e.data)}';
        this.worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
        this.worker.onmessage = tick;
        this.worker.onerror = () => { this.worker = null; };
        this.worker.postMessage(40);
      } catch (e) { this.worker = null; }
      this.timer = setInterval(tick, 40);
    }

    // Watchdog: keep the context running, rebuild it if its clock freezes
    // (e.g. the audio device changed), then schedule notes.
    _tick() {
      const c = this.ctx;
      if (!c || this.stopped) return;
      const now = performance.now();
      if (c.state === 'running') {
        if (c.currentTime !== this._lastCT) { this._lastCT = c.currentTime; this._lastMove = now; }
        else if (now - this._lastMove > 2000) { this._rebuild(); return; }
      } else {
        this._lastMove = now;
        if (c.state !== 'closed' && now - this._lastResume > 1000) {
          this._lastResume = now;
          try { const p = c.resume(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* */ }
        }
        if (c.state === 'closed') { this._rebuild(); return; }
      }
      this._schedule();
    }

    _close(c) {
      if (!c || c.state === 'closed') return;
      try { const p = c.close(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* */ }
    }

    _rebuild() {
      if (this.rebuilds >= 5) return;
      this.rebuilds++;
      this._close(this.ctx);
      const AC = window.AudioContext || window.webkitAudioContext;
      try { this.ctx = new AC(); } catch (e) { this.ctx = null; return; }
      this._setup();
      this.buf = null; this.loopsOn = false; this.fxOff = false;
      if (this.useFiles) this._decode();
      this.queue = [];
      this.nextTime = this.ctx.currentTime + 0.1;
      this._lastCT = -1; this._lastMove = performance.now();
      if (this.ctx.state === 'suspended') this.resume();
    }

    _setup() {
      const c = this.ctx;

      this.master = c.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -16; comp.ratio.value = 4; comp.knee.value = 8;
      comp.attack.value = 0.004; comp.release.value = 0.22;
      this.master.connect(comp); comp.connect(c.destination);

      this.bus = c.createGain(); // duckable music bus
      this.bus.connect(this.master);

      this.verb = c.createConvolver();
      this.verb.buffer = this._impulse(3.2, 2.6);
      this.verbIn = c.createGain(); this.verbIn.gain.value = 0.7;
      this.verbIn.connect(this.verb); this.verb.connect(this.master);

      this.dly = c.createDelay(2);
      this.dly.delayTime.value = this.spb * 0.75;
      const fb = c.createGain(); fb.gain.value = 0.36;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
      this.dlyIn = c.createGain(); this.dlyIn.gain.value = 1;
      this.dlyIn.connect(this.dly); this.dly.connect(lp); lp.connect(fb); fb.connect(this.dly);
      const dOut = c.createGain(); dOut.gain.value = 0.45;
      lp.connect(dOut); dOut.connect(this.master);

      this.noise = this._noiseBuffer(3);
    }

    resume() { if (this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed') { try { const p = this.ctx.resume(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* */ } } }

    setEnergy(e) { this.pending = Math.max(0, Math.min(3, e)); }

    setMuted(m) {
      this.muted = m;
      if (this.master) {
        const t = this.ctx.currentTime;
        this.master.gain.cancelScheduledValues(t);
        this.master.gain.setTargetAtTime(m ? 0 : this.volume, t, 0.08);
      }
    }

    stop() {
      this.stopped = true;
      clearInterval(this.timer); clearInterval(this.fbTimer);
      if (this.worker) { try { this.worker.terminate(); } catch (e) { /* */ } this.worker = null; }
      this._close(this.ctx);
      this.ctx = null;
    }

    // call from requestAnimationFrame: fires beat callbacks in sync with audio
    poll() {
      const t = this.now();
      while (this.queue.length && this.queue[0].t <= t) {
        const b = this.queue.shift();
        if (t - b.t > 0.25) continue; // stale (window was hidden): don't fire a pile of beats at once
        for (const fn of this.listeners) { try { fn(b); } catch (e) { /* */ } }
      }
    }

    // ---------------------------------------------------------- scheduling
    _fallbackClock() {
      let beat = 0;
      this.fbTimer = setInterval(() => {
        this.energy = this.pending;
        this.queue.push({ t: this.now(), beat: beat % 4, bar: Math.floor(beat / 4), strong: beat % 4 === 0, energy: this.energy });
        beat++;
      }, this.spb * 1000);
    }

    _schedule() {
      const c = this.ctx;
      if (!c) return;
      const s16 = this.spb / 4;
      if (this.nextTime < c.currentTime - 0.05) { // recovered from a stall: skip missed steps, stay on the grid
        const n = Math.ceil((c.currentTime + 0.05 - this.nextTime) / s16);
        this.nextTime += n * s16; this.step += n;
      }
      if (this.buf && !this.loopsOn) { // decoded: hand over to the loops at the next bar line
        const k = (16 - (this.step % 16)) % 16;
        this.handoff = this.step + k;
        try { this._startLoops(this.nextTime + k * s16, this.handoff / 16); } catch (e) { this.buf = null; console.warn('music', e); }
      }
      // look further ahead when hidden: background timers can be throttled to 1/s
      const ahead = document.hidden ? 1.4 : 0.32;
      while (this.nextTime < c.currentTime + ahead) {
        // one bad note must never freeze the sequencer on the same step
        try {
          if (this.loopsOn && this.step >= this.handoff) this._loopStep(this.step, this.nextTime);
          else this._playStep(this.step, this.nextTime, s16);
        } catch (e) { if (!this._warned) { this._warned = true; console.error('music', e); } }
        this.nextTime += s16;
        this.step++;
      }
    }

    _playStep(step, t, s16) {
      const s = step % 16;
      const bar = Math.floor(step / 16);
      const ch = PROG[bar % PROG.length];
      if (s === 0) {
        this.energy = this.pending;
        this._pad(ch, t, s16 * 16);
        if (this.energy >= 3 && bar % 4 === 0) this._crash(t, 0.18);
      }
      const E = this.energy;
      if (s % 4 === 0) this.queue.push({ t, beat: s / 4, bar, strong: s === 0, energy: E });

      // drums
      if (E >= 2 && s % 4 === 0) { this._kick(t, 1); this._duck(t); }
      else if (E === 1 && (s === 0 || s === 10)) { this._kick(t, 0.55); this._duck(t, 0.7); }
      if (E >= 2 && (s === 4 || s === 12)) this._clap(t);
      if (E >= 1 && s % 4 === 2) this._hat(t, 0.55);
      if (E >= 3 && s % 2 === 1) this._hat(t, 0.22);
      if (E >= 2 && s === 14 && bar % 2 === 1) this._hat(t, 0.4, 0.18); // open hat

      // bass
      if (E >= 1 && s % 2 === 0) {
        const up = (s === 6 || s === 14) ? 12 : 0;
        this._bass(ch.bass + up, t, s16 * 1.7, E);
      }
      // arp
      if (E === 0 ? s % 2 === 0 : true) {
        const n = ch.arp[ARP[s]];
        this._pluck(n, t, E === 0 ? 0.05 : 0.04, E);
      }
      // hook
      if (E >= 3) for (const [st, idx, oct] of MELODY) if (st === s) this._bell(ch.arp[idx] + oct - 12, t, 0.07);
      if (E >= 1 && s === 0 && bar % 2 === 0) this._bell(ch.arp[3], t, 0.035);
    }

    // ---------------------------------------------------------- instruments
    _env(g, t, a, peak, d, end) {
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + a);
      g.gain.exponentialRampToValueAtTime(end || 0.0001, t + a + d);
    }

    _duck(t, depth) {
      const g = this.bus.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(depth ? 1 - (1 - 0.45) * depth : 0.45, t);
      g.linearRampToValueAtTime(1, t + 0.24);
    }

    _pad(ch, t, dur) {
      const c = this.ctx;
      const f = c.createBiquadFilter();
      f.type = 'lowpass'; f.Q.value = 0.6;
      f.frequency.setValueAtTime(600 + this.energy * 450, t);
      f.frequency.linearRampToValueAtTime(1100 + this.energy * 700, t + dur * 0.6);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.05, t + 0.35);
      g.gain.setValueAtTime(0.05, t + dur - 0.05);
      g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.6);
      f.connect(g); g.connect(this.bus);
      const send = c.createGain(); send.gain.value = 0.6; g.connect(send); send.connect(this.verbIn);
      for (const m of ch.pad) {
        for (const det of [-9, 9]) {
          const o = c.createOscillator();
          o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = det;
          o.connect(f); o.start(t); o.stop(t + dur + 0.7);
        }
      }
      const sub = c.createOscillator();
      sub.type = 'triangle'; sub.frequency.value = mtof(ch.pad[0] - 12);
      const sg = c.createGain(); sg.gain.value = 0.5; sub.connect(sg); sg.connect(f);
      sub.start(t); sub.stop(t + dur + 0.7);
    }

    _bass(m, t, d, E) {
      const c = this.ctx;
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m);
      const s = c.createOscillator(); s.type = 'sine'; s.frequency.value = mtof(m - 12);
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 7;
      f.frequency.setValueAtTime(900 + E * 250, t);
      f.frequency.exponentialRampToValueAtTime(220, t + d);
      const g = c.createGain(); this._env(g, t, 0.006, 0.15, d);
      const sg = c.createGain(); sg.gain.value = 0.7;
      o.connect(f); f.connect(g); s.connect(sg); sg.connect(g); g.connect(this.bus);
      o.start(t); s.start(t); o.stop(t + d + 0.05); s.stop(t + d + 0.05);
    }

    _pluck(m, t, vol, E) {
      const c = this.ctx;
      const o = c.createOscillator(); o.type = 'square'; o.frequency.value = mtof(m);
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 3;
      f.frequency.setValueAtTime(1600 + E * 900, t);
      f.frequency.exponentialRampToValueAtTime(400, t + 0.2);
      const g = c.createGain(); this._env(g, t, 0.004, vol, 0.24);
      o.connect(f); f.connect(g); g.connect(this.bus);
      const ds = c.createGain(); ds.gain.value = 0.55; g.connect(ds); ds.connect(this.dlyIn);
      const vs = c.createGain(); vs.gain.value = 0.25; g.connect(vs); vs.connect(this.verbIn);
      o.start(t); o.stop(t + 0.3);
    }

    _bell(m, t, vol) {
      const c = this.ctx;
      const car = c.createOscillator(); car.type = 'sine'; car.frequency.value = mtof(m);
      const mod = c.createOscillator(); mod.type = 'sine'; mod.frequency.value = mtof(m) * 3.5;
      const mg = c.createGain();
      mg.gain.setValueAtTime(mtof(m) * 2.2, t);
      mg.gain.exponentialRampToValueAtTime(1, t + 1.2);
      mod.connect(mg); mg.connect(car.frequency);
      const g = c.createGain(); this._env(g, t, 0.005, vol, 1.6);
      car.connect(g); g.connect(this.bus);
      const vs = c.createGain(); vs.gain.value = 0.8; g.connect(vs); vs.connect(this.verbIn);
      const ds = c.createGain(); ds.gain.value = 0.4; g.connect(ds); ds.connect(this.dlyIn);
      car.start(t); mod.start(t); car.stop(t + 1.8); mod.stop(t + 1.8);
    }

    _kick(t, vol) {
      const c = this.ctx;
      const o = c.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(155, t);
      o.frequency.exponentialRampToValueAtTime(44, t + 0.12);
      const g = c.createGain(); this._env(g, t, 0.002, 0.95 * vol, 0.42);
      o.connect(g); g.connect(this.master);
      o.start(t); o.stop(t + 0.5);
    }

    _noiseSrc(t, dur) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noise;
      n.start(t, Math.random() * 1.0, dur);
      return n;
    }

    _clap(t) {
      const c = this.ctx;
      const n = this._noiseSrc(t, 0.3);
      const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1500; f.Q.value = 0.9;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      for (const k of [0, 0.011, 0.022]) {
        g.gain.setValueAtTime(0.32, t + k);
        g.gain.exponentialRampToValueAtTime(0.05, t + k + 0.01);
      }
      g.gain.setValueAtTime(0.3, t + 0.033);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
      n.connect(f); f.connect(g); g.connect(this.master);
      const vs = c.createGain(); vs.gain.value = 0.5; g.connect(vs); vs.connect(this.verbIn);
    }

    _hat(t, vol, len) {
      const c = this.ctx;
      len = len || 0.045;
      const n = this._noiseSrc(t, len + 0.05);
      const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7500;
      const g = c.createGain(); this._env(g, t, 0.001, 0.22 * vol, len);
      n.connect(f); f.connect(g); g.connect(this.master);
    }

    _crash(t, vol) {
      const c = this.ctx;
      const n = this._noiseSrc(t, 1.9);
      const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 4500;
      const g = c.createGain(); this._env(g, t, 0.003, vol, 1.8);
      n.connect(f); f.connect(g); g.connect(this.master);
      const vs = c.createGain(); vs.gain.value = 0.6; g.connect(vs); vs.connect(this.verbIn);
    }

    // ---------------------------------------------------------- one-shot fx
    whoosh() {
      if (!this.ctx) return;
      const c = this.ctx, t = c.currentTime + 0.01;
      if (this._fx('whoosh', t)) return;
      const n = this._noiseSrc(t, 0.7);
      const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.4;
      f.frequency.setValueAtTime(350, t); f.frequency.exponentialRampToValueAtTime(5200, t + 0.45);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.13, t + 0.18);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
      n.connect(f); f.connect(g); g.connect(this.master);
      const vs = c.createGain(); vs.gain.value = 0.4; g.connect(vs); vs.connect(this.verbIn);
    }

    riser(dur) {
      if (!this.ctx) return;
      dur = dur || 2;
      const c = this.ctx, t = c.currentTime + 0.01;
      if (Math.abs(dur - 2.1) < 0.01 && this._fx('riser', t)) return;
      const n = this._noiseSrc(t, dur + 0.1);
      const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2;
      f.frequency.setValueAtTime(250, t); f.frequency.exponentialRampToValueAtTime(9000, t + dur);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.2, t + dur);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.08);
      n.connect(f); f.connect(g); g.connect(this.master);
      const o = c.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(880, t + dur);
      const of = c.createBiquadFilter(); of.type = 'lowpass'; of.frequency.value = 2400;
      const og = c.createGain();
      og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.05, t + dur);
      og.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.06);
      o.connect(of); of.connect(og); og.connect(this.master);
      o.start(t); o.stop(t + dur + 0.1);
    }

    impact() {
      if (!this.ctx) return;
      const c = this.ctx, t = c.currentTime + 0.01;
      if (this._fx('impact', t)) { this._duck(t); return; }
      this._kick(t, 1.2);
      this._crash(t, 0.32);
      const o = c.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(28, t + 1.2);
      const g = c.createGain(); this._env(g, t, 0.005, 0.7, 1.3);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 1.4);
      this._duck(t);
    }

    // short taste of the soundtrack for the settings page
    preview() {
      if (!this.ctx) return;
      const t = this.ctx.currentTime + 0.02;
      this.energy = 1;
      this._pad(PROG[0], t, 1.4);
      this._kick(t, 0.6);
      [81, 84, 88, 93].forEach((n, i) => this._bell(n, t + i * 0.12, 0.05));
    }

    sparkle() {
      if (!this.ctx) return;
      const t = this.ctx.currentTime + 0.01;
      if (this._fx('sparkle', t)) return;
      [88, 91, 95, 100].forEach((m, i) => this._bell(m, t + i * 0.07, 0.03));
    }

    // ---------------------------------------------------------- buffers
    _noiseBuffer(sec) {
      const c = this.ctx, len = Math.floor(c.sampleRate * sec);
      const b = c.createBuffer(1, len, c.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      return b;
    }

    _impulse(sec, decay) {
      const c = this.ctx, len = Math.floor(c.sampleRate * sec);
      const b = c.createBuffer(2, len, c.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = b.getChannelData(ch);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
      return b;
    }
  }

  window.AWMusic = Music;
})();

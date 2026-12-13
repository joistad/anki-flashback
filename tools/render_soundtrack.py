# Render the Flashback soundtrack loops + one-shot FX with the live engine (OfflineAudioContext),
# captured before the master compressor so playback through the live chain sounds the same.
import asyncio, subprocess, time, json, base64, struct, numpy as np, sys
from playwright.async_api import async_playwright
SR = 48000
JS = r"""async ([what, SR]) => {
  const BAR = 4 * 60 / 104, L = Math.round(8 * BAR * SR);
  function mk(len) {
    const oc = new OfflineAudioContext(2, len, SR);
    const m = new AWMusic({}); m.ctx = oc; m._setup();
    m.master.disconnect(); m.master.gain.value = 1; m.master.connect(oc.destination);
    return [oc, m];
  }
  let oc, m, keep;
  if (what.startsWith('loop')) {
    const E = +what.slice(4);
    [oc, m] = mk(3 * L + SR);
    m.energy = m.pending = E;
    const s16 = m.spb / 4; let t = 0, step = 0;
    while (step < 16 * 24) { m._playStep(step, t, s16); t += s16; step++; }
    keep = [L, 2 * L];                    // middle cycle: tails from the cycle before wrap in
  } else {
    [oc, m] = mk(SR * 7);
    if (what === 'riser') m.riser(2.1); else m[what]();
    keep = [0, SR * 7];
  }
  const buf = await oc.startRendering();
  const out = [];
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch).slice(keep[0], keep[1]);
    const u8 = new Uint8Array(d.buffer); let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    out.push(btoa(s));
  }
  return out;
}"""
async def main():
    srv = subprocess.Popen(['python3','-m','http.server','8769'], cwd='/home/claude/demo', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(.8)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome')
        pg = await b.new_page(); await pg.goto('http://127.0.0.1:8769/index.html'); await pg.wait_for_timeout(1000)
        res = {}
        for w in ['loop0','loop1','loop2','loop3','whoosh','riser','impact','sparkle']:
            chs = await pg.evaluate(JS, [w, SR])
            res[w] = np.stack([np.frombuffer(base64.b64decode(c), dtype=np.float32) for c in chs])
            print(w, res[w].shape, 'peak %.3f' % np.abs(res[w]).max(), flush=True)
        await b.close()
    srv.terminate()
    np.savez('/home/claude/render/raw.npz', **res)
asyncio.run(main())

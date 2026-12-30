/* Screenshot every recap slide at a short laptop size and a desktop size.
 *   python3 build.py && node migaku/test-slides.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const puppeteer = require(process.env.PUPPETEER_CORE || '/tmp/fb-test/node_modules/puppeteer-core');

const EXT = path.resolve(__dirname, '..', 'dist', 'migaku-extension');
const OUT = process.env.SLIDE_SHOTS || '/tmp/flashback-slides';
const SIZES = [[1024, 576], [1920, 1080]];

async function extensionId(browser) {
  for (let i = 0; i < 20; i++) {
    for (const target of browser.targets()) {
      const match = target.url().match(/^chrome-extension:\/\/([a-p]+)\//);
      if (match) return match[1];
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('Extension did not load');
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || '/tmp/cft/chrome-linux64/chrome',
    headless: false,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--no-sandbox', `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  try {
    const page = await browser.newPage();
    await page.goto('about:blank');
    const id = await extensionId(browser);
    for (const [width, height] of SIZES) {
      await page.setViewport({ width, height });
      await page.goto(`chrome-extension://${id}/player.html?sample=1`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.AW && window.AW.slides && window.AW.slides.length > 1, { timeout: 15000 });
      const slides = await page.evaluate(() => window.AW.slides);
      for (let i = 0; i < slides.length; i++) {
        await page.evaluate((index) => { window.AW.go(index); window.AW.pause(false); }, i);
        await new Promise((resolve) => setTimeout(resolve, slides[i] === 'arch' ? 2800 : 1100));
        const file = path.join(OUT, `${width}x${height}-${String(i).padStart(2, '0')}-${slides[i]}.png`);
        await page.screenshot({ path: file });
        const clip = await page.evaluate(() => {
          const shot = document.querySelector('.slide:not(.leaving) .shot');
          const progress = document.getElementById('progress');
          if (!shot || !progress) return null;
          const a = shot.getBoundingClientRect();
          const b = progress.getBoundingClientRect();
          return { top: Math.round(a.top), progressBottom: Math.round(b.bottom), height: Math.round(a.height), vh: innerHeight };
        });
        if (clip && clip.top < clip.progressBottom - 1) {
          throw new Error(`${slides[i]} card overlaps the progress bar at ${width}x${height}: ${JSON.stringify(clip)}`);
        }
        if (clip && clip.height > clip.vh * 0.62) {
          throw new Error(`${slides[i]} card is taller than 60vh at ${width}x${height}: ${JSON.stringify(clip)}`);
        }
      }
    }
    console.log('ok slide screenshots', OUT);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});

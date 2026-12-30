/* Screenshot every recap slide at a short laptop size.
 *   python3 build.py && node migaku/test-slides.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const puppeteer = require(process.env.PUPPETEER_CORE || '/tmp/fb-test/node_modules/puppeteer-core');

const EXT = path.resolve(__dirname, '..', 'dist', 'migaku-extension');
const OUT = process.env.SLIDE_SHOTS || '/tmp/flashback-slides';
const WIDTH = 1024;
const HEIGHT = 576;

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
    await page.evaluateOnNewDocument(() => {
      try { localStorage.setItem('flashback-lite', 'on'); } catch (e) { /* */ }
    });
    await page.setViewport({ width: WIDTH, height: HEIGHT });
    await page.goto('about:blank');
    const id = await extensionId(browser);
    await page.goto(`chrome-extension://${id}/player.html?fixture=retest`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.AW && window.AW.slides && window.AW.slides.length > 1, { timeout: 15000 });
    const slides = await page.evaluate(() => window.AW.slides);
    const lite = await page.evaluate(() => document.body.classList.contains('lite'));
    if (!lite) throw new Error('Lite mode was not on for the retest fixture');
    if (!slides.includes('glowup') || !slides.includes('langs') || !slides.includes('wall')) {
      throw new Error('Retest fixture is missing slides: ' + slides.join(','));
    }
    for (let i = 0; i < slides.length; i++) {
      await page.evaluate((index) => { window.AW.go(index); window.AW.pause(true); }, i);
      await new Promise((resolve) => setTimeout(resolve, slides[i] === 'arch' ? 400 : 700));
      const file = path.join(OUT, `${WIDTH}x${HEIGHT}-${String(i).padStart(2, '0')}-${slides[i]}.png`);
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
        throw new Error(`${slides[i]} card overlaps the progress bar: ${JSON.stringify(clip)}`);
      }
      if (clip && clip.height > clip.vh * 0.62) {
        throw new Error(`${slides[i]} card is taller than 60vh: ${JSON.stringify(clip)}`);
      }
      if (slides[i] === 'arch') {
        const revealed = await page.evaluate(() => !!document.querySelector('.slide:not(.leaving) .wrap.reveal'));
        if (!revealed) throw new Error('Lite mode left the personality slide on the lead-in');
      }
      if (slides[i] === 'langs') {
        const bars = await page.evaluate(() => Array.from(document.querySelectorAll('.slide:not(.leaving) .row')).map((row) => {
          const fill = row.querySelector('.fill').getBoundingClientRect();
          const num = row.querySelector('.num').getBoundingClientRect();
          const name = row.querySelector('.lbl b').getBoundingClientRect();
          const hours = row.querySelector('.lbl small').getBoundingClientRect();
          return {
            name: row.querySelector('.lbl b').textContent,
            num: row.querySelector('.num').textContent,
            inbar: row.querySelector('.num').classList.contains('inbar'),
            numRight: Math.round(num.right),
            fillRight: Math.round(fill.right),
            gap: Math.round(hours.top - name.bottom),
          };
        }));
        const japanese = bars.find((bar) => /Japanese/.test(bar.name));
        if (!japanese || !japanese.inbar || japanese.numRight > japanese.fillRight + 1) {
          throw new Error('Japanese count is not inside its bar: ' + JSON.stringify(japanese));
        }
        if (bars.some((bar) => bar.gap < 3)) throw new Error('Language name touches the hours text: ' + JSON.stringify(bars));
      }
      if (slides[i] === 'decks') {
        const overflow = await page.evaluate(() => Array.from(document.querySelectorAll('.slide:not(.leaving) .row')).map((row) => {
          const fill = row.querySelector('.fill').getBoundingClientRect();
          const label = row.querySelector('.lbl').getBoundingClientRect();
          return { name: row.querySelector('.lbl b').textContent.trim(), labelRight: Math.round(label.right), fillRight: Math.round(fill.right) };
        }).filter((row) => row.labelRight > row.fillRight + 1));
        if (overflow.length) throw new Error('Deck label extends past its bar: ' + JSON.stringify(overflow));
      }
      if (slides[i] === 'wall') {
        const wall = await page.evaluate(() => {
          const msg = document.querySelector('.slide:not(.leaving) .wallmsg').getBoundingClientRect();
          const cards = Array.from(document.querySelectorAll('.slide:not(.leaving) .wall .shot')).map((shot) => {
            const box = shot.getBoundingClientRect();
            const deck = shot.querySelector('.deckname');
            const root = shot.querySelector('.host') && shot.querySelector('.host').shadowRoot;
            const sent = root && root.querySelector('.mgk-sent');
            const sentBox = sent && sent.getBoundingClientRect();
            const deckBox = deck && deck.getBoundingClientRect();
            const cx = box.left + box.width / 2, cy = box.top + box.height / 2;
            return {
              text: sent ? sent.textContent : '',
              covered: cx > msg.left && cx < msg.right && cy > msg.top && cy < msg.bottom,
              cut: !!(sentBox && deckBox && sentBox.bottom > deckBox.top + 1),
            };
          });
          return {
            covered: cards.filter((card) => card.covered).length,
            cut: cards.filter((card) => card.cut).map((card) => card.text),
            spanish: cards.some((card) => /Habla en serio/.test(card.text)),
            french: cards.some((card) => /meute/.test(card.text)),
          };
        });
        if (wall.covered) throw new Error('Wall heading covers cards: ' + JSON.stringify(wall));
        if (wall.cut.length) throw new Error('Wall sentence meets the deck strip: ' + JSON.stringify(wall.cut));
        if (!wall.spanish || !wall.french) throw new Error('Wall is missing the long Spanish or French sentence: ' + JSON.stringify(wall));
      }
      if (slides[i] === 'acc') {
        const overlap = await page.evaluate(() => {
          const bubbles = Array.from(document.querySelectorAll('.slide:not(.leaving) .bub')).map((el) => {
            const box = el.getBoundingClientRect();
            return { text: el.textContent.replace(/\s+/g, ' ').trim(), x: box.left + box.width / 2, y: box.top + box.height / 2, r: box.width / 2 };
          });
          const hits = [];
          for (let a = 0; a < bubbles.length; a++) {
            for (let b = a + 1; b < bubbles.length; b++) {
              const dx = bubbles[a].x - bubbles[b].x, dy = bubbles[a].y - bubbles[b].y;
              if (Math.hypot(dx, dy) < bubbles[a].r + bubbles[b].r - 1) hits.push([bubbles[a].text, bubbles[b].text]);
            }
          }
          return { bubbles: bubbles.map((bubble) => bubble.text), hits };
        });
        if (overlap.hits.length) throw new Error('Recall bubbles overlap: ' + JSON.stringify(overlap));
      }
      if (slides[i] === 'nemesis' || slides[i] === 'glowup') {
        const html = await page.evaluate((id) => {
          const data = window.AW_DATA || {};
          const card = data.cards && data.cards[id];
          return card ? { q: card.q, a: card.a } : null;
        }, slides[i]);
        const text = html ? html.q + '\n' + html.a : '';
        if (text.includes('&lt;strong&gt;')) throw new Error('Academy sentence still shows literal tags');
        if (text.includes('<strong>') === false && /建议|设备/.test(text)) throw new Error('Academy emphasis was lost: ' + text.slice(0, 240));
        if (slides[i] === 'nemesis' && html && html.q === html.a) throw new Error('Nemesis question and answer are identical');
        if (slides[i] === 'nemesis' && html && !/Failed \d+×/.test(html.a)) throw new Error('Nemesis answer is missing the fail count: ' + html.a);
      }
    }
    console.log('ok slide screenshots', OUT, slides.join(','));
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});

# Flashback ✦ Your year in Anki

[![Support on Ko-fi](https://img.shields.io/badge/Ko--fi-buy%20me%20a%20coffee-ff5e5b?logo=ko-fi&logoColor=white)](https://ko-fi.com/joistad)

An animated, story-style recap of your year in Anki, in the spirit of the year-end "Wrapped" from music apps. It's built from your own review history and **your real cards**, and set to an original soundtrack that's generated live.

![Flashback in motion](docs/flashback.webp)

Once a year, on a date you choose (1 December by default), a banner appears on Anki's home screen: **"Your Flashback for 2026 is ready."** Click it and your year plays out across 15 full-screen slides.

<sub>All screenshots use a made-up sample collection.</sub>

## What's in it

- **The big numbers:** total reviews with cards raining down, hours studied, and your stack of reviews measured against real landmarks.
- **A calendar of every study day**, with your longest streak glowing.
- **Your biggest day**, which lands with a screen-shake.
- **When you study:** a 24-hour clock that names your type (Night Owl, Early Bird and others).
- **Top decks** as a race, and the year month by month.
- **Your real cards**, rendered with each note type's own styling and images:
  - a scrolling 3D wall of them
  - the first new card of your year
  - your **nemesis**: the card you pressed Again on most, stamped *AGAIN ×N*
  - the **glow-up** card you used to fail and now know on a long interval
- **Recall** and which answer buttons you pressed.
- **Your Anki personality**, revealed like a tarot card.
- **A summary poster**, plus a 1080×1920 image you can save and share.
- **Music:** an original synthwave track made live with Web Audio, with no audio files. It builds in intensity through the year, and the visuals pulse on its beat.

| | | |
|---|---|---|
| ![Intro](docs/intro.jpg) | ![Reviews](docs/reviews.jpg) | ![Calendar](docs/calendar.jpg) |
| ![Card wall](docs/card-wall.jpg) | ![Nemesis](docs/nemesis.jpg) | ![Hours](docs/hours.jpg) |
| ![Top decks](docs/decks.jpg) | ![Personality](docs/personality.jpg) | ![Summary](docs/summary.jpg) |

### On your home screen, and the setup page

![Home screen banner](docs/home-banner.jpg)

<img src="docs/setup.jpg" width="360" alt="Setup page"> <img src="docs/share-image.jpg" width="270" alt="Share image">

## Install

- **From AnkiWeb:** Tools → Add-ons → Get Add-ons, then paste the code from the AnkiWeb page. *(Link added once it's published.)*
- **From a file:** download `Flashback.ankiaddon` from [Releases](../../releases) and double-click it, or use Tools → Add-ons → Install from file…

Then restart Anki. The first time, Flashback asks when it should unlock each year. Open it any time from **Tools → Flashback ✦**.

**Controls:** click the right or left side (or press → ←) to move, click a segment of the progress bar to jump, use the pause button, Space or hold the mouse to pause, M to mute, F for fullscreen, Esc to close.

## The personalities

You get the one you match most strongly. If you match none, you get the last one.

| | Personality | What earns it |
|---|---|---|
| 🛡️ | The Unbreakable | Studied on at least 80% of days |
| 🦉 | The Night Owl | At least 30% of reviews between 22:00 and 04:00 |
| 🌅 | The Early Bird | At least 25% of reviews between 04:00 and 08:00 |
| ⚙️ | The Grinder | 250+ reviews per day you studied |
| 🧺 | The Collector | 800+ new cards, making up at least 8% of all reviews |
| 🎯 | The Sharpshooter | Recall of 92% or higher |
| ⚡ | The Sprinter | Studied on less than 60% of days, but the biggest day was at least 4× a normal day |
| 🧭 | The Explorer | 6+ decks with at least 100 reviews each |
| 🏃 | The Marathoner | 40,000+ reviews |
| 📚 | The Steady Scholar | The fallback |

## Privacy

Everything runs locally inside Anki. Nothing is uploaded or sent anywhere. Card snapshots show your cards' HTML and styling but don't run their scripts.

## Compatibility

Tested on Anki 26.11. It should work on 2.1.55 and later. A note type that builds its content with JavaScript may show its raw fields in the snapshots, because scripts don't run there.

## Support

Found a bug or have an idea? [Open an issue](../../issues).

If Flashback made you smile, you can [buy me a coffee on Ko-fi](https://ko-fi.com/joistad) ☕

## Flashback for Migaku Memory

The same recap, driven by Migaku Memory’s local study database instead of Anki’s review log. It runs inside your existing `study.migaku.com` tab, because Migaku allows only one open tab.

![Migaku sample intro](docs/migaku/intro.jpg)

<sub>These screenshots use the built-in sample collection, not a real Migaku account.</sub>

| | | |
|---|---|---|
| ![Calendar](docs/migaku/calendar.jpg) | ![Languages](docs/migaku/langs.jpg) | ![Nemesis](docs/migaku/nemesis.jpg) |
| ![Card wall](docs/migaku/wall.jpg) | ![Glow-up](docs/migaku/glowup.jpg) | ![Summary](docs/migaku/summary.jpg) |

### Install the Chrome extension

1. Run `python build.py`. That writes `Flashback.ankiaddon`, `Flashback-Migaku.zip`, and `Flashback-Migaku.user.js`.
2. Unzip `Flashback-Migaku.zip`, or use the unpacked folder `dist/migaku-extension`.
3. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and choose that folder.
4. Open [study.migaku.com](https://study.migaku.com), sign in, and let Memory finish syncing.
5. Click the banner at the bottom of the page, or the Flashback extension button. Pick a year in the popup. The default is the current year.

The recap opens as a full-screen overlay in the same tab. Esc or the close button returns you to Migaku.

**Sample data:** in the extension popup, click **Play sample data**. You can also open `dist/migaku-extension/player.html?sample=1` after building, with a local server, to watch the sample recap without signing in.

### Userscript

Install `Flashback-Migaku.user.js` in Tampermonkey or Violentmonkey, then open study.migaku.com. The banner works the same way. The userscript carries the player, fonts, and SQLite reader inside the script. If the pre-rendered soundtrack cannot load from the script, the music falls back to live synthesis.

### What it reads

Flashback only reads. On study.migaku.com, Migaku’s sql.js worker keeps the review database in IndexedDB: database `srs` (or `srs_<instanceId>`), object store `data`, record `{ path, data }`, where `data` is gzip-compressed SQLite and `path` is `core.db` or `core_<uid>.db`. Flashback opens that database read-only and never creates it. It never writes the database, never calls Migaku sync, and never uploads anything.

The extension popup has **Download diagnostics**. That saves a JSON file of database names, store names, key names, value types and sizes, OPFS file names, and, if the SQLite file is found, table names, column names, and row counts. It also includes a **Review audit**: counts by `review.type`, duration buckets, reviews on the card’s creation day versus later, reviews-per-card histogram, cards with zero counted reviews, burst shares, per-deck and per-month totals before and after the counting rule, deleted card and deck counts, and min/max or distinct counts for each `review` and `card` column. The audit has no card text. Diagnostics also list each card type’s language, field names and roles, and for each field the share of that type’s cards where the field is non-empty plus the average length. Those counts include no field values. Course fields are encoded and not read. `courseBlobShape` reports that, plus card counts.

If a table or column is missing, Flashback says so instead of guessing. The column mapping below matches Migaku’s current client bundle and the public exporters.

### How the stats map

| Flashback slide | Anki source | Migaku source |
|---|---|---|
| Total reviews | `revlog` rows with a button press | A `review` row counts only when `del = 0`, `type` is 0 (Learn), 1 (Fail), or 2 (Pass), and `duration` is at least 1 second. |
| Time studied | `revlog.time` in milliseconds | `review.duration` in seconds. The study screen stores elapsed seconds, with a minimum of 1. The time slide is skipped if the year has under a minute. |
| Calendar, streak, biggest day | Review timestamps, shifted by Anki’s rollover hour | `review.day`, days since 1 January 2020. Migaku’s study day already rolls over at 04:00. |
| Hour of day | Review timestamp | `review.id`, treated as epoch milliseconds. |
| Top decks | Deck of each reviewed card | `card.deckId` → `deck.name`. If two decks share a name, the label adds the language, for example `Mining · German`. A parent path is kept when the name contains `::`. |
| Languages | — | Extra race slide only when more than one language was studied. Names come from Migaku’s language codes. A single-language recap skips that slide, and the summary does not add a languages section. |
| Month by month | Review dates | Same, from `review.day`. |
| New cards and first card | First-ever review of the card falls in the year | First review of that `cardId` falls in the year. If the log has no earlier history, learn reviews (`type = 0`) are used. |
| Card wall, nemesis, glow-up | Rendered Anki cards | Card fields: `primaryField`, `secondaryField`, then `fields` split on the unit separator. Academy course cards use the plain word, reading, and sentence. Encoded course fields are left unread. Nemesis is the card with the most Fail reviews (at least 3). Glow-up is a card failed at least 3 times this year whose current `interval` is 21 days or more. |
| Recall and buttons | Again / Hard / Good / Easy | Fail / Pass / New. Recall is Pass ÷ (Pass + Fail). Learn reviews are shown, and they are left out of the recall percentage. |
| Personality, summary, share image | Same rules | Same rules. Copy says Migaku, and the fail button is labelled Fail. |
| Hours on the deck race | Sum of review time | Sum of `review.duration`. |

Card text is cleaned before it is shown. The current study.migaku.com bundle supports these study languages:

| Code | Language | How a card renders |
|---|---|---|
| `ja` | Japanese | Kana furigana as ruby when the reading differs from the word. Example: `好[す;o]き` → 好き with す above 好. |
| `zh` | Mandarin | Tone-marked pinyin as ruby. Example: `法语[fa3 yu3;其他专名]` → 法语 with fǎ yǔ. |
| `yue` | Cantonese | Numeric jyutping as ruby. Example: `早晨[zou2 san4;n]` keeps `zou2 san4`. |
| `ko` | Korean | Word only. `신말[$:nng]`, `이다[이다:v::$:]`, and `예쁘다:a::$:` all become the plain word. |
| `es` | Spanish | Surface word only. `resucitar[resucitar,v.]` → resucitar. |
| `fr` | French | Surface word only. Lemma and part of speech are dropped. |
| `de` | German | Surface word only. |
| `it` | Italian | Surface word only. |
| `pt` | Portuguese | Surface word only. |
| `en` | English | Surface word only. |
| `vi` | Vietnamese | Surface word only, including tone marks that belong to the word itself. |

The bundle parser reads `word[syntax]`, and a leading `!` inside the brackets forces the reading. Inside the brackets, `;` separates a reading from the part of speech, `,` separates a lemma from the part of speech, and `$:` marks a part-of-speech tag with no reading. Korean also uses `word:pos::$:`. Dictionary definitions drop `【headword】`, a repeated reading, and star ratings, so `【法语】fǎ yǔ ★★★★ 1. French (language)` becomes `French (language)`.

None of these study languages is right-to-left. Cards still set `dir` from the language, and the card font stack falls back to Japanese, Simplified Chinese, Traditional Chinese, and Korean faces.

Card images are shown only when the field is an `http`, `data`, or `blob` URL. Migaku often stores images as `r2://` media paths. Those files are not in the SQLite database, and Flashback does not fetch them, so a card with no loadable image has no image area. Audio is left out, same as the Anki recap.

`node migaku/test-syntax.js` checks the syntax examples for every supported language.

`node migaku/test-extension.js` loads the built extension in Chrome, writes a gzip SQLite fixture into a fake `study.migaku.com` IndexedDB, clicks the banner, and checks that the real-data recap renders. It needs `puppeteer-core`. Set `CHROME` to a Chrome for Testing binary when branded Chrome ignores `--load-extension`.

### What a review row is

Migaku’s client defines only three review types: `0` Learn, `1` Fail, and `2` Pass. The study screen writes a row through `Scheduler.reviewCardId` when you answer a card. It stores the elapsed time in seconds and never stores less than 1. Adding a card, resetting cards, and importing from Anki insert card rows. They do not insert review rows. Sync can download review rows that were answered on another device; those are still study answers.

Flashback counts a review only when `del = 0`, the type is Learn, Fail, or Pass, and `duration` is at least 1. Deleted rows, unknown types, and rows with no recorded answer time are left out. Reviews of premade Academy decks count, because those rows are answers too. Run **Download diagnostics** and read `reviewAudit` to see the raw counts beside the filtered counts.

## Building

```
python build.py   # Flashback.ankiaddon, plus the Migaku extension zip and userscript
```

`python build.py` still builds the Anki add-on from `flashback/`. Set `FLASHBACK_SKIP_MIGAKU=1` if you only want the `.ankiaddon`.

The Migaku package bundles sql.js (MIT) to read the SQLite file in the browser.

MIT licensed. The bundled fonts (Unbounded, Inter) are under the SIL Open Font License.

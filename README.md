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

## Building

```
python build.py   # writes Flashback.ankiaddon from flashback/
```

MIT licensed. The bundled fonts (Unbounded, Inter) are under the SIL Open Font License.

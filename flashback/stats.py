"""Crunches a year of review history into the data the Flashback player needs.

Everything here takes a Collection and runs fine on a background thread.
"""

from __future__ import annotations

import datetime as dt
import random
import re
from collections import Counter
from typing import Any

PLAY_RE = re.compile(r"\[anki:play:[^\]]*\]")
SOUND_RE = re.compile(r"\[sound:[^\]]*\]")
SCRIPT_RE = re.compile(r"<script\b[^>]*>.*?</script>", re.S | re.I)
IMG_RE = re.compile(r"<img\b", re.I)
TAG_RE = re.compile(r"<[^>]+>")
# selectors that target the page in the reviewer; inside our shadow root they
# need to target the card wrapper instead
PAGE_SEL_RE = re.compile(r"(?<![\w.#\-])(html|body)(?![\w\-])")
MAX_CARD_HTML = 80_000
WALL_SIZE = 18


# ---------------------------------------------------------------- helpers

def rollover_hour(col) -> int:
    try:
        v = col.get_config("rollover", 4)
        return int(v) if v is not None else 4
    except Exception:
        return 4


def year_range_ms(year: int, rollover: int) -> tuple[int, int]:
    start = dt.datetime(year, 1, 1) + dt.timedelta(hours=rollover)
    end = dt.datetime(year + 1, 1, 1) + dt.timedelta(hours=rollover)
    return int(start.timestamp() * 1000), int(end.timestamp() * 1000)


def anki_today(rollover: int) -> dt.date:
    return (dt.datetime.now() - dt.timedelta(hours=rollover)).date()


def years_with_reviews(col) -> list[int]:
    ro = rollover_hour(col)
    row = col.db.first("select min(id), max(id) from revlog where ease > 0")
    if not row or row[0] is None:
        return []
    lo = dt.datetime.fromtimestamp(row[0] / 1000).year
    hi = dt.datetime.fromtimestamp(row[1] / 1000).year
    years = []
    for y in range(hi, lo - 1, -1):
        s, e = year_range_ms(y, ro)
        if col.db.scalar(
            "select 1 from revlog where id >= ? and id < ? and ease > 0 limit 1", s, e
        ):
            years.append(y)
    return years


def has_reviews(col, year: int) -> bool:
    s, e = year_range_ms(year, rollover_hour(col))
    return bool(
        col.db.scalar(
            "select 1 from revlog where id >= ? and id < ? and ease > 0 limit 1", s, e
        )
    )


def _deck_name(col, did: int, cache: dict) -> str:
    if did in cache:
        return cache[did]
    try:
        name = col.decks.name(did)
    except Exception:
        name = "(deleted deck)"
    cache[did] = name
    return name


def _clean_html(col, html: str) -> str:
    html = PLAY_RE.sub("", html)
    html = SOUND_RE.sub("", html)
    html = SCRIPT_RE.sub("", html)
    try:
        html = col.media.escape_media_filenames(html)
    except Exception:
        pass
    return html


def _visible_len(html: str) -> int:
    return len(TAG_RE.sub("", html).strip())


def render_card(col, cid: int, deck_cache: dict) -> dict | None:
    """Render a card the way the reviewer would, minus audio and scripts."""
    try:
        card = col.get_card(cid)
        out = card.render_output()
    except Exception:
        return None
    q = _clean_html(col, out.question_text)
    a = _clean_html(col, out.answer_text)
    if len(q) + len(a) > MAX_CARD_HTML:
        return None
    css = PAGE_SEL_RE.sub(".aw-body", out.css or "").replace(":root", ":host")
    did = card.odid or card.did
    return {
        "cid": cid,
        "q": q,
        "a": a,
        "css": css,
        "ord": card.ord,
        "deck": _deck_name(col, did, deck_cache),
        "ivl": card.ivl,
        "lapses": card.lapses,
        "reps": card.reps,
    }


def _fmt_date(d: dt.date) -> str:
    return d.isoformat()


def _study_days(col, ro: int, today: dt.date) -> set[dt.date]:
    """Every day (in Anki's day, i.e. shifted by the rollover hour) with at least one review."""
    try:
        rows = col.db.list(
            "select distinct date(id / 1000 - ?, 'unixepoch', 'localtime') "
            "from revlog where ease > 0",
            ro * 3600,
        )
        return {dt.date.fromisoformat(r) for r in rows if r}
    except Exception:
        shift = dt.timedelta(hours=ro)
        return {
            (dt.datetime.fromtimestamp(i / 1000) - shift).date()
            for i in col.db.list("select id from revlog where ease > 0")
        }


# ---------------------------------------------------------------- main

def compute(col, year: int, today: dt.date | None = None) -> dict[str, Any]:
    ro = rollover_hour(col)
    today = today or anki_today(ro)
    start_ms, end_ms = year_range_ms(year, ro)
    jan1 = dt.date(year, 1, 1)
    dec31 = dt.date(year, 12, 31)
    n_days = (dec31 - jan1).days + 1
    last_day = min(today, dec31)
    days_elapsed = max(1, (last_day - jan1).days + 1)
    shift = dt.timedelta(hours=ro)

    rows = col.db.all(
        "select id, cid, ease, time, type from revlog "
        "where id >= ? and id < ? and ease > 0 order by id",
        start_ms,
        end_ms,
    )

    base: dict[str, Any] = {
        "year": year,
        "rangeStart": _fmt_date(jan1),
        "rangeEnd": _fmt_date(last_day),
        "partial": last_day < dec31,
        "today": _fmt_date(today),
        "nDays": n_days,
        "daysElapsed": days_elapsed,
        "jan1Weekday": jan1.weekday(),
    }
    if not rows:
        base["empty"] = True
        return base

    card_deck = {
        cid: (odid or did)
        for cid, did, odid in col.db.all("select id, did, odid from cards")
    }

    daily = [0] * n_days
    hours = [0] * 24
    weekdays = [0] * 7
    months = [0] * 12
    buttons = [0, 0, 0, 0]
    total_ms = 0
    review_n = review_pass = 0
    per_card: Counter = Counter()
    again_card: Counter = Counter()
    deck_cnt: Counter = Counter()
    deck_ms: Counter = Counter()

    for rid, cid, ease, ms, rtype in rows:
        when = dt.datetime.fromtimestamp(rid / 1000)
        day = (when - shift).date()
        idx = (day - jan1).days
        if 0 <= idx < n_days:
            daily[idx] += 1
        hours[when.hour] += 1
        weekdays[day.weekday()] += 1
        months[day.month - 1] += 1
        e = min(max(int(ease), 1), 4)
        buttons[e - 1] += 1
        ms = max(0, int(ms or 0))
        total_ms += ms
        per_card[cid] += 1
        if e == 1:
            again_card[cid] += 1
        if rtype == 1:
            review_n += 1
            if e > 1:
                review_pass += 1
        did = card_deck.get(cid)
        if did is not None:
            deck_cnt[did] += 1
            deck_ms[did] += ms

    total = len(rows)
    for i in range(days_elapsed, n_days):
        daily[i] = -1  # future

    # streaks: a streak counts if it touches this year, but its full length is shown,
    # including days before 1 Jan (and after 31 Dec, up to today, for a finished year)
    days = _study_days(col, ro, today)
    days.update(jan1 + dt.timedelta(days=k) for k in range(days_elapsed) if daily[k] > 0)
    one = dt.timedelta(days=1)

    def run_around(d: dt.date) -> tuple[dt.date, dt.date]:
        a = b = d
        while a - one in days:
            a -= one
        while b + one in days and b + one <= today:
            b += one
        return a, b

    longest = 0
    best: tuple[dt.date, dt.date] | None = None
    k = 0
    while k < days_elapsed:
        if daily[k] > 0:
            a, b = run_around(jan1 + dt.timedelta(days=k))
            n = (b - a).days + 1
            if n > longest:
                longest, best = n, (a, b)
            k = (b - jan1).days + 1
        else:
            k += 1
    current = 0
    anchor = today if today in days else today - one  # today not studied yet doesn't break a streak
    if anchor in days:
        a, b = run_around(anchor)
        if a <= dec31 and b >= jan1:
            current = (b - a).days + 1
    if best:
        a, b = best
        streak = {
            "longest": longest,
            "start": _fmt_date(a),
            "end": _fmt_date(b),
            "startIdx": max(0, (a - jan1).days),
            "endIdx": min(days_elapsed - 1, (b - jan1).days),
            "startsBefore": a < jan1,
            "endsAfter": b > dec31,
            "current": current,
        }
    else:
        streak = {"longest": 0, "start": None, "end": None, "startIdx": None, "endIdx": None, "current": current}

    days_studied = sum(1 for v in daily if v > 0)
    busiest_idx = max(range(n_days), key=lambda k: daily[k])
    busiest = {
        "date": _fmt_date(jan1 + dt.timedelta(days=busiest_idx)),
        "idx": busiest_idx,
        "count": daily[busiest_idx],
    }

    deck_cache: dict = {}
    decks = []
    for did, n in deck_cnt.most_common(6):
        decks.append(
            {
                "name": _deck_name(col, did, deck_cache),
                "reviews": n,
                "seconds": round(deck_ms[did] / 1000),
            }
        )
    decks_active = sum(1 for n in deck_cnt.values() if n >= 100)

    # new cards: first-ever review of the card falls inside this year
    new_rows = col.db.all(
        "select cid, min(id) as first from revlog where ease > 0 group by cid "
        "having first >= ? and first < ? order by first",
        start_ms,
        end_ms,
    )
    new_cards = len(new_rows)

    prev_s, prev_e = year_range_ms(year - 1, ro)
    prev_reviews = col.db.scalar(
        "select count() from revlog where id >= ? and id < ? and ease > 0",
        prev_s,
        prev_e,
    ) or 0

    # ---- the cards
    existing = set(card_deck.keys())
    cards: dict[str, Any] = {}

    first = None
    first_was_new = False
    for cid, first_id in new_rows:
        if cid in existing:
            first = (cid, first_id)
            first_was_new = True
            break
    if first is None:
        for rid, cid, *_ in rows:
            if cid in existing:
                first = (cid, rid)
                break
    if first:
        r = render_card(col, first[0], deck_cache)
        if r:
            d = (dt.datetime.fromtimestamp(first[1] / 1000) - shift).date()
            r["date"] = _fmt_date(d)
            r["wasNew"] = first_was_new
            cards["first"] = r

    nemesis_cid = None
    for cid, n in again_card.most_common(10):
        if cid in existing and n >= 3:
            r = render_card(col, cid, deck_cache)
            if r:
                r["again"] = n
                r["reviews"] = per_card[cid]
                cards["nemesis"] = r
                nemesis_cid = cid
                break

    # glow-up: lots of Again this year, but now well known
    strugglers = [cid for cid, n in again_card.items() if n >= 3 and cid in existing]
    if strugglers:
        best = None
        for chunk_start in range(0, len(strugglers), 500):
            chunk = strugglers[chunk_start : chunk_start + 500]
            q = ",".join(str(int(c)) for c in chunk)
            for cid, ivl, queue in col.db.all(
                f"select id, ivl, queue from cards where id in ({q})"
            ):
                if queue != 2 or ivl < 21:
                    continue
                score = again_card[cid] * (ivl ** 0.5) * (0.6 if cid == nemesis_cid else 1)
                if best is None or score > best[0]:
                    best = (score, cid)
        if best:
            r = render_card(col, best[1], deck_cache)
            if r:
                r["again"] = again_card[best[1]]
                cards["glowup"] = r

    # the wall: a varied sample of real cards, image-rich ones first
    seen = [cid for cid in per_card if cid in existing]
    rng = random.Random(year * 7919 + len(seen))
    sample = rng.sample(seen, min(len(seen), 60))
    wall = []
    for cid in sample:
        r = render_card(col, cid, deck_cache)
        if not r:
            continue
        q_img = bool(IMG_RE.search(r["q"]))
        a_img = bool(IMG_RE.search(r["a"]))
        side = "a" if (a_img and not q_img) or _visible_len(r["q"]) == 0 else "q"
        html = r[side]
        if _visible_len(html) == 0 and not IMG_RE.search(html):
            continue
        score = (2 if (q_img or a_img) else 0) + rng.random()
        wall.append((score, {"html": html, "css": r["css"], "ord": r["ord"], "deck": r["deck"]}))
        if len(wall) >= 40:
            break
    wall.sort(key=lambda x: -x[0])
    cards["wall"] = [w for _, w in wall[:WALL_SIZE]]
    rng.shuffle(cards["wall"])

    seconds = total_ms / 1000
    base.update(
        {
            "empty": False,
            "totals": {
                "reviews": total,
                "seconds": round(seconds),
                "daysStudied": days_studied,
                "newCards": new_cards,
                "uniqueCards": len(per_card),
                "retention": (review_pass / review_n) if review_n >= 20 else None,
                "passRate": 1 - buttons[0] / total,
                "avgPerDay": total / days_elapsed,
                "avgPerStudyDay": total / max(1, days_studied),
                "prevYearReviews": prev_reviews,
                "decksActive": decks_active,
            },
            "daily": daily,
            "hours": hours,
            "weekdays": weekdays,
            "months": months,
            "buttons": buttons,
            "streak": streak,
            "busiest": busiest,
            "decks": decks,
            "cards": cards,
        }
    )
    return base

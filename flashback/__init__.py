"""Flashback — your year in Anki, with music.

Shows a banner on the deck list once your chosen unlock date arrives, then
plays an animated, story-style recap of your year built from your review log
and your real cards.
"""

from __future__ import annotations

import base64
import calendar
import datetime as dt
import json
import os
from typing import Any

from aqt import gui_hooks, mw
from aqt.qt import (
    QDialog,
    QFileDialog,
    QInputDialog,
    QMenu,
    Qt,
    QTimer,
    QVBoxLayout,
)
from aqt.utils import openLink, showWarning, tooltip
from aqt.webview import AnkiWebView

from . import stats

ADDON = mw.addonManager.addonFromModule(__name__)
mw.addonManager.setWebExports(__name__, r"web/.*\.(css|js|woff2|png|svg|ogg)$")
WEB = f"/_addons/{ADDON}/web"
MSG = "ankiwrapped:"  # messages from the deck browser banner
UI = "aw-ui:"  # messages from the Flashback player

DEFAULTS: dict[str, Any] = {
    "unlock_month": 12,
    "unlock_day": 1,
    "configured": False,
    "show_banner": True,
    "banner_days": 60,
    "music": True,
    "volume": 0.7,
    "seen_years": [],
    "dismissed_years": [],
}
SUGGESTED = (12, 1)
KOFI_URL = "https://ko-fi.com/joistad"  # tip page, shown as an optional link when set


# ------------------------------------------------------------------ config

def cfg() -> dict[str, Any]:
    c = dict(DEFAULTS)
    c.update(mw.addonManager.getConfig(__name__) or {})
    return c


def save_cfg(c: dict[str, Any]) -> None:
    mw.addonManager.writeConfig(__name__, c)


def unlock_date(c: dict[str, Any], year: int) -> dt.date:
    m, d = int(c["unlock_month"]), int(c["unlock_day"])
    while True:
        try:
            return dt.date(year, m, d)
        except ValueError:  # 29 Feb on a non-leap year, etc.
            d -= 1


def ready_year(c: dict[str, Any], today: dt.date | None = None) -> int | None:
    """The year whose Flashback is currently 'out', if any."""
    today = today or dt.date.today()
    window = dt.timedelta(days=int(c.get("banner_days", 60)))
    for y in (today.year, today.year - 1):
        start = unlock_date(c, y)
        if start <= today <= start + window:
            # an unlock date early in the year wraps the previous, complete year
            return y if int(c["unlock_month"]) >= 7 else y - 1
    return None


def fmt_unlock(m: int, d: int) -> str:
    return f"{d} {calendar.month_name[m]}"


def refresh_home() -> None:
    if mw.col and mw.state == "deckBrowser":
        mw.deckBrowser.refresh()


# ------------------------------------------------------------------ banner

BANNER_CSS = """
<style>
.aw-banner{position:relative;max-width:660px;margin:6px auto 18px;padding:2px;border-radius:20px;cursor:pointer;
  background:linear-gradient(110deg,#ff2e93,#7b2bff,#00d4ff,#ffb800,#ff2e93);background-size:300% 100%;
  animation:awflow 6s linear infinite;box-shadow:0 10px 40px -12px rgba(123,43,255,.65);transition:transform .25s ease}
.aw-banner:hover{transform:translateY(-2px) scale(1.01)}
.aw-in{display:flex;align-items:center;gap:16px;padding:14px 18px;border-radius:18px;background:#120a24;color:#fff;overflow:hidden;position:relative}
.aw-in:before{content:"";position:absolute;inset:-40%;background:radial-gradient(circle at 20% 50%,rgba(255,46,147,.35),transparent 40%),radial-gradient(circle at 80% 40%,rgba(0,212,255,.3),transparent 40%);animation:awspin 12s linear infinite}
.aw-ico{position:relative;font-size:30px;line-height:1;filter:drop-shadow(0 0 10px #ff2e93);animation:awpulse 1.6s ease-in-out infinite}
.aw-txt{position:relative;flex:1;text-align:left}
.aw-t{font-weight:800;font-size:17px;letter-spacing:.01em}
.aw-s{opacity:.75;font-size:13px;margin-top:2px}
.aw-cta{position:relative;font-weight:800;font-size:13px;padding:8px 14px;border-radius:999px;background:#fff;color:#120a24;white-space:nowrap}
.aw-x{position:relative;opacity:.5;font-size:18px;padding:0 4px;color:#fff;text-decoration:none}
.aw-x:hover{opacity:1}
.aw-banner.small .aw-in{padding:9px 14px}.aw-banner.small .aw-t{font-size:14px}.aw-banner.small .aw-ico{font-size:20px}
@keyframes awflow{to{background-position:300% 0}}
@keyframes awspin{to{transform:rotate(360deg)}}
@keyframes awpulse{50%{transform:scale(1.18) rotate(8deg)}}
</style>"""


def banner_html() -> str:
    if not mw.col:
        return ""
    c = cfg()
    if not c.get("show_banner", True):
        return ""
    year = ready_year(c)
    if year is None or year in c.get("dismissed_years", []):
        return ""
    try:
        if not stats.has_reviews(mw.col, year):
            return ""
    except Exception:
        return ""
    seen = year in c.get("seen_years", [])
    if seen:
        title = f"Replay your Flashback {year}"
        sub = "Your year in flashcards, one more time."
        cta, cls = "Replay ↺", "small"
    else:
        title = f"Your Flashback for {year} is ready"
        sub = "Your year in Anki, with music. Turn the sound on."
        cta, cls = "Open ▶", ""
    return f"""{BANNER_CSS}
<div class="aw-banner {cls}" onclick="pycmd('{MSG}open')"><div class="aw-in">
  <div class="aw-ico">✦</div>
  <div class="aw-txt"><div class="aw-t">{title}</div><div class="aw-s">{sub}</div></div>
  <div class="aw-cta">{cta}</div>
  <a class="aw-x" title="Hide until next year" href="#" onclick="event.stopPropagation();pycmd('{MSG}dismiss');return false;">×</a>
</div></div>"""


def on_deck_browser_content(deck_browser, content) -> None:
    try:
        html = banner_html()
    except Exception:
        html = ""
    if html:
        content.tree = html + content.tree


def on_js_message(handled, message: str, context):
    if not isinstance(message, str) or not message.startswith(MSG):
        return handled
    cmd = message[len(MSG):]
    if cmd == "open":
        open_wrapped()
    elif cmd == "dismiss":
        c = cfg()
        year = ready_year(c)
        if year is not None and year not in c["dismissed_years"]:
            c["dismissed_years"].append(year)
            save_cfg(c)
        tooltip("Flashback hidden. You can still open it from Tools → Flashback.")
        refresh_home()
    return (True, None)


# ------------------------------------------------------------------ player

class WrappedDialog(QDialog):
    def __init__(self, year: int, data: dict[str, Any]) -> None:
        super().__init__(mw)
        self.year = year
        self.setWindowTitle(f"Flashback {year}")
        self.setAttribute(Qt.WidgetAttribute.WA_DeleteOnClose)
        self.setWindowFlags(
            self.windowFlags()
            | Qt.WindowType.WindowMaximizeButtonHint
            | Qt.WindowType.WindowMinimizeButtonHint
        )
        lay = QVBoxLayout(self)
        lay.setContentsMargins(0, 0, 0, 0)
        self.web = AnkiWebView(parent=self, title="anki_wrapped")
        try:
            self.web.setPlaybackRequiresGesture(False)
        except Exception:
            pass
        self.web.set_bridge_command(self._on_bridge, self)
        lay.addWidget(self.web)

        screen = (self.screen() or mw.screen()).availableGeometry()
        w = max(900, int(screen.width() * 0.86))
        h = max(640, int(screen.height() * 0.88))
        self.resize(min(w, screen.width()), min(h, screen.height()))

        c = cfg()
        data = dict(data)
        data["settings"] = {
            "music": bool(c.get("music", True)),
            "volume": float(c.get("volume", 0.7)),
            "inAnki": True,
            "kofi": KOFI_URL,
        }
        payload = json.dumps(data, ensure_ascii=False).replace("</", "<\\/")
        body = f'<div id="aw-root"></div><script>window.AW_DATA = {payload};</script>'
        css, js = [f"{WEB}/wrapped.css"], [f"{WEB}/music.js", f"{WEB}/wrapped.js"]
        try:
            self.web.stdHtml(body, css=css, js=js, context=self, default_css=False)
        except TypeError:  # Anki versions before default_css existed
            self.web.stdHtml(body, css=css, js=js, context=self)

    # js -> python
    def _on_bridge(self, msg: str) -> Any:
        if not msg.startswith(UI):
            return None
        cmd, _, arg = msg[len(UI):].partition(":")
        if cmd == "close":
            QTimer.singleShot(0, self.close)
        elif cmd == "fullscreen":
            QTimer.singleShot(0, self._toggle_fullscreen)
        elif cmd == "save":
            QTimer.singleShot(0, lambda: self._save_png(arg))
        elif cmd == "kofi" and KOFI_URL:
            openLink(KOFI_URL)
        elif cmd == "music":
            c = cfg()
            c["music"] = arg == "1"
            save_cfg(c)
        return None

    def _toggle_fullscreen(self) -> None:
        if self.isFullScreen():
            self.showNormal()
        else:
            self.showFullScreen()

    def _save_png(self, data_url: str) -> None:
        try:
            raw = base64.b64decode(data_url.split(",", 1)[1])
        except Exception:
            showWarning("Couldn't create the image, sorry.")
            return
        home = os.path.expanduser("~")
        folder = os.path.join(home, "Desktop")
        if not os.path.isdir(folder):
            folder = home
        default = os.path.join(folder, f"Flashback {self.year}.png")
        path, _ = QFileDialog.getSaveFileName(
            self, "Save your Flashback card", default, "PNG image (*.png)"
        )
        if not path:
            return
        if not path.lower().endswith(".png"):
            path += ".png"
        with open(path, "wb") as f:
            f.write(raw)
        tooltip("Saved your Flashback card ✦", parent=self)

    def closeEvent(self, evt) -> None:
        global _dialog
        if _dialog is self:
            _dialog = None
        if self.web:
            try:
                self.web.eval("window.AW && AW.stop && AW.stop()")
                self.web.cleanup()
            except Exception:
                pass
            self.web = None
        super().closeEvent(evt)


_dialog: WrappedDialog | None = None


def open_wrapped(year: int | None = None) -> None:
    global _dialog
    if not mw.col:
        return
    c = cfg()
    year = year or ready_year(c) or dt.date.today().year

    def show(data: dict[str, Any]) -> None:
        global _dialog
        if data.get("empty"):
            tooltip(f"No reviews found for {year} yet. Nothing to wrap!")
            return
        cc = cfg()
        if year not in cc["seen_years"]:
            cc["seen_years"].append(year)
            save_cfg(cc)
        if _dialog is not None:
            try:
                _dialog.close()
            except Exception:
                pass
        _dialog = WrappedDialog(year, data)
        _dialog.show()
        _dialog.raise_()
        _dialog.activateWindow()
        refresh_home()

    try:
        from aqt.operations import QueryOp

        QueryOp(parent=mw, op=lambda col: stats.compute(col, year), success=show).failure(
            lambda e: showWarning(f"Flashback couldn't read your review history:\n{e}")
        ).with_progress(f"Rewinding your {year}…").run_in_background()
    except ImportError:  # very old Anki
        show(stats.compute(mw.col, year))


def open_other_year() -> None:
    if not mw.col:
        return
    years = stats.years_with_reviews(mw.col)
    if not years:
        tooltip("No review history yet.")
        return
    items = [str(y) for y in years]
    choice, ok = QInputDialog.getItem(mw, "Flashback", "Which year?", items, 0, False)
    if ok and choice:
        open_wrapped(int(choice))


# ------------------------------------------------------------------ settings

class SettingsDialog(QDialog):
    """The setup / settings page, drawn as a web page in the add-on's own style."""

    def __init__(self, first_run: bool = False) -> None:
        super().__init__(mw)
        self.first_run = first_run
        self.setAttribute(Qt.WidgetAttribute.WA_DeleteOnClose)
        self.setWindowTitle("Flashback")
        c = cfg()
        lay = QVBoxLayout(self)
        lay.setContentsMargins(0, 0, 0, 0)
        self.web = AnkiWebView(parent=self, title="anki_wrapped_settings")
        try:
            self.web.setPlaybackRequiresGesture(False)
        except Exception:
            pass
        self.web.set_bridge_command(self._on_bridge, self)
        lay.addWidget(self.web)
        screen = (self.screen() or mw.screen()).availableGeometry()
        self.resize(min(560, screen.width()), min(930, int(screen.height() * 0.92)))

        m, d = SUGGESTED if first_run and not c.get("configured") else (c["unlock_month"], c["unlock_day"])
        data = {
            "firstRun": first_run,
            "month": int(m),
            "day": int(d),
            "music": bool(c.get("music", True)),
            "volume": float(c.get("volume", 0.7)),
            "banner": bool(c.get("show_banner", True)),
            "today": dt.date.today().isoformat(),
            "kofi": KOFI_URL,
        }
        body = f'<div id="aw-set"></div><script>window.AW_SET = {json.dumps(data)};</script>'
        css, js = [f"{WEB}/settings.css"], [f"{WEB}/music.js", f"{WEB}/settings.js"]
        try:
            self.web.stdHtml(body, css=css, js=js, context=self, default_css=False)
        except TypeError:
            self.web.stdHtml(body, css=css, js=js, context=self)

    def _on_bridge(self, msg: str) -> Any:
        if not msg.startswith("aw-set:"):
            return None
        cmd, _, arg = msg[len("aw-set:"):].partition(":")
        if cmd == "cancel":
            QTimer.singleShot(0, self.reject)
        elif cmd == "kofi" and KOFI_URL:
            openLink(KOFI_URL)
        elif cmd in ("save", "open"):
            try:
                vals = json.loads(arg)
            except Exception:
                return None
            QTimer.singleShot(0, lambda: self._save(vals, open_after=cmd == "open"))
        return None

    def _save(self, vals: dict[str, Any], open_after: bool = False) -> None:
        c = cfg()
        c["unlock_month"] = int(vals.get("month", 12))
        c["unlock_day"] = int(vals.get("day", 1))
        c["configured"] = True
        c["music"] = bool(vals.get("music", True))
        c["volume"] = max(0.0, min(1.0, float(vals.get("volume", 0.7))))
        c["show_banner"] = bool(vals.get("banner", True))
        save_cfg(c)
        self.accept()
        refresh_home()
        if open_after:
            open_wrapped()
            return
        label = fmt_unlock(c["unlock_month"], c["unlock_day"])
        year = ready_year(c)
        if year is not None and mw.col and stats.has_reviews(mw.col, year):
            tooltip(f"✦ Your Flashback {year} is ready. Check your home screen.")
        else:
            tooltip(f"Saved. Your Flashback will unlock on {label}.")

    def done(self, r: int) -> None:
        if self.web:
            try:
                self.web.cleanup()
            except Exception:
                pass
            self.web = None
        super().done(r)


def open_settings() -> None:
    SettingsDialog().exec()


_asked_this_session = False


def maybe_first_run() -> None:
    global _asked_this_session
    if _asked_this_session or not mw.col:
        return
    _asked_this_session = True
    if cfg().get("configured"):
        return
    SettingsDialog(first_run=True).exec()


# ------------------------------------------------------------------ menu / hooks

_menu: QMenu | None = None


def setup_menu() -> None:
    global _menu
    if _menu is not None:
        return
    _menu = QMenu("Flashback ✦", mw)
    a = _menu.addAction("Open my Flashback")
    a.triggered.connect(lambda: open_wrapped())
    b = _menu.addAction("Open Flashback for another year…")
    b.triggered.connect(open_other_year)
    _menu.addSeparator()
    s = _menu.addAction("Settings…")
    s.triggered.connect(open_settings)
    mw.form.menuTools.addMenu(_menu)


def on_profile_open() -> None:
    setup_menu()
    QTimer.singleShot(1800, maybe_first_run)


gui_hooks.deck_browser_will_render_content.append(on_deck_browser_content)
gui_hooks.webview_did_receive_js_message.append(on_js_message)
gui_hooks.profile_did_open.append(on_profile_open)
mw.addonManager.setConfigAction(__name__, open_settings)

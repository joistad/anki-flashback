"""Assemble the Migaku Memory extension and userscript.

The Anki add-on build stays in build.py. This script copies the shared player
from flashback/web into the extension package so both products use one player.
"""
from __future__ import annotations

import base64
import os
import shutil
import zipfile

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, "migaku")
WEB = os.path.join(ROOT, "flashback", "web")
DIST = os.path.join(ROOT, "dist", "migaku-extension")
ZIP_PATH = os.path.join(ROOT, "Flashback-Migaku.zip")
USER_PATH = os.path.join(ROOT, "Flashback-Migaku.user.js")


def copy_tree(src: str, dst: str) -> None:
    if os.path.isdir(dst):
        shutil.rmtree(dst)
    shutil.copytree(src, dst)


def assemble() -> None:
    os.makedirs(os.path.join(ROOT, "dist"), exist_ok=True)
    copy_tree(SRC, DIST)
    web_dst = os.path.join(DIST, "web")
    if os.path.isdir(web_dst):
        shutil.rmtree(web_dst)
    shutil.copytree(WEB, web_dst)
    # Settings UI is Anki-only.
    for name in ("settings.js", "settings.css"):
        p = os.path.join(web_dst, name)
        if os.path.exists(p):
            os.remove(p)


def zip_extension() -> None:
    if os.path.exists(ZIP_PATH):
        os.remove(ZIP_PATH)
    with zipfile.ZipFile(ZIP_PATH, "w", zipfile.ZIP_DEFLATED) as z:
        for root, _dirs, files in os.walk(DIST):
            for name in files:
                path = os.path.join(root, name)
                z.write(path, os.path.relpath(path, DIST))
    print("wrote", ZIP_PATH)


def b64(path: str) -> str:
    with open(path, "rb") as f:
        return base64.b64encode(f.read()).decode("ascii")


def userscript() -> None:
    """A self-contained userscript. Player assets are inlined so it needs no second host."""
    web = os.path.join(DIST, "web")
    css = open(os.path.join(web, "wrapped.css"), encoding="utf-8").read()
    fonts = os.path.join(web, "fonts")
    for name in os.listdir(fonts):
        if name.endswith(".woff2"):
            css = css.replace(
                f"url(fonts/{name})",
                "url(data:font/woff2;base64," + b64(os.path.join(fonts, name)) + ")",
            )
    audio = {}
    audio_dir = os.path.join(web, "audio")
    for name in os.listdir(audio_dir):
        if name.endswith(".ogg"):
            audio[name] = "data:audio/ogg;base64," + b64(os.path.join(audio_dir, name))

    def read(rel: str) -> str:
        with open(os.path.join(DIST, rel), encoding="utf-8") as f:
            return f.read()

    wasm_b64 = b64(os.path.join(DIST, "vendor", "sql-wasm.wasm"))
    parts = [
        "// ==UserScript==",
        "// @name         Flashback for Migaku Memory",
        "// @namespace    https://github.com/joistad/flashback",
        "// @version      1.0.0",
        "// @description  Animated year-in-review of your Migaku Memory study. Reads local data only.",
        "// @match        https://study.migaku.com/*",
        "// @run-at       document-idle",
        "// @grant        none",
        "// @downloadURL  https://github.com/joistad/anki-flashback/releases/latest/download/Flashback-Migaku.user.js",
        "// @updateURL    https://github.com/joistad/anki-flashback/releases/latest/download/Flashback-Migaku.user.js",
        "// ==/UserScript==",
        "(function () {",
        "'use strict';",
        "if (window.__flashbackMigakuUserscript) return;",
        "window.__flashbackMigakuUserscript = true;",
        "var module;",
        "const FB_CSS = " + json_str(css) + ";",
        "const FB_AUDIO = " + json_obj(audio) + ";",
        "const FB_WASM = " + json_str(wasm_b64) + ";",
        "const MUSIC_SRC = " + json_str(open(os.path.join(DIST, "web", "music.js"), encoding="utf-8").read()) + ";",
        "const WRAPPED_SRC = " + json_str(open(os.path.join(DIST, "web", "wrapped.js"), encoding="utf-8").read()) + ";",
        read("vendor/sql-wasm.js"),
        read("src/stats.js"),
        read("src/sample.js"),
        read("src/db.js"),
        USERSCRIPT_HOST,
        "})();",
        "",
    ]
    parts[parts.index(USERSCRIPT_HOST)] = USERSCRIPT_HOST
    with open(USER_PATH, "w", encoding="utf-8") as f:
        f.write("\n".join(parts))
    print("wrote", USER_PATH)


def json_str(s: str) -> str:
    import json
    return json.dumps(s)


def json_obj(o) -> str:
    import json
    return json.dumps(o)


USERSCRIPT_HOST = r"""
  const YEAR = new Date().getFullYear();
  function banner() {
    if (location.pathname.startsWith('/login') || location.pathname.startsWith('/register')) return;
    if (document.getElementById('flashback-migaku-banner')) return;
    const el = document.createElement('div');
    el.id = 'flashback-migaku-banner';
    el.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:2147483000;max-width:min(280px,calc(100vw - 32px));cursor:pointer;background:#120a24;color:#fff;font-family:system-ui,sans-serif;border-radius:999px;border:1px solid rgba(255,255,255,.16)';
    el.innerHTML = '<div style="display:flex;gap:10px;align-items:center;padding:8px 12px;border-radius:999px;background:#120a24;color:#fff"><div>✦</div><div style="flex:1"><div style="font-weight:800;font-size:13px;white-space:nowrap">Flashback ' + YEAR + '</div></div><div style="font-weight:800;font-size:12px;padding:8px 12px;border-radius:999px;background:#fff;color:#120a24">Open ▶</div></div>';
    el.onclick = () => openRecap(false);
    (document.body || document.documentElement).insertBefore(el, (document.body || document.documentElement).firstChild);
  }
  function closeOverlay() {
    const ov = document.getElementById('flashback-migaku-overlay');
    if (ov) ov.remove();
  }
  async function openRecap(sample) {
    closeOverlay();
    let data;
    try {
      if (sample) data = MigakuFlashbackSample.computeSample(YEAR);
      else {
        const bytes = await MigakuFlashbackDb.loadSqliteBytes();
        const wasm = Uint8Array.from(atob(FB_WASM), (c) => c.charCodeAt(0));
        const SQL = await initSqlJs({ wasmBinary: wasm.buffer });
        const db = new SQL.Database(bytes);
        try {
          const snap = MigakuFlashbackDb.snapshotFromDb(db);
          data = MigakuFlashbackStats.compute(snap, YEAR);
        } finally { db.close(); }
      }
    } catch (e) {
      alert(e && e.message ? e.message : String(e));
      return;
    }
    data.settings = { music: true, volume: 0.7, overlay: true, kofi: 'https://ko-fi.com/joistad' };
    const ov = document.createElement('div');
    ov.id = 'flashback-migaku-overlay';
    ov.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:#07040f';
    const iframe = document.createElement('iframe');
    iframe.style.cssText = 'width:100%;height:100%;border:0';
    iframe.allow = 'autoplay; fullscreen';
    ov.appendChild(iframe);
    document.documentElement.appendChild(ov);
    const doc = iframe.contentDocument;
    doc.open();
    doc.write('<!DOCTYPE html><html><head><meta charset="utf-8"><style>' + FB_CSS + '</style></head><body><div id="aw-root"></div></body></html>');
    doc.close();
    const win = iframe.contentWindow;
    win.AW_DATA = data;
    win.AW_ASSET_BASE = '';
    // Audio files are inlined; music.js falls back to live synthesis if a fetch fails.
    const music = doc.createElement('script');
    music.textContent = MUSIC_SRC;
    doc.body.appendChild(music);
    const wrapped = doc.createElement('script');
    wrapped.textContent = WRAPPED_SRC;
    doc.body.appendChild(wrapped);
    win.addEventListener('message', (ev) => { if (ev.data && ev.data.type === 'aw-close') closeOverlay(); });
    // The player posts close to parent.
    window.addEventListener('message', function onClose(ev) {
      if (ev.data && ev.data.type === 'aw-close') { closeOverlay(); window.removeEventListener('message', onClose); }
    });
  }
  banner();
  window.FlashbackMigaku = { open: openRecap, sample: () => openRecap(true) };
"""


def main() -> None:
    assemble()
    zip_extension()
    userscript()
    print("extension folder", DIST)


if __name__ == "__main__":
    main()

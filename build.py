"""Build Flashback.ankiaddon from the flashback/ folder (the format AnkiWeb wants:
files at the zip root, no __pycache__)."""
import os
import zipfile

SRC = os.path.join(os.path.dirname(__file__), "flashback")
OUT = os.path.join(os.path.dirname(__file__), "Flashback.ankiaddon")

with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as z:
    for root, dirs, files in os.walk(SRC):
        dirs[:] = [d for d in dirs if d != "__pycache__"]
        for f in files:
            if f == "meta.json" or f.endswith(".pyc"):
                continue
            path = os.path.join(root, f)
            z.write(path, os.path.relpath(path, SRC))
print("wrote", OUT)

# Migaku Memory extension + userscript (shared player, separate package).
if os.environ.get("FLASHBACK_SKIP_MIGAKU") != "1":
    import runpy
    runpy.run_path(os.path.join(os.path.dirname(__file__), "build_migaku.py"), run_name="__main__")

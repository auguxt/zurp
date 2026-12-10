#!/usr/bin/env python3
"""Build store packages for Chrome and Firefox from this one folder.

    python3 scripts/build.py

Output (in ./release/):
    zurp-chrome-<version>.zip    -> Chrome Web Store
    zurp-firefox-<version>.zip   -> addons.mozilla.org (AMO)

The source code is the same for both browsers; only manifest.json differs:
  Chrome : background.service_worker
  Firefox: background.scripts + browser_specific_settings.gecko (id, min version,
           data_collection_permissions)
"""
import json, pathlib, zipfile, copy

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "release"
FIREFOX_ID = "zurp@auguxt"            # permanent: never change it after the first AMO upload
FIREFOX_MIN = "140.0"                 # first desktop version that knows data_collection_permissions

# Files and folders that are NOT part of the extension
SKIP_DIRS = {".git", ".github", "scripts", "release", "node_modules", "web-ext-artifacts", "icons/src"}
SKIP_FILES = {"README.md", "LICENSE", "privacy.html", "index.html", ".gitignore", ".DS_Store", "manifest.json"}


def files():
    for p in sorted(ROOT.rglob("*")):
        rel = p.relative_to(ROOT).as_posix()
        if p.is_dir() or any(rel == d or rel.startswith(d + "/") for d in SKIP_DIRS):
            continue
        if p.name in SKIP_FILES:
            continue
        yield p, rel


def write(zip_path, manifest):
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("manifest.json", json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
        for p, rel in files():
            z.write(p, rel)
    print(f"  {zip_path.relative_to(ROOT)}  ({zip_path.stat().st_size // 1024} KB)")


def main():
    base = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    assert "host_permissions" not in base, "Keep Zurp activeTab-only: remove host_permissions"
    v = base["version"]
    OUT.mkdir(exist_ok=True)

    chrome = copy.deepcopy(base)
    chrome.pop("browser_specific_settings", None)
    chrome["background"] = {"service_worker": "background.js"}

    firefox = copy.deepcopy(base)
    firefox["background"] = {"scripts": ["background.js"]}
    firefox["browser_specific_settings"] = {
        "gecko": {
            "id": FIREFOX_ID,
            "strict_min_version": FIREFOX_MIN,
            # Zurp sends nothing to the developer or third parties -> "none"
            "data_collection_permissions": {"required": ["none"]},
        }
    }

    print(f"Zurp {v}")
    write(OUT / f"zurp-chrome-{v}.zip", chrome)
    write(OUT / f"zurp-firefox-{v}.zip", firefox)
    # Unpacked Firefox folder, handy for `web-ext lint` / `web-ext run`
    ff_dir = OUT / "firefox-unpacked"
    if ff_dir.exists():
        import shutil; shutil.rmtree(ff_dir)
    with zipfile.ZipFile(OUT / f"zurp-firefox-{v}.zip") as z:
        z.extractall(ff_dir)
    print(f"  {ff_dir.relative_to(ROOT)}/  (for web-ext lint / run)")


if __name__ == "__main__":
    main()

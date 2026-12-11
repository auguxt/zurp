#!/usr/bin/env python3
"""Build store packages for Chrome and Firefox from this one folder.

    python3 scripts/build.py                  # build
    python3 scripts/build.py --check-tag v3.1.0   # also fail if the tag != manifest version (used by CI)

Output (in ./release/):
    zurp-chrome-<version>.zip    -> Chrome Web Store
    zurp-firefox-<version>.zip   -> addons.mozilla.org (AMO)

The source code is the same for both browsers; only manifest.json differs:
  Chrome : background.service_worker
  Firefox: background.scripts + browser_specific_settings.gecko (id, min version,
           data_collection_permissions)
"""
import json, pathlib, zipfile, copy, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "release"
FIREFOX_ID = "zurp@auguxt"            # permanent: never change it after the first AMO upload
FIREFOX_MIN = "140.0"                 # first desktop version that knows data_collection_permissions

# Files and folders that are NOT part of the extension
SKIP_DIRS = {".git", ".github", "scripts", "release", "store", "docs", "node_modules", "web-ext-artifacts", "icons/src"}
SKIP_FILES = {"README.md", "LICENSE", "privacy.html", "index.html", ".gitignore", ".DS_Store", "manifest.json"}


def files():
    for p in sorted(ROOT.rglob("*")):
        rel = p.relative_to(ROOT).as_posix()
        if p.is_dir() or any(rel == d or rel.startswith(d + "/") for d in SKIP_DIRS):
            continue
        if p.name in SKIP_FILES or ("/" not in rel and rel.endswith(".md")):
            continue
        yield p, rel


def write(zip_path, manifest):
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("manifest.json", json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
        for p, rel in files():
            z.write(p, rel)
    print(f"  {zip_path.relative_to(ROOT)}  ({zip_path.stat().st_size // 1024} KB)")


def release_notes(version):
    """The '## <version>' section of CHANGELOG.md (empty if missing)."""
    log = ROOT / "CHANGELOG.md"
    if not log.exists():
        return ""
    out, on = [], False
    for line in log.read_text(encoding="utf-8").splitlines():
        if line.startswith("## "):
            if on:
                break
            on = line[3:].strip().lstrip("v").split(" ")[0] == version
            continue
        if on:
            out.append(line)
    return "\n".join(out).strip()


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

    # Release notes (GitHub Release body) + AMO metadata (release notes, reviewer notes)
    notes = release_notes(v)
    (OUT / "release-notes.md").write_text(notes or f"Zurp {v}", encoding="utf-8")
    meta = {"version": {"release_notes": {"en-US": notes or f"Zurp {v}"}}}
    reviewer = ROOT / "store" / "amo-reviewer-notes.txt"
    if reviewer.exists():
        meta["version"]["approval_notes"] = reviewer.read_text(encoding="utf-8").strip()
    (OUT / "amo-metadata.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8")
    print("  release/release-notes.md, release/amo-metadata.json" + ("" if notes else "  (no CHANGELOG entry for this version!)"))
    if "--check-tag" in sys.argv:
        tag = sys.argv[sys.argv.index("--check-tag") + 1].lstrip("v")
        if tag != v:
            sys.exit(f"Tag v{tag} does not match manifest version {v}. Bump manifest.json first.")
        print(f"  tag v{tag} matches manifest")


if __name__ == "__main__":
    main()

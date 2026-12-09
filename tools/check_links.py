#!/usr/bin/env python3
"""Check local links and data files of the site. Usage: python3 tools/check_links.py [--external]

Paths are matched with exact case (GitHub Pages runs on a case-sensitive file system, this machine may not)."""
import json
import os
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
PAGES = ["index.html", "map.html", "attribution.html"]


def exists_exact(root: Path, rel: str) -> bool:
    cur = root
    for part in Path(rel).parts:
        if part in ("", "."):
            continue
        if not cur.is_dir() or part not in os.listdir(cur):
            return False
        cur = cur / part
    return True


missing, checked = [], 0
for name in PAGES:
    html = ROOT / name
    text = html.read_text()
    for m in re.finditer(r'(?:href|src|srcset)="([^"]+)"', text):
        for ref in m.group(1).split(","):
            ref = ref.strip().split(" ")[0]
            u = urlsplit(ref)
            if u.scheme or ref.startswith("#") or ref.startswith("data:") or not u.path:
                continue
            checked += 1
            if not exists_exact(html.parent, u.path):
                missing.append(f"{html.name}: {ref}")
for js in (ROOT / "js").rglob("*.js"):
    for m in re.finditer(r'["`](assets/[^"`$]+|data/[^"`$]+)["`]', js.read_text()):
        checked += 1
        if not exists_exact(ROOT, m.group(1)):
            missing.append(f"{js.relative_to(ROOT)}: {m.group(1)}")
for j in (ROOT / "data").rglob("*.json"):
    try:
        json.loads(j.read_text(), parse_constant=lambda c: (_ for _ in ()).throw(ValueError(c)))
    except ValueError as e:
        missing.append(f"{j.relative_to(ROOT)}: invalid JSON ({e})")
idx = json.loads((ROOT / "data/runs/index.json").read_text())
for r in idx["runs"]:
    checked += 1
    if not exists_exact(ROOT / "data", r["file"]):
        missing.append(f"index.json: {r['file']}")
for fig in re.findall(r'data-chart="([^"]+)"', (ROOT / "index.html").read_text()):
    for ext in (".svg", ".table.html"):
        checked += 1
        if not exists_exact(ROOT, f"assets/charts/{fig}{ext}"):
            missing.append(f"chart: {fig}{ext}")
print(f"checked {checked} local references")
if "--external" in sys.argv:
    import urllib.request
    urls = set()
    for name in PAGES:
        urls |= set(re.findall(r'href="(https?://[^"]+)"', (ROOT / name).read_text()))
    for url in sorted(urls):
        try:
            req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "link-check"})
            code = urllib.request.urlopen(req, timeout=15).status
        except Exception as e:  # noqa: BLE001
            code = getattr(e, "code", str(e))
        print(f"  {code}  {url}")
if missing:
    print("MISSING:\n  " + "\n  ".join(missing)); sys.exit(1)
print("all local references resolve")

#!/usr/bin/env python3
"""Render ATTRIBUTION.md as attribution.html (GitHub Pages serves .md as a download, not a page).

    python3 tools/make_attribution.py

Supports the subset of Markdown used in that file: #/## headings, paragraphs, "- " list items with indented
continuation lines, **bold**, *italic*, `code`, [text](url) and <https://autolinks>."""
from __future__ import annotations

import html
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "ATTRIBUTION.md"
DST = ROOT / "attribution.html"


def inline(s: str) -> str:
    s = html.escape(s, quote=False)
    s = re.sub(r"&lt;(https?://[^&\s]+)&gt;", r'<a href="\1">\1</a>', s)
    s = re.sub(r"\[([^\]]+)\]\((https?://[^)\s]+)\)", r'<a href="\2">\1</a>', s)
    s = re.sub(r"`([^`]+)`", r"<code>\1</code>", s)
    s = re.sub(r"\*\*([^*]+)\*\*", r"<b>\1</b>", s)
    s = re.sub(r"(?<![*\w])\*([^*]+)\*(?![*\w])", r"<i>\1</i>", s)
    return s


def convert(md: str) -> str:
    out, para, items = [], [], []

    def flush_para():
        if para:
            out.append(f"<p>{inline(' '.join(para))}</p>")
            para.clear()

    def flush_list():
        if items:
            out.append("<ul>" + "".join(f"<li>{inline(i)}</li>" for i in items) + "</ul>")
            items.clear()

    for line in md.splitlines():
        if not line.strip():
            flush_para(); flush_list()
        elif line.startswith("# "):
            flush_para(); flush_list(); out.append(f"<h1>{inline(line[2:])}</h1>")
        elif line.startswith("## "):
            flush_para(); flush_list(); out.append(f"<h2>{inline(line[3:])}</h2>")
        elif line.startswith("- "):
            flush_para(); items.append(line[2:].strip())
        elif line.startswith("  ") and items:
            items[-1] += " " + line.strip()
        else:
            flush_list(); para.append(line.strip())
    flush_para(); flush_list()
    return "\n".join(out)


def main():
    body = convert(SRC.read_text())
    page = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Attribution · UAV corridor access control</title>
<meta name="robots" content="noindex">
<link rel="icon" href="assets/favicon.svg" type="image/svg+xml">
<link rel="icon" href="assets/favicon-32.png" sizes="32x32" type="image/png">
<link rel="apple-touch-icon" href="assets/apple-touch-icon.png">
<link rel="stylesheet" href="css/site.css">
</head>
<body>
<main class="wrap prose">
<p class="nav"><a class="brand" href="./">&larr; Back to the demo</a></p>
<!-- Generated from ATTRIBUTION.md by tools/make_attribution.py; edit the Markdown file, not this page. -->
{body}
</main>
</body>
</html>
"""
    DST.write_text(page)
    print(f"wrote {DST.relative_to(ROOT)} ({len(page)} bytes)")


if __name__ == "__main__":
    main()

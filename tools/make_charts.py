#!/usr/bin/env python3
"""Generate the result charts of the demo site as standalone SVG files (stdlib only).

    python3 tools/make_charts.py            # reads data/results/*.json, writes assets/charts/*.svg and *.table.html

Design rules followed (dataviz skill): bars <= 24 px with a 4 px rounded data end and a square baseline end;
solid hairline grid; values at bar tips in text ink (never in the series colour); emphasis colouring (one accent,
the rest de-emphasised); a <title> tooltip on every mark; a table twin for every chart; light and dark values from
the same ramp, switched by prefers-color-scheme inside the SVG.
"""
from __future__ import annotations

import json
import math
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parents[1]
RES = ROOT / "data" / "results"
OUT = ROOT / "assets" / "charts"
FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'

STYLE = """
svg.chart{--surface:#ffffff;--ink:#191919;--ink2:#666666;--grid:#e7e7e7;--axis:#c2c2c2;--accent:#257de0;
 --accent-2:#84b9f3;--muted:#9c9c9c;--critical:#dc3c3d;font-family:%s;}
@media (prefers-color-scheme: dark){svg.chart{--surface:#191919;--ink:#efefef;--ink2:#9c9c9c;--grid:#303030;
 --axis:#474747;--accent:#338ced;--accent-2:#1b64be;--muted:#666666;--critical:#dc3c3d;}}
svg.chart .bg{fill:var(--surface)} svg.chart .title{font-size:15px;font-weight:600;fill:var(--ink)}
svg.chart .sub{font-size:12.5px;fill:var(--ink2)} svg.chart .lbl{font-size:12.5px;fill:var(--ink)}
svg.chart .lbl2{font-size:11.5px;fill:var(--ink2)} svg.chart .val{font-size:12.5px;font-weight:600;fill:var(--ink)}
svg.chart .tick{font-size:11.5px;fill:var(--ink2);font-variant-numeric:tabular-nums}
svg.chart .grid{stroke:var(--grid);stroke-width:1;shape-rendering:crispEdges} svg.chart .axis{stroke:var(--axis);stroke-width:1;shape-rendering:crispEdges}
svg.chart .accent{fill:var(--accent)} svg.chart .accent2{fill:var(--accent-2)} svg.chart .muted{fill:var(--muted)}
svg.chart .ci{stroke:var(--ink2);stroke-width:1.5} svg.chart .ring{stroke:var(--surface);stroke-width:2}
svg.chart .line{stroke:var(--accent);stroke-width:2;fill:none;stroke-linejoin:round;stroke-linecap:round}
svg.chart .link{stroke:var(--muted);stroke-width:2;stroke-linecap:round}
svg.chart .mark:hover{opacity:.8}
""" % FONT


def _t(x, y, s, cls, anchor="start", extra=""):
    return f'<text x="{x:.1f}" y="{y:.1f}" class="{cls}" text-anchor="{anchor}" {extra}>{escape(str(s))}</text>'


def rounded_bar(x, y, w, h, cls, title, r=4.0):
    """Horizontal bar growing to the right: square at x (baseline), 4 px rounded at the data end."""
    if w <= r:
        body = f'<rect x="{x:.1f}" y="{y:.1f}" width="{max(w, 0.5):.1f}" height="{h:.1f}" class="{cls} mark"/>'
    else:
        d = (f"M{x:.1f},{y:.1f} h{w - r:.1f} a{r},{r} 0 0 1 {r},{r} v{h - 2 * r:.1f} a{r},{r} 0 0 1 {-r},{r} "
             f"h{-(w - r):.1f} z")
        body = f'<path d="{d}" class="{cls} mark"/>'
    return body.replace("/>", f"><title>{escape(title)}</title></{ 'rect' if w <= r else 'path'}>")


def column(x, y_base, w, h, cls, title, r=4.0):
    """Vertical column growing upwards from y_base: square at the baseline, rounded cap."""
    if h <= r:
        return (f'<rect x="{x:.1f}" y="{y_base - max(h, 0.5):.1f}" width="{w:.1f}" height="{max(h, 0.5):.1f}" '
                f'class="{cls} mark"><title>{escape(title)}</title></rect>')
    d = (f"M{x:.1f},{y_base:.1f} v{-(h - r):.1f} a{r},{r} 0 0 1 {r},{-r} h{w - 2 * r:.1f} a{r},{r} 0 0 1 {r},{r} "
         f"v{h - r:.1f} z")
    return f'<path d="{d}" class="{cls} mark"><title>{escape(title)}</title></path>'


def nice_ticks(vmax, n=5):
    raw = vmax / n
    mag = 10 ** math.floor(math.log10(raw))
    for m in (1, 2, 2.5, 5, 10):
        step = m * mag
        if step >= raw:
            break
    top = math.ceil(vmax / step) * step
    k = int(round(top / step))
    return [round(i * step, 10) for i in range(k + 1)], top


def fmt(v):
    return f"{v:.3f}" if v < 1 else f"{v:.2f}"


def wrap(text, max_chars):
    lines, cur = [], ""
    for w in text.split():
        if cur and len(cur) + 1 + len(w) > max_chars:
            lines.append(cur); cur = w
        else:
            cur = f"{cur} {w}" if cur else w
    if cur:
        lines.append(cur)
    return lines


def header(title, subtitle, width):
    """Title plus a subtitle wrapped to the chart width; returns (elements, extra height for further lines)."""
    lines = wrap(subtitle, int((width - 32) / 6.3))
    out = [_t(16, 24, title, "title")] + [_t(16, 43 + 16 * i, ln, "sub") for i, ln in enumerate(lines)]
    return out, 16 * (len(lines) - 1)


def svg_doc(w, h, body, desc):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" class="chart" viewBox="0 0 {w} {h}" width="{w}" height="{h}" '
            f'role="img" aria-label="{escape(desc)}"><style>{STYLE}</style><rect class="bg" width="{w}" height="{h}"/>'
            f'{body}</svg>')


def write(name, svg, table_html):
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f"{name}.svg").write_text(svg)
    (OUT / f"{name}.table.html").write_text(table_html)
    print(f"{name}.svg {len(svg) / 1024:.1f} KB")


def table(headers, rows, caption):
    th = "".join(f"<th scope=\"col\">{escape(h)}</th>" for h in headers)
    trs = "".join("<tr>" + "".join(f"<td>{escape(str(c))}</td>" for c in r) + "</tr>" for r in rows)
    return f'<table class="data"><caption>{escape(caption)}</caption><thead><tr>{th}</tr></thead><tbody>{trs}</tbody></table>'


# ---------------------------------------------------------------------------- horizontal bars with CI whiskers
def hbars(name, title, subtitle, rows, unit_note, caption, width=720, label_w=250):
    """rows: dicts with label, sub, value, emphasis (bool), lo, hi (absolute CI bounds, optional)."""
    top, row_h, bar_h, bottom = 58, 46, 20, 44
    hdr, dy = header(title, subtitle, width)
    top += dy
    x0, x1 = label_w + 14, width - 56
    height = top + row_h * len(rows) + bottom
    vmax = max(max(r["value"], r.get("hi") or 0) for r in rows)
    ticks, tmax = nice_ticks(vmax * 1.08)
    sx = lambda v: x0 + (x1 - x0) * v / tmax  # noqa: E731
    out = list(hdr)
    ybase = top + row_h * len(rows)
    for tv in ticks:
        out.append(f'<line x1="{sx(tv):.1f}" y1="{top - 6}" x2="{sx(tv):.1f}" y2="{ybase}" class="grid"/>')
        out.append(_t(sx(tv), ybase + 16, f"{tv:g}", "tick", "middle"))
    out.append(f'<line x1="{x0}" y1="{top - 6}" x2="{x0}" y2="{ybase}" class="axis"/>')
    out.append(_t((x0 + x1) / 2, ybase + 34, unit_note, "lbl2", "middle"))
    for i, r in enumerate(rows):
        y = top + i * row_h + (row_h - bar_h) / 2
        cls = "accent" if r.get("emphasis") else "muted"
        tip = f"{r['label']}: {fmt(r['value'])}%" + (f" (95% CI of the difference to the shared-plans arm: {fmt(r['lo'])}..{fmt(r['hi'])})" if r.get("lo") is not None else "")
        out.append(rounded_bar(x0, y, sx(r["value"]) - x0, bar_h, cls, tip))
        out.append(_t(x0 - 14, y + 10, r["label"], "lbl", "end"))
        if r.get("sub"):
            out.append(_t(x0 - 14, y + 24, r["sub"], "lbl2", "end"))
        if r.get("lo") is not None:
            cy = y + bar_h / 2
            out.append(f'<line x1="{sx(r["lo"]):.1f}" y1="{cy:.1f}" x2="{sx(r["hi"]):.1f}" y2="{cy:.1f}" class="ci"/>')
            for xv in (r["lo"], r["hi"]):
                out.append(f'<line x1="{sx(xv):.1f}" y1="{cy - 4:.1f}" x2="{sx(xv):.1f}" y2="{cy + 4:.1f}" class="ci"/>')
            vx = sx(max(r["value"], r["hi"])) + 8
        else:
            vx = sx(r["value"]) + 8
        out.append(_t(vx, y + 14.5, fmt(r["value"]), "val"))
    svg = svg_doc(width, height, "".join(out), f"{title}. {subtitle}")
    tbl = table(["Arm", "Violation time (%)", "95% CI of difference to shared plans", "Flights held"],
                [[r["label"], fmt(r["value"]), (f"{fmt(r['lo'] - r['full'])} to {fmt(r['hi'] - r['full'])}" if r.get("lo") is not None else "—"),
                  r.get("held", "—")] for r in rows], caption)
    write(name, svg, tbl)


# ---------------------------------------------------------------------------- dumbbell: before -> after per item
def dumbbell(name, title, subtitle, rows, unit_note, caption, width=720, label_w=250):
    top, row_h, bottom = 78, 48, 44
    hdr, dy = header(title, subtitle, width)
    top += dy
    x0, x1 = label_w + 14, width - 64
    height = top + row_h * len(rows) + bottom
    vmax = max(max(r["before"], r["after"]) for r in rows)
    ticks, tmax = nice_ticks(vmax * 1.1)
    sx = lambda v: x0 + (x1 - x0) * v / tmax  # noqa: E731
    out = list(hdr)
    # legend (two series)
    lx = 16
    out.append(f'<circle cx="{lx + 5}" cy="{top - 16}" r="5" class="accent2"/>')
    out.append(_t(lx + 15, top - 12, "No coordination", "lbl2"))
    out.append(f'<circle cx="{lx + 140}" cy="{top - 16}" r="5" class="accent"/>')
    out.append(_t(lx + 150, top - 12, "Shared plans + pre-departure deconfliction", "lbl2"))
    ybase = top + row_h * len(rows)
    for tv in ticks:
        out.append(f'<line x1="{sx(tv):.1f}" y1="{top - 2}" x2="{sx(tv):.1f}" y2="{ybase}" class="grid"/>')
        out.append(_t(sx(tv), ybase + 16, f"{tv:g}", "tick", "middle"))
    out.append(f'<line x1="{x0}" y1="{top - 2}" x2="{x0}" y2="{ybase}" class="axis"/>')
    out.append(_t((x0 + x1) / 2, ybase + 34, unit_note, "lbl2", "middle"))
    for i, r in enumerate(rows):
        cy = top + i * row_h + row_h / 2
        xb, xa = sx(r["before"]), sx(r["after"])
        out.append(_t(x0 - 14, cy - 2, r["label"], "lbl", "end"))
        if r.get("sub"):
            out.append(_t(x0 - 14, cy + 13, r["sub"], "lbl2", "end"))
        out.append(f'<line x1="{xa:.1f}" y1="{cy:.1f}" x2="{xb:.1f}" y2="{cy:.1f}" class="link"/>')
        tip_b = f"{r['label']}, no coordination: {fmt(r['before'])}%"
        tip_a = f"{r['label']}, shared plans: {fmt(r['after'])}% ({r['drop']})"
        out.append(f'<circle cx="{xb:.1f}" cy="{cy:.1f}" r="6" class="accent2 ring mark"><title>{escape(tip_b)}</title></circle>')
        out.append(f'<circle cx="{xa:.1f}" cy="{cy:.1f}" r="6" class="accent ring mark"><title>{escape(tip_a)}</title></circle>')
        out.append(_t(xb + 10, cy + 4.5, fmt(r["before"]), "val"))
        out.append(_t(xa - 10, cy + 4.5, fmt(r["after"]), "val", "end"))
        out.append(_t(x1 + 10, cy + 4.5, r["drop"], "lbl2"))
    svg = svg_doc(width, height, "".join(out), f"{title}. {subtitle}")
    tbl = table(["Controller and load", "No coordination (%)", "Shared plans (%)", "Change", "95% CI of the difference"],
                [[r["label"] + (f" ({r['sub']})" if r.get("sub") else ""), fmt(r["before"]), fmt(r["after"]), r["drop"], r["ci"]] for r in rows], caption)
    write(name, svg, tbl)


# ---------------------------------------------------------------------------- rounds: line over columns, shared x
def rounds(name, title, subtitle, recs, caption, width=720):
    top, h1, gap, h2, bottom = 80, 160, 40, 110, 44
    hdr, dy = header(title, subtitle, width)
    top += dy
    x0, x1 = 64, width - 40
    height = top + h1 + gap + h2 + bottom
    n = len(recs)
    slot = (x1 - x0) / n
    sx = lambda i: x0 + slot * (i + 0.5)  # noqa: E731
    out = list(hdr)
    # top panel: sandbox I%
    i_vals = [r["I"] for r in recs]
    ticks, tmax = nice_ticks(max(i_vals) * 1.1, 4)
    sy = lambda v: top + h1 - h1 * v / tmax  # noqa: E731
    for tv in ticks:
        out.append(f'<line x1="{x0}" y1="{sy(tv):.1f}" x2="{x1}" y2="{sy(tv):.1f}" class="grid"/>')
        out.append(_t(x0 - 8, sy(tv) + 4, f"{tv:g}", "tick", "end"))
    out.append(_t(x0, top - 8, "Sandbox violation time before the round (%)", "lbl2"))
    pts = " ".join(f"{sx(i):.1f},{sy(v):.1f}" for i, v in enumerate(i_vals))
    out.append(f'<polyline points="{pts}" class="line"/>')
    for i, v in enumerate(i_vals):
        out.append(f'<circle cx="{sx(i):.1f}" cy="{sy(v):.1f}" r="4.5" class="accent ring mark">'
                   f'<title>Round {i + 1}: sandbox violation time {fmt(v)}%, {recs[i]["violating"]} violating pairs</title></circle>')
    out.append(_t(sx(0) + 8, sy(i_vals[0]) - 9, fmt(i_vals[0]), "val"))
    out.append(_t(sx(n - 1), sy(i_vals[-1]) - 12, fmt(i_vals[-1]), "val", "middle"))
    # bottom panel: flights given an extra hold this round
    y2 = top + h1 + gap
    added = [r["added"] for r in recs]
    ticks2, tmax2 = nice_ticks(max(added) * 1.1, 3)
    sy2 = lambda v: y2 + h2 - h2 * v / tmax2  # noqa: E731
    for tv in ticks2:
        out.append(f'<line x1="{x0}" y1="{sy2(tv):.1f}" x2="{x1}" y2="{sy2(tv):.1f}" class="grid"/>')
        out.append(_t(x0 - 8, sy2(tv) + 4, f"{tv:g}", "tick", "end"))
    out.append(_t(x0, y2 - 8, "Flights given a further 6 s hold in the round", "lbl2"))
    bw = min(24, slot * 0.5)
    for i, a in enumerate(added):
        out.append(column(sx(i) - bw / 2, y2 + h2, bw, h2 * a / tmax2, "muted",
                          f"Round {i + 1}: {a} flights held 6 s more ({recs[i]['held_before']} already held before the round)"))
        out.append(_t(sx(i), sy2(a) - 6, str(a), "val", "middle"))
    out.append(f'<line x1="{x0}" y1="{y2 + h2}" x2="{x1}" y2="{y2 + h2}" class="axis"/>')
    for i in range(n):
        out.append(_t(sx(i), y2 + h2 + 16, str(i + 1), "tick", "middle"))
    out.append(_t((x0 + x1) / 2, y2 + h2 + 34, "Deconfliction round", "lbl2", "middle"))
    svg = svg_doc(width, height, "".join(out), f"{title}. {subtitle}")
    tbl = table(["Round", "Sandbox violation time before the round (%)", "Violating pairs seen", "Flights held 6 s more", "Flights already held"],
                [[i + 1, fmt(r["I"]), r["violating"], r["added"], r["held_before"]] for i, r in enumerate(recs)], caption)
    write(name, svg, tbl)


# ---------------------------------------------------------------------------- build
def main():
    r4 = json.loads((RES / "r4_gates.json").read_text())
    r5 = json.loads((RES / "r5_gates.json").read_text())
    r6 = json.loads((RES / "r6_results.json").read_text())
    arm_names = {"asap": ("No coordination", "every flight released as planned"),
                 "own": ("Own-company plans only", "the others' flights are unknown"),
                 "cap_company": ("Other operators' aircraft unknown", "replaced by their company average"),
                 "placebo": ("Other operators' timing coarse", "take-off times off by up to 12.5 s"),
                 "full": ("All plans shared", "every operator sees every plan")}
    # C1: rule controller, high load
    j = r4["loads"]["high"]["j1"]
    full = j["arms"]["full"]["I"]
    rows = []
    for a in ("asap", "own", "cap_company", "placebo", "full"):
        v = j["arms"][a]
        row = {"label": arm_names[a][0], "sub": arm_names[a][1], "value": v["I"], "emphasis": a == "full",
               "held": v["held_tasks"], "full": full}
        if a != "full":
            c = j["contrasts"][f"{a}-full"]["I"]
            row.update(lo=full + c["lo"], hi=full + c["hi"])
        rows.append(row)
    hbars("rule_controller_arms", "What the deconfliction needs to know",
          "Rule-based flight controller, high load, 90 scenes, ±1 s take-off error. Whiskers: 95% bootstrap CI of the difference to 'all plans shared'.",
          rows, "Share of airborne time with another aircraft closer than 50 m (%)",
          "Violation time by information available to the deconfliction, rule-based controller, high load (source: data/results/r4_gates.json, loads.high.j1).")
    # C2: dumbbell, rule controller vs learned policy, medium and high load (r5)
    def drop(b, a):
        return f"-{100 * (b - a) / b:.0f}%"
    def ci(c):
        return f"{fmt(c['lo'])} to {fmt(c['hi'])}"
    rows = []
    for load, lab in (("med", "medium load"), ("high", "high load")):
        jj = r5["loads"][load]["j1"]
        ref = jj["reference"]
        rows.append({"label": "Rule-based controller", "sub": lab, "before": ref["arms"]["asap"]["I"], "after": ref["arms"]["full"]["I"],
                     "drop": drop(ref["arms"]["asap"]["I"], ref["arms"]["full"]["I"]), "ci": ci(ref["contrasts"]["asap-full"]["I"])})
        rows.append({"label": "Learned flight policy", "sub": f"{lab}, 5 training seeds", "before": jj["arms"]["asap"]["I"], "after": jj["arms"]["full"]["I"],
                     "drop": drop(jj["arms"]["asap"]["I"], jj["arms"]["full"]["I"]), "ci": ci(jj["contrasts"]["asap-full"]["I"])})
    dumbbell("learned_policy_vs_rule", "The learned policy keeps about half of the gain",
             "Same scenes, same deconfliction; only the flight controller differs. 90 scenes, ±1 s take-off error.",
             rows, "Share of airborne time with another aircraft closer than 50 m (%)",
             "No coordination vs shared plans, rule-based controller and learned policy (source: data/results/r5_gates.json, loads.*.j1 arms and reference).")
    # C3: permutation controls, medium load (r6)
    jj = r6["loads"]["med"]["j1"]["arms"]
    full = jj["full"]["I"]
    names = {"asap": ("No coordination", "no holds"), "perm_scene": ("Same holds, shuffled across all flights", "same number and length of holds"),
             "perm_entry": ("Same holds, shuffled within each entry", "same number and length of holds"),
             "perm_cell": ("Same holds, shuffled within entry and operator", "same number and length of holds"),
             "full": ("Shared plans + deconfliction", "holds on the flights the sandbox flagged"),
             "ceil3": ("Hindsight: hold the flights that really conflicted", "3 rounds, uses the real outcome")}
    rows = []
    for a in ("asap", "perm_scene", "perm_entry", "perm_cell", "full", "ceil3"):
        row = {"label": names[a][0], "sub": names[a][1], "value": jj[a]["I"], "emphasis": a == "full", "full": full,
               "held": jj[a]["held_tasks"][0] if isinstance(jj[a]["held_tasks"], list) else jj[a]["held_tasks"]}
        key = f"{a}-full" if a != "ceil3" else "full-ceil3"
        c = r6["loads"]["med"]["j1"]["contrasts"].get(key)
        if a != "full" and c:
            lo, hi = (c["I"]["lo"], c["I"]["hi"]) if a != "ceil3" else (-c["I"]["hi"], -c["I"]["lo"])
            row.update(lo=full + lo, hi=full + hi)
        rows.append(row)
    hbars("permutation_controls", "The value is in which flights are held, not how many",
          "Learned flight policy, medium load, 90 scenes x 5 seeds, ±1 s take-off error. Whiskers: 95% bootstrap CI of the difference to 'shared plans'.",
          rows, "Share of airborne time with another aircraft closer than 50 m (%)",
          "Permutation controls: the same holds moved to other flights (source: data/results/r6_results.json, loads.med.j1).", label_w=300)
    # C4: rounds (r4 full_rounds high)
    rounds("rounds", "Eight rounds of 6-second holds",
           "Rule-based controller, high load, 90 scenes. Each round flies the shared sandbox, then holds the later take-off of every conflicting pair.",
           r4["full_rounds"]["high"],
           "Sandbox violation time and flights held per deconfliction round (source: data/results/r4_gates.json, full_rounds.high).")


if __name__ == "__main__":
    main()

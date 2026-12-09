// DOM construction for the replay widget. Text nodes only (no innerHTML with data).
import { GLYPH } from "./render.js";

const NS = "http://www.w3.org/2000/svg";

export function el(tag, attrs = {}, children = []) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k.startsWith("on") && typeof v === "function") n.addEventListener(k.slice(2), v);
    else if (v != null) n.setAttribute(k, v);
  }
  for (const c of children) n.append(c);
  return n;
}

export function svg(tag, attrs = {}, children = []) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
  for (const c of children) n.append(c);
  return n;
}

/** A named group of toggle buttons; options are [value, label, shortLabel?]. Returns { el, set }. */
export function segmented(cls, options, value, onChange, label) {
  const box = el("div", { class: `rp-seg ${cls}`, role: "group", "aria-label": label });
  const set = (v) => {
    for (const b of box.children) {
      const on = String(b.dataset.v === v);
      if (b.getAttribute("aria-pressed") !== on) b.setAttribute("aria-pressed", on);
    }
  };
  for (const [v, text, short] of options) {
    const kids = short ? [el("span", { class: "long", text }), el("span", { class: "short", text: short })] : [];
    box.append(el("button", { type: "button", "data-v": v, "aria-pressed": String(v === value), ...(short ? {} : { text }),
      onclick: () => { set(v); onChange(v); } }, kids));
  }
  return { el: box, set };
}

function iconFullscreen() {
  return svg("svg", { width: 16, height: 16, viewBox: "0 0 16 16", "aria-hidden": "true" }, [
    svg("path", { d: "M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4", fill: "none", stroke: "currentColor", "stroke-width": 1.6, "stroke-linecap": "round", "stroke-linejoin": "round" }),
  ]);
}

export function zoomOverlay(h) {
  const box = el("div", { class: "rp-zoom", role: "group", "aria-label": "View controls" }, [
    el("button", { type: "button", text: "+", "aria-label": "Zoom in", onclick: h.onIn }),
    el("button", { type: "button", text: "−", "aria-label": "Zoom out", onclick: h.onOut }),
    el("button", { type: "button", text: "Fit", "aria-label": "Fit the view", onclick: h.onFit }),
  ]);
  if (h.fullscreenOk) box.append(el("button", { type: "button", "aria-label": "Full screen", onclick: h.onFull }, [iconFullscreen()]));
  return box;
}

const COUNTERS = [["air", "Airborne"], ["viol", "Violation time"], ["pairs", "Pairs < 50 m"], ["held", "Flights held"]];

export function buildPane(side, title, sub, zoomHandlers) {
  const canvas = el("canvas", { role: "img", "aria-label": title });
  const tip = el("div", { class: "rp-tip", hidden: "" });
  const wrap = el("div", { class: "rp-canvas-wrap loading" }, [canvas, tip, zoomOverlay(zoomHandlers)]);
  const counters = {};
  const dl = el("dl", { class: "rp-counters" });
  for (const [key, label] of COUNTERS) {
    const dd = el("dd", { class: key, text: "–" });
    dl.append(el("div", {}, [el("dt", { text: label }), dd]));
    counters[key] = dd;
  }
  const fig = el("figure", { class: "rp-pane", "data-side": side }, [
    el("figcaption", {}, [el("span", { class: "rp-title", text: title }), el("span", { class: "rp-sub", text: sub })]),
    wrap, dl,
  ]);
  return { fig, canvas, tip, wrap, counters };
}

/** Mobile layout: both arms' counters in one table so the comparison stays on screen. */
export function compareTable(leftTitle, rightTitle) {
  const cells = {};
  const rows = COUNTERS.map(([key, label]) => {
    cells[key] = [el("td", { class: key, text: "–" }), el("td", { class: key, text: "–" })];
    return el("tr", {}, [el("th", { scope: "row", text: label }), ...cells[key]]);
  });
  const table = el("table", { class: "rp-compare" }, [
    el("thead", {}, [el("tr", {}, [el("th", { text: "" }), el("th", { scope: "col", text: leftTitle }), el("th", { scope: "col", text: rightTitle })])]),
    el("tbody", {}, rows),
  ]);
  return { el: table, cells };
}

export function resultStrip() {
  const value = el("span", { class: "rp-result-value", text: "–" });
  const pill = el("span", { class: "rp-delta", hidden: "" });
  const held = el("span", { class: "rp-result-held" });
  const box = el("div", { class: "rp-result", "aria-live": "polite" }, [
    el("span", { class: "rp-result-label", text: "Violation time at the end of the scene" }), value, pill, held,
  ]);
  return {
    el: box,
    set(a, b, heldText) {
      value.textContent = `${a.toFixed(3)}% → ${b.toFixed(3)}%`;
      if (a > 0) { const d = Math.round((100 * (b - a)) / a); pill.textContent = `${d > 0 ? "+" : "−"}${Math.abs(d)}%`; pill.hidden = false; } else pill.hidden = true;
      held.textContent = heldText;
    },
  };
}

export function chapters(onJump) {
  const mk = (key, label) => el("button", { type: "button", "data-chapter": key, text: label, onclick: () => onJump(key) });
  return el("div", { class: "rp-chapters" }, [el("span", { class: "rp-chapters-label", text: "Jump to" }), mk("first", "First conflict"), mk("busiest", "Busiest 30 s"), mk("end", "End")]);
}

function tri(size, fill, stroke) {
  const h = size / 2;
  return svg("svg", { width: size + 2, height: size + 2, viewBox: `${-h - 1} ${-h - 1} ${size + 2} ${size + 2}`, "aria-hidden": "true" }, [
    svg("path", { d: `M${h * 1.1},0 L${-h * 0.9},${h * 0.7} L${-h * 0.9},${-h * 0.7} Z`, fill, stroke, "stroke-width": 1, "stroke-linejoin": "round" }),
  ]);
}
function circle(r, attrs) {
  return svg("svg", { width: 2 * r + 4, height: 2 * r + 4, viewBox: `${-r - 2} ${-r - 2} ${2 * r + 4} ${2 * r + 4}`, "aria-hidden": "true" }, [svg("circle", { r, ...attrs })]);
}

export function legend(theme) {
  const item = (icon, text) => el("span", { class: "rp-legend-item" }, [icon, document.createTextNode(text)]);
  const group = (...items) => el("span", { class: "rp-legend-group" }, items);
  const gs = theme.glyphStroke;
  return el("div", { class: "rp-legend", role: "group", "aria-label": "Legend" }, [
    group(item(tri(12, theme.ops[0], gs), "Operator A"), item(tri(12, theme.ops[1], gs), "Operator B"), item(tri(12, theme.ops[2], gs), "Operator C")),
    group(item(el("span", { class: "rp-legend-sizes" }, [tri(2 * GLYPH[0], theme.ink2, gs), tri(2 * GLYPH[1], theme.ink2, gs), tri(2 * GLYPH[2], theme.ink2, gs)]), "class S / M / L")),
    group(item(circle(6, { fill: theme.violation, "fill-opacity": 0.18, stroke: theme.violation, "stroke-width": 2 }), "closer than 50 m to another aircraft")),
    group(item(circle(4.5, { fill: "none", stroke: theme.queue, "stroke-width": 1.5 }), "waiting at the entry"),
      item(circle(4.5, { fill: theme.ink2, "fill-opacity": 0.5, stroke: "none" }), "held by the plan"),
      item(circle(7, { fill: "none", stroke: theme.ink2, "stroke-width": 1.5, "stroke-dasharray": "3 2" }), "just took off after a hold")),
    el("span", { class: "rp-legend-keys", text: "Space play/pause · ←/→ ±5 s · 1/2/3 speed" }),
  ]);
}

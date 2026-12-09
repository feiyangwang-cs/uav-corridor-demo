// DOM construction for the replay widget. Text nodes only (no innerHTML with data).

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

export function segmented(cls, options, value, onChange) {
  const box = el("div", { class: `rp-seg ${cls}`, role: "group" });
  for (const [v, label] of options) {
    box.append(el("button", { type: "button", "data-v": v, "aria-pressed": String(v === value), text: label,
      onclick: () => { for (const b of box.children) b.setAttribute("aria-pressed", String(b.dataset.v === v)); onChange(v); } }));
  }
  box.set = (v) => { for (const b of box.children) b.setAttribute("aria-pressed", String(b.dataset.v === v)); };
  return box;
}

export function buildPane(side, title, sub) {
  const canvas = el("canvas", { role: "img", "aria-label": title });
  const tip = el("div", { class: "rp-tip", hidden: "" });
  const wrap = el("div", { class: "rp-canvas-wrap" }, [canvas, tip]);
  const counters = {};
  const dl = el("dl", { class: "rp-counters" });
  for (const [key, label] of [["air", "Airborne now"], ["viol", "Violation time so far"], ["pairs", "Pairs < 50 m now"], ["held", "Flights held"]]) {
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

export function legend(theme) {
  const sw = (bg, extra = "") => { const s = el("span", { class: `sw ${extra}` }); if (bg) s.style.background = bg; return s; };
  const size = (px) => { const s = el("span", { class: "sz" }); s.style.width = s.style.height = `${px}px`; return s; };
  return el("div", { class: "rp-legend", "aria-label": "Legend" }, [
    el("span", {}, [sw(theme.ops[0]), document.createTextNode("Operator A")]),
    el("span", {}, [sw(theme.ops[1]), document.createTextNode("Operator B")]),
    el("span", {}, [sw(theme.ops[2]), document.createTextNode("Operator C")]),
    el("span", {}, [size(7), size(10), size(13), document.createTextNode(" class S / M / L")]),
    el("span", {}, [sw(null, "ring"), document.createTextNode("closer than 50 m to another aircraft")]),
    el("span", {}, [sw(null, "queue"), document.createTextNode("waiting at the entry (dashed: held by the plan)")]),
  ]);
}

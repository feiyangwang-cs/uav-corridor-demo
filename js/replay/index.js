// Replay widget: two panes (no coordination / shared plans) sharing one clock and one camera.
// The DOM is built at once (so the page does not shift when the data arrive); scenes and controllers come from
// data/runs/index.json, the runs from data/runs/*.json (schema uav-corridor-demo/run/2).
import { loadJSON, loadRun, violationSoFar, heldSoFar, speedAt, unionBox, padBox, inViolation } from "./data.js";
import { Camera } from "./camera.js";
import { Clock, fmtTime } from "./clock.js";
import { StaticLayer, drawDynamic, hitTest, readTheme } from "./render.js";
import { el, segmented, buildPane, legend, resultStrip, compareTable, chapters } from "./ui.js";

const SIDES = [
  { side: "left", arm: "asap", title: "No coordination", short: "No coordination", sub: "every flight released as planned" },
  { side: "right", arm: "full", title: "Shared plans + deconfliction", short: "Shared plans", sub: "the experiment's ground holds, ±1 s take-off error" },
];
const VIEWS = [["conflicts", "Where the conflicts are", "Conflicts"], ["bottleneck", "Bottleneck group", "Bottleneck"], ["all", "Whole sub-network", "Whole"]];
const SPEEDS = [2, 10, 30];
const DEFAULT_SPEED = 10;
const LEAD_IN_S = 20;                     // autoplay starts this many seconds before the first conflict
const SINGLE = window.matchMedia("(max-width: 600px)");

export async function mountReplay(root) {
  const base = (p) => new URL(p, document.baseURI).href;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---- state
  const cam = new Camera();
  const clock = new Clock(1, DEFAULT_SPEED);
  const statics = new StaticLayer();
  const runs = [null, null];
  let index = null, net = null, controllers = [];
  let theme = readTheme(root);
  let dirty = true, lastWall = 0, raf = 0, visible = false, loadSeq = 0, pausedBySystem = false, autoplayPending = false;
  const hover = [-1, -1], pinned = [-1, -1];
  const state = { scene: null, flyer: null, view: "conflicts", show: "left" };
  const runOf = (scene, flyer, arm) => index.runs.find((r) => r.scene === scene && r.flyer === flyer && r.arm === arm);

  // ---- DOM, built before any data arrive
  root.textContent = "";
  const sceneSel = el("select", { "aria-label": "Scene", disabled: "", onchange: () => { state.scene = Number(sceneSel.value); reload(); } },
    [el("option", { text: "Loading scenes…" })]);
  let ctrlSeg = { el: el("span", { class: "rp-seg rp-controller rp-placeholder", "aria-hidden": "true" }), set() {} };
  const viewSeg = segmented("rp-view", VIEWS, state.view, (v) => { state.view = v; fitView(); }, "View");
  const sideSeg = segmented("rp-side", SIDES.map((s) => [s.side, s.short]), state.show, (v) => { state.show = v; applyLayout(); }, "Side shown");
  const toolbar = el("div", { class: "rp-toolbar" }, [el("label", {}, [document.createTextNode("Scene"), sceneSel]), ctrlSeg.el, viewSeg.el]);
  const strip = resultStrip();
  const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement;
  const zoomHandlers = {
    onIn: () => { cam.zoomAt(cam.w / 2, cam.h / 2, 1.4); touch(); },
    onOut: () => { cam.zoomAt(cam.w / 2, cam.h / 2, 1 / 1.4); touch(); },
    onFit: () => fitView(),
    onFull: () => {
      if (fsElement()) (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
      else (root.requestFullscreen || root.webkitRequestFullscreen)?.call(root);
    },
    fullscreenOk: !!(document.fullscreenEnabled || document.webkitFullscreenEnabled),
  };
  const panes = SIDES.map((s) => buildPane(s.side, s.title, s.sub, zoomHandlers));
  const panesBox = el("div", { class: "rp-panes" }, panes.map((p) => p.fig));
  const compare = compareTable(SIDES[0].short, SIDES[1].short);
  const playBtn = el("button", { type: "button", class: "rp-play", text: "Play", disabled: "", onclick: () => clock.toggle() });
  const speedSeg = segmented("rp-speed", SPEEDS.map((s) => [String(s), `${s}×`]), String(DEFAULT_SPEED), (v) => clock.setSpeed(Number(v)), "Playback speed");
  const slider = el("input", { type: "range", class: "rp-slider", min: "0", max: "1", step: "1", value: "0", "aria-label": "Simulation time",
    "aria-valuetext": "00:00", oninput: () => clock.seek(Number(slider.value)) });
  const timeEl = el("span", { class: "rp-time", text: "00:00 / 00:00" });
  const tlCanvas = el("canvas", { class: "rp-timeline", role: "img", "aria-label": "Pairs closer than 50 m over time, top: no coordination, bottom: shared plans; click to seek" });
  const transport = el("div", { class: "rp-transport" }, [
    el("div", { class: "rp-transport-row" }, [playBtn, speedSeg.el, slider, timeEl]),
    el("div", { class: "rp-timeline-wrap" }, [tlCanvas]),
    chapters(jump),
  ]);
  let legendEl = legend(theme);
  const status = el("p", { class: "rp-status", text: "Loading replay data…" });
  root.append(toolbar, strip.el, sideSeg.el, panesBox, compare.el, transport, legendEl, status);

  // ---- layout
  const dpr = () => Math.min(2, window.devicePixelRatio || 1);
  function visiblePane() { return panes.find((p) => !p.fig.hidden) || panes[0]; }
  function resize() {
    const r = visiblePane().wrap.getBoundingClientRect();
    if (r.width < 2) return;
    const w = Math.round(r.width), h = Math.round(r.height), d = dpr();
    for (const p of panes) {
      if (p.canvas.width !== Math.round(w * d) || p.canvas.height !== Math.round(h * d)) { p.canvas.width = Math.round(w * d); p.canvas.height = Math.round(h * d); }
    }
    const first = cam.w === 1;
    cam.setSize(w, h);
    if (first) fitView(); else touch();
  }
  function applyLayout() {
    const single = SINGLE.matches;
    root.classList.toggle("single", single);
    sideSeg.set(state.show);
    panes.forEach((p, i) => { p.fig.hidden = single && SIDES[i].side !== state.show; });
    resize(); touch();
  }
  function viewBox(name) {
    if (name === "conflicts") {
      const b = unionBox(runs[0]?.conflictBox, runs[1]?.conflictBox);
      return b ? padBox(b, 400, net.bbox_m) : net.views.bottleneck;
    }
    return net.views[name] || net.views.all;
  }
  function fitView() { if (!net) return; cam.fit(viewBox(state.view)); touch(); }
  function touch() { dirty = true; wake(); }
  // follow display density changes (moving the window between screens); size changes come from the ResizeObserver
  let dprQuery = null;
  function armDpr() {
    if (dprQuery) dprQuery.removeEventListener("change", onDpr);
    dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    dprQuery.addEventListener("change", onDpr);
  }
  function onDpr() { resize(); timeline.key = ""; touch(); armDpr(); }

  // ---- controls that depend on the index
  function syncControls() {
    sceneSel.value = String(state.scene);
    ctrlSeg.set(state.flyer);
  }
  function installIndex() {
    const seen = new Map();
    for (const r of index.runs) if (!seen.has(r.flyer)) seen.set(r.flyer, [r.flyer, r.flyer_short || r.flyer_label, r.flyer_abbrev || r.flyer_short || r.flyer]);
    controllers = [...seen.values()].sort((a, b) => (a[0] === "idm" ? -1 : b[0] === "idm" ? 1 : 0));
    const scenes = index.scenes.map((s) => (typeof s === "number" ? { id: s, label: `Scene ${s}` } : s));
    state.scene = (scenes.find((s) => s.default) || scenes[0]).id;
    state.flyer = controllers[0][0];
    sceneSel.textContent = "";
    for (const s of scenes) sceneSel.append(el("option", { value: s.id, text: s.label }));
    sceneSel.disabled = false;
    const seg = segmented("rp-controller", controllers, state.flyer, (v) => { state.flyer = v; reload(); }, "Flight controller");
    ctrlSeg.el.replaceWith(seg.el); ctrlSeg = seg;
    syncControls();
  }

  // ---- data
  function setLoading(on) {
    for (const p of panes) p.wrap.classList.toggle("loading", on);
    playBtn.disabled = on || !runs[0];
  }
  async function reload() {
    const seq = ++loadSeq;
    setLoading(true);
    status.textContent = "Loading replay data…";
    let loaded;
    try {
      const entries = SIDES.map((s) => runOf(state.scene, state.flyer, s.arm));
      if (entries.some((e) => !e)) throw new Error("no replay for this selection");
      loaded = await Promise.all(entries.map((e) => loadRun(base(`data/${e.file}`))));
    } catch (e) {
      if (seq !== loadSeq) return;
      if (runs[0]) { state.scene = runs[0].meta.scene; state.flyer = runs[0].meta.flyer; syncControls(); }   // keep showing what is loaded
      setLoading(false);
      status.textContent = "";
      status.append(`Could not load the replay data (${e.message}). `, el("button", { type: "button", class: "rp-retry", text: "Retry", onclick: () => reload() }));
      return;
    }
    if (seq !== loadSeq) return;                       // a newer selection superseded this one
    loaded.forEach((run, i) => { runs[i] = run; });
    setLoading(false);
    hover.fill(-1); pinned.fill(-1);
    for (const p of panes) p.tip.hidden = true;
    clock.pause(); pausedBySystem = false;
    clock.setLength(Math.max(runs[0].T, runs[1].T));
    slider.max = String(clock.T);
    const first = runs[0].firstPair >= 0 ? runs[0].firstPair : (runs[1].firstPair >= 0 ? runs[1].firstPair : 0);
    clock.seek(Math.max(0, first - LEAD_IN_S));
    if (state.view === "conflicts") fitView();
    timeline.key = "";
    updateSummary();
    touch();
    if (reduceMotion) return;
    if (visible) clock.play(); else autoplayPending = true;     // starts when the widget scrolls into view
  }

  function updateSummary() {
    const a = runs[0], r = runs[1];
    const holds = r.uav.filter((u) => u.hold > 0).map((u) => u.hold);
    const meanHold = holds.length ? holds.reduce((x, y) => x + y, 0) / holds.length : 0;
    strip.set(a.summary.I_percent, r.summary.I_percent,
      holds.length ? `${holds.length} of ${r.summary.flights} flights held on the ground, ${meanHold.toFixed(0)} s on average` : "no flights held");
    status.textContent = "";
    status.append(`Scene ${r.meta.scene} · ${r.meta.load_label} (one release per ${r.meta.headway_s} s per entry) · ${r.meta.flyer_label} · `);
    if (r.stored && a.stored) {
      const same = Math.abs(r.stored.I_percent - r.summary.I_percent) < 5e-4 && Math.abs(a.stored.I_percent - a.summary.I_percent) < 5e-4;
      status.append(same
        ? "replayed on a CPU, identical to the experiment's stored values for this scene."
        : `replayed on a CPU; the experiment's GPU runs gave ${a.stored.I_percent.toFixed(3)}% and ${r.stored.I_percent.toFixed(3)}% for this scene.`);
    }
    panes.forEach((p, i) => p.canvas.setAttribute("aria-label", `${SIDES[i].title}: ${runs[i].summary.I_percent.toFixed(3)}% of airborne time in violation`));
  }

  function jump(key) {
    const a = runs[0]; if (!a) return;
    if (key === "first") clock.seek(Math.max(0, (a.firstPair >= 0 ? a.firstPair : 0) - 15));
    else if (key === "busiest") clock.seek(a.busiest >= 0 ? a.busiest : 0);
    else clock.seek(clock.T);
    if (key !== "end" && !reduceMotion) clock.play();
  }

  // ---- timeline (pairs per second, both runs), cached bars plus a playhead
  const timeline = { key: "", bars: document.createElement("canvas") };
  function drawTimeline() {
    const w = Math.round(tlCanvas.clientWidth), h = 22, d = dpr();
    if (w < 2 || !runs[0] || !runs[1]) return;
    if (tlCanvas.width !== Math.round(w * d) || tlCanvas.height !== Math.round(h * d)) { tlCanvas.width = Math.round(w * d); tlCanvas.height = Math.round(h * d); }
    const key = `${w}@${d}#${runs[0].meta.scene}${runs[0].meta.flyer}#${theme.surface}`;
    if (key !== timeline.key) {
      timeline.key = key;
      const b = timeline.bars; b.width = tlCanvas.width; b.height = tlCanvas.height;
      const bc = b.getContext("2d"); bc.setTransform(d, 0, 0, d, 0, 0);
      bc.clearRect(0, 0, w, h);
      const T = clock.T, rowH = 9, bw = Math.max(1, w / T);
      let max = 1;
      for (const run of runs) for (let k = 0; k <= run.T; k++) if (run.pairCount[k] > max) max = run.pairCount[k];
      runs.forEach((run, i) => {
        const y0 = i * (rowH + 4);
        bc.fillStyle = theme.grid; bc.fillRect(0, y0 + rowH - 1, w, 1);
        bc.fillStyle = theme.violation; bc.globalAlpha = 0.8;
        for (let k = 0; k <= run.T; k++) {
          const n = run.pairCount[k]; if (!n) continue;
          const hh = Math.max(1, (rowH * n) / max);
          bc.fillRect((k / T) * w, y0 + rowH - hh, bw, hh);
        }
        bc.globalAlpha = 1;
        if (i === 1) {                                     // when the plan's holds start
          bc.fillStyle = theme.ink2;
          for (const rel of run.heldReleases) bc.fillRect((rel / T) * w, y0 + rowH - 4, 1, 4);
        }
      });
    }
    const ctx = tlCanvas.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, tlCanvas.width, tlCanvas.height);
    ctx.drawImage(timeline.bars, 0, 0);
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.fillStyle = theme.ink; ctx.fillRect(Math.round((clock.t / clock.T) * w) - 0.5, 0, 1, h);
  }
  tlCanvas.addEventListener("pointerdown", (e) => {
    if (!runs[0]) return;
    const r = tlCanvas.getBoundingClientRect();
    clock.seek(((e.clientX - r.left) / r.width) * clock.T);
  });

  // ---- drawing
  let lastCounters = -1;
  function draw() {
    if (!net) return;
    const d = dpr(), t = clock.t;
    const stat = statics.get(net, cam, theme, d);
    const trailSeconds = clock.speed >= 10 ? 15 : 8;
    panes.forEach((p, i) => {
      if (p.fig.hidden) return;
      const ctx = p.canvas.getContext("2d");
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(stat, 0, 0);
      ctx.setTransform(d, 0, 0, d, 0, 0);
      p._c = runs[i] ? drawDynamic(ctx, runs[i], net, t, cam, theme, { trailSeconds, hover: pinned[i] >= 0 ? pinned[i] : hover[i] }) : null;
    });
    if (!runs[0] || !runs[1]) return;
    drawTimeline();
    const now = performance.now();
    if (now - lastCounters > 90 || !clock.playing) {
      lastCounters = now;
      panes.forEach((p, i) => {
        const run = runs[i];
        const c = p._c || drawCounters(run, t);
        const held = run.heldReleases.length ? `${heldSoFar(run, t)} / ${run.heldReleases.length}` : "0";
        const vs = violationSoFar(run, t), viol = `${vs.toFixed(3)}%`;
        for (const [k, v] of [["air", String(c.airborne)], ["viol", viol], ["pairs", String(c.pairsNow)], ["held", held]]) {
          p.counters[k].textContent = v; compare.cells[k][i].textContent = v;
        }
        if (c.pairsInView !== c.pairsNow && !p.fig.hidden) p.counters.pairs.append(el("small", { text: ` ${c.pairsInView} in view` }));
        p.counters.viol.classList.toggle("hot", vs > 0); compare.cells.viol[i].classList.toggle("hot", vs > 0);
        p.counters.pairs.classList.toggle("hot", c.pairsNow > 0); compare.cells.pairs[i].classList.toggle("hot", c.pairsNow > 0);
      });
      slider.value = String(Math.round(t));
      const tt = fmtTime(t);
      slider.setAttribute("aria-valuetext", tt);
      timeEl.textContent = `${tt} / ${fmtTime(clock.T)}`;
    }
    for (const [i, p] of panes.entries()) if (pinned[i] >= 0 && !p.fig.hidden) showTip(p, runs[i], pinned[i], t, null);
  }
  /** Counters for a hidden pane (not drawn this frame). */
  function drawCounters(run, t) {
    let airborne = 0;
    for (const u of run.uav) if (u.dep != null && t >= u.dep && (u.arr == null || t < u.arr)) airborne++;
    const pairs = run.pairsByFrame.get(Math.min(run.T, Math.ceil(t))) || [];
    return { airborne, pairsNow: pairs.length, pairsInView: pairs.length };
  }

  // One frame per animation frame: `raf` stays set while the body runs, so the clock's own notifications
  // (which call wake() through touch()) cannot schedule a second callback for the same frame.
  function loop(ts) {
    const dt = lastWall ? Math.min(0.1, (ts - lastWall) / 1000) : 0;
    lastWall = ts;
    const moved = clock.advance(dt);
    if (moved || dirty) { draw(); dirty = false; }
    raf = 0;
    if (visible && !document.hidden && (clock.playing || dirty)) raf = requestAnimationFrame(loop);
    else lastWall = 0;
  }
  function wake() { if (!raf && visible && !document.hidden) { lastWall = 0; raf = requestAnimationFrame(loop); } }
  // pausing because the widget left the screen (not because the visitor pressed pause) resumes on return
  function systemPause() { if (clock.playing) { pausedBySystem = true; clock.pause(); } }
  function systemResume() { if (pausedBySystem) { pausedBySystem = false; clock.play(); } wake(); }
  function onVisibility(v) {
    visible = v;
    if (!visible) { systemPause(); return; }
    if (autoplayPending && runs[0]) { autoplayPending = false; pausedBySystem = false; clock.play(); } else systemResume();
  }

  clock.on((c) => {
    const label = c.playing ? "Pause" : (c.ended ? "Replay" : "Play");
    if (playBtn.textContent !== label) playBtn.textContent = label;
    speedSeg.set(String(c.speed));
    touch();
  });

  // ---- interaction: drag to pan, pinch or ctrl+wheel to zoom, hover/click (or tap) for aircraft details
  function showTip(p, run, id, t, at) {
    const u = run.uav[id];
    if (!u) { p.tip.hidden = true; return; }
    const v = inViolation(u, t);
    p.tip.textContent = `Flight ${u.id} · ${u.route} · operator ${"ABC"[u.op]}, class ${"SML"[u.cls]} · ${speedAt(u, t).toFixed(1)} m/s` +
      (u.hold > 0 ? ` · held ${u.hold.toFixed(0)} s by the plan` : "") + (v ? " · closer than 50 m to another aircraft" : "");
    p.tip.hidden = false;
    if (at) { const r = p.canvas.getBoundingClientRect(); p.tip.style.left = `${Math.min(at[0] + 12, r.width - 250)}px`; p.tip.style.top = `${Math.max(0, at[1] - 44)}px`; }
  }
  panes.forEach((p, i) => {
    const pointers = new Map();
    let drag = null, pinch = null;
    const rect = () => p.canvas.getBoundingClientRect();
    p.wrap.addEventListener("pointerdown", (e) => {
      if (e.target.closest(".rp-zoom")) return;
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      p.wrap.setPointerCapture(e.pointerId);
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) }; drag = null;
      } else drag = { x: e.clientX, y: e.clientY, moved: false };
    });
    p.wrap.addEventListener("pointermove", (e) => {
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch && pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (d > 0 && pinch.d > 0) { const r = rect(); cam.zoomAt((a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top, d / pinch.d); }
        pinch.d = d; touch();
        return;
      }
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (drag.moved || Math.abs(dx) + Math.abs(dy) > 3) { drag.moved = true; cam.pan(dx, dy); drag.x = e.clientX; drag.y = e.clientY; touch(); }
        return;
      }
      if (!runs[i] || e.pointerType === "touch") return;
      const r = rect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
      const id = hitTest(runs[i], clock.t, cam, sx, sy);
      if (id !== hover[i]) { hover[i] = id; touch(); }
      if (pinned[i] < 0) { if (id >= 0) showTip(p, runs[i], id, clock.t, [sx, sy]); else p.tip.hidden = true; }
    });
    const end = (e) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (drag && !drag.moved && runs[i] && e.type === "pointerup") {   // a click or tap: pin or unpin the aircraft details
        const r = rect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
        const id = hitTest(runs[i], clock.t, cam, sx, sy);
        pinned[i] = id === pinned[i] ? -1 : id;
        if (pinned[i] >= 0) showTip(p, runs[i], pinned[i], clock.t, [sx, sy]); else p.tip.hidden = true;
        touch();
      }
      drag = null;
    };
    p.wrap.addEventListener("pointerup", end); p.wrap.addEventListener("pointercancel", end);
    p.wrap.addEventListener("pointerleave", () => { if (pinned[i] < 0) { p.tip.hidden = true; if (hover[i] >= 0) { hover[i] = -1; touch(); } } });
    p.wrap.addEventListener("dblclick", (e) => { const r = rect(); cam.zoomAt(e.clientX - r.left, e.clientY - r.top, 1.6); touch(); });
    p.wrap.addEventListener("wheel", (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;                      // plain wheel keeps scrolling the page
      e.preventDefault();
      const r = rect(); cam.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.01)); touch();
    }, { passive: false });
  });
  root.addEventListener("keydown", (e) => {
    const control = e.target.closest("button, select, input, a");
    if (control && !(e.key === " " && e.target.tagName === "INPUT")) return;   // controls keep their own keys (Space on the slider toggles play)
    if (!runs[0]) return;
    if (e.key === " ") { e.preventDefault(); clock.toggle(); }
    else if (e.key === "ArrowRight") clock.seek(clock.t + 5);
    else if (e.key === "ArrowLeft") clock.seek(clock.t - 5);
    else if (["1", "2", "3"].includes(e.key)) clock.setSpeed(SPEEDS[Number(e.key) - 1]);
  });
  const ro = new ResizeObserver(() => { resize(); timeline.key = ""; touch(); });
  for (const p of panes) ro.observe(p.wrap);
  ro.observe(tlCanvas);
  new IntersectionObserver((entries) => onVisibility(entries.some((en) => en.isIntersecting)), { rootMargin: "100px" }).observe(root);
  document.addEventListener("visibilitychange", () => { if (document.hidden) systemPause(); else systemResume(); });
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    theme = readTheme(root); const l = legend(theme); legendEl.replaceWith(l); legendEl = l; timeline.key = ""; touch();
  });
  SINGLE.addEventListener("change", applyLayout);
  for (const ev of ["fullscreenchange", "webkitfullscreenchange"]) document.addEventListener(ev, () => { resize(); timeline.key = ""; touch(); });
  armDpr();

  window.replayDebug = {
    finalI: (side) => { const r = runs[side === "right" ? 1 : 0]; return r ? violationSoFar(r, r.T) : null; },
    run: (side) => runs[side === "right" ? 1 : 0], get index() { return index; }, get net() { return net; }, get visible() { return visible; }, setVisible: onVisibility,
    clock, camera: cam, state, draw, viewBox,
  };

  applyLayout();
  try {
    [index, net] = await Promise.all([loadJSON(base(root.dataset.index)), loadJSON(base(root.dataset.network))]);
  } catch (e) {
    setLoading(false);
    status.textContent = `Could not load the replay data (${e.message}). Reload the page to try again.`;
    return window.replayDebug;
  }
  installIndex();
  fitView();
  await reload();
  return window.replayDebug;
}

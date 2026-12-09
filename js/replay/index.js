// Replay widget: two panes (no coordination / shared plans) sharing one clock and one camera.
import { loadJSON, decodeRun, violationSoFar, heldSoFar, speedAt } from "./data.js";
import { Camera } from "./camera.js";
import { Clock, fmtTime } from "./clock.js";
import { StaticLayer, drawDynamic, hitTest, readTheme } from "./render.js";
import { el, segmented, buildPane, legend } from "./ui.js";

const SIDES = [
  { side: "left", arm: "asap", title: "No coordination", sub: "every flight released as planned" },
  { side: "right", arm: "full", title: "Shared plans + deconfliction", sub: "the experiment's ground holds, ±1 s take-off error" },
];
const CONTROLLERS = [["idm", "Rule-based controller"], ["E3-3001", "Learned policy"]];
const SPEEDS = [1, 5, 20];

export async function mountReplay(root) {
  const base = (p) => new URL(p, document.baseURI).href;
  const [index, net] = await Promise.all([loadJSON(base(root.dataset.index)), loadJSON(base(root.dataset.network))]);
  const scenes = index.scenes.slice();
  const runOf = (scene, flyer, arm) => index.runs.find((r) => r.scene === scene && r.flyer === flyer && r.arm === arm);
  const state = { scene: scenes[0], flyer: "idm", view: "bottleneck", trails: window.matchMedia("(min-width: 861px)").matches };
  const sceneLabel = (s) => (s === 37046 ? `Typical scene ${s}` : `Showcase scene ${s}`);
  if (scenes.includes(37004)) state.scene = 37004;

  // ---- DOM
  root.textContent = "";
  const sceneSel = el("select", { "aria-label": "Scene", onchange: () => { state.scene = Number(sceneSel.value); reload(); } },
    scenes.map((s) => el("option", { value: s, text: sceneLabel(s) })));
  sceneSel.value = String(state.scene);
  const ctrlSeg = segmented("rp-controller", CONTROLLERS, state.flyer, (v) => { state.flyer = v; reload(); });
  const viewSeg = segmented("rp-view", [["bottleneck", "Bottleneck group"], ["all", "Whole sub-network"]], state.view, (v) => { state.view = v; fitView(); });
  const zoom = el("div", { class: "rp-zoom" }, [
    el("button", { type: "button", text: "+", "aria-label": "Zoom in", onclick: () => { cam.zoomAt(cam.w / 2, cam.h / 2, 1.4); dirty = true; } }),
    el("button", { type: "button", text: "−", "aria-label": "Zoom out", onclick: () => { cam.zoomAt(cam.w / 2, cam.h / 2, 1 / 1.4); dirty = true; } }),
    el("button", { type: "button", text: "Fit", onclick: () => fitView() }),
    el("button", { type: "button", text: "⤢", "aria-label": "Full screen", onclick: () => toggleFullscreen() }),
  ]);
  const toolbar = el("div", { class: "rp-toolbar" }, [el("label", {}, [document.createTextNode("Scene"), sceneSel]), ctrlSeg, viewSeg, zoom]);
  const panes = SIDES.map((s) => buildPane(s.side, s.title, s.sub));
  const panesBox = el("div", { class: "rp-panes" }, panes.map((p) => p.fig));
  const playBtn = el("button", { type: "button", class: "rp-play", text: "Play", onclick: () => clock.toggle() });
  const speedSeg = segmented("rp-speed", SPEEDS.map((s) => [String(s), `${s}×`]), "5", (v) => clock.setSpeed(Number(v)));
  const slider = el("input", { type: "range", class: "rp-slider", min: "0", max: "1", step: "0.1", value: "0", "aria-label": "Simulation time",
    oninput: () => clock.seek(Number(slider.value)) });
  const timeEl = el("span", { class: "rp-time", text: "00:00 / 00:00" });
  const transport = el("div", { class: "rp-transport" }, [playBtn, speedSeg, slider, timeEl]);
  let theme = readTheme(root);
  let legendEl = legend(theme);
  const status = el("p", { class: "rp-status", text: "Loading replay data…" });
  root.append(toolbar, panesBox, transport, legendEl, status);

  // ---- state
  const cam = new Camera();
  const clock = new Clock(1);
  const statics = new StaticLayer();
  const runs = [null, null];
  let dirty = true, lastWall = 0, raf = 0, visible = false, autoplayed = false, hover = [-1, -1];
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const dpr = () => Math.min(2, window.devicePixelRatio || 1);
  function resize() {
    const r = panes[0].wrap.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    const d = dpr();
    for (const p of panes) {
      if (p.canvas.width !== Math.round(w * d) || p.canvas.height !== Math.round(h * d)) { p.canvas.width = Math.round(w * d); p.canvas.height = Math.round(h * d); }
    }
    const first = cam.w === 1;
    cam.setSize(w, h);
    if (first) fitView(); else dirty = true;
  }
  function fitView() { cam.fit(net.views[state.view] || net.views.all); dirty = true; }
  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen?.(); else root.requestFullscreen?.();
  }

  async function reload() {
    for (const p of panes) p.wrap.classList.add("loading");
    status.textContent = "Loading replay data…";
    const entries = SIDES.map((s) => runOf(state.scene, state.flyer, s.arm));
    try {
      const raws = await Promise.all(entries.map((e) => loadJSON(base(`data/${e.file}`))));
      raws.forEach((raw, i) => { runs[i] = decodeRun(raw); });
    } catch (e) {
      status.textContent = `Could not load the replay data (${e.message}).`;
      return;
    }
    for (const p of panes) p.wrap.classList.remove("loading");
    clock.pause();
    clock.setLength(Math.max(runs[0].T, runs[1].T));
    clock.seek(0);
    slider.max = String(clock.T);
    updateStatus();
    dirty = true;
    if (visible && !reduceMotion) { autoplayed = true; clock.play(); }
  }

  function updateStatus() {
    const r = runs[1], a = runs[0];
    if (!r || !a) return;
    status.textContent = "";
    const holds = r.uav.filter((u) => u.hold > 0).map((u) => u.hold);
    const meanHold = holds.length ? holds.reduce((x, y) => x + y, 0) / holds.length : 0, maxHold = holds.length ? Math.max(...holds) : 0;
    const b = (t) => el("b", { text: t });
    status.append(
      `Scene ${r.meta.scene}, ${r.meta.load_label} (one release per ${r.meta.headway_s} s per entry). ${r.meta.flyer_label}. Final violation time: `,
      b(`${a.summary.I_percent.toFixed(3)}%`), " without coordination, ", b(`${r.summary.I_percent.toFixed(3)}%`),
      ` with shared plans (${r.summary.held_flights} of ${r.summary.flights} flights held before take-off, ${meanHold.toFixed(0)} s on average, longest ${maxHold.toFixed(0)} s). `,
    );
    if (r.stored && a.stored) {
      const same = Math.abs(r.stored.I_percent - r.summary.I_percent) < 5e-4 && Math.abs(a.stored.I_percent - a.summary.I_percent) < 5e-4;
      status.append(same
        ? "Replayed on a CPU; identical to the experiment's stored values for this scene."
        : `Replayed on a CPU; the experiment's GPU runs gave ${a.stored.I_percent.toFixed(3)}% and ${r.stored.I_percent.toFixed(3)}% for this scene.`);
    }
    for (const [i, p] of panes.entries()) {
      p.canvas.setAttribute("aria-label", `${SIDES[i].title}: ${runs[i].summary.I_percent.toFixed(3)}% of airborne time in violation`);
    }
  }

  // ---- drawing
  let lastCounters = -1;
  function draw() {
    const d = dpr(), t = clock.t;
    const stat = statics.get(net, cam, theme, d);
    panes.forEach((p, i) => {
      const ctx = p.canvas.getContext("2d");
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(stat, 0, 0);
      ctx.setTransform(d, 0, 0, d, 0, 0);
      p._c = runs[i] ? drawDynamic(ctx, runs[i], net, t, cam, theme, { trails: state.trails }) : null;
    });
    if (!runs[0] || !runs[1]) return;
    const now = performance.now();
    if (now - lastCounters > 90 || !clock.playing) {
      lastCounters = now;
      panes.forEach((p, i) => {
        const run = runs[i];
        p.counters.air.textContent = String(p._c.airborne);
        p.counters.viol.textContent = `${violationSoFar(run, t).toFixed(3)}%`;
        p.counters.pairs.textContent = String(p._c.pairsNow);
        p.counters.held.textContent = run.heldReleases.length ? `${heldSoFar(run, t)} / ${run.heldReleases.length}` : "0";
      });
      slider.value = String(t);
      timeEl.textContent = `${fmtTime(t)} / ${fmtTime(clock.T)}`;
    }
  }

  function loop(ts) {
    raf = 0;
    const dt = lastWall ? Math.min(0.1, (ts - lastWall) / 1000) : 0;
    lastWall = ts;
    const moved = clock.advance(dt);
    if (moved || dirty) { draw(); dirty = false; }
    if (visible && !document.hidden) raf = requestAnimationFrame(loop);
    else lastWall = 0;
  }
  function wake() { if (!raf && visible && !document.hidden) { lastWall = 0; raf = requestAnimationFrame(loop); } }

  clock.on((c) => {
    playBtn.textContent = c.playing ? "Pause" : (c.ended ? "Replay" : "Play");
    speedSeg.set(String(c.speed));
    dirty = true; wake();
  });

  // ---- interaction
  panes.forEach((p, i) => {
    let drag = null;
    p.wrap.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY, moved: false }; p.wrap.setPointerCapture(e.pointerId); });
    p.wrap.addEventListener("pointermove", (e) => {
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 2) { drag.moved = true; cam.pan(dx, dy); drag.x = e.clientX; drag.y = e.clientY; dirty = true; wake(); }
        return;
      }
      if (!runs[i]) return;
      const r = p.canvas.getBoundingClientRect();
      const sx = e.clientX - r.left, sy = e.clientY - r.top;
      const id = hitTest(runs[i], clock.t, cam, sx, sy);
      hover[i] = id;
      if (id >= 0) {
        const u = runs[i].uav[id];
        p.tip.textContent = `Flight ${u.id} · ${u.route} · operator ${"ABC"[u.op]}, class ${"SML"[u.cls]} · ${speedAt(u, clock.t).toFixed(1)} m/s` +
          (u.hold > 0 ? ` · held ${u.hold.toFixed(0)} s by the plan` : "");
        p.tip.hidden = false;
        p.tip.style.left = `${Math.min(sx + 12, r.width - 250)}px`; p.tip.style.top = `${Math.max(0, sy - 44)}px`;
      } else p.tip.hidden = true;
    });
    const end = () => { drag = null; };
    p.wrap.addEventListener("pointerup", end); p.wrap.addEventListener("pointercancel", end);
    p.wrap.addEventListener("pointerleave", () => { p.tip.hidden = true; hover[i] = -1; });
    p.wrap.addEventListener("dblclick", (e) => { const r = p.canvas.getBoundingClientRect(); cam.zoomAt(e.clientX - r.left, e.clientY - r.top, 1.6); dirty = true; wake(); });
  });
  root.addEventListener("keydown", (e) => {
    if (e.target.tagName === "SELECT" || e.target.tagName === "INPUT") return;
    if (e.key === " ") { e.preventDefault(); clock.toggle(); }
    else if (e.key === "ArrowRight") clock.seek(clock.t + 5);
    else if (e.key === "ArrowLeft") clock.seek(clock.t - 5);
    else if (["1", "2", "3"].includes(e.key)) clock.setSpeed(SPEEDS[Number(e.key) - 1]);
  });
  new ResizeObserver(() => { resize(); wake(); }).observe(panes[0].wrap);
  new IntersectionObserver((entries) => {
    visible = entries.some((en) => en.isIntersecting);
    if (visible) {
      wake();
      if (!autoplayed && runs[0] && !reduceMotion) { autoplayed = true; clock.play(); }
    } else if (clock.playing) clock.pause();
  }, { rootMargin: "100px" }).observe(root);
  document.addEventListener("visibilitychange", () => { if (document.hidden) clock.pause(); else wake(); });
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    theme = readTheme(root); const l = legend(theme); legendEl.replaceWith(l); legendEl = l; dirty = true; wake();
  });

  window.replayDebug = {
    finalI: (side) => { const r = runs[side === "right" ? 1 : 0]; return r ? violationSoFar(r, r.T) : null; },
    run: (side) => runs[side === "right" ? 1 : 0], index, net, clock, camera: cam, state, draw,
  };

  resize();
  await reload();
  return window.replayDebug;
}

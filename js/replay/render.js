// Canvas rendering: a cached static layer (network) and a per-frame dynamic layer (aircraft, violations, queues).
import { posAt, inViolation, isAirborne } from "./data.js";

const TAU = Math.PI * 2;
export const GLYPH = [5, 6.5, 8];                 // half-length in px by class S, M, L
const HELD_HALO_S = 45;                           // the held-flight halo fades over this many airborne seconds

export function readTheme(el) {
  const cs = getComputedStyle(el);
  const v = (name, fallback) => (cs.getPropertyValue(name) || fallback).trim();
  return {
    surface: v("--surface", "#fff"), ink: v("--ink", "#191919"), ink2: v("--ink2", "#666"), grid: v("--grid", "#e7e7e7"),
    tube: v("--tube", "#cfd8e2"), tubeEdge: v("--tube-edge", "#8ea2b9"), context: v("--context", "#eef0f3"),
    ops: [v("--op-a", "#257de0"), v("--op-b", "#f2a600"), v("--op-c", "#00b894")],
    violation: v("--violation", "#dc3c3d"), queue: v("--queue", "#666"),
    glyphStroke: v("--glyph-stroke", "rgba(25, 25, 25, 0.75)"),      // aircraft outline: dark on light surfaces, surface-coloured on dark
    font: getComputedStyle(document.body).fontFamily,
  };
}

/** Static layer: network drawn once per (size, camera version, theme) into an offscreen canvas. */
export class StaticLayer {
  constructor() { this.canvas = document.createElement("canvas"); this.key = ""; }
  get(net, cam, theme, dpr) {
    const key = `${cam.w}x${cam.h}@${dpr}#${cam.version}#${theme.surface}`;
    if (key !== this.key) { this.key = key; this.draw(net, cam, theme, dpr); }
    return this.canvas;
  }
  draw(net, cam, theme, dpr) {
    const c = this.canvas;
    c.width = Math.round(cam.w * dpr); c.height = Math.round(cam.h * dpr);
    const ctx = c.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = theme.surface; ctx.fillRect(0, 0, cam.w, cam.h);
    const [vx0, vy0, vx1, vy1] = cam.viewport();
    const inView = (x0, y0, x1, y1) => Math.max(x0, x1) >= vx0 - 100 && Math.min(x0, x1) <= vx1 + 100 && Math.max(y0, y1) >= vy0 - 100 && Math.min(y0, y1) <= vy1 + 100;
    // context: the rest of the city network as hairlines
    ctx.strokeStyle = theme.context; ctx.lineWidth = 1; ctx.beginPath();
    for (const [x0, y0, x1, y1] of net.context_tubes) {
      if (!inView(x0, y0, x1, y1)) continue;
      const a = cam.toScreen(x0, y0), b = cam.toScreen(x1, y1);
      ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
    }
    ctx.stroke();
    // corridor pieces used by the scene: true width, at least 3 px
    const w = Math.max(3, net.corridor_width_m * cam.scale);
    ctx.lineCap = "butt"; ctx.strokeStyle = theme.tube; ctx.lineWidth = w; ctx.beginPath();
    for (const t of net.tubes) {
      if (!inView(t.a[0], t.a[1], t.b[0], t.b[1])) continue;
      const a = cam.toScreen(t.a[0], t.a[1]), b = cam.toScreen(t.b[0], t.b[1]);
      ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
    }
    ctx.stroke();
    if (cam.scale > 0.03) {                    // centreline, and direction chevrons when there is room for them
      ctx.strokeStyle = theme.tubeEdge; ctx.lineWidth = 1; ctx.beginPath();
      for (const t of net.tubes) {
        if (!inView(t.a[0], t.a[1], t.b[0], t.b[1])) continue;
        const a = cam.toScreen(t.a[0], t.a[1]), b = cam.toScreen(t.b[0], t.b[1]);
        ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
        if (cam.scale > 0.08) {
          const dx = t.b[0] - t.a[0], dy = t.b[1] - t.a[1], len = Math.hypot(dx, dy);
          const ux = dx / len, uy = dy / len, step = 250;
          for (let s = step / 2; s < len; s += step) {
            const p = cam.toScreen(t.a[0] + ux * s, t.a[1] + uy * s);
            const h = Math.min(5, w * 0.45);
            const ax = ux, ay = -uy;             // screen direction of the flow
            ctx.moveTo(p[0] - ax * h - ay * h, p[1] - ay * h + ax * h);
            ctx.lineTo(p[0], p[1]);
            ctx.lineTo(p[0] - ax * h + ay * h, p[1] - ay * h - ax * h);
          }
        }
      }
      ctx.stroke();
    }
    // merge points
    ctx.strokeStyle = theme.ink2; ctx.lineWidth = 1; ctx.globalAlpha = 0.6; ctx.beginPath();
    const mr = Math.max(3, net.d_min_m * cam.scale);
    for (const m of net.merge_points) {
      const p = cam.toScreen(m.xy[0], m.xy[1]);
      ctx.moveTo(p[0] + mr, p[1]); ctx.arc(p[0], p[1], mr, 0, TAU);
    }
    ctx.stroke(); ctx.globalAlpha = 1;
    // exits: dashed goal circles
    ctx.setLineDash([3, 3]); ctx.strokeStyle = theme.ink2; ctx.beginPath();
    const gr = Math.max(5, net.goal_radius_m * cam.scale);
    for (const x of net.exits) {
      const p = cam.toScreen(x.goal[0], x.goal[1]);
      ctx.moveTo(p[0] + gr, p[1]); ctx.arc(p[0], p[1], gr, 0, TAU);
    }
    ctx.stroke(); ctx.setLineDash([]);
    // entries: hollow triangles along the spawn heading (aircraft are the only filled triangles)
    ctx.fillStyle = theme.surface; ctx.strokeStyle = theme.ink; ctx.lineWidth = 1.5; ctx.lineJoin = "round";
    for (const e of net.entries) {
      const p = cam.toScreen(e.xy[0], e.xy[1]);
      triangle(ctx, p[0], p[1], (e.heading_deg * Math.PI) / 180, 7);
      ctx.fill(); ctx.stroke();
    }
    // labels: behind the entry, beyond the goal circle; an exit label is dropped when the same port's entry is next to it
    if (cam.scale > 0.03) {
      const fs = cam.scale > 0.045 ? 11 : 10;
      ctx.font = `600 ${fs}px ${theme.font}`;
      ctx.lineJoin = "round"; ctx.lineWidth = 3; ctx.strokeStyle = theme.surface; ctx.fillStyle = theme.ink2;
      const placed = [];                                   // label boxes already drawn; later labels that collide are skipped
      const entryAt = new Map();
      for (const e of net.entries) {
        const p = cam.toScreen(e.xy[0], e.xy[1]);
        entryAt.set(e.id, p);
        const th = (e.heading_deg * Math.PI) / 180;
        const back = [-Math.cos(th), Math.sin(th)], side = [back[1], -back[0]];
        // behind the entry first; if that collides, beside it; as a last resort draw it anyway
        placeLabel(ctx, e.id, p, back, 14, fs, placed, false) || placeLabel(ctx, e.id, p, side, 12, fs, placed, false)
          || placeLabel(ctx, e.id, p, [-side[0], -side[1]], 12, fs, placed, false) || placeLabel(ctx, e.id, p, back, 14, fs, placed, true);
      }
      const ends = net.tubes.map((t) => t.b);
      for (const x of net.exits) {
        const p = cam.toScreen(x.goal[0], x.goal[1]);
        const ep = entryAt.get(x.id);
        if (ep && Math.hypot(ep[0] - p[0], ep[1] - p[1]) < 80) continue;   // the same port's entry label is next to it
        // flow direction into the goal: from the nearest tube end
        let best = null, bd = Infinity;
        for (const b of ends) { const d = (b[0] - x.goal[0]) ** 2 + (b[1] - x.goal[1]) ** 2; if (d < bd) { bd = d; best = b; } }
        let dir = [0, -1];
        if (best) { const dx = x.goal[0] - best[0], dy = x.goal[1] - best[1], l = Math.hypot(dx, dy) || 1; dir = [dx / l, -dy / l]; }
        placeLabel(ctx, x.id, p, dir, gr + 6, fs, placed, false);
      }
    }
  }
}

/** Haloed label at p + dir * dist (screen space), anchored away from the point; skipped when it would overlap one
 *  already placed (unless `force`), and recorded in `placed` when drawn. */
function placeLabel(ctx, text, p, dir, dist, fs, placed, force) {
  const x = p[0] + dir[0] * dist, y = p[1] + dir[1] * dist;
  const align = dir[0] > 0.35 ? "left" : dir[0] < -0.35 ? "right" : "center";
  const base = Math.abs(dir[0]) > 0.35 ? "middle" : dir[1] > 0 ? "top" : "bottom";
  const w = ctx.measureText(text).width + 4, h = fs + 2;
  const x0 = align === "left" ? x : align === "right" ? x - w : x - w / 2;
  const y0 = base === "top" ? y : base === "bottom" ? y - h : y - h / 2;
  const box = [x0, y0, x0 + w, y0 + h];
  if (!force && placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) return false;
  placed.push(box);
  ctx.textAlign = align; ctx.textBaseline = base;
  ctx.strokeText(text, x, y); ctx.fillText(text, x, y);
  return true;
}

/** Add an isosceles triangle centred at (x, y), pointing along world heading th (radians, y up), to the current path. */
export function trianglePath(ctx, x, y, th, h) {
  const c = Math.cos(th), s = -Math.sin(th);    // screen y is flipped
  const bx = -c * h * 0.9, by = -s * h * 0.9, nx = -s, ny = c;
  ctx.moveTo(x + c * h * 1.1, y + s * h * 1.1);
  ctx.lineTo(x + bx + nx * h * 0.7, y + by + ny * h * 0.7);
  ctx.lineTo(x + bx - nx * h * 0.7, y + by - ny * h * 0.7);
  ctx.closePath();
}
export function triangle(ctx, x, y, th, h) { ctx.beginPath(); trianglePath(ctx, x, y, th, h); }

/** Draw the dynamic layer at time t. Returns counters for the pane. */
export function drawDynamic(ctx, run, net, t, cam, theme, opts = {}) {
  const uav = run.uav;
  const W = cam.w, H = cam.h;
  let airborne = 0;
  // trails
  const trail = opts.trailSeconds || 0;
  if (trail > 0) {
    ctx.lineWidth = 1; ctx.globalAlpha = 0.35;
    for (let op = 0; op < theme.ops.length; op++) {          // one path per operator colour
      ctx.strokeStyle = theme.ops[op]; ctx.beginPath();
      for (const u of uav) {
        if (u.op !== op || !isAirborne(u, t)) continue;
        let first = true;
        for (let s = Math.max(u.dep, t - trail); s <= t; s += 2) {
          const p = posAt(u, s); if (!p) continue;
          const q = cam.toScreen(p[0], p[1]);
          if (first) { ctx.moveTo(q[0], q[1]); first = false; } else ctx.lineTo(q[0], q[1]);
        }
        const p = posAt(u, t); if (p) { const q = cam.toScreen(p[0], p[1]); ctx.lineTo(q[0], q[1]); }
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  // pairs closer than 50 m during this second
  const pairs = run.pairsByFrame.get(Math.min(run.T, Math.ceil(t))) || [];
  let pairsInView = 0;
  if (pairs.length) {
    ctx.strokeStyle = theme.violation; ctx.lineWidth = 2; ctx.beginPath();
    for (const [i, j] of pairs) {
      const a = posAt(uav[i], t), b = posAt(uav[j], t);
      if (!a || !b) continue;
      const p = cam.toScreen(a[0], a[1]), q = cam.toScreen(b[0], b[1]);
      if ((p[0] >= 0 && p[0] <= W && p[1] >= 0 && p[1] <= H) || (q[0] >= 0 && q[0] <= W && q[1] >= 0 && q[1] <= H)) pairsInView++;
      ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]);
    }
    ctx.stroke();
  }
  // aircraft: positions once; halos one by one (each fades), glyphs batched per operator; rings in a later pass so
  // that neighbours never cover them
  const ringR = Math.max(12, 25 * cam.scale);
  const violating = [], offscreen = [], glyphs = [];
  let hoverGlyph = null;
  ctx.lineJoin = "round";
  for (const u of uav) {
    const p = posAt(u, t);
    if (!p) continue;
    airborne++;
    const q = cam.toScreen(p[0], p[1]);
    const viol = inViolation(u, t);
    const visible = q[0] >= -ringR && q[0] <= W + ringR && q[1] >= -ringR && q[1] <= H + ringR;
    if (viol) { if (visible) violating.push(q); else offscreen.push(q); }
    if (!visible) continue;
    if (u.hold > 0 && t - u.dep < HELD_HALO_S) {       // held by the plan: a fading dashed halo after take-off
      ctx.globalAlpha = 1 - (t - u.dep) / HELD_HALO_S;
      ctx.setLineDash([3, 2]); ctx.strokeStyle = theme.ink2; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(q[0], q[1], GLYPH[u.cls] + 5, 0, TAU); ctx.stroke();
      ctx.setLineDash([]); ctx.globalAlpha = 1;
    }
    const g = [q[0], q[1], p[2], GLYPH[u.cls], u.op];
    glyphs.push(g);
    if (opts.hover === u.id) hoverGlyph = g;
  }
  ctx.lineWidth = 1.25; ctx.strokeStyle = theme.glyphStroke;
  for (let op = 0; op < theme.ops.length; op++) {
    ctx.beginPath();
    let any = false;
    for (const g of glyphs) if (g[4] === op) { trianglePath(ctx, g[0], g[1], g[2], g[3]); any = true; }
    if (!any) continue;
    ctx.fillStyle = theme.ops[op]; ctx.fill(); ctx.stroke();
  }
  if (hoverGlyph) {
    ctx.strokeStyle = theme.ink; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(hoverGlyph[0], hoverGlyph[1], hoverGlyph[3] + 4, 0, TAU); ctx.stroke();
  }
  if (violating.length) {
    ctx.fillStyle = theme.violation; ctx.strokeStyle = theme.violation; ctx.lineWidth = 2;
    for (const q of violating) {
      ctx.globalAlpha = 0.18; ctx.beginPath(); ctx.arc(q[0], q[1], ringR, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1; ctx.stroke();
    }
  }
  // conflicts outside the view: red chevrons on the edge, pointing at them
  if (offscreen.length) {
    ctx.fillStyle = theme.violation;
    for (const q of offscreen) {
      const cx = Math.min(W - 10, Math.max(10, q[0])), cy = Math.min(H - 10, Math.max(10, q[1]));
      const th = Math.atan2(-(q[1] - cy), q[0] - cx);     // world-style heading (y up) towards the aircraft
      triangle(ctx, cx, cy, th, 6); ctx.fill();
    }
  }
  // ground queues: released but not yet departed, stacked behind the entry
  const byEntry = new Map();
  for (const u of uav) {
    if (u.release <= t && (u.dep == null || t < u.dep)) {
      if (!byEntry.has(u.entry)) byEntry.set(u.entry, []);
      byEntry.get(u.entry).push(u);
    }
  }
  if (byEntry.size) {
    const entry = entriesById(net);
    ctx.lineWidth = 1.5;
    for (const [id, list] of byEntry) {
      const e = entry.get(id); if (!e) continue;
      list.sort((a, b) => a.release - b.release);
      const th = (e.heading_deg * Math.PI) / 180, bx = -Math.cos(th), by = Math.sin(th);   // behind, in screen space
      const p = cam.toScreen(e.xy[0], e.xy[1]);
      list.forEach((u, k) => {
        const d = 16 + 11 * k;
        ctx.beginPath(); ctx.arc(p[0] + bx * d, p[1] + by * d, 4.5, 0, TAU);
        if (u.hold > 0) { ctx.globalAlpha = 0.5; ctx.fillStyle = theme.ink2; ctx.fill(); ctx.globalAlpha = 1; }
        else { ctx.strokeStyle = theme.queue; ctx.stroke(); }
      });
    }
  }
  return { airborne, pairsNow: pairs.length, pairsInView };
}

const entryIndex = new WeakMap();
function entriesById(net) {
  if (!entryIndex.has(net)) entryIndex.set(net, new Map(net.entries.map((e) => [e.id, e])));
  return entryIndex.get(net);
}

/** Index of the airborne UAV nearest to screen point (sx, sy) within radius px, or -1. */
export function hitTest(run, t, cam, sx, sy, radius = 14) {
  let best = -1, bd = radius * radius;
  for (const u of run.uav) {
    const p = posAt(u, t); if (!p) continue;
    const q = cam.toScreen(p[0], p[1]);
    const d = (q[0] - sx) ** 2 + (q[1] - sy) ** 2;
    if (d < bd) { bd = d; best = u.id; }
  }
  return best;
}

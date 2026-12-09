// Canvas rendering: a cached static layer (network) and a per-frame dynamic layer (aircraft, violations, queues).
import { posAt, inViolation, isAirborne } from "./data.js";

const TAU = Math.PI * 2;
const GLYPH = [4.5, 6, 7.5];                 // half-length in px by class S, M, L

export function readTheme(el) {
  const cs = getComputedStyle(el);
  const v = (name, fallback) => (cs.getPropertyValue(name) || fallback).trim();
  return {
    surface: v("--surface", "#fff"), ink: v("--ink", "#191919"), ink2: v("--ink2", "#666"), grid: v("--grid", "#e7e7e7"),
    tube: v("--tube", "#d9e0e8"), tubeEdge: v("--tube-edge", "#9fb0c4"), context: v("--context", "#e6e8ec"),
    ops: [v("--op-a", "#257de0"), v("--op-b", "#f2a600"), v("--op-c", "#00b894")],
    violation: v("--violation", "#dc3c3d"), queue: v("--queue", "#666"),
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
    // corridor pieces used by the scene: true width, at least 2 px
    const w = Math.max(2, net.corridor_width_m * cam.scale);
    ctx.lineCap = "butt"; ctx.strokeStyle = theme.tube; ctx.lineWidth = w; ctx.beginPath();
    for (const t of net.tubes) {
      if (!inView(t.a[0], t.a[1], t.b[0], t.b[1])) continue;
      const a = cam.toScreen(t.a[0], t.a[1]), b = cam.toScreen(t.b[0], t.b[1]);
      ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
    }
    ctx.stroke();
    if (cam.scale > 0.03) {                    // centreline and direction chevrons
      ctx.strokeStyle = theme.tubeEdge; ctx.lineWidth = 1; ctx.beginPath();
      for (const t of net.tubes) {
        if (!inView(t.a[0], t.a[1], t.b[0], t.b[1])) continue;
        const a = cam.toScreen(t.a[0], t.a[1]), b = cam.toScreen(t.b[0], t.b[1]);
        ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
        if (cam.scale > 0.04) {
          const dx = t.b[0] - t.a[0], dy = t.b[1] - t.a[1], len = Math.hypot(dx, dy);
          const ux = dx / len, uy = dy / len, step = 250;
          for (let s = step / 2; s < len; s += step) {
            const px = t.a[0] + ux * s, py = t.a[1] + uy * s;
            const p = cam.toScreen(px, py);
            const h = Math.min(5, w * 0.45);
            // chevron pointing along +u (screen y is flipped)
            const ax = ux, ay = -uy;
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
    // entries: triangles along the spawn heading
    ctx.fillStyle = theme.ink;
    for (const e of net.entries) {
      const p = cam.toScreen(e.xy[0], e.xy[1]);
      const th = (e.heading_deg * Math.PI) / 180;
      triangle(ctx, p[0], p[1], th, 7);
      ctx.fill();
    }
    // labels
    if (cam.scale > 0.045) {
      ctx.font = `600 11px ${getComputedStyle(document.body).fontFamily}`;
      ctx.fillStyle = theme.ink2; ctx.textAlign = "center"; ctx.textBaseline = "top";
      for (const e of net.entries) { const p = cam.toScreen(e.xy[0], e.xy[1]); ctx.fillText(e.id, p[0], p[1] + 9); }
      ctx.textBaseline = "bottom";
      for (const x of net.exits) { const p = cam.toScreen(x.goal[0], x.goal[1]); ctx.fillText(x.id, p[0], p[1] - gr - 2); }
    }
  }
}

/** Path of an isosceles triangle centred at (x, y) pointing along world heading th (radians, y up). */
function triangle(ctx, x, y, th, h) {
  const c = Math.cos(th), s = -Math.sin(th);    // screen y is flipped
  const bx = -c * h * 0.9, by = -s * h * 0.9, nx = -s, ny = c;
  ctx.beginPath();
  ctx.moveTo(x + c * h * 1.1, y + s * h * 1.1);
  ctx.lineTo(x + bx + nx * h * 0.7, y + by + ny * h * 0.7);
  ctx.lineTo(x + bx - nx * h * 0.7, y + by - ny * h * 0.7);
  ctx.closePath();
}

/** Draw the dynamic layer at time t. Returns counters for the pane. */
export function drawDynamic(ctx, run, net, t, cam, theme, opts = {}) {
  const uav = run.uav;
  let airborne = 0;
  // trails
  if (opts.trails) {
    ctx.lineWidth = 1; ctx.globalAlpha = 0.35;
    for (const u of uav) {
      if (!isAirborne(u, t)) continue;
      ctx.strokeStyle = theme.ops[u.op]; ctx.beginPath();
      let first = true;
      for (let s = Math.max(u.dep, t - 8); s <= t; s += 2) {
        const p = posAt(u, s); if (!p) continue;
        const q = cam.toScreen(p[0], p[1]);
        if (first) { ctx.moveTo(q[0], q[1]); first = false; } else ctx.lineTo(q[0], q[1]);
      }
      const p = posAt(u, t); if (p) { const q = cam.toScreen(p[0], p[1]); ctx.lineTo(q[0], q[1]); }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  // pairs closer than 50 m during this second
  const pairs = run.pairsByFrame.get(Math.min(run.T, Math.ceil(t))) || [];
  if (pairs.length) {
    ctx.strokeStyle = theme.violation; ctx.lineWidth = 1.5; ctx.beginPath();
    for (const [i, j] of pairs) {
      const a = posAt(uav[i], t), b = posAt(uav[j], t);
      if (!a || !b) continue;
      const p = cam.toScreen(a[0], a[1]), q = cam.toScreen(b[0], b[1]);
      ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]);
    }
    ctx.stroke();
  }
  // aircraft
  const ringR = Math.max(8, 25 * cam.scale);
  for (const u of uav) {
    const p = posAt(u, t);
    if (!p) continue;
    airborne++;
    const q = cam.toScreen(p[0], p[1]);
    if (inViolation(u, t)) {
      ctx.strokeStyle = theme.violation; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(q[0], q[1], ringR, 0, TAU); ctx.stroke();
    }
    triangle(ctx, q[0], q[1], p[2], GLYPH[u.cls]);
    ctx.fillStyle = theme.ops[u.op]; ctx.fill();
    ctx.strokeStyle = theme.surface; ctx.lineWidth = 1; ctx.stroke();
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
    const entry = new Map(net.entries.map((e) => [e.id, e]));
    ctx.lineWidth = 1.5; ctx.strokeStyle = theme.queue;
    for (const [id, list] of byEntry) {
      const e = entry.get(id); if (!e) continue;
      list.sort((a, b) => a.release - b.release);
      const th = (e.heading_deg * Math.PI) / 180, bx = -Math.cos(th), by = Math.sin(th);   // behind, in screen space
      const p = cam.toScreen(e.xy[0], e.xy[1]);
      list.forEach((u, k) => {
        const d = 14 + 9 * k;
        ctx.setLineDash(u.hold > 0 ? [2, 2] : []);
        ctx.beginPath(); ctx.arc(p[0] + bx * d, p[1] + by * d, 3.5, 0, TAU); ctx.stroke();
      });
    }
    ctx.setLineDash([]);
  }
  return { airborne, pairsNow: pairs.length };
}

/** Index of the airborne UAV nearest to screen point (sx, sy) within radius px, or -1. */
export function hitTest(run, t, cam, sx, sy, radius = 12) {
  let best = -1, bd = radius * radius;
  for (const u of run.uav) {
    const p = posAt(u, t); if (!p) continue;
    const q = cam.toScreen(p[0], p[1]);
    const d = (q[0] - sx) ** 2 + (q[1] - sy) ** 2;
    if (d < bd) { bd = d; best = u.id; }
  }
  return best;
}

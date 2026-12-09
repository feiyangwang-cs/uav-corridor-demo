// World (local metres, y up) <-> screen (CSS pixels, y down) transform shared by the replay panes.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export class Camera {
  constructor() {
    this.w = 1; this.h = 1;
    this.scale = 0.05;          // px per metre
    this.cx = 0; this.cy = 0;   // world centre
    this.fitScale = 0.01;       // scale of the last fit(); the zoom-out limit follows it
    this.maxScale = 2;
    this.version = 0;           // bumps on every change; the static layer caches on it
  }
  setSize(w, h) {
    if (w === this.w && h === this.h) return;
    const ratio = this.w > 1 ? w / this.w : 1;
    this.w = w; this.h = h;
    if (this.w > 1) { this.scale *= ratio; this.fitScale *= ratio; }
    this.version++;
  }
  fit(bbox, pad = 0.05) {
    const [x0, y0, x1, y1] = bbox;
    const sw = (this.w * (1 - 2 * pad)) / Math.max(1, x1 - x0);
    const sh = (this.h * (1 - 2 * pad)) / Math.max(1, y1 - y0);
    this.scale = Math.min(sw, sh);
    this.fitScale = this.scale;
    this.cx = (x0 + x1) / 2; this.cy = (y0 + y1) / 2;
    this.version++;
  }
  toScreen(x, y) { return [this.w / 2 + (x - this.cx) * this.scale, this.h / 2 - (y - this.cy) * this.scale]; }
  toWorld(sx, sy) { return [this.cx + (sx - this.w / 2) / this.scale, this.cy - (sy - this.h / 2) / this.scale]; }
  zoomAt(sx, sy, factor) {
    const [wx, wy] = this.toWorld(sx, sy);
    this.scale = clamp(this.scale * factor, this.fitScale / 1.5, this.maxScale);
    const [nx, ny] = this.toWorld(sx, sy);
    this.cx += wx - nx; this.cy += wy - ny;
    this.version++;
  }
  pan(dx, dy) { this.cx -= dx / this.scale; this.cy += dy / this.scale; this.version++; }
  /** World-space rectangle currently visible: [x0, y0, x1, y1]. */
  viewport() {
    const [x0, y1] = this.toWorld(0, 0), [x1, y0] = this.toWorld(this.w, this.h);
    return [x0, y0, x1, y1];
  }
}

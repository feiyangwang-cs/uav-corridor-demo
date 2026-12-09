// Simulation clock shared by both panes: t in simulated seconds, speed in simulated seconds per wall second.

export class Clock {
  constructor(T = 1, speed = 5) {
    this.T = T; this.t = 0; this.speed = speed; this.playing = false; this.ended = false;
    this._subs = new Set();
  }
  on(fn) { this._subs.add(fn); return () => this._subs.delete(fn); }
  emit() { for (const f of this._subs) f(this); }
  setLength(T) { this.T = T; if (this.t > T) this.t = T; this.emit(); }
  play() { if (this.t >= this.T) this.t = 0; this.playing = true; this.ended = false; this.emit(); }
  pause() { this.playing = false; this.emit(); }
  toggle() { this.playing ? this.pause() : this.play(); }
  seek(t) { this.t = Math.min(this.T, Math.max(0, t)); this.ended = this.t >= this.T; this.emit(); }
  setSpeed(s) { this.speed = s; this.emit(); }
  /** Advance by a wall-clock interval in seconds; returns true when t changed. */
  advance(dtWall) {
    if (!this.playing) return false;
    this.t += dtWall * this.speed;
    if (this.t >= this.T) { this.t = this.T; this.playing = false; this.ended = true; }
    this.emit();
    return true;
  }
}

export function fmtTime(t) {
  const s = Math.max(0, Math.round(t));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

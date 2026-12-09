// Data loading and decoding for the replay. Run files follow the schema "uav-corridor-demo/run/2" written by the
// export script: per UAV, 1 Hz series from frame t0; x, y (local metres, y up) and v (0.1 m/s) stored as first
// differences; viol as sparse [[k, n], …] = 0.1 s substeps in (k−1, k] with a neighbour closer than 50 m; act as
// sparse [[k, n], …] for the seconds that were not fully airborne (default 10). 100 · Σviol / Σact is the experiment's I%.

const SCHEMAS = { "uav-corridor-demo/run/1": 1, "uav-corridor-demo/run/2": 2 };
const ACT_FULL = 10, INT16 = 32767;
const jsonCache = new Map(), runCache = new Map();

function fetchJSON(url) {
  return fetch(url).then((r) => {
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    return r.json();
  });
}

/** Small files (index, network): the parsed JSON is cached. */
export function loadJSON(url) {
  if (!jsonCache.has(url)) jsonCache.set(url, fetchJSON(url).catch((e) => { jsonCache.delete(url); throw e; }));
  return jsonCache.get(url);
}

/** Run files: only the decoded run is kept, never the raw JSON. */
export function loadRun(url) {
  if (!runCache.has(url)) runCache.set(url, fetchJSON(url).then(decodeRun).catch((e) => { runCache.delete(url); throw e; }));
  return runCache.get(url);
}

function undelta(d) {
  const o = new Int16Array(d.length);
  let s = 0;
  for (let i = 0; i < d.length; i++) {
    s += d[i];
    if (s > INT16 || s < -INT16) throw new Error("series value outside the int16 range");
    o[i] = s;
  }
  return o;
}
function checked(a) {
  for (const q of a) if (q > INT16 || q < -INT16) throw new Error("series value outside the int16 range");
  return Int16Array.from(a);
}
function dense(sparse, n, fill) {
  const o = new Uint8Array(n).fill(fill);
  for (const [k, v] of sparse) {
    if (k < 0 || k >= n || v < 0 || v > ACT_FULL) throw new Error("sparse counter out of range");
    o[k] = v;
  }
  return o;
}

export function decodeRun(raw) {
  const version = SCHEMAS[raw.schema];
  if (!version) throw new Error(`unknown run schema ${raw.schema}`);
  const T = raw.T;
  const uav = raw.uav.map((u) => {
    const n = u.x.length;
    if (u.y.length !== n || u.v.length !== n) throw new Error(`flight ${u.id}: series lengths differ`);
    if (u.t0 != null && u.t0 + n - 1 > T) throw new Error(`flight ${u.id}: frames beyond T`);
    const series = version === 2
      ? { x: undelta(u.x), y: undelta(u.y), v: undelta(u.v), viol: dense(u.viol, n, 0), act: dense(u.act, n, ACT_FULL) }
      : { x: checked(u.x), y: checked(u.y), v: checked(u.v), viol: Uint8Array.from(u.viol), act: Uint8Array.from(u.act) };
    return { ...u, n, ...series };
  });
  const violK = new Float64Array(T + 2), actK = new Float64Array(T + 2);
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  for (const u of uav) {
    if (u.t0 == null) continue;
    for (let k = 0; k < u.n; k++) {
      violK[u.t0 + k] += u.viol[k]; actK[u.t0 + k] += u.act[k];
      if (u.viol[k]) {
        const x = u.x[k], y = u.y[k];
        if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y;
      }
    }
  }
  const cumViol = new Float64Array(T + 2), cumAct = new Float64Array(T + 2);
  for (let k = 0; k <= T + 1; k++) {
    cumViol[k] = (k ? cumViol[k - 1] : 0) + violK[k];
    cumAct[k] = (k ? cumAct[k - 1] : 0) + actK[k];
  }
  const pairsByFrame = new Map();
  const pairCount = new Uint16Array(T + 2);
  for (const [t, i, j] of raw.pairs) {
    if (!pairsByFrame.has(t)) pairsByFrame.set(t, []);
    pairsByFrame.get(t).push([i, j]);
    pairCount[Math.min(T + 1, t)]++;
  }
  let firstPair = -1;
  for (let k = 0; k <= T + 1; k++) if (pairCount[k]) { firstPair = k; break; }
  // start of the busiest 30-second window
  const win = 30;
  let sum = 0, bestSum = 0, bestEnd = -1;
  for (let k = 0; k <= T + 1; k++) {
    sum += pairCount[k];
    if (k >= win) sum -= pairCount[k - win];
    if (sum > bestSum) { bestSum = sum; bestEnd = k; }
  }
  const busiest = bestEnd >= 0 ? Math.max(0, bestEnd - win) : -1;
  const heldReleases = uav.filter((u) => u.hold > 0).map((u) => u.release).sort((a, b) => a - b);
  const { uav: _u, pairs: _p, ...meta } = raw;
  return {
    meta, T, uav, cumViol, cumAct, pairsByFrame, pairCount, firstPair, busiest, heldReleases,
    conflictBox: bx0 < Infinity ? [bx0, by0, bx1, by1] : null,
    summary: raw.summary, stored: raw.stored,
  };
}

export function unionBox(a, b) {
  if (!a) return b;
  if (!b) return a;
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

export function padBox(box, pad, limit) {
  const b = [box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad];
  if (limit) { b[0] = Math.max(b[0], limit[0]); b[1] = Math.max(b[1], limit[1]); b[2] = Math.min(b[2], limit[2]); b[3] = Math.min(b[3], limit[3]); }
  return b;
}

/** Share of airborne time in violation up to time t, in percent (equals summary.I_percent at t = T). */
export function violationSoFar(run, t) {
  const k = Math.min(run.T, Math.max(0, Math.floor(t)));
  return run.cumAct[k] ? (100 * run.cumViol[k]) / run.cumAct[k] : 0;
}

/** Number of planned holds already known at time t (a hold applies from the flight's release). */
export function heldSoFar(run, t) {
  const a = run.heldReleases;
  let lo = 0, hi = a.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] <= t) lo = m + 1; else hi = m; }
  return lo;
}

export function isAirborne(u, t) {
  return u.dep != null && t >= u.dep && (u.arr == null || t < u.arr);
}

/** Interpolated [x, y, heading] of UAV u at time t, or null when it is not airborne. */
export function posAt(u, t) {
  if (u.t0 == null || !isAirborne(u, t)) return null;
  let s = t - u.t0;
  if (s < 0) s = 0;
  let k = Math.floor(s);
  if (k >= u.n - 1) {
    k = u.n - 1;
    const p = k > 0 ? k - 1 : 0;
    return [u.x[k], u.y[k], headingBetween(u, p, k)];
  }
  const f = s - k;
  return [u.x[k] + (u.x[k + 1] - u.x[k]) * f, u.y[k] + (u.y[k + 1] - u.y[k]) * f, headingBetween(u, k, k + 1)];
}

function headingBetween(u, a, b) {
  let dx = u.x[b] - u.x[a], dy = u.y[b] - u.y[a];
  // a stationary sample: look one step further back for a direction
  for (let q = a - 1; dx === 0 && dy === 0 && q >= 0; q--) { dx = u.x[b] - u.x[q]; dy = u.y[b] - u.y[q]; }
  return Math.atan2(dy, dx);
}

/** True when UAV u had a neighbour closer than 50 m during the second that contains t. */
export function inViolation(u, t) {
  if (u.t0 == null) return false;
  let k = Math.ceil(t) - u.t0;
  if (k < 0) k = 0;
  if (k > u.n - 1) k = u.n - 1;
  return u.viol[k] > 0;
}

export function speedAt(u, t) {
  if (u.t0 == null) return 0;
  let k = Math.round(t - u.t0);
  if (k < 0) k = 0;
  if (k > u.n - 1) k = u.n - 1;
  return u.v[k] / 10;
}

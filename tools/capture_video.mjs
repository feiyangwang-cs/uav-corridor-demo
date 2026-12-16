// Renders the frames of the homepage teaser video: drives headless Chrome over the DevTools protocol, loads
// tools/make_video.html, calls renderAt(t) for every frame and saves one PNG per frame. Node 22+ (built-in WebSocket).
// From the repository root:
//   python3 -m http.server 8000 &
//   node tools/capture_video.mjs "http://localhost:8000/tools/make_video.html" /tmp/uav-frames 184 250 30 6
//   ffmpeg -framerate 30 -i /tmp/uav-frames/f%04d.png -vf "scale=960:720:flags=lanczos,format=yuv420p" \
//     -c:v libx264 -preset slow -crf 27 -profile:v high -movflags +faststart -an uav-corridor.mp4
// Arguments: page URL, output folder, first and last simulated second, frames per second, playback speed, and
// optionally the frame width and height in CSS pixels (default 960 720; frames are saved at twice that size).
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [url, outDir, t0s, t1s, fpss, speeds, Ws = "960", Hs = "720"] = process.argv.slice(2);
const t0 = +t0s, t1 = +t1s, fps = +fpss, speed = +speeds, VW = +Ws, VH = +Hs;
mkdirSync(outDir, { recursive: true });

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const port = 9333;
const chrome = spawn(CHROME, [
  "--headless=new", "--disable-gpu", "--hide-scrollbars", `--remote-debugging-port=${port}`,
  `--user-data-dir=${mkdtempSync(join(tmpdir(), "chrome-"))}`, `--window-size=${VW},${VH}`, "--force-device-scale-factor=2", "about:blank",
], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 50; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); if (targets.length) break; } catch {}
  await sleep(200);
}
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async (expr) => {
  const m = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (m.result?.exceptionDetails) throw new Error(JSON.stringify(m.result.exceptionDetails));
  return m.result?.result?.value;
};

await send("Emulation.setDeviceMetricsOverride", { width: VW, height: VH, deviceScaleFactor: 2, mobile: false });
await send("Page.navigate", { url });
for (let i = 0; ; i++) {
  if (await evaluate("document.body && document.body.dataset.ready === '1'").catch(() => false)) break;
  if (i > 150) throw new Error("page did not become ready");
  await sleep(200);
}
await evaluate("document.fonts.ready.then(() => true)");

const n = Math.round(((t1 - t0) / speed) * fps);
for (let k = 0; k < n; k++) {
  const t = t0 + (k * speed) / fps;
  await evaluate(`renderAt(${t})`);
  const shot = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(`${outDir}/f${String(k).padStart(4, "0")}.png`, Buffer.from(shot.result.data, "base64"));
}
console.log(`${n} frames`);
ws.close(); chrome.kill();

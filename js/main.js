import { inlineCharts } from "./charts.js";

inlineCharts();

const widget = document.getElementById("replay-widget");
if (widget) {
  const start = () => import("./replay/index.js").then((m) => m.mountReplay(widget)).catch((e) => {
    widget.textContent = `The replay could not start: ${e.message}`;
  });
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { io.disconnect(); start(); }
    }, { rootMargin: "600px" });
    io.observe(widget);
  } else start();
}

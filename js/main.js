import { inlineCharts } from "./charts.js";

inlineCharts();

// The replay sits in the first screen: start loading it at once.
const widget = document.getElementById("replay-widget");
if (widget) {
  import("./replay/index.js").then((m) => m.mountReplay(widget)).catch((e) => {
    widget.textContent = `The replay could not start: ${e.message}`;
  });
}

// The interactive map is embedded only where there is room for it; elsewhere the figure links to the map page.
const embed = document.querySelector(".map-embed[data-src]");
if (embed && window.matchMedia("(min-width: 861px)").matches) {
  const insert = () => {
    const f = document.createElement("iframe");
    f.className = "mapframe"; f.src = embed.dataset.src; f.title = "Interactive map of the Boston corridor network"; f.loading = "lazy";
    embed.prepend(f); embed.classList.add("live");
  };
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { io.disconnect(); insert(); } }, { rootMargin: "400px" });
    io.observe(embed);
  } else insert();
}

// Print: open the number tables (closed <details> do not print) and close them again afterwards.
window.addEventListener("beforeprint", () => {
  for (const d of document.querySelectorAll("details:not([open])")) { d.open = true; d.dataset.printOpened = "1"; }
});
window.addEventListener("afterprint", () => {
  for (const d of document.querySelectorAll("details[data-print-opened]")) { d.open = false; delete d.dataset.printOpened; }
});

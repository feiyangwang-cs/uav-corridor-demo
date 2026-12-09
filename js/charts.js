// Inline each chart SVG and its table twin, so page CSS (dark mode) applies and <title> tooltips work.
export async function inlineCharts(root = document) {
  const figs = root.querySelectorAll("figure.chart[data-chart]");
  await Promise.all([...figs].map(async (fig) => {
    const name = fig.dataset.chart;
    const slot = fig.querySelector(".chart-slot"), tslot = fig.querySelector(".table-slot");
    try {
      const [svg, table] = await Promise.all([
        fetch(`assets/charts/${name}.svg`).then((r) => r.text()),
        fetch(`assets/charts/${name}.table.html`).then((r) => r.text()),
      ]);
      const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
      const node = doc.documentElement;
      if (node.nodeName === "svg") { slot.textContent = ""; slot.append(document.importNode(node, true)); }
      if (tslot) { tslot.innerHTML = table; }   // our own generated static fragment
    } catch (e) {
      const img = document.createElement("img");
      img.src = `assets/charts/${name}.svg`; img.alt = fig.querySelector(".takeaway")?.textContent || name;
      slot.textContent = ""; slot.append(img);
    }
  }));
}

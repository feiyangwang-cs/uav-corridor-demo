# Tools

- `make_charts.py` — regenerates `assets/charts/*.svg` and the `*.table.html` twins from `data/results/*.json`.
  Standard library only: `python3 tools/make_charts.py`.
- `check_links.py` — checks that every local `href`/`src` in the HTML files exists (exact case) and that the JSON
  data parses: `python3 tools/check_links.py`.
- `make_attribution.py` — renders `ATTRIBUTION.md` as `attribution.html` (GitHub Pages serves Markdown as a download).
  Run it after editing the Markdown file.
- `make_teaser.html` — draws `assets/figures/teaser.png` (2400 × 1350), a summary figure for linking to the project:
  one moment of an example scene without and with shared take-off plans, and the headline numbers read from
  `data/results/r4_gates.json`. The headless Chrome command is in the comment at the top of the file.
- `make_video.html` and `capture_video.mjs` — render the 11-second teaser video on the personal homepage: a close-up
  of one merge of scene 37004 (rule-based controller, merge point V16.M, simulated seconds 184–250 at 6×), without and
  with shared take-off plans, one above the other. Every aircraft carries a circle of radius 25 m, so overlapping
  circles mean a pair closer than 50 m. The commands are in the comment at the top of `capture_video.mjs`; the video
  itself is not stored in this repository.

## Regenerating the replay data

`data/network.json` and `data/runs/*.json` were written by an export script that lives next to the research code
(not in this repository). It re-flies the stored experiment scenes on a CPU through the same evaluation path as the
experiments, with the stored ground holds and take-off jitter, and records once per second: position, speed, and the
simulator's 0.1 s counters of airborne and separation-violation substeps per flight, plus every pair of aircraft that
came within 50 m. The final value of `100 × Σ violation substeps / Σ airborne substeps` is the experiment's metric.

Run file schema: `uav-corridor-demo/run/2`. Per flight, the series start at frame `t0` (seconds). `x`, `y` (local
metres, y up) and `v` (0.1 m/s) are stored as first differences, the first element absolute. `viol` is a sparse list
`[[k, n], …]` of the substeps in the second ending at frame `k` with a neighbour closer than 50 m (default 0); `act`
is a sparse list of the seconds that were not fully airborne (default 10). `pairs` lists `[t, i, j]` for pairs
closer than 50 m during the second ending at `t`. `data/runs/index.json` (schema `uav-corridor-demo/index/2`) lists
the runs with their labels and headline values; the page reads scenes and controllers from it.

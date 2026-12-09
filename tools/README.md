# Tools

- `make_charts.py` — regenerates `assets/charts/*.svg` and the `*.table.html` twins from `data/results/*.json`.
  Standard library only: `python3 tools/make_charts.py`.
- `check_links.py` — checks that every local `href`/`src` in the HTML files exists and that the JSON data parses:
  `python3 tools/check_links.py`.

## Regenerating the replay data

`data/network.json` and `data/runs/*.json` were written by an export script that lives next to the research code
(not in this repository). It re-flies the stored experiment scenes on a CPU through the same evaluation path as the
experiments, with the stored ground holds and take-off jitter, and records once per second: position, speed, and the
simulator's 0.1 s counters of airborne and separation-violation substeps per flight, plus every pair of aircraft that
came within 50 m. The final value of `100 × Σ violation substeps / Σ airborne substeps` is the experiment's metric.

Run file schema: `uav-corridor-demo/run/1`. Per flight, arrays start at frame `t0` (seconds); `x`, `y` are local
metres (y up), `v` is in 0.1 m/s, `viol`/`act` count substeps in the second ending at that frame. `pairs` lists
`[t, i, j]` for pairs closer than 50 m during the second ending at `t`.

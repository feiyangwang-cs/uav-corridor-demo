# Attribution

## Research this work builds on

- J. J. Aloor and H. Balakrishnan, *Decentralized Coordination of Autonomous Traffic Through Advanced Air Mobility
  Corridors*, AIAA SciTech Forum, 2026.
- J. J. Aloor, A. Govada and H. Balakrishnan, *Decentralized Autonomous Traffic Management through Corridor Networks*,
  ATRDS, 2026.

Their published code (GPL-3.0) served as the reference implementation and training framework of the flight layer of
this study. **No part of that code is included in this repository.** The experiment code of this study, which builds on
it, is likewise not included; it is available on request.

## Data

- Corridor geometry (`data/network.json`, the data embedded in `map.html`, and the renderings in `assets/figures/`)
  contains information from **OpenStreetMap**, © OpenStreetMap contributors, made available under the
  **Open Database License** (ODbL). <https://www.openstreetmap.org/copyright>
- Map tiles shown in `map.html` are served by **Esri** (World Light Gray and World Dark Gray canvas basemaps) and
  the **U.S. Geological Survey** (The National Map topographic basemap); their attribution is displayed on the map.
- Replay data (`data/runs/`) and result tables (`data/results/`) are outputs of the simulation study described on the
  page.

## Software

- **Leaflet** 1.9.4, © Volodymyr Agafonkin and contributors, BSD-2-Clause (`vendor/leaflet/LICENSE`).
- The corridor network was built with OSMnx, GeoPandas and Shapely; the simulator and policies use PyTorch and NumPy.
  None of these are redistributed here.

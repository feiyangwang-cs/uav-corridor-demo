# Before making the repository public

- [ ] Advisor and collaborators have been told that this site goes public, and agree with how the work and the
      people are credited (method section and footer of the page, `attribution.html`). The paper is in preparation;
      only headline numbers are shown.
- [ ] `git ls-files` contains no `.pt`, `.npz`, `.pdf`, `.tar.gz` and no path containing `onpolicy`, `multiagent`,
      `mit/`, `uav-safe-merge` or `experiments/`.
- [ ] A search for local paths (`/Users/`, the local user name) and for the e-mail address over the repository
      finds nothing.
- [ ] Every number on the page can be traced to `data/results/*.json` or `data/runs/index.json`
      (sources are noted in HTML comments next to each number).
- [ ] Credits are complete: `grep -c` for OpenStreetMap, ODbL, Esri, Geological Survey, Leaflet and Aloor in
      `ATTRIBUTION.md` are all non-zero; `index.html` names OpenStreetMap, ODbL and Aloor and its footer links to
      `attribution.html`.
- [ ] No internal code names on the page (experiment or arm identifiers, script names); no suggestion of human
      external review (the independent re-computation was a script).
- [ ] `og:image` in `index.html` points at the final absolute URL
      (`https://<user>.github.io/uav-corridor-demo/assets/og.png`); the social preview is also uploaded under
      *Settings → General → Social preview*.
- [ ] `python3 tools/check_links.py` reports no missing local files; `attribution.html` is up to date with
      `ATTRIBUTION.md` (`python3 tools/make_attribution.py` changes nothing).
- [ ] `data/runs/index.json` and the run files carry no internal file names or paths (the exporter writes
      plain-language provenance only).
- [ ] After enabling Pages (*Settings → Pages → Deploy from a branch → main / root*), open the site in a private window
      and on a phone over mobile data; check that `curl -sI -H 'Accept-Encoding: gzip' <site>/data/runs/index.json`
      shows `content-encoding: gzip`.

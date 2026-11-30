# Harvard Simulator

Harvard and its neighbourhood in your browser, at real-world scale. The map is generated from **OpenStreetMap** data: about 2,350 real building footprints with OSM heights, levels and roof shapes, every mapped street, sidewalk, path and bridge, the lawns, the Charles River, fences, and around 1,200 mapped street trees.

**Coverage:** from the Charles (Weld Boathouse and Anderson Bridge) north through the river Houses, Harvard Square, Harvard Yard, the North Yard and the **Law School** (Langdell, Austin, Wasserstein, Hauser, Pound, Gannett House and others), up through Avon Hill to **9 Bowdoin Street**.

**Things to do**
- Walk, run, jump and bike around campus. Fall into the Charles if you like.
- Rub John Harvard's foot (`E` at the statue).
- Three speedruns, each with a saved personal best: **Yard Dash**, **Law School Run** (Yard → Law School → 9 Bowdoin St), and **River to Avon Hill**.
- Open the campus map (`M`) and click a landmark to fast-travel there.
- The HUD shows your current street name and neighbourhood.
- Touch controls work on phones.

## Run it
It's a static site with no build step:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000. Three.js is loaded from unpkg.

## Rebuilding the map from OpenStreetMap
```bash
pip install shapely
python3 tools/fetch_osm.py      # downloads raw OSM data → data/osm_raw.json (not committed)
python3 tools/build_campus.py   # processes it → data/campus.json (what the game loads)
```
`tools/fetch_osm.py` sets the bounding box. `tools/build_campus.py` sets the per-building style, height and roof overrides, and decides where the hand-built details go: the John Harvard statue, Johnston Gate, Widener's steps and columns, Memorial Church's steeple, the House towers and Tanner Fountain.

Where OSM has no height for a building, the height is estimated from its type and footprint. The House tower positions and some façade materials are approximations.

## Controls
`WASD`/arrows move · `Shift` run · `Space` jump · `B` bike · `E` interact · `M` map · drag to look · scroll to zoom · `Esc` menu · `R` restart a run

## Credits
Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License (ODbL).

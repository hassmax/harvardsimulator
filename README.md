# Harvard Simulator

Harvard and its neighbourhood in your browser, at real-world scale. The map is generated from **OpenStreetMap** data: about 2,350 real building footprints with OSM heights, levels and roof shapes, every mapped street, sidewalk, path and bridge, the lawns, the Charles River, fences, and around 1,200 mapped street trees.

**Coverage:** from the Charles (Weld Boathouse and Anderson Bridge) north through the river Houses, Harvard Square, Harvard Yard, the North Yard and the **Law School** (Langdell, Austin, Wasserstein, Hauser, Pound, Gannett House and others), up through Avon Hill to **9 Bowdoin Street**.

**Things to do**
- Walk, run, jump and bike around campus. Fall into the Charles if you like.
- Rub John Harvard's foot (`E` at the statue).
- Three speedruns, each with a saved personal best: **Yard Dash**, **Law School Run** (Yard → Law School → 9 Bowdoin St), and **River to Avon Hill**.
- Open the campus map (`M`) and click a landmark to fast-travel there.
- The HUD shows your current street name and neighbourhood.
- About 230 shops, restaurants and cafés from OSM, Mass Ave included, have their real names on signs on their buildings' street side.
- Touch controls work on phones.
- **Multiplayer and chat:** everyone who opens the link shares the same campus. You see other players walking, biking and swimming, with name tags. Press `Enter` to chat; messages appear in the chat log and as speech bubbles.

### Professors (AI stand-ins)
Profs. Noah Feldman, Kristen Eichensehr and Laura Weinrib stand around the Law School:
- Feldman is by Langdell's colonnade.
- Eichensehr is by Wasserstein Hall on Mass Ave.
- Weinrib is by Austin Hall's arches.

Walk up and press `E` to ask about their Fall 2026 courses, or ask in public chat with `@feldman …`, `@eichensehr …` or `@weinrib …`. Everyone on campus sees the answer.

They're AI characters, labelled "AI stand-in" everywhere, not the real professors. Every professor, in class or on campus, answers from their course's catalog description and from the real professor's own published work. Claude finds that work with web search before answering, attributes views to specific works, and the sources appear under each answer. Answers come from a small Cloudflare Worker that keeps the Claude API key out of the public site; see [`professor-api/README.md`](professor-api/README.md) to deploy it.

### Fall 2026 classes
Click the red **🎓 Go to class** button, or press `C`, to see **every Fall 2026 Harvard Law School course, listed by professor**: 271 course offerings taught by 217 faculty, with meeting times and real room codes from the HLS 2026–27 course catalog. Search by professor, course or room.

Pick a course and that professor's AI stand-in loads into a new classroom for it:
- Courses held in Austin Hall, including all of Feldman's, use an Austin classroom: wood-panelled front, three green chalkboards, globe lights.
- Everything else uses a Wasserstein classroom: tiered curved rows, a projection screen showing the course, and a window wall.

Each course–professor pair gets its own room, built the first time someone enters, so classmates in the same course see each other. Press `E` near the professor to ask about the subject. Press `E` at a front door, or click **Leave class**, to go back outside.

To refresh the list for a new catalog, download the PDF and run the builder:

```bash
curl -L -o catalog.pdf https://hls.harvard.edu/wp-content/uploads/course-catalogs/hls-course-catalog-2026-2027.pdf
```

```bash
python3 tools/build_courses.py catalog.pdf
```

The builder writes `data/courses.json`. Both the game and the professor service read it, so redeploy the service afterwards.

### How multiplayer works
There's no game server of our own. Positions and chat are relayed through free public **MQTT brokers** over secure WebSockets: `broker.emqx.io`, `broker.hivemq.com`, `test.mosquitto.org` and `public.cloud.shiftr.io`. The client is [mqtt.js](https://github.com/mqttjs/MQTT.js), loaded from unpkg.

Every player connects to all four brokers and publishes to each, so friends end up sharing at least one even if some are down or blocked. Duplicate messages are dropped. Hover over the "on campus" counter to see how many relays you're connected to.

Things to know:
- Messages pass through public test brokers, so anyone subscribed to the game's topic could read them. Chat isn't stored or moderated.
- The public brokers are free and best-effort, which is fine for a group of friends. For a big crowd you'd want your own broker; add `?mqtt=wss://your-broker/mqtt` to the URL to use one.
- Brokers on ports 8084, 8884 and 8081 may be blocked on very strict networks. `public.cloud.shiftr.io` uses the standard port 443.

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
`WASD`/arrows move · `Shift` run · `Space` jump · `B` bike · `E` interact · `M` map · `Enter` chat · drag to look · scroll to zoom · `Esc` menu · `R` restart a run


### Reference photos
The Law School buildings were modelled from these Wikimedia Commons photos. The photos are not included in the game.

- Langdell Hall: [1](https://commons.wikimedia.org/wiki/File:Langdell_Hall%2C_Harvard_Law_School%2C_Cambridge_MA.jpg), [2](https://commons.wikimedia.org/wiki/File:Langdell_Hall_-_Harvard_Law_School.JPG)
- Austin Hall: [1](https://commons.wikimedia.org/wiki/File:Austin_Hall_arches_-_Harvard_University.jpg), [2](https://commons.wikimedia.org/wiki/File:Austin_Hall_exterior_side.jpg)
- Wasserstein Hall: [1](https://commons.wikimedia.org/wiki/File:Wasserstein_Hall.JPG), [2](https://commons.wikimedia.org/wiki/File:Wasserstein_Hall_Harvard.jpg), [3](https://commons.wikimedia.org/wiki/File:Wasserstein_Hall_-_Harvard_Law_School_%2854940853041%29.jpg)
- Gannett House: [1](https://commons.wikimedia.org/wiki/File:Gannett_House_of_Harvard_Law_School.jpg)
- Pound Hall: [1](https://commons.wikimedia.org/wiki/File:Pound_Hall_Harvard_Law_School_Cambridge_050426.jpg)
- Hauser Hall: [1](https://commons.wikimedia.org/wiki/File:Hauser_Hall_at_Harvard_Law_School.jpg)
- Griswold Hall: [1](https://commons.wikimedia.org/wiki/File:Griswold_Hall%2C_Harvard_Law_School._Cambridge%2C_Massachusetts.jpg)

## Credits
Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License (ODbL).

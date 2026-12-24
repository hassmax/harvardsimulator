# Crimson Heat

An open-world game set at Harvard, in your browser. It's the hottest October on record in Cambridge: take jobs, take cars, outrun the campus police, or go to class.

It's an original game in the open-world crime genre, and a parody. It isn't affiliated with or endorsed by Harvard University or any game publisher. The story's characters are fictional. Weapons fire paint and fireworks, everyone who goes down gets back up, and the AI professors and other players can't be attacked.

The map is Harvard and its neighbourhood at real-world scale, generated from **OpenStreetMap**: about 2,350 real building footprints, every mapped street and path, and the Charles. It runs from Weld Boathouse north through the river Houses, Harvard Square, the Yard and the Law School, up to **9 Bowdoin Street**.

**Things to do**
- **Jobs:** five story missions for Quincy and Nell, from stealing a Crimson GT to robbing Widener. Step into the pink light marked `Q` on the map.
- **Drive:** take any car with `F`. Traffic keeps right, stops at signals and reacts to you. Cars drift, dent, burn and explode.
- **Heat:** break the law and the campus police come, up to a helicopter and Enforcer trucks at five bars. Break their line of sight to lose them.
- **Shops:** about 230 real shops, restaurants and cafés. Eat to heal, buy paint, or hold them up.
- **Campus:** three foot and bike speedruns with saved bests, fast travel from the map (`M`), and John Harvard's foot (`E`).
- **Day, night and weather:** a day lasts 24 minutes. `T` skips two hours and `X` changes the weather.
- **Multiplayer and chat:** everyone who opens the link shares the campus and sees each other walking, biking, swimming and driving. Traffic, police and missions run separately for each player.

## Controls
| On foot | | Driving | | Anywhere | |
|---|---|---|---|---|---|
| `WASD` | move | `W` `S` | gas, brake | `M` | map, travel |
| `Shift` | run | `A` `D` | steer | `C` | classes (on foot) |
| `Space` | jump | `Space` | handbrake | `T` / `X` | time / weather |
| `F` | take a car | `F` | get out | `Enter` | chat |
| `E` | talk, shop, hold up | `Q` | radio | `Esc` | pause |
| `1`–`4` | weapons | `H` | horn | | |
| Right / left mouse | aim / fire | `V` | camera | | |
| `B` | bike | | | | |

Touch controls appear on phones.

## Graphics
Everything is drawn with three.js r160 and custom shaders: physically based materials, a moving sun and clouds, cascaded shadows, ambient occlusion, screen-space reflections, god rays, bloom, motion blur, and rooms you can see into behind the windows. Pick **Low, Medium, High or Ultra** on the title screen or in the pause menu. The game lowers its resolution, then its quality, if the frame rate drops.

| File | What it does |
|---|---|
| `main.js` | map building, player, camera, multiplayer, professors, classes |
| `js/game.js` | traffic, pedestrians, police, weapons, shops, missions |
| `js/gfx.js` | sky, shadows, material shaders, post-processing |
| `js/people.js`, `js/cars.js`, `js/world.js` | characters, vehicles, trees, lamps, signals, particles |
| `js/audio.js` | synthesised sound effects and radio |

### Professors (AI stand-ins)
Profs. Noah Feldman, Kristen Eichensehr and Laura Weinrib stand around the Law School:
- Feldman is by Langdell's colonnade.
- Eichensehr is by Wasserstein Hall on Mass Ave.
- Weinrib is by Austin Hall's arches.

Walk up and press `E` to ask about their Fall 2026 courses, or ask in public chat with `@feldman …`, `@eichensehr …` or `@weinrib …`. Everyone on campus sees the answer.

They're AI characters, labelled "AI stand-in" everywhere, not the real professors. Every professor, in class or on campus, answers from their course's catalog description and from the real professor's own published work. Claude finds that work with web search before answering, attributes views to specific works, and the sources appear under each answer. Answers come from a small Cloudflare Worker that keeps the Claude API key out of the public site; see [`professor-api/README.md`](professor-api/README.md) to deploy it.

### Fall 2026 classes
Click **Classes**, or press `C` on foot, to see **every Fall 2026 Harvard Law School course, listed by professor**: 271 course offerings taught by 217 faculty, with meeting times and real room codes from the HLS 2026–27 course catalog. Search by professor, course or room.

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

The Crimson GT is adapted from [Car Concept](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept) by Eric Chadwick (DGG) for Khronos, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), based on a public-domain model by Unity Fan. `tools/build_car.mjs` merges and simplifies it and removes its logos and textures. All other models, textures, sound effects and music are generated by the game's own code.

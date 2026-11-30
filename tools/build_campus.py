"""Turn data/osm_raw.json (from fetch_osm.py) into data/campus.json for the game.

Projects lat/lon to local metres (x = east, z = south) around the John Harvard
statue, clips to the play area, classifies buildings into visual styles and
estimates heights / roof shapes from OSM tags.

Usage:  pip install shapely && python3 tools/build_campus.py
Data © OpenStreetMap contributors, ODbL 1.0.
"""
import json, math, random, pathlib
from shapely.geometry import Polygon, LineString, MultiPolygon, Point, box
from shapely.ops import polygonize, unary_union, linemerge
from shapely.geometry.polygon import orient

ROOT = pathlib.Path(__file__).resolve().parent.parent
raw = json.loads((ROOT / "data" / "osm_raw.json").read_text())
NODES, WAYS, RELS = raw["nodes"], raw["ways"], raw["relations"]
S, W, N, E = raw["bbox"]

LAT0, LON0 = 42.3744636, -71.1171982  # John Harvard statue
KX = 111320 * math.cos(math.radians(LAT0))
KZ = 110540
def proj(lat, lon): return ((lon - LON0) * KX, -(lat - LAT0) * KZ)
CLIP = box(*proj(S, W)[:1], proj(N, W)[1], proj(S, E)[0], proj(S, W)[1]) if False else None
x0, z1 = proj(S, W); x1, z0 = proj(N, E)
CLIP = box(x0, z0, x1, z1)
random.seed(1636)

def way_coords(wid):
    w = WAYS.get(str(wid))
    if not w: return None
    pts = []
    for nid in w["nodes"]:
        n = NODES.get(str(nid))
        if n is None: return None
        pts.append(proj(n["lat"], n["lon"]))
    return pts

def r1(v): return round(v, 1)
def flat(coords): return [r1(c) for p in coords for c in p]

def polys_of_way(wid):
    pts = way_coords(wid)
    if not pts or len(pts) < 4 or pts[0] != pts[-1]: return []
    p = Polygon(pts)
    if not p.is_valid: p = p.buffer(0)
    return [p]

def polys_of_rel(rel):
    outers, inners = [], []
    for m in rel["members"]:
        if m["type"] != "way": continue
        pts = way_coords(m["ref"])
        if not pts or len(pts) < 2: continue
        (inners if m["role"] == "inner" else outers).append(LineString(pts))
    out = list(polygonize(unary_union(outers))) if outers else []
    inn = list(polygonize(unary_union(inners))) if inners else []
    if not out: return []
    shape = unary_union(out)
    if inn: shape = shape.difference(unary_union(inn))
    return [shape]

def explode(geom):
    if geom.is_empty: return []
    if isinstance(geom, Polygon): return [geom]
    if isinstance(geom, MultiPolygon): return list(geom.geoms)
    return [g for g in getattr(geom, "geoms", []) if isinstance(g, Polygon)]

def clip_polys(polys, simplify=0.15):
    res = []
    for p in polys:
        for q in explode(p.intersection(CLIP)):
            q = q.simplify(simplify, preserve_topology=True)
            if q.area < 2: continue
            res.append(orient(q, 1.0))
    return res

def poly_json(p):
    o = {"p": flat(list(p.exterior.coords)[:-1])}
    holes = [flat(list(r.coords)[:-1]) for r in p.interiors if Polygon(r).area > 1]
    if holes: o["h"] = holes
    return o

def num(v):
    try: return float(str(v).split(";")[0].replace("m", "").strip())
    except Exception: return None

# ---------------------------------------------------------------- buildings
STYLE_BY_NAME = {
    "University Hall": "granite", "Langdell Hall": "limestone",
    "Wasserstein Hall": "limestone2", "Caspersen Student Center": "limestone2", "Clinical Wing": "limestone2", "Hauser Hall": "hauser",
    "Griswold Hall": "griswold", "Hastings Building": "hastings", "Hemenway Gym": "hemenway", "Areeda Hall": "brick", "Lewis International Law Center": "brick",
    "Austin Hall": "austin", "Wadsworth House": "clap",
    "Pound Hall": "poundbrick", "Gund Hall": "concrete", "Carpenter Center": "concrete",
    "Harvard Science Center": "modern", "Smith Campus Center": "concrete", "William James Hall": "modern",
    "Laboratory for Integrated Science and Engineering": "glass", "Tata Hall": "glass",
    "Memorial Church": "brick", "Memorial Hall": "darkbrick", "Memorial Hall Tower": "darkbrick", "Annenberg Hall": "darkbrick",
    "Sever Hall": "darkbrick", "Widener Library": "brick", "Weld Boathouse": "stucco", "Newell Boat House": "brick",
    "Harvard Art Museums": "brick", "Lamont Library": "brick", "Houghton Library": "brick",
    "Busch Hall": "stucco", "Adolphus Busch Hall": "stucco", "Cambridge Public Library": "brownstone",
    "Littauer Center": "limestone", "Baker Library | Bloomberg Center": "brick", "Harvard Lampoon Building": "stucco",
    "Christ Church": "granite", "The First Parish in Cambridge": "clap", "Loeb Drama Center": "concrete",
    "Peabody Terrace": "concrete", "Mather House Tower": "concrete", "Leverett F Tower": "concrete", "Leverett G Tower": "concrete",
    "Cambridge KiOSK": "stucco", "Gannett House": "clap", "Wadsworth House": "clap", "Holden Chapel": "brick",
    "Engineering Sciences Lab": "concrete", "Northwest Building": "glass", "Rock Center": "glass",
    "Larsen Building": "brick", "Gutman Library": "concrete", "Harvard Coop": "brick",
}
HEIGHT_BY_NAME = {  # metres to top of walls, where OSM has none or it is clearly off
    # (from photos) Wasserstein is five storeys plus a glass penthouse, taller than OSM's 4 levels
    "Wasserstein Hall": 21, "Caspersen Student Center": 17, "Clinical Wing": 17,
    "Hemenway Gym": 12, "Hastings Building": 15,
    "Widener Library": 24, "Memorial Church": 14, "Memorial Hall": 17, "Harvard Science Center": 22,
    "Langdell Hall": 21, "Austin Hall": 13, "Sever Hall": 13, "University Hall": 13, "Massachusetts Hall": 11,
    "Holden Chapel": 9, "Weld Boathouse": 8, "Lowell House": 15, "Dunster House": 15, "Eliot House": 16,
    "Mather House Tower": 64, "Leverett F Tower": 40, "Leverett G Tower": 40, "Peabody Terrace": 14,
    "Cambridge KiOSK": 4, "Smith Campus Center": 36, "Harvard Hall": 12, "Gannett House": 8, "Wadsworth House": 8,
}
ROOF_TOWER = {"Memorial Hall Tower": ("hipped", 19)}
ROOF_BY_NAME = {"Memorial Church": ("gabled", 7), "Memorial Hall": ("gabled", 11), "Sever Hall": ("hipped", 6),
                "Austin Hall": ("hipped", 9), "Massachusetts Hall": ("gabled", 5), "Holden Chapel": ("gabled", 4),
                "Weld Boathouse": ("hipped", 4), "Langdell Hall": ("flat", 0),
                "Weld Hall": ("hipped", 5), "Grays Hall": ("hipped", 5), "Harvard Hall": ("gabled", 6), "Gannett House": ("gabled", 3.5),
                "Holworthy Hall": ("gabled", 5), "Hemenway Gym": ("hipped", 3), "Hastings Building": ("skeleton", 7), "Hollis Hall": ("gabled", 5), "Stoughton Hall": ("gabled", 5)}
COLOR_BY_NAME = {"Gannett House": "#f6f3ea", "Wadsworth House": "#e9c96b"}
ROOF_MAP = {"skeleton": "skeleton", "gabled": "gabled", "gambrel": "gabled", "quadruple_saltbox": "gabled", "half-hipped": "hipped", "saltbox": "gabled",
            "hipped": "hipped", "pyramidal": "hipped", "mansard": "hipped", "round": "hipped", "dome": "hipped",
            "skillion": "flat", "flat": "flat", "many": "flat"}
HOUSE_TYPES = {"detached", "house", "semidetached_house", "terrace", "residential", "bungalow"}
INSTITUTION = {"university", "dormitory", "college", "school", "church", "public", "civic", "government", "chapel", "library", "hospital"}
SHOP_STYLES = ["tan", "cream", "slate", "shopbrick", "brick", "cream", "tan"]
CLAP_COLORS = ["#f2efe6", "#e9e4d6", "#c9d3d6", "#b8c4cc", "#9fb1bf", "#d9cfa8", "#e6d9b5", "#a7b49a", "#c7b9a6", "#8f9ba3", "#e2c9b0", "#b46b5a", "#7f8f7a", "#f4f1ea"]

def obb(p):
    r = p.minimum_rotated_rectangle
    c = list(r.exterior.coords)[:4]
    e1 = (c[1][0] - c[0][0], c[1][1] - c[0][1]); e2 = (c[2][0] - c[1][0], c[2][1] - c[1][1])
    l1, l2 = math.hypot(*e1), math.hypot(*e2)
    if l1 >= l2: L, Wd, ang = l1, l2, math.atan2(e1[1], e1[0])
    else: L, Wd, ang = l2, l1, math.atan2(e2[1], e2[0])
    cx, cz = r.centroid.x, r.centroid.y
    return [r1(cx), r1(cz), r1(L), r1(Wd), round(ang, 4)], (p.area / max(r.area, 1e-6))

buildings = []
def add_building(polys, t, is_part=False):
    name = t.get("name")
    btype = t.get("building") or "yes"
    for p in clip_polys(polys):
        area = p.area
        if area < 6: continue
        levels = num(t.get("building:levels"))
        height = num(t.get("height"))
        min_h = num(t.get("min_height")) or 0
        roof_tag = t.get("roof:shape")
        roof = ROOF_MAP.get(roof_tag, None)
        # style
        style = STYLE_BY_NAME.get(name)
        if not style:
            if btype in ("garage", "garages", "parking", "carport", "shed"): style = "garage"
            elif btype in HOUSE_TYPES or (btype in ("yes", "apartments") and area < 330): style = "clap"
            elif btype in ("retail", "commercial", "shop", "supermarket", "hotel"): style = random.choice(SHOP_STYLES)
            elif btype in INSTITUTION or t.get("operator", "").startswith("Harvard") or btype == "apartments": style = random.choice(["brick", "brick", "brick", "darkbrick"]) if btype != "school" else "brick"
            elif btype == "office": style = random.choice(["brick", "limestone", "modern", "tan"])
            else: style = random.choice(["brick", "brick", "tan", "cream", "darkbrick", "limestone"])
        # walls height
        if name in HEIGHT_BY_NAME: wall = HEIGHT_BY_NAME[name]
        elif height:
            wall = height
        elif levels: wall = levels * 3.2 + (0.6 if style != "clap" else 0.3)
        elif style == "clap": wall = 6.2 if area > 70 else 3.2
        elif style == "garage": wall = 3.2
        elif btype in ("university", "dormitory", "college"): wall = 14
        elif btype in ("church",): wall = 12
        elif btype in ("retail", "commercial"): wall = 8
        elif btype == "apartments": wall = 11
        else: wall = 3.2 if area < 60 else (8 if area < 600 else 12)
        # roof
        if name in ROOF_BY_NAME: roof, rh = ROOF_BY_NAME[name]
        elif name in ROOF_TOWER: roof, rh = ROOF_TOWER[name]
        else:
            if roof is None: roof = "gabled" if style == "clap" and area > 40 else "flat"
            rh = num(t.get("roof:height"))
        ob, rect = obb(p)
        if roof != "flat":
            if rect < 0.72 and name not in ROOF_BY_NAME and name not in ROOF_TOWER:  # (named roofs are deliberate)
                roof = "hipped" if area < 400 else "flat"
            if rh is None: rh = min(ob[3] * (0.42 if roof == "gabled" else 0.35), 6.5)
            if height and not name in HEIGHT_BY_NAME: wall = max(3, height - rh)
        else: rh = 0
        b = poly_json(p)
        b.update({"y": r1(wall), "s": style})
        if min_h: b["m"] = r1(min_h)
        if roof != "flat": b.update({"r": roof[0], "rh": r1(rh), "o": ob})
        if style == "clap": b["c"] = COLOR_BY_NAME.get(name) or random.choice(CLAP_COLORS)
        if levels and not name in HEIGHT_BY_NAME: b["l"] = int(levels)
        col = t.get("building:colour")
        if col: b["c"] = col
        if name: b["n"] = name
        buildings.append(b)

for wid, w in WAYS.items():
    t = w["tags"]
    if "building" in t and t.get("building") not in ("no", "roof", "construction"):
        if t.get("layer", "0").startswith("-") or t.get("location") == "underground": continue
        add_building(polys_of_way(wid), t)
    elif "building:part" in t and (t.get("height") or t.get("building:levels")):
        add_building(polys_of_way(wid), t, True)
for rid, r in RELS.items():
    t = r["tags"]
    if t.get("type") == "multipolygon" and "building" in t:
        add_building(polys_of_rel(r), t)

# ---------------------------------------------------------------- areas
areas = []
def area_kind(t):
    if t.get("natural") == "water" or t.get("water"): return "water"
    if t.get("leisure") == "pitch": return "pitch"
    if t.get("leisure") in ("park", "garden", "common", "playground") or t.get("landuse") in ("grass", "recreation_ground", "religious"): return "grass"
    if t.get("landuse") == "cemetery": return "cemetery"
    if t.get("amenity") == "parking" and t.get("parking") not in ("underground", "multi-storey"): return "parking"
    if t.get("amenity") == "fountain": return "fountain"
    if t.get("highway") == "pedestrian" and t.get("area") == "yes": return "plaza"
    if t.get("area:highway"): return "plaza"   # (place=square is just a name label — e.g. the Old Yard is lawn)
    return None
for wid, w in WAYS.items():
    k = area_kind(w["tags"])
    if k:
        for p in clip_polys(polys_of_way(wid), 0.3):
            a = poly_json(p); a["t"] = k; areas.append(a)
for rid, r in RELS.items():
    if r["tags"].get("type") != "multipolygon": continue
    k = area_kind(r["tags"])
    if k:
        for p in clip_polys(polys_of_rel(r), 0.4):
            a = poly_json(p); a["t"] = k; areas.append(a)
ORDER = {"grass": 0, "cemetery": 0, "pitch": 1, "parking": 1, "plaza": 2, "water": 3, "fountain": 4}
areas.sort(key=lambda a: ORDER[a["t"]])

# ---------------------------------------------------------------- roads & barriers
WIDTH = {"motorway": 13, "trunk": 12, "primary": 12, "secondary": 10, "tertiary": 9, "residential": 7.5, "unclassified": 7,
         "living_street": 6, "service": 4.5, "busway": 6.5, "pedestrian": 5, "footway": 2.4, "cycleway": 2.2, "path": 2,
         "steps": 2.6, "track": 3}
roads = []
for wid, w in WAYS.items():
    t = w["tags"]; h = t.get("highway")
    if not h: continue
    base = h.replace("_link", "")
    if base not in WIDTH or t.get("area") == "yes": continue
    if t.get("tunnel") in ("yes", "building_passage", "culvert") or t.get("indoor") == "yes" or t.get("layer", "0").startswith("-"): continue
    if t.get("footway") == "crossing" and False: continue
    pts = way_coords(wid)
    if not pts or len(pts) < 2: continue
    ls = LineString(pts).intersection(CLIP)
    parts = [ls] if isinstance(ls, LineString) else [g for g in getattr(ls, "geoms", []) if isinstance(g, LineString)]
    wdt = num(t.get("width")) if base not in ("footway", "path", "cycleway", "steps") else None
    for g in parts:
        if g.length < 0.5: continue
        g = g.simplify(0.1)
        r = {"t": base, "w": r1(min(wdt, 16) if wdt else WIDTH[base] * (0.75 if h.endswith("_link") else 1)), "p": flat(list(g.coords))}
        if t.get("bridge") in ("yes", "viaduct"): r["b"] = 1
        if t.get("name") and base not in ("footway", "path", "steps"): r["n"] = t["name"]
        if t.get("footway") == "sidewalk": r["sw"] = 1
        roads.append(r)
ROAD_ORDER = {"footway": 2, "path": 2, "cycleway": 2, "steps": 3, "pedestrian": 1}
roads.sort(key=lambda r: ROAD_ORDER.get(r["t"], 0))

barriers = []
hw_nodes = set()
for w in WAYS.values():
    if w["tags"].get("highway"): hw_nodes.update(w["nodes"])
for wid, w in WAYS.items():
    t = w["tags"]; b = t.get("barrier")
    if b not in ("fence", "wall", "hedge"): continue
    pts = way_coords(wid)
    if not pts: continue
    # gaps (in metres along the line) at gates and wherever a path or road crosses the barrier
    gaps, acc = [], 0.0
    for i, nid in enumerate(w["nodes"]):
        if i: acc += math.dist(pts[i - 1], pts[i])
        nt = NODES.get(str(nid), {}).get("tags", {})
        if nt.get("barrier") in ("gate", "entrance", "lift_gate", "swing_gate", "bollard", "kissing_gate") or nid in hw_nodes:
            half = 4.5 if nt.get("name") == "Johnston Gate" else 1.8
            gaps.append((acc - half, acc + half))
    line = LineString(pts)
    pieces, cur = [], 0.0
    from shapely.ops import substring
    for g0, g1 in sorted(gaps) + [(line.length, line.length)]:
        if g0 > cur + 0.5: pieces.append(substring(line, cur, g0))
        cur = max(cur, g1)
    for piece in pieces:
        ls = piece.intersection(CLIP)
        parts = [ls] if isinstance(ls, LineString) else [g for g in getattr(ls, "geoms", []) if isinstance(g, LineString)]
        for g in parts:
            if g.length < 1: continue
            barriers.append({"t": b, "p": flat(list(g.simplify(0.1).coords))})

# ---------------------------------------------------------------- trees
trees = []
for nid, n in NODES.items():
    if n["tags"].get("natural") == "tree":
        x, z = proj(n["lat"], n["lon"])
        if CLIP.contains(Point(x, z)): trees += [r1(x), r1(z)]

# ---------------------------------------------------------------- landmarks (positions only; blurbs live in main.js)
bpolys = {}
for b in buildings:
    if "n" in b:
        pts = b["p"]; poly = Polygon([(pts[i], pts[i + 1]) for i in range(0, len(pts), 2)])
        if b["n"] not in bpolys or poly.area > bpolys[b["n"]].area: bpolys[b["n"]] = poly
def node_pos(name):
    for n in NODES.values():
        if n["tags"].get("name") == name: return proj(n["lat"], n["lon"])
def way_center(name, key=None):
    for w in WAYS.values():
        if w["tags"].get("name") == name and (key is None or key in w["tags"]):
            pts = [p for p in (way_coords_of(w)) if p]
            if pts: return Polygon(pts).representative_point().coords[0] if len(pts) > 3 else pts[0]
def way_coords_of(w):
    return [proj(NODES[str(n)]["lat"], NODES[str(n)]["lon"]) for n in w["nodes"] if str(n) in NODES]

landmarks = {}
for name, p in bpolys.items():
    c = p.representative_point(); landmarks[name] = [r1(c.x), r1(c.y), r1(math.sqrt(p.area) / 2)]
for nm in ["John Harvard Statue", "Johnston Gate", "Harvard Square", "Statue of Charles Sumner", "Longfellow"]:
    p = node_pos(nm)
    if p: landmarks[nm] = [r1(p[0]), r1(p[1]), 6]
tc = way_center("Tanner Fountain")
if tc: landmarks["Tanner Fountain"] = [r1(tc[0]), r1(tc[1]), 14]
# 9 Bowdoin St: Nominatim's address point (42.3825130, -71.1206430); snap to the nearest building
bx, bz = proj(42.3825130, -71.1206430)
best, bd = None, 1e9
for b in buildings:
    pts = b["p"]; poly = Polygon([(pts[i], pts[i + 1]) for i in range(0, len(pts), 2)])
    d = poly.distance(Point(bx, bz))
    if d < bd and poly.area < 900: bd, best = d, (b, poly)
if best and bd < 20:
    b, poly = best; c = poly.representative_point()
    b["n"] = "9 Bowdoin Street"; b["home"] = 1
    landmarks["9 Bowdoin Street"] = [r1(c.x), r1(c.y), 10]
else:
    landmarks["9 Bowdoin Street"] = [r1(bx), r1(bz), 10]
print("9 Bowdoin snapped", round(bd, 1), "m")

# ---------------------------------------------------------------- storefront signs
# Every named shop, restaurant, café, bank… in OSM gets a sign on the street-facing wall of its building.
SIGN_AMENITY = {"restaurant", "cafe", "fast_food", "bank", "bar", "pub", "pharmacy", "ice_cream", "cinema", "theatre"}
car_roads = []
for r in roads:
    if r["t"] in ("primary", "secondary", "tertiary", "residential", "unclassified", "living_street", "pedestrian", "trunk"):
        pts = r["p"]; car_roads.append(LineString([(pts[i], pts[i + 1]) for i in range(0, len(pts), 2)]))
from shapely.strtree import STRtree
road_tree = STRtree(car_roads)
bld_polys = [Polygon([(b["p"][i], b["p"][i + 1]) for i in range(0, len(b["p"]), 2)]) for b in buildings]
bld_tree = STRtree(bld_polys)
used = {}   # building index -> list of (edge index, s0, s1) already holding a sign
signs = []
for n in NODES.values():
    t = n["tags"]; name = t.get("name")
    if not name: continue
    kind = "shop" if "shop" in t else t.get("amenity") if t.get("amenity") in SIGN_AMENITY else "hotel" if t.get("tourism") == "hotel" else None
    if not kind: continue
    x, z = proj(n["lat"], n["lon"])
    pt = Point(x, z)
    if not CLIP.contains(pt): continue
    bi = bld_tree.nearest(pt)
    poly = bld_polys[bi]
    if poly.distance(pt) > 15 or buildings[bi]["y"] < 3: continue
    road = car_roads[road_tree.nearest(pt)]
    rp = road.interpolate(road.project(pt))
    ring = orient(poly, 1.0).exterior.coords
    best = None
    for i in range(len(ring) - 1):
        (ax, az), (bx_, bz_) = ring[i], ring[i + 1]
        L = math.hypot(bx_ - ax, bz_ - az)
        if L < 3: continue
        nx, nz = (bz_ - az) / L, -(bx_ - ax) / L
        mx, mz = (ax + bx_) / 2, (az + bz_) / 2
        to_road = (rp.x - mx, rp.y - mz); tl = math.hypot(*to_road) or 1
        facing = (nx * to_road[0] + nz * to_road[1]) / tl
        if facing < 0.3: continue
        d = LineString([(ax, az), (bx_, bz_)]).distance(pt)
        score = d - 6 * facing
        if best is None or score < best[0]: best = (score, i, ax, az, bx_, bz_, L, nx, nz)
    if not best: continue
    _, ei, ax, az, bx_, bz_, L, nx, nz = best
    w = max(2.6, min(7.5, 0.42 * len(name) + 1.2, L - 0.6))
    ux, uz = (bx_ - ax) / L, (bz_ - az) / L
    seg = LineString([(ax, az), (bx_, bz_)])
    s_mid = seg.project(pt)
    # slide along the wall to avoid overlapping another sign on the same wall
    taken = used.setdefault((bi, ei), [])
    placed = None
    for shift in [0, 1, -1, 2, -2, 3, -3, 4, -4]:
        c = min(max(s_mid + shift * (w / 2 + 0.3), w / 2 + 0.2), L - w / 2 - 0.2)
        if all(abs(c - o) > (w + ow) / 2 + 0.2 for o, ow in taken): placed = c; break
    if placed is None: continue
    taken.append((placed, w))
    h = buildings[bi]["y"]
    signs.append([r1(ax + ux * placed + nx * 0.12), r1(az + uz * placed + nz * 0.12), round(nx, 3), round(nz, 3), r1(w), r1(3.6 if h >= 6 else min(2.6, h - 0.6)), name[:40], kind])
print("signs", len(signs))

# ---------------------------------------------------------------- hand-placed ornaments derived from footprints
features = {}
def outward_edges(poly):
    c = list(poly.exterior.coords)
    for i in range(len(c) - 1):
        (ax, az), (bx_, bz_) = c[i], c[i + 1]
        dx, dz = bx_ - ax, bz_ - az; L = math.hypot(dx, dz)
        if L < 1e-6: continue
        yield (ax, az, bx_, bz_, L, dz / L, -dx / L)  # outward normal for CCW ring
if "Memorial Church" in bpolys:
    p = orient(bpolys["Memorial Church"], 1.0)
    ob, _ = obb(p); cx, cz, L, Wd, a = ob
    # The portico and steeple sit in the middle of the long south facade, facing Tercentenary Theatre.
    vx, vz = -math.sin(a), math.cos(a)
    if vz < 0: vx, vz = -vx, -vz
    features["steeple"] = [r1(cx + vx * (Wd / 2 - 5)), r1(cz + vz * (Wd / 2 - 5)), round(vx, 3), round(vz, 3), r1(Wd / 2)]
if "Widener Library" in bpolys:
    p = orient(bpolys["Widener Library"], 1.0)
    e = max((e for e in outward_edges(p) if e[6] < -0.9), key=lambda e: e[4])   # longest north-facing wall
    features["widener"] = [r1(e[0]), r1(e[1]), r1(e[2]), r1(e[3]), round(e[5], 3), round(e[6], 3)]
for house, shift in (("Lowell House", 0.0), ("Dunster House", 0.35), ("Eliot House", 0.0)):
    if house in bpolys:
        p = bpolys[house]; c = p.centroid; minx, minz, maxx, maxz = p.bounds
        features.setdefault("towers", []).append([house, r1(c.x), r1(c.y + (maxz - c.y) * shift)])
def facing_edge(name, nx, nz, min_dot=0.75):
    if name not in bpolys: return None
    p = orient(bpolys[name], 1.0)
    cands = [e for e in outward_edges(p) if e[5] * nx + e[6] * nz > min_dot]
    if not cands: return None
    e = max(cands, key=lambda e: e[4])
    return [r1(e[0]), r1(e[1]), r1(e[2]), r1(e[3]), round(e[5], 3), round(e[6], 3)]
# Langdell's Ionic colonnade faces east over Holmes Field; Austin's three arches are on its long south side.
def facade_line(name, nx, nz, keep=0.6):
    """The whole (possibly jogged) facade facing (nx, nz), as one straight line in the plane of its main wall,
    trimmed to its middle `keep` fraction."""
    if name not in bpolys: return None
    p = orient(bpolys[name], 1.0)
    es = [e for e in outward_edges(p) if e[5] * nx + e[6] * nz > 0.75 and e[4] > 4]
    if not es: return None
    big = max(es, key=lambda e: e[4]); onx, onz = big[5], big[6]; ux, uz = -onz, onx
    ss = [x * ux + z * uz for e in es for x, z in ((e[0], e[1]), (e[2], e[3]))]
    t = max(big[0] * onx + big[1] * onz, big[2] * onx + big[3] * onz)   # the main wall plane, not the end pavilions
    s0, s1 = min(ss), max(ss); pad = (s1 - s0) * (1 - keep) / 2; s0 += pad; s1 -= pad
    pt = lambda s: (s * ux + t * onx, s * uz + t * onz)
    (ax, az), (bx_, bz_) = pt(s0), pt(s1)
    return [r1(ax), r1(az), r1(bx_), r1(bz_), round(onx, 3), round(onz, 3)]
# Langdell's Ionic colonnade faces east over Holmes Field; Austin's three arches are on its long south side.
lf = facade_line("Langdell Hall", 1, 0, 0.62)
if lf: features["langdell"] = lf
wf = facade_line("Wasserstein Hall", -1, 0, 0.9)
if wf: features["wasserstein"] = wf
e = facing_edge("Austin Hall", 0, 1)
if e: features["austin"] = e
if "Gannett House" in bpolys and "Langdell Hall" in bpolys:
    # Gannett's temple-front portico is on a gable end (a short side), facing the Law School
    g, l = bpolys["Gannett House"].centroid, bpolys["Langdell Hall"].centroid
    dx, dz = l.x - g.x, l.y - g.y; L = math.hypot(dx, dz)
    es = list(outward_edges(orient(bpolys["Gannett House"], 1.0)))
    shortest = min(e[4] for e in es if e[4] > 4)
    ends = [e for e in es if e[4] < shortest * 1.15]
    e = max(ends, key=lambda e: e[5] * dx / L + e[6] * dz / L)
    features["gannett"] = [r1(e[0]), r1(e[1]), r1(e[2]), r1(e[3]), round(e[5], 3), round(e[6], 3)]
# The WCC's three tall arched entrances are in its end pavilion. OSM splits the complex into Wasserstein,
# Caspersen and the Clinical Wing, and its south end abuts Pound Hall, so use the outer wall of the
# merged complex at its north end (Everett Street).
parts = [bpolys[n] for n in ("Wasserstein Hall", "Caspersen Student Center", "Clinical Wing") if n in bpolys]
if parts:
    U = unary_union([p.buffer(0.3) for p in parts]).buffer(-0.3)
    U = max(explode(U), key=lambda q: q.area)
    E = lambda e: [r1(e[0]), r1(e[1]), r1(e[2]), r1(e[3]), round(e[5], 3), round(e[6], 3)]
    outer = list(outward_edges(orient(U, 1.0)))
    es = [e for e in outer if e[6] < -0.8 and e[4] > 10]
    if es: features["wcc_arches"] = E(min(es, key=lambda e: (e[1] + e[3]) / 2))
    # ...and an identical pavilion at the south end on Mass Ave, facing the plaza shared with Pound Hall (photos)
    es = [e for e in outer if e[6] > 0.8 and e[4] > 10]
    if es:
        e = min(es, key=lambda e: (e[0] + e[2]) / 2)
        features["wcc_arches_south"] = E(e)
        if "Pound Hall" in bpolys:  # the granite "HARVARD LAW SCHOOL" stone sits in the middle of that plaza
            pz = bpolys["Pound Hall"].bounds[1]; mx, mz = (e[0] + e[2]) / 2, (e[1] + e[3]) / 2
            features["hls_stone"] = [r1(mx + 4), r1((mz + pz) / 2), round(e[5], 3), round(e[6], 3)]
    # Caspersen Student Center (the old Harkness Commons) shows its lettered, blue-tiled front to the courtyard it shares with Pound and Hauser
    if "Caspersen Student Center" in bpolys:
        es = [e for e in outward_edges(orient(bpolys["Caspersen Student Center"], 1.0)) if e[6] > 0.7 and e[4] > 12]
        if es: features["caspersen"] = E(max(es, key=lambda e: (e[0] + e[2]) / 2))
# Wasserstein's glass penthouse band, set back from the limestone walls
if "Wasserstein Hall" in bpolys:
    ph = bpolys["Wasserstein Hall"].buffer(-7, join_style=2)
    for q in explode(ph):
        if q.area > 80:
            b = poly_json(orient(q.simplify(0.3), 1.0)); b.update({"y": 25, "m": 21, "s": "glass"}); buildings.append(b)
if "Harvard Hall" in bpolys:
    c = bpolys["Harvard Hall"].centroid; features["cupolas"] = [[r1(c.x), r1(c.y), 12 + 6 * 0.75]]
if "Hemenway Gym" in bpolys:  # white cupola centred on the low hipped roof (photo)
    c = bpolys["Hemenway Gym"].centroid
    features.setdefault("cupolas", []).append([r1(c.x), r1(c.y), 12 + 3 - .4])
if "Hastings Building" in bpolys:  # big front-facing gables on its long outer walls (photos)
    hp = orient(bpolys["Hastings Building"], 1.0)
    features["hastings_gables"] = [[r1((e[0] + e[2]) / 2), r1((e[1] + e[3]) / 2), round(e[5], 3), round(e[6], 3), r1(e[4])]
                                   for e in outward_edges(hp) if e[4] > 16]
jg = node_pos("Johnston Gate")
if jg: features["johnston"] = [r1(jg[0]), r1(jg[1])]

from shapely import affinity
for i, b in enumerate(list(buildings)):
    if b.get("n") != "Austin Hall" or "o" not in b: continue
    poly = Polygon([(b["p"][k], b["p"][k + 1]) for k in range(0, len(b["p"]), 2)])
    cx, cz, L, Wd, a = b["o"]
    strip = affinity.rotate(box(cx - 20, cz - 60, cx + 20, cz + 60), a, origin=(cx, cz), use_radians=True)
    main = max(explode(poly.intersection(strip)), key=lambda q: q.area)
    mb = poly_json(orient(main, 1.0)); mob, _ = obb(main)
    mb.update({k: v for k, v in b.items() if k not in ("p", "h", "o")}); mb["o"] = mob
    buildings[i] = mb
    for w in explode(poly.difference(strip.buffer(0.05))):
        if w.area < 40: continue
        wb = poly_json(orient(w, 1.0)); wob, _ = obb(w)
        wb.update({"y": 8.5, "s": "austinwing", "r": "h", "rh": r1(min(5, wob[3] * .38)), "o": wob}); buildings.append(wb)
    break

out = {
    "attribution": "© OpenStreetMap contributors (ODbL)",
    "origin": [LAT0, LON0],
    "bounds": [r1(x0), r1(z0), r1(x1), r1(z1)],
    "buildings": buildings, "areas": areas, "roads": roads, "barriers": barriers, "trees": trees, "landmarks": landmarks, "features": features, "signs": signs,
}
(ROOT / "data" / "campus.json").write_text(json.dumps(out, separators=(",", ":")))
print("buildings", len(buildings), "areas", len(areas), "roads", len(roads), "barriers", len(barriers), "trees", len(trees) // 2)
print("bounds", out["bounds"], "size kB", len(json.dumps(out)) // 1024)

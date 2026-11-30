"""Download raw OpenStreetMap data for the playable area into data/osm_raw.json.

Uses the official OSM editing API (/api/0.6/map) in small tiles, then pulls the
full geometry of any multipolygon relation (e.g. the Charles River) touching the area.

Usage:  python3 tools/fetch_osm.py
Data © OpenStreetMap contributors, ODbL 1.0 — https://www.openstreetmap.org/copyright
"""
import json, time, pathlib, urllib.request
import xml.etree.ElementTree as ET

# south, west, north, east — the Charles River (Weld Boathouse / Anderson Bridge)
# up through the Yard and the Law School to Avon Hill (9 Bowdoin St).
BBOX = (42.3660, -71.1275, 42.3845, -71.1095)
STEP = 0.003
API = "https://api.openstreetmap.org/api/0.6"
UA = {"User-Agent": "harvard-simulator-builder/1.0"}

nodes, ways, rels = {}, {}, {}

def get(url, tries=4):
    for k in range(tries):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120).read()
        except Exception as e:  # network hiccup: back off and retry
            print("  retry", k + 1, e)
            time.sleep(2 ** k * 2)
    raise SystemExit("failed: " + url)

def ingest(xml):
    root = ET.fromstring(xml)
    for el in root:
        tags = {t.get("k"): t.get("v") for t in el.findall("tag")}
        i = int(el.get("id")) if el.get("id") else None
        if el.tag == "node":
            nodes[i] = {"lat": float(el.get("lat")), "lon": float(el.get("lon")), "tags": tags}
        elif el.tag == "way":
            ways[i] = {"nodes": [int(n.get("ref")) for n in el.findall("nd")], "tags": tags}
        elif el.tag == "relation":
            rels[i] = {"members": [{"type": m.get("type"), "ref": int(m.get("ref")), "role": m.get("role")} for m in el.findall("member")], "tags": tags}

s, w, n, e = BBOX
lat = s
while lat < n - 1e-9:
    lon = w
    while lon < e - 1e-9:
        bb = f"{lon:.5f},{lat:.5f},{min(lon + STEP, e):.5f},{min(lat + STEP, n):.5f}"
        ingest(get(f"{API}/map?bbox={bb}"))
        print("tile", bb, "nodes", len(nodes), "ways", len(ways))
        time.sleep(1)
        lon += STEP
    lat += STEP

for rid, r in list(rels.items()):
    t = r["tags"]
    if t.get("type") == "multipolygon" and (t.get("natural") == "water" or t.get("water") or "building" in t or t.get("leisure") or t.get("landuse")):
        print("relation full", rid, t.get("name"))
        ingest(get(f"{API}/relation/{rid}/full"))
        time.sleep(1)

out = pathlib.Path(__file__).resolve().parent.parent / "data" / "osm_raw.json"
out.write_text(json.dumps({"bbox": BBOX, "nodes": nodes, "ways": ways, "relations": rels}))
print("wrote", out, len(nodes), "nodes", len(ways), "ways", len(rels), "relations")

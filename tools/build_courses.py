"""Build data/courses.json (every Fall 2026 HLS course and its faculty) from the HLS course catalog PDF.

Usage:
    pip install pypdf
    curl -L -o catalog.pdf https://hls.harvard.edu/wp-content/uploads/course-catalogs/hls-course-catalog-2026-2027.pdf
    python3 tools/build_courses.py catalog.pdf

The catalog lists each offering as a block: term code (2026FA = fall, 2026FS = fall-spring, 2026FW = fall-winter),
title, credits, subject areas, course number, faculty ("Last, First" lines), type, delivery mode, then meeting
times with room codes (e.g. "Thu 1:30 PM - 3:30 PM AUS100"), then the description.
"""
import html, json, re, sys, pathlib
from pypdf import PdfReader

FALL_TERMS = {"2026FA": "Fall 2026", "2026FS": "Fall 2026 – Spring 2027", "2026FW": "Fall 2026 – Winter 2027"}
TERM_RE = re.compile(r"^20\d\d(FA|FS|FW|SP|WI|WS)$")
MEET_RE = re.compile(r"^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) (\d{1,2}:\d\d [AP]M) - (\d{1,2}:\d\d [AP]M)\s*([A-Z]{2,5}\d*[A-Z]?)?\s*$")
NAME_RE = re.compile(r"^[A-Z][A-Za-z'’.\- ]+, [A-Z][A-Za-z'’.\- ]+$")
CREDITS_RE = re.compile(r"^\d+\.\d\d$")
BUILDINGS = {"AUS": "Austin Hall", "WCC": "Wasserstein Hall", "WCCB": "Wasserstein Hall", "PND": "Pound Hall", "HAU": "Hauser Hall",
             "LAN": "Langdell Hall", "GRS": "Griswold Hall", "LEW": "Lewis International Law Center"}
HEADER = ("Harvard Law School Course Catalog", "2026-2027 Academic Year")

def lines_of(pdf):
    out = []
    for page in PdfReader(pdf).pages:
        for ln in (page.extract_text() or "").splitlines():
            ln = ln.strip()
            if not ln or ln.startswith(HEADER) or re.match(r"^[A-Z][a-z]+ \d{1,2}, \d{4} \d{1,2}:\d\d [AP]M$", ln):
                continue
            out.append(ln)
    return out

def parse(lines):
    courses, i = [], 0
    while i < len(lines):
        if not TERM_RE.match(lines[i]):
            i += 1; continue
        term = lines[i]; i += 1
        title = []
        while i < len(lines) and not CREDITS_RE.match(lines[i]) and not TERM_RE.match(lines[i]):
            title.append(lines[i]); i += 1
        if i >= len(lines) or TERM_RE.match(lines[i]): continue
        credits = float(lines[i]); i += 1
        while i < len(lines) and not lines[i].startswith("Term:"): i += 1
        num = None; faculty = []; meetings = []; mode = ""
        j = i
        # long faculty lists wrap: "Kaplow, Louis; Bebchuk, Lucian; Spier," + "Kathryn"
        k = i
        while k < len(lines) - 1 and not lines[k].startswith("Course Description") and not TERM_RE.match(lines[k]):
            if lines[k].endswith((",", ";")) and ";" in lines[k]:
                lines[k] = lines[k] + " " + lines[k + 1]; del lines[k + 1]; continue
            k += 1
        while j < len(lines) and not lines[j].startswith("Course Description") and not TERM_RE.match(lines[j]):
            ln = lines[j]
            m = re.match(r"^Course #: (\d+)", ln)
            if m: num = m.group(1)
            elif ln.startswith("Delivery Mode:"): mode = ln.split(":", 1)[1].strip()
            elif MEET_RE.match(ln):
                d, a, b, room = MEET_RE.match(ln).groups(); meetings.append([d, a, b, room or ""])
            elif not ln.startswith(("Term", "Subject", "Location")) and all(NAME_RE.match(x.strip()) for x in ln.split(";")):
                faculty += [x.strip() for x in ln.split(";")]  # co-taught: "Last, First; Last, First"
            j += 1
        # the course description runs from "Course Description:" to the next term code
        desc = []
        if j < len(lines) and lines[j].startswith("Course Description"):
            desc.append(lines[j].split(":", 1)[1]); j += 1
            while j < len(lines) and not TERM_RE.match(lines[j]): desc.append(lines[j]); j += 1
        i = j
        if term in FALL_TERMS and num and faculty:
            courses.append({"num": num, "term": term, "title": " ".join(title).strip(), "credits": credits,
                            "mode": mode, "faculty": faculty, "meetings": meetings, "description": clean_desc(desc)})
    return courses

def clean_desc(parts):
    t = " ".join(p.strip() for p in parts)
    t = html.unescape(t).replace("\u00a0", " ")
    t = re.sub(r"\s+", " ", t).strip()
    return t[:2400] + ("…" if len(t) > 2400 else "")

def when(meetings):
    if not meetings: return ""
    by_time = {}
    for d, a, b, _ in meetings: by_time.setdefault(f"{a} – {b}", []).append(d)
    return "; ".join(f"{', '.join(dict.fromkeys(ds))} {t}" for t, ds in by_time.items()).replace(":00 ", " ")

def room_of(meetings):
    for *_, r in meetings:
        if r: return r
    return ""

def first_last(name):
    last, first = [s.strip() for s in name.split(",", 1)]
    return f"{first} {last}"

def slug(s): return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")

def main(pdf):
    seen, out = set(), []
    for c in parse(lines_of(pdf)):
        key = (c["num"], tuple(c["faculty"]))
        if key in seen: continue
        seen.add(key)
        room = room_of(c["meetings"]); code = re.match(r"[A-Z]+", room).group(0) if room else ""
        out.append({
            "id": f"{c['num']}",
            "title": c["title"], "term": FALL_TERMS[c["term"]], "credits": c["credits"], "mode": c["mode"],
            "when": when(c["meetings"]), "room": room, "building": BUILDINGS.get(code, ""),
            "faculty": [first_last(f) for f in c["faculty"]],
            "description": c["description"],
        })
    # multi-section courses share a course number but differ by faculty: make ids unique
    counts = {}
    for c in out: counts[c["id"]] = counts.get(c["id"], 0) + 1
    for c in out:
        if counts[c["id"]] > 1: c["id"] = f"{c['id']}-{slug(c['faculty'][0].split()[-1])}"
    out.sort(key=lambda c: (c["title"].lower(), c["id"]))
    dest = pathlib.Path(__file__).resolve().parent.parent / "data" / "courses.json"
    dest.write_text(json.dumps({"source": "Harvard Law School Course Catalog, 2026-2027 Academic Year", "courses": out}, ensure_ascii=False, indent=0))
    profs = {f for c in out for f in c["faculty"]}
    print(f"{len(out)} Fall 2026 courses, {len(profs)} faculty -> {dest}")

if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "catalog.pdf")

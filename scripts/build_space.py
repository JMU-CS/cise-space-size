"""Merge reviewed room labels into public/assets/space.json.

Usage:
    .venv/bin/python scripts/build_space.py scripts/labels/floor1.json scripts/regions/floor1.json

The labels file maps room numbers to region ids from the regions file produced by
extract_rooms.py. Region ids are only stable for a given regions file, so the two
are kept together. Multiple ids are unioned into one polygon; "subtract" removes
other rooms from a merged room; "manual" supplies polygons directly.
"clip" cuts one room out of a region with a rectangle (rooms joined by a partial
wall); "within" collects every unassigned region whose bbox centre falls in a
rectangle (for spaces shredded by seating rows); "hull" lists merged rooms whose
outline should be the convex hull of their pieces.
Existing stewards/labels/notes on a room are preserved.
"""
import json
import sys
from pathlib import Path

import cv2
import numpy as np

SPACE_JSON = Path(__file__).resolve().parent.parent / "public/assets/space.json"
RASTER = 6           # px per app unit when unioning polygons
MERGE_CLOSE = 9      # app-unit-ish closing (in raster px) to bridge seat-row lines


def to_mask(polys, shape):
    m = np.zeros(shape, np.uint8)
    for p in polys:
        cv2.fillPoly(m, [np.round(np.array(p) * RASTER).astype(np.int32)], 255)
    return m


def mask_to_poly(m, name=""):
    cnts, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    cnts = sorted(cnts, key=cv2.contourArea, reverse=True)
    cnt = cnts[0]
    if len(cnts) > 1 and cv2.contourArea(cnts[1]) > 0.05 * cv2.contourArea(cnt):
        print(f"WARNING: {name} merged into {len(cnts)} disjoint pieces; kept the largest")
    approx = cv2.approxPolyDP(cnt, 0.6 * RASTER, True).reshape(-1, 2)
    return [[round(float(x) / RASTER, 1), round(float(y) / RASTER, 1)] for x, y in approx]


def poly_area(p):
    a = np.array(p)
    x, y = a[:, 0], a[:, 1]
    return abs(np.dot(x, np.roll(y, 1)) - np.dot(y, np.roll(x, 1))) / 2


def main(labels_path, regions_path):
    spec = json.loads(Path(labels_path).read_text())
    regions = {r["id"]: r for r in json.loads(Path(regions_path).read_text())}
    shape = (800 * RASTER, 1200 * RASTER)

    polys = {}
    used = {}
    rooms = dict(spec["rooms"])
    assigned = {i for ids in rooms.values() for i in ids}
    def clip_ids(c):
        return c["region"] if isinstance(c["region"], list) else [c["region"]]
    assigned |= {i for c in spec.get("clip", {}).values() for i in clip_ids(c)}
    for number, w in spec.get("within", {}).items():
        x0, y0, x1, y1 = w["rect"]
        ids = []
        for r in regions.values():
            bx, by, bw, bh = r["bbox"]
            cx, cy = bx + bw / 2, by + bh / 2
            if (x0 <= cx <= x1 and y0 <= cy <= y1 and r["id"] not in assigned
                    and r["id"] not in w.get("exclude", [])):
                ids.append(r["id"])
        assigned |= set(ids)
        rooms[number] = sorted(ids)
    for number, c in spec.get("clip", {}).items():
        x0, y0, x1, y1 = c["rect"]
        m = to_mask([regions[i]["polygon"] for i in clip_ids(c)], shape)
        k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (MERGE_CLOSE * 2 + 1,) * 2)
        m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, k)
        keep = np.zeros_like(m)
        keep[int(y0 * RASTER):int(y1 * RASTER), int(x0 * RASTER):int(x1 * RASTER)] = 255
        polys[number] = mask_to_poly(cv2.bitwise_and(m, keep), number)
    for number, ids in rooms.items():
        for i in ids:
            if i in used:
                raise SystemExit(f"region {i} assigned to both {used[i]} and {number}")
            used[i] = number
        if len(ids) == 1:
            polys[number] = regions[ids[0]]["polygon"]
        else:
            m = to_mask([regions[i]["polygon"] for i in ids], shape)
            k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (MERGE_CLOSE * 2 + 1,) * 2)
            m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, k)
            if number in spec.get("hull", []):
                pts = cv2.findNonZero(m)
                hull = cv2.convexHull(pts).reshape(-1, 2)
                polys[number] = [[round(float(x) / RASTER, 1), round(float(y) / RASTER, 1)] for x, y in hull]
            else:
                polys[number] = mask_to_poly(m, number)
    polys.update(spec.get("manual", {}))
    # Subtracted rooms on the edge become notches in the outline. Rooms fully
    # inside can't be holes (outlines are simple polygons), so they're only
    # removed from the area figure.
    areas = {}
    for number, others in spec.get("subtract", {}).items():
        m = to_mask([polys[number]], shape)
        m[to_mask([polys[o] for o in others], shape) > 0] = 0
        polys[number] = mask_to_poly(m, number)
        areas[number] = round(float(np.count_nonzero(m)) / RASTER ** 2, 1)

    data = json.loads(SPACE_JSON.read_text())
    floor = data["floors"][spec["floor"]]
    old = floor.get("spaces", {})
    spaces = {}
    # largest first, so smaller rooms render on top and stay clickable
    for number in sorted(polys, key=lambda n: -poly_area(polys[n])):
        p = polys[number]
        xs, ys = [v[0] for v in p], [v[1] for v in p]
        prev = old.get(number, {})
        notes = list(prev.get("notes", []))
        for n in spec.get("notes", {}).get(number, []):
            if n not in notes:
                notes.append(n)
        spaces[number] = {
            "floor": spec["floor"],
            "number": number,
            "x": round(min(xs), 1),
            "y": round(min(ys), 1),
            "width": round(max(xs) - min(xs), 1),
            "height": round(max(ys) - min(ys), 1),
            "polygon": p,
            "area": areas.get(number, round(poly_area(p), 1)),
            "stewards": prev.get("stewards", []),
            "labels": prev.get("labels", []),
            "notes": notes,
        }
    dropped = sorted(set(old) - set(spaces))
    floor["spaces"] = spaces
    SPACE_JSON.write_text(json.dumps(data, indent=4) + "\n")
    print(f"floor {spec['floor']}: wrote {len(spaces)} rooms")
    if dropped:
        print("previously present but not in new data:", dropped)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])

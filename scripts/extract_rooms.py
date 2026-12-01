"""Extract room polygons from a floor-plan JPG.

Usage:
    .venv/bin/python scripts/extract_rooms.py <floor.jpg> <out_dir>

Writes <out_dir>/regions.json (candidate regions with polygons in the app's
1200x800 coordinate space plus an OCR guess at the label) and
<out_dir>/overlay.png (regions drawn over the plan with their ids) for review.
"""
import json
import subprocess
import sys
from pathlib import Path

import cv2
import numpy as np

WORK_SCALE = 0.5          # process at half resolution (10800 -> 5400)
APP_WIDTH = 1200          # app coordinate space width
MIN_AREA = 1500           # px at work scale; smaller regions are door wedges / noise
MAX_AREA_FRAC = 0.05      # bigger than this fraction of the image = outdoors/corridor
CLOSE_PX = 15             # closing kernel for absorbing door-swing notches


def barrier_mask(img):
    """Anything that is not near-white is a barrier: walls, windows, door swings."""
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    mask = (gray < 200) | (hsv[..., 1] > 80)
    mask = mask.astype(np.uint8) * 255
    # seal hairline gaps
    return cv2.dilate(mask, np.ones((3, 3), np.uint8))


def ocr(crop):
    """OCR a single label, trying the crop at 0/90/270 degrees; return best text."""
    best = ("", -1.0)
    for rot in (None, cv2.ROTATE_90_CLOCKWISE, cv2.ROTATE_90_COUNTERCLOCKWISE):
        c = crop if rot is None else cv2.rotate(crop, rot)
        ok, buf = cv2.imencode(".png", c)
        res = subprocess.run(
            ["tesseract", "stdin", "stdout", "--psm", "7", "-c",
             "tessedit_char_whitelist=0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ", "tsv"],
            input=buf.tobytes(), capture_output=True)
        words, confs = [], []
        for line in res.stdout.decode().splitlines()[1:]:
            parts = line.split("\t")
            if len(parts) == 12 and parts[11].strip() and float(parts[10]) >= 0:
                words.append(parts[11].strip())
                confs.append(float(parts[10]))
        if words:
            conf = sum(confs) / len(confs)
            if conf > best[1]:
                best = ("".join(words), conf)
    return best


def main(src, out_dir):
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    full = cv2.imread(src)
    img = cv2.resize(full, None, fx=WORK_SCALE, fy=WORK_SCALE, interpolation=cv2.INTER_AREA)
    h, w = img.shape[:2]
    to_app = APP_WIDTH / w

    barrier = barrier_mask(img)
    free = cv2.bitwise_not(barrier)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(free, connectivity=4)

    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    regions = []
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (CLOSE_PX, CLOSE_PX))
    for i in range(1, n):
        x, y, bw, bh, area = stats[i]
        if area < MIN_AREA or area > MAX_AREA_FRAC * w * h:
            continue
        if x == 0 or y == 0 or x + bw >= w or y + bh >= h:
            continue  # touches image edge -> outside
        pad = CLOSE_PX + 2
        x0, y0 = max(x - pad, 0), max(y - pad, 0)
        x1, y1 = min(x + bw + pad, w), min(y + bh + pad, h)
        m = (labels[y0:y1, x0:x1] == i).astype(np.uint8) * 255
        m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, kernel)
        cnts, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        cnt = max(cnts, key=cv2.contourArea)
        filled = np.zeros_like(m)
        cv2.drawContours(filled, [cnt], -1, 255, -1)
        # make the polygon hug the wall centre-ish: grow by the dilation we applied
        approx = cv2.approxPolyDP(cnt, 2.5, True).reshape(-1, 2) + [x0, y0]

        # OCR: dark pixels inside the filled region but not in the free space = text
        inner = cv2.erode(filled, np.ones((7, 7), np.uint8))
        text = (inner > 0) & (gray[y0:y1, x0:x1] < 128)
        label, conf = "", -1.0
        ys, xs = np.nonzero(text)
        if len(xs) > 20:
            tx0, tx1, ty0, ty1 = xs.min(), xs.max(), ys.min(), ys.max()
            crop = np.full((ty1 - ty0 + 1, tx1 - tx0 + 1), 255, np.uint8)
            crop[text[ty0:ty1 + 1, tx0:tx1 + 1]] = 0
            crop = cv2.copyMakeBorder(crop, 20, 20, 20, 20, cv2.BORDER_CONSTANT, value=255)
            label, conf = ocr(crop)
        rx, ry, rw, rh = cv2.boundingRect(approx.astype(np.int32))
        regions.append({
            "id": len(regions),
            "label": label,
            "ocr_conf": round(conf, 1),
            "area_px": int(cv2.contourArea(cnt)),
            "bbox": [round(v * to_app, 1) for v in (rx, ry, rw, rh)],
            "polygon": [[round(px * to_app, 1), round(py * to_app, 1)] for px, py in approx],
            "is_rect": len(approx) == 4,
        })

    (out / "regions.json").write_text(json.dumps(regions, indent=1))

    ov = img.copy()
    layer = ov.copy()
    rng = np.random.default_rng(1)
    for r in regions:
        pts = (np.array(r["polygon"]) / to_app).astype(np.int32)
        cv2.fillPoly(layer, [pts], tuple(int(c) for c in rng.integers(60, 230, 3)))
    ov = cv2.addWeighted(layer, 0.45, ov, 0.55, 0)
    for r in regions:
        pts = (np.array(r["polygon"]) / to_app).astype(np.int32)
        cv2.polylines(ov, [pts], True, (0, 0, 255), 2)
        cx, cy = pts.mean(axis=0).astype(int)
        cv2.putText(ov, f"#{r['id']}:{r['label']}", (cx - 40, cy + 40),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.9, (200, 0, 0), 2)
    cv2.imwrite(str(out / "overlay.png"), ov)
    print(f"{len(regions)} regions; {sum(1 for r in regions if r['label'])} with OCR text")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])

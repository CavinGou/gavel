"""Analyze extraction discrepancies: missing names, doubling-value rule, color count mismatches."""
import gzip
import json
import os
from collections import Counter

OUT = r"D:\workspace\gavel\analysis\extracted"
items = json.load(open(os.path.join(OUT, "items.json"), encoding="utf-8"))
lookup = {i["name"]: i for i in items}
lines = []


def p(*a):
    s = " ".join(str(x) for x in a)
    lines.append(s)


for venue in ["shell", "coral", "pearl"]:
    games = json.load(gzip.open(os.path.join(OUT, f"games-{venue}.json.gz"), "rt", encoding="utf-8"))
    missing = Counter()
    doubling_ok = 0
    doubling_bad = []
    plain_bad = []
    color_bad = []
    special_red = 0
    for g in games:
        total = 0
        qc = Counter()
        for it in g["layout"]:
            qc[it["quality"]] += 1
            cat = lookup.get(it["name"])
            if cat is None:
                missing[it["name"]] += 1
                continue
            price = cat["price"]
            if g["doubling"]:
                if g["doubling"]["purple"] and it["quality"] == "purple":
                    price *= 2
                if g["doubling"]["gold"] and it["quality"] == "gold":
                    price *= 2
            total += price
        if g["realValue"] is not None and g["layout"]:
            if total == g["realValue"]:
                if g["doubling"] and (g["doubling"]["purple"] or g["doubling"]["gold"]):
                    doubling_ok += 1
            else:
                (doubling_bad if g["doubling"] and (g["doubling"]["purple"] or g["doubling"]["gold"]) else plain_bad).append((g["index"], total, g["realValue"], g["doubling"]))
        if g["colorCounts"] and any(g["colorCounts"].get(q, 0) != qc.get(q, 0) for q in g["colorCounts"]):
            color_bad.append((g["index"], {q: (g["colorCounts"].get(q, 0), qc.get(q, 0)) for q in g["colorCounts"] if g["colorCounts"].get(q, 0) != qc.get(q, 0)}))
        special_red += sum(1 for it in g["layout"] if it["quality"] == "red_special")
    p(f"\n=== {venue}: games={len(games)} specialRedItems={special_red} doublingOk={doubling_ok} "
      f"doublingBad={len(doubling_bad)} plainBad={len(plain_bad)} colorBad={len(color_bad)}")
    p("missing names:", dict(missing.most_common(40)))
    p("plainBad examples:", plain_bad[:8])
    p("doublingBad examples:", doubling_bad[:8])
    p("colorBad examples:", color_bad[:8])

# box type stats from parsed games
for venue in ["shell", "coral", "pearl"]:
    games = json.load(gzip.open(os.path.join(OUT, f"games-{venue}.json.gz"), "rt", encoding="utf-8"))
    by_box = {}
    for g in games:
        b = g["boxType"]
        if not b:
            continue
        st = by_box.setdefault(b, {"games": 0, "items": Counter(), "cells": [], "value": [], "special": Counter(),
                                   "doubling": Counter(), "shining": 0})
        st["games"] += 1
        for it in g["layout"]:
            st["items"][it["quality"]] += 1
        if g["cells"] is not None:
            st["cells"].append(g["cells"])
        if g["realValue"] is not None:
            st["value"].append(g["realValue"])
        if g["specialRule"]:
            st["special"][g["specialRule"]] += 1
        if g["doubling"] and (g["doubling"]["purple"] or g["doubling"]["gold"]):
            st["doubling"]["紫" if g["doubling"]["purple"] else "无"] += 0  # placeholder
        if g["shining"]:
            st["shining"] += 1
    p(f"\n=== {venue} box types ===")
    for b, st in by_box.items():
        total_items = sum(st["items"].values())
        pct = {q: round(100.0 * c / total_items, 2) for q, c in st["items"].items()} if total_items else {}
        p(f"{b}: games={st['games']} items={total_items} avgCells={round(sum(st['cells'])/len(st['cells']),1) if st['cells'] else None} "
          f"avgValue={round(sum(st['value'])/len(st['value'])) if st['value'] else None} ratios={pct} special={dict(st['special'])} shining={st['shining']}")

open(r"D:\workspace\gavel\analysis\mismatch-analysis.txt", "w", encoding="utf-8").write("\n".join(lines))
print("written mismatch-analysis.txt")

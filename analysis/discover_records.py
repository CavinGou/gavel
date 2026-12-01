"""Discover structure of venue record txt: section headings, aggregate lines, per-game field keys."""
import os
from collections import Counter

BASE = r"D:\workspace\gavel\数据记录"
OUT = r"D:\workspace\gavel\analysis"
files = {
    "shell": "达芙蒂尔海贝场完整记录_20261028_160305.txt",
    "coral": "达芙蒂尔珊瑚场完整记录_20261028_160305.txt",
    "pearl": "达芙蒂尔真珠场完整记录_20261028_160305.txt",
}
lines_out = []


def p(*a):
    s = " ".join(str(x) for x in a)
    lines_out.append(s)
    print(s)


for key, name in files.items():
    path = os.path.join(BASE, name)
    text = open(path, encoding="utf-8").read()
    lines = text.splitlines()
    p(f"\n{'='*40} {key} ({len(lines)} lines) {'='*40}")
    # section headings
    headings = [ln for ln in lines if ln.strip().startswith("=====")]
    p("section headings:")
    for h in headings[:60]:
        p("  |", h)
    # lines that look like aggregate stats (contain % or 局） or 占比)
    p("aggregate-like lines (first 80):")
    agg = [ln for ln in lines if ("局）" in ln or "占比" in ln) and not ln.strip().startswith("-----")]
    for ln in agg[:80]:
        p("  |", ln)
    # per-game field keys
    keys = Counter()
    for ln in lines:
        s = ln.strip()
        if "：" in s and not s.startswith("|") and not s.startswith("=") and not s.startswith("-"):
            k = s.split("：", 1)[0]
            if len(k) <= 12:
                keys[k] += 1
    p("per-game field keys:", dict(keys.most_common(30)))

open(os.path.join(OUT, "record-structure.txt"), "w", encoding="utf-8").write("\n".join(lines_out))
print("written record-structure.txt")

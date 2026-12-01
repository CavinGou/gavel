"""Quick pattern discovery: clues, special rules, doubling, box types, players/bids formats."""
import os
import re
from collections import Counter

BASE = r"D:\workspace\gavel\数据记录"
files = {
    "shell": "达芙蒂尔海贝场完整记录_20261028_160305.txt",
    "coral": "达芙蒂尔珊瑚场完整记录_20261028_160305.txt",
    "pearl": "达芙蒂尔真珠场完整记录_20261028_160305.txt",
}
out = []


def p(*a):
    s = " ".join(str(x) for x in a)
    out.append(s)


for key, name in files.items():
    text = open(os.path.join(BASE, name), encoding="utf-8").read()
    lines = text.splitlines()
    p(f"\n{'='*30} {key} {'='*30}")
    box_types = Counter()
    special = Counter()
    doubling = Counter()
    shining = Counter()
    clue_heads = Counter()
    clue_kinds = Counter()
    sample_clues = []
    for ln in lines:
        s = ln.strip()
        m = re.match(r"^箱子类型：(.+)$", s)
        if m:
            box_types[m.group(1)] += 1
        m = re.match(r"^特殊规则：(.+)$", s)
        if m:
            special[m.group(1)] += 1
        m = re.match(r"^翻倍标记：(.+)$", s)
        if m:
            doubling[m.group(1)] += 1
        m = re.match(r"^闪耀之心：(.+)$", s)
        if m:
            shining[m.group(1)] += 1
        m = re.match(r"^拍卖师公开情报：(.*)$", s)
        if m:
            body = m.group(1)
            if len(sample_clues) < 12:
                sample_clues.append(body)
            for piece in re.split(r"[；;]", body):
                piece = piece.strip()
                piece = re.sub(r"^\d+[.、]\s*", "", piece)
                if not piece:
                    continue
                kind = piece
                kind = re.sub(r"\d[\d,]*", "#", kind)
                kind = re.sub(r"（.*?）", "(…)", kind)
                clue_kinds[kind] += 1
                clue_heads[piece.split("（")[0].split(" ")[0]] += 1
    p("box types:", dict(box_types))
    p("special rules:", dict(special))
    p("doubling:", dict(doubling))
    p("shining:", dict(shining))
    p("clue kinds (normalized, top 30):")
    for k, v in clue_kinds.most_common(30):
        p(f"  {v:5d}  {k}")
    p("clue samples:")
    for c in sample_clues:
        p("  |", c)

open(r"D:\workspace\gavel\analysis\patterns.txt", "w", encoding="utf-8").write("\n".join(out))
print("written patterns.txt, lines:", len(out))

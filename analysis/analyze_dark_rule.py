"""分析「天黑了」对局与普通局的差异：情报数量/类型、揭示件数、成交价/价值比。"""
import gzip
import json
import os
from collections import Counter, defaultdict

OUT = r"D:\workspace\gavel\analysis\extracted"
lines = []


def log(*a):
    lines.append(" ".join(str(x) for x in a))


for venue in ["coral", "pearl"]:
    games = json.load(gzip.open(os.path.join(OUT, f"games-{venue}.json.gz"), "rt", encoding="utf-8"))
    groups = defaultdict(list)
    for g in games:
        if not g.get("hasLayout") or not g.get("realValue"):
            continue
        groups["dark" if g.get("specialRule") == "天黑了" else "normal"].append(g)
    log(f"\n=== {venue} ===")
    for label, gl in groups.items():
        clue_counts = Counter(len(g["clues"]) for g in gl)
        kinds = Counter(c["kind"] for g in gl for c in g["clues"])
        items = sum(len(g["items"]) for g in gl) / len(gl)
        cells = sum(g["cells"] for g in gl) / len(gl)
        values = [g["realValue"] for g in gl]
        winners = [g for g in gl if g.get("winner")]
        ratios = [g["winner"]["price"] / g["realValue"] for g in winners]
        log(f"[{label}] games={len(gl)} avgItems={items:.2f} avgCells={cells:.1f} avgValue={sum(values)/len(values):.0f}")
        log(f"  clueCounts={dict(sorted(clue_counts.items()))}")
        log(f"  clueKinds={dict(kinds.most_common())}")
        if ratios:
            log(f"  winner price/value avg={sum(ratios)/len(ratios):.3f} median={sorted(ratios)[len(ratios)//2]:.3f} n={len(ratios)}")
        # 技能/仪器使用条数
        uses = [sum(len(p.get("uses", [])) for p in g.get("players", [])) for g in gl]
        log(f"  avg instrument uses/game={sum(uses)/len(uses):.2f}")

open(r"D:\workspace\gavel\analysis\dark-rule-analysis.txt", "w", encoding="utf-8").write("\n".join(lines))
print("written dark-rule-analysis.txt")
for line in lines:
    print(line)

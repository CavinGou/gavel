"""Inspect 数据记录: xlsx structures and record txt files."""
import json
import os
import sys
from collections import Counter

from openpyxl import load_workbook

BASE = r"D:\workspace\gavel\数据记录"
OUT = r"D:\workspace\gavel\analysis"
os.makedirs(OUT, exist_ok=True)
lines = []


def p(*args):
    text = " ".join(str(a) for a in args)
    lines.append(text)
    print(text)


for name in ["items.xlsx", "仪器清单.xlsx", "角色清单.xlsx"]:
    path = os.path.join(BASE, name)
    p(f"\n{'='*30} {name} {'='*30}")
    wb = load_workbook(path, data_only=True)
    p("sheets:", wb.sheetnames)
    for ws in wb.worksheets:
        p(f"-- sheet '{ws.title}' dims={ws.dimensions} max_row={ws.max_row} max_col={ws.max_column}")
        rows = list(ws.iter_rows(values_only=True))
        p("row0:", rows[0] if rows else None)
        p("row1:", rows[1] if len(rows) > 1 else None)
        p("row2:", rows[2] if len(rows) > 2 else None)
        # column stats: distinct values (capped) for columns with small cardinality
        if rows:
            header = rows[0]
            data = [r for r in rows[1:] if any(v is not None for v in r)]
            p("data rows:", len(data))
            for ci, col in enumerate(header or []):
                vals = [r[ci] for r in data if ci < len(r) and r[ci] is not None]
                uniq = Counter(vals)
                if len(uniq) <= 12:
                    sample = dict(sorted(uniq.items(), key=lambda kv: -kv[1])[:12])
                else:
                    sample = f"{len(uniq)} distinct, e.g. {list(uniq)[:8]}"
                p(f"  col[{ci}] {col!r}: non_null={len(vals)} -> {sample}")

for name in ["达芙蒂尔海贝场完整记录_20261028_160305.txt",
             "达芙蒂尔珊瑚场完整记录_20261028_160305.txt",
             "达芙蒂尔真珠场完整记录_20261028_160305.txt"]:
    path = os.path.join(BASE, name)
    p(f"\n{'='*30} {name} {'='*30}")
    size = os.path.getsize(path)
    raw = open(path, "rb").read()
    for enc in ("utf-8", "utf-8-sig", "gbk", "gb18030"):
        try:
            text = raw.decode(enc)
            p("decoded with", enc, "chars:", len(text))
            break
        except UnicodeDecodeError:
            continue
    else:
        p("could not decode")
        continue
    text_lines = text.splitlines()
    p("lines:", len(text_lines), "size:", size)
    p("--- head 60 lines ---")
    for ln in text_lines[:60]:
        p("|", ln)
    p("--- tail 25 lines ---")
    for ln in text_lines[-25:]:
        p("|", ln)
    # line shape statistics
    shapes = Counter()
    for ln in text_lines:
        s = ln.strip()
        if not s:
            shapes["<blank>"] += 1
            continue
        head = s.split("：")[0].split(":")[0][:30]
        shapes[head] += 1
    p("--- top 30 line prefixes ---")
    for k, v in shapes.most_common(30):
        p(f"  {v:6d}  {k}")

open(os.path.join(OUT, "data-inspection.txt"), "w", encoding="utf-8").write("\n".join(lines))
print("\nwritten", os.path.join(OUT, "data-inspection.txt"))

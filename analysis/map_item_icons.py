"""把本地解析的 227 件藏品映射到官方 DataTable 行 id（用于官方图标）。

官方行 id 即图标文件名（UI/Bid/CollectionsIcon/256/<rowId>.png）。
匹配采用贪心唯一分配：名称完全一致 > 品质+价格+尺寸一致 > 价格+尺寸一致 > 名称相似。
"""
import json
import os
import re
from difflib import SequenceMatcher

BASE = r"D:\workspace\gavel\analysis"
NTE = os.path.join(BASE, "nte")
items = json.load(open(os.path.join(BASE, "extracted", "items.json"), encoding="utf-8"))
rows = json.load(open(os.path.join(NTE, "DT_BidKingCollectionItemConfig.json"), encoding="utf-8"))[0]["Rows"]

QUALITY = {
    "ITEM_QUALITY_WHITE": "white",
    "ITEM_QUALITY_GREEN": "green",
    "ITEM_QUALITY_BLUE": "blue",
    "ITEM_QUALITY_PURPLE": "purple",
    "ITEM_QUALITY_GOLD": "gold",
    "ITEM_QUALITY_ORANGE": "gold",
    "ITEM_QUALITY_RED": "red",
}
OUR_QUALITY = {"red_special": "red"}


def norm_name(name: str) -> str:
    text = name.strip().replace("储存", "存储")
    text = re.sub(r"[「」『』·、,，.。:：;；!！?？\s\-—_()（）\[\]【】]", "", text)
    return text.lower()


def row_quality(row) -> str:
    raw = row.get("ItemQuality", "")
    return QUALITY.get(raw.replace("EItemQuality::", ""), raw.replace("EItemQuality::ITEM_QUALITY_", "").lower())


row_list = []
for rid, row in rows.items():
    row_list.append({
        "rowId": rid,
        "name": row["CollectionName"]["SourceString"].strip(),
        "norm": norm_name(row["CollectionName"]["SourceString"]),
        "quality": row_quality(row),
        "price": int(row.get("Price", 0)),
        "w": int(row.get("Cols", 0)),
        "h": int(row.get("Rows", 0)),
        "tier": row.get("Tier"),
    })

scored = []
for item in items:
    q = OUR_QUALITY.get(item["quality"], item["quality"])
    key = norm_name(item["name"])
    for r in row_list:
        quality_ok = r["quality"] == q
        price_ok = r["price"] == int(item["price"])
        size_ok = r["w"] == int(item["w"]) and r["h"] == int(item["h"])
        exact = r["norm"] == key
        sim = SequenceMatcher(None, key, r["norm"]).ratio()
        if exact:
            score = 400
        elif quality_ok and price_ok and size_ok:
            score = 300 + sim * 50
        elif price_ok and size_ok:
            score = 200 + sim * 50
        elif quality_ok and size_ok and sim >= 0.8:
            score = 100 + sim * 50
        elif exact is False and sim >= 0.9:
            score = 80 + sim * 50
        else:
            continue
        scored.append((score, item["id"], r["rowId"], exact, quality_ok, price_ok, size_ok, sim))

scored.sort(key=lambda x: (-x[0], -x[7]))
assigned_items = {}
used_rows = set()
for score, item_id, row_id, exact, quality_ok, price_ok, size_ok, sim in scored:
    if item_id in assigned_items or row_id in used_rows:
        continue
    assigned_items[item_id] = {
        "score": round(score, 1),
        "rowId": row_id,
        "exact": exact,
        "qualityOk": quality_ok,
        "priceOk": price_ok,
        "sizeOk": size_ok,
        "similarity": round(sim, 3),
    }
    used_rows.add(row_id)

by_id = {item["id"]: item for item in items}
by_row = {r["rowId"]: r for r in row_list}
matches = []
unresolved = []
for item in items:
    hit = assigned_items.get(item["id"])
    if not hit:
        unresolved.append(item)
        continue
    r = by_row[hit["rowId"]]
    matches.append({
        "itemId": item["id"],
        "name": item["name"],
        "quality": item["quality"],
        "price": int(item["price"]),
        "w": int(item["w"]),
        "h": int(item["h"]),
        "rowId": r["rowId"],
        "officialName": r["name"],
        "officialPrice": r["price"],
        "officialW": r["w"],
        "officialH": r["h"],
        "method": "name" if hit["exact"] else ("price+size" if hit["score"] >= 200 else "fuzzy"),
        "nameSame": item["name"].strip() == r["name"],
        "priceSame": int(item["price"]) == r["price"],
        "sizeSame": int(item["w"]) == r["w"] and int(item["h"]) == r["h"],
        "qualitySame": OUR_QUALITY.get(item["quality"], item["quality"]) == r["quality"],
    })

unused_rows = [r for r in row_list if r["rowId"] not in used_rows]
report = {
    "total": len(items),
    "matched": len(matches),
    "rows": len(row_list),
    "unresolved": [{"id": i["id"], "name": i["name"], "quality": i["quality"], "price": i["price"]} for i in unresolved],
    "unusedRows": [{"rowId": r["rowId"], "name": r["name"], "quality": r["quality"], "price": r["price"]} for r in unused_rows],
    "nameSame": sum(1 for m in matches if m["nameSame"]),
    "priceSame": sum(1 for m in matches if m["priceSame"]),
    "sizeSame": sum(1 for m in matches if m["sizeSame"]),
    "qualitySame": sum(1 for m in matches if m["qualitySame"]),
    "mismatchSamples": [m for m in matches if not (m["priceSame"] and m["sizeSame"])][:10],
    "methods": {},
}
for m in matches:
    report["methods"][m["method"]] = report["methods"].get(m["method"], 0) + 1

json.dump({"report": report, "matches": matches},
          open(os.path.join(NTE, "item-icon-map.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(json.dumps(report, ensure_ascii=False, indent=1)[:4000])

import json
from pathlib import Path

p = Path(r"D:\workspace\gavel\instant-auction\src\data\realGameData.ts").read_text(encoding="utf-8")
i = p.index('"INSTRUMENT_GROUPS"')
start = p.index("[", i)
end = p.index("],", start) + 1
data = json.loads(p[start:end])
for g in data:
    print(f'{g["name"]}\t{g["price"]}\t{g["count"]}')

print("--- server ---")
s = Path(r"D:\workspace\gavel\gavel-server\real-game-data.mjs").read_text(encoding="utf-8")
i = s.index('"INSTRUMENT_GROUPS"')
start = s.index("[", i)
end = s.index("]", start) + 1
# compact server array: find matching close via json parsing of balanced brackets
depth = 0
for j in range(start, len(s)):
    if s[j] == "[":
        depth += 1
    elif s[j] == "]":
        depth -= 1
        if depth == 0:
            end = j + 1
            break
sdata = json.loads(s[start:end])
print(len(sdata), [g["price"] for g in sdata])

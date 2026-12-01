import fs from "node:fs";

const file = "gavel-server/real-game-data.mjs";
const updates = {
  "初级泛用仪器组": 2000,
  "高级泛用仪器组": 50000,
  "高级品鉴仪器组": 50000,
  "超级品鉴仪器组": 100000,
  "超级估值仪器组": 150000,
  "至尊仪器组": 200000,
};

let text = fs.readFileSync(file, "utf8");
for (const [name, price] of Object.entries(updates)) {
  const start = text.indexOf(`"name": "${name}"`);
  if (start === -1) throw new Error(`group not found: ${name}`);
  const next = text.indexOf('"name":', start + 1);
  const end = next === -1 ? text.length : next;
  let block = text.slice(start, end);
  block = block
    .replace(/"price":\s*\d+/, `"price": ${price}`)
    .replace(/"priceNote":\s*"[^"]*"/, '"priceNote": ""');
  text = text.slice(0, start) + block + text.slice(end);
}
fs.writeFileSync(file, text);

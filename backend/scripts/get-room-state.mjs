import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import process from "node:process";

const logPath = process.argv[2] ?? "/app/logs/gavel-2026-11-06-10.ndjson";
const lines = readFileSync(logPath, "utf8").trim().split(/\r?\n/);
const last = lines.map((line) => JSON.parse(line)).find((entry) => entry.event === "room_state");
if (!last) throw new Error("room_state not found");
const room = JSON.parse(gunzipSync(Buffer.from(last.payload, "base64")).toString()).room;
console.log(JSON.stringify({
  roomCode: last.roomCode,
  host: room.hostId,
  seats: room.seats.map((seat) => ({
    name: seat.name,
    isAI: seat.isAI,
    connected: seat.connected,
    character: seat.characterName,
    instrumentGroup: seat.instrumentGroup,
  })),
}, null, 2));

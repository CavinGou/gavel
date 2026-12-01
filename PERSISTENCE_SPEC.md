# 真人房间持久化协议规格（v1，2026-11-02）

> **更新（2026-11-03）**：多人协议已升级为 **v2（真实数据版）**——房间快照、物品知识裁剪、每回合独立出价、情报、AI 与结算字段以 `SPEC-multiplayer-real.md` 为准；本文件中的 `players.json` 档案结构、`profile` / `settlement` / `get_profile` 消息与「按 settlementId 幂等写回本地存档」思路继续沿用（v2 中 history.items 由 `realValue` 改为 `price`，并新增 boxType/round/result 等字段，旧档案自动归一化）。

> 本文件是后端（Lead 实现）与前端（frontend-persistence 实现）之间的**接口契约**。任何字段改动必须先改本文件。

## 目标

在不破坏现有 `/gavel-ws` 协议的前提下：

1. 服务器把「真人玩家档案 + 多人对局结算 + 战绩」持久化到独立存储（JSON 文件，Docker volume），容器重启不丢。
2. 前端在「真人房间」展示个人多人战绩；对局结束把本次结算**幂等**写入本地存档（资产、图鉴、历史战绩）。
3. 修复 AI 出价同质化（该部分不改变协议，仅影响 AI 行为）。

## 服务器存储

- 文件：`GAVEL_DATA_DIR`（默认 `/app/data`）下 `players.json`；Docker 挂载 `/www/wwwroot/gavel-server/data:/app/data`。
- 结构：`{ "version": 1, "players": { "<playerId>": <PlayerProfile> } }`，原子写（tmp + rename），启动时加载，写入失败只打印 warn 不崩溃。
- 每个 playerId 历史最多保留 30 条。

```ts
interface PlayerProfile {
  playerId: string
  name: string
  createdAt: number      // epoch ms
  updatedAt: number
  stats: { games: number; wins: number; totalProfit: number; bestProfit: number }
  history: RoomRecord[]  // 新→旧，最多 30
}

interface RoomRecord {
  settlementId: string   // `st-<roomCode>-<finishedAt>`，全局唯一、幂等键
  roomCode: string
  venueId: 'shell' | 'coral' | 'pearl'
  venueName: string
  finishedAt: number     // epoch ms（客户端转 ISO 展示）
  round: number          // 结束回合
  isWinner: boolean
  finalPrice: number | null    // 流拍为 null
  realTotal: number
  profit: number         // 赢家 = realTotal - finalPrice；非赢家 = dividend；无 = 0
  dividend: number       // 非赢家获得的分红（见规则）
  items: Array<{ name: string; quality: string; qualityLabel: string; realValue: number }>  // 仅赢家非空
}
```

### 结算规则（服务器权威）

房间 `finishRoom(room, winnerId, finalPrice)` 时计算一次：

- `realTotal = sum(items.realValue)`
- 每个真人座位：
  - 是赢家：`profit = realTotal - finalPrice`（可能为负），`dividend = 0`，`items` 为全部藏品；
  - 不是赢家且赢家成交价 > realTotal（赢家亏损）：`dividend = Math.round((finalPrice - realTotal) * 0.1)`，`profit = dividend`，`items = []`；
  - 其余（流拍 / 赢家未亏损）：`profit = 0`，`dividend = 0`，`items = []`。
- 更新每个真人 `stats.games += 1`、`wins += isWinner?1:0`、`totalProfit += profit`、`bestProfit = max(bestProfit, profit)`。
- 同一房间只结算一次（以 `room.settled = true` 防重）。
- AI 座位不写入玩家档案。

## WebSocket 协议增量（仅新增消息，不改动现有消息）

现有消息（`hello/welcome/room_list/room_state/create_room/join_room/start_room/place_bid/pass_round/leave_room/resume_room/ping`）保持完全不变。

### 1. 服务器 → 客户端：`profile`

在以下时机发送（发给该连接自己的 playerId）：

- 收到 `hello` 后（welcome + room_list 之后立即发一条）；
- `finishRoom` 结算完成后（先 `settlement`，再逐人 `profile`）；
- 收到客户端 `get_profile` 请求后。

```json
{
  "type": "profile",
  "profile": {
    "playerId": "player-xxx",
    "name": "买家甲",
    "stats": { "games": 3, "wins": 1, "totalProfit": 1250000, "bestProfit": 900000 },
    "history": [ /* RoomRecord，新→旧 */ ]
  }
}
```

### 2. 服务器 → 客户端：`settlement`

`finishRoom` 后发给房间内**仍在线的真人**（同一房间一条，各客户端内容相同）：

```json
{
  "type": "settlement",
  "settlement": {
    "settlementId": "st-UV96BH-1793615099999",
    "roomCode": "UV96BH",
    "venueId": "shell",
    "venueName": "海贝场",
    "finishedAt": 1793615099999,
    "round": 6,
    "winnerId": "ai-xxx / player-xxx / null",
    "winnerName": "AI·栖夏·估价师 / null",
    "finalPrice": 900000,
    "realTotal": 2447411,
    "results": [
      {
        "playerId": "player-xxx",
        "name": "买家甲",
        "isWinner": false,
        "profit": 0,
        "dividend": 0,
        "items": []
      }
    ]
  }
}
```

- `results` 只含真人座位（按 seat 顺序），含 `playerId`，前端自行匹配自己。
- 断线玩家收不到 `settlement`，但重连后 `profile.history` 里会有该 `settlementId`，前端应据此补写本地存档。

### 3. 客户端 → 服务器：`get_profile`

```json
{ "type": "get_profile" }
```

服务器回一条 `profile`；未 hello 时按现有规则报错（`请先发送 hello。`）。

## 前端本地存档写入（幂等）

- 幂等键：`settlementId`；在 localStorage 键 `gavel-applied-settlements` 保存已应用 id 数组（最多 50 个，新的在前）。
- 触发点：
  - 收到 `settlement`：更新本局结果面板数据，并发送 `get_profile` 拉最新档案；
  - 收到 `profile`：保存档案；对 `history` 中每个未应用 `settlementId` 补写本地存档。
- 对**自己的**记录（`history[i]` 当前 playerId）写入本地存档（`instant-auction-save-v1`）：
  - `player.currency += profit`（`profit` 已包含分红，不要重复加 `dividend`）；
  - 若 `isWinner`：把 `items` 依次加入 `player.inventory`（合成 `CollectionItem`：`id=uid('inv-')`、`size=[2,3]`、`revealed` 全部 true、`valueEstimate=realValue`）；同时写 `collectionBook[name] = { quality, value: realValue }`；
  - `history.unshift({ id: settlementId, venueId, venueName, date: ISO(finishedAt), itemsCount: items.length, realTotal, finalPrice: finalPrice ?? 0, result: isWinner ? 'win' : 'pass', playerProfit: profit, dividend, entryFee: 0 })`，保留 60 条；
  - `player.games += 1`；`isWinner` 时 `player.wins += 1`；`player.totalProfit += profit`；`player.bestSingleProfit = max(..., profit)`；
  - 持久化 `saveService.save(...)` 与已应用 id 列表。
- 单人模式逻辑（`confirmSettlement` 等）**不允许改动**。

## 前端 UI 要求（最小改动）

1. 房间大厅（未进房）新增「我的多人战绩」卡片：games/wins/totalProfit + 最近 3 条记录（房间码、时间、盈亏），无记录时显示空状态。
2. 对局结束视图新增「本局结算」：展示 `settlement.results` 全部真人（名称、角色、盈亏、分红），并提示「已同步到本地资产 / 图鉴 / 战绩」；若结算未到达显示等待。
3. 保持 390px 视口不横向溢出。

# 阶段 C：多人房间真实数据化（协议 v2 与接口契约）

> **状态（2026-11-03）**：C1（真实数据多人对局）与 **C2（角色/仪器）已实现并上线**；第八节为 C2 协议，`gavel-server/real-reveal.mjs` 提供后端揭示引擎。剩余可选增强：私有 reveal 在 resume 时重放、多人经济（入场费/购买）。

> 目标：真人房间与单人模式使用同一套真实数据与规则（227 物品 / 6 品质 / 10×25 格子 / 真实价格 / 每回合独立出价 / 35 秒 / 买断·加赛·流拍 / 真实结算），4 人房（真人 + AI 补位）。

## 一、数据与规则（与单人一致）

- 箱子：`gavel-server/real-box.mjs` 生成（真实箱型权重、六色比例、品质×尺寸分布、件数/格数分位、特殊规则真实率；10 列首次适配、不可旋转、行数 ≤25）。
- 品质/品类/价格/形状：来自 `gavel-server/real-game-data.mjs`（与前端 `realGameData.ts` 同源）。
- 回合：每回合独立出价（不累计）；最低出价 1,000，整数；第 1–4 回合买断（最高价 > 第二名 × 2.0/1.6/1.3/1.1，严格大于；仅一人出价视为买断）；第 5 回合最高价成交；并列 → 第 6 回合仅并列者可出价、下限=各自第 5 回合出价、再并列整场作废。
- 结算：`realTotal = Σ 物品价格（紫翻倍→紫色×2；金翻倍→金色×2）`；赢家 `profit = realTotal - finalPrice`；非赢家若赢家亏损，各得 `round(亏损 × 10%)` 分红；AI 不参与分红与档案。
- 特殊规则：天黑了（仅标记，效果待定）、闪耀之心（1×1 物品品类改为宝石）、紫翻倍/金翻倍。

## 二、房间与知识模型（服务端权威）

```ts
interface RoomItem {
  uid: string
  def: RealItem              // 共享
  x: number
  y: number
}
interface SeatKnowledge {      // 每个座位独立
  quality: boolean
  outline: boolean
  full: boolean
}
// room.knowledgeBySeat: Record<seatId, Record<uid, SeatKnowledge>>
```

- 房间开始时全部隐藏。
- 拍卖师情报在第 1、3 回合开始时对**所有座位公开**（同一份情报、同一批物品），写入每个座位的 knowledge。
- 玩家出价/弃权即时提交；**本回合其他人的出价在结算后才公开**。
- 断线重连（resume_room）恢复自己的 knowledge 与进行中的回合。

## 三、WebSocket 协议增量（v2）

保留：`hello / welcome / room_list / create_room / join_room / resume_room / leave_room / start_room / ping / get_profile / profile / settlement`。

### 3.1 room_state（服务端 → 客户端，按 viewer 裁剪）

```ts
{
  type: 'room_state',
  room: {
    code, venueId, venueName, status: 'waiting'|'playing'|'finished', phase,
    hostId, round, deadline, tieBreakSeatIds,
    boxType: string | null,
    boxRows: number | null,
    boxItemCount: number | null,        // 总件数（公开；官方 UI 显示箱子大小）
    specialRule: string | null,
    shining: boolean,
    doubling: { purple: boolean; gold: boolean },
    // 只下发「本座位有任何已知信息」的物品；隐藏物品不下发（防作弊）
    items: Array<{
      uid, x, y, w, h,
      knowledge: { quality, outline, full },
      quality: string | null, qualityLabel: string | null, color: string | null,
      name: string | null, category: string | null, price: number | null,
    }>,
    clues: Array<{ id, round, type, text, quality?, value?, count? }>,
    lastRoundBids: Record<seatId, number|null>,   // 上一回合公开出价
    seats: Array<{
      id, name, isAI, connected, isHost, active,
      submitted: boolean,                 // 本回合是否已提交
      bid: number | null,                 // 仅上一回合公开出价
      isYou: boolean,
      characterName?: string | null,      // 阶段 C 预留（暂 null）
    }>,
    winnerId, winnerName, finalPrice, realTotal,
    result: 'pending'|'sold'|'void'|null,
    logs: string[],
  }
}
```

- `items` 中 knowledge 全 false 的物品不下发；`quality` 仅在 quality/full 时下发；`name/category/price` 仅 full 下发；`w/h/x/y` 始终下发（轮廓状态需要；颜色状态只需要 x,y）。
- `boxItemCount` 公开（官方箱子界面可见件数上限/计数？保守：公开总件数），隐藏物品的具体位置不下发。
- `minBid` 字段：本座位本回合最低出价（第 6 回合=自己第 5 回合出价；其余=1,000）。
- `submitted`/`active` 用于 UI。

### 3.2 客户端 → 服务端

| 消息 | 说明 |
| --- | --- |
| `place_bid { amount }` | 本回合出价（整数 ≥ minBid；第 6 回合 ≥ 自己第 5 回合出价；每回合只能提交一次） |
| `pass_round` | 本回合弃权（本局后续不再参与出价） |
| `use_instrument { name }` | 阶段 C2 预留；阶段 C1 返回错误「暂未开放」 |

### 3.3 settlement（对局结束）

```ts
{
  type: 'settlement',
  settlement: {
    settlementId: `st-<roomCode>-<finishedAt>`,
    roomCode, venueId, venueName, boxType, finishedAt, round,
    winnerId, winnerName, finalPrice, realTotal,
    results: Array<{
      playerId, name, isWinner, profit, dividend,
      items: Array<{ name, quality, qualityLabel, price }>,
    }>,
  }
}
```

### 3.4 profile（保持现有结构）

`history` 记录字段扩展为真实版：

```ts
{ settlementId, roomCode, venueId, venueName, boxType, finishedAt, round,
  isWinner, finalPrice, realTotal, profit, dividend,
  items: [{ name, quality, qualityLabel, price }] }
```

## 四、AI（服务端）

- 每个 AI 座位：`valuation = realTotal * uniform(0.84, 1.18)`，`aggression = uniform(0.86, 1.14)`。
- 每回合出价：`valuation × conviction[round] × aggression × noise`；第 1 回合偏保守；小概率弃权（≤8%）；出价取整到 1,000；第 6 回合下限=自己第 5 回合出价（不能加价时保留同价 → 可能流拍）。
- 同回合 AI 之间允许同价（官方本来就允许并列，进入加赛）；不再做去重。

## 五、前端

- `src/types-multiplayer-real.ts`：上述消息/快照类型。
- `src/stores/multiplayerStore.ts` 重写：新快照状态、知识渲染数据、`placeBid/passRound/startRoom/createRoom/joinRoom/resume`、结算消息、`get_profile`；结算按 `settlementId` **幂等写入 realPlayerStore**（新存档 `gavel-real-save-v1`，key `gavel-real-applied-settlements`）。
- `src/views/MultiplayerRoom.vue` 重写：大厅（创建/加入/公开房间/我的多人战绩）、等待房（4 席 + 开始）、对局（ItemGrid + 情报 + 出价/弃权 + 席位 + 日志 + 35s 倒计时）、结束（本局结算面板 + 返回大厅）。
- 与单人共用 `ItemGrid`、`realGameData`、`realConfig` 的品质/颜色/金额格式。
- 390px 无横向溢出；无新依赖。

## 六、验收

1. 本地后端（`PORT=18002 GAVEL_DATA_DIR=./tmp-data`）+ WS 脚本：2 真人 + 2 AI 完整对局；每回合出价/弃权；买断/第 5 回合/加赛/作废覆盖；结算真实价格与分红；profile 落盘；`settlementId` 幂等。
2. 前端浏览器 E2E（vite preview 代理 `/gavel-ws` → 本地 18002）：大厅建房→加入→开局→棋盘/情报→逐回合出价→结束→结算面板→新存档写入。
3. 回归：原有 profile/settlement/断线恢复/35 秒 语义保持。
4. `npm run build -- --base=/gavel/` 通过；单测脚本固定。

## 七、写作用域

| 角色 | 文件 |
| --- | --- |
| Lead | `gavel-server/server.mjs`、`gavel-server/real-box.mjs`（如无其他负责人）、`local-test/*`、部署 |
| box-port | `gavel-server/real-box.mjs`、`gavel-server/real-box-test.mjs` |
| multiplayer-ui | `instant-auction/src/types-multiplayer-real.ts`、`src/stores/multiplayerStore.ts`、`src/views/MultiplayerRoom.vue` |
| 其他 | 不改 |

## 八、C2 扩展：多人房间角色与仪器（2026-11-03）

### 8.1 准备阶段（waiting 房）

客户端 → 服务器：

| 消息 | 说明 |
| --- | --- |
| `select_character { index }` | 选择角色（1~9，来自 `realGameData.CHARACTERS` 的 index）；仅 waiting 阶段、仅本人座位 |
| `select_instrument_group { name }` | 选择仪器组（17 组名称之一）；仅 waiting 阶段、仅本人座位 |

服务器在 `room_state.seats[]` 增加：`characterIndex`、`characterName`、`characterSkill`、`instrumentGroup`（未选择为 null）。
开始游戏时若未选择则随机分配角色、默认「初级泛用仪器组」（或随机已拥有组，多人无购买概念）。

### 8.2 对局阶段

- 每个座位开局获得 `availableInstruments = 组内仪器列表`、`usedInstruments=[]`、`usedInstrumentThisRound=false`、`skillMemory={}`。
- 每回合开始重置 `usedInstrumentThisRound=false`，并按角色技能结构化数据触发该回合技能（对本人 knowledge 生效）。
- 客户端 → 服务器：`use_instrument { name }`（accepting 阶段、本人 active、仪器在 available 中、本回合未用过）。服务器执行效果（knowledge 更新/统计文字），从 available 移除、标记本回合已用，并给本人发送私有消息：

```ts
{ type: 'reveal', kind: 'instrument' | 'skill', message: string }
```

- 公开日志写「XX 使用了 仪器名」「XX 触发了角色技能」（不泄漏具体效果）。
- `room_state` 增加本人字段：`myCharacter: { index, name, skill, effect } | null`、`myInstrumentGroup: { name, tier, price, instruments } | null`、`availableInstruments: string[]`、`usedInstrumentThisRound: boolean`、`canUseInstrument: boolean`。
- 结算不变（角色/仪器不影响金额）。

### 8.3 后端模块

- 新增 `gavel-server/real-reveal.mjs`：纯 JS 揭示引擎（knowledge 更新 + 仪器/角色效果文字），与 `real-box.mjs` 同为零依赖；由 `server.mjs` 调用。接口：
  - `createKnowledge(items)`
  - `applyInstrumentToKnowledge(items, knowledge, instrumentName, rng?) → { knowledge, message }`
  - `applyCharacterSkillsForRound(items, knowledge, characterIndex, round, memory, rng?) → { knowledge, memory, messages }`
  - 辅助统计 `getColorStats / getTotalStats / getCountsByCategory` 等。
- `real-reveal-test.mjs`：42 仪器全覆盖、9 角色结构化技能触发回合、knowledge 不变量（full 隐含 quality+outline）、统计类只出文字、边界（空箱/无目标）。


# 「天黑了」规则实现报告（2026-11-03）

## 官方语义（用户提供）

> 天黑了触发后，场内无法看到其他人出价价格，只能看到出价高低的名次。

## 实现

### 单人

- `src/services/darkRule.ts`：`isDarkRule` / `computeBidRanks`（1=最高，同价并列竞赛排名）/ `formatMaskedBid`。
- `realAuctionStore`：新增 `darkBids` 计算属性；天黑了且回合继续时，结算日志改为「第 N 回合结束（天黑了：无法看到他人出价金额，仅显示出价名次）」；第 5 回合并列日志隐藏最高价。
- `BiddingRoom`：「上一回合最高价」显示「不可见（天黑了）」；非本人席位显示「第 N 高 / 未出价 / 已弃权」；本人金额正常；新增规则提示条。

### 多人

- `gavel-server/server.mjs`：`roomSnapshot` 按 viewer 裁剪 `lastRoundBids`（其他座位为 null），新增 `darkBids`、`lastRoundRanks`、`seats[].bidRank`；公开日志出价金额替换为「（天黑了：金额不可见）」；第 5 回合并列日志隐藏金额；对局结束后恢复完整出价与金额。
- 前端：`types-multiplayer-real.ts` 增加字段；`multiplayerStore` 归一化；`MultiplayerRoom` 席位显示名次、本人金额正常、新增提示条。
- 规则不影响买断/加赛/作废/结算/AI 出价逻辑。

## 验证

| 测试 | 结果 |
| --- | --- |
| `scripts/dark-rule-test.ts`（名次/并列/边界） | 9/9 |
| `scripts/dark-store-test.ts`（单人对局状态机/日志掩码/内部记录） | 6/6 |
| `local-test/multiplayer-real.mjs` scenario E（本地/生产） | 通过（本人可见、他人 null、名次、日志无金额、结束后公开） |
| `verify-ui/dark-single-e2e.mjs`（生产） | 14/14 |
| `verify-ui/dark-multiplayer-e2e.mjs`（生产） | 8/8 |
| 正常局回归（生产单人/多人） | 23/23、22/22 |
| 生产协议（含暗局场景） | 52/52 |

## 部署

- 后端 `server.mjs`：本地/线上 sha256 `a26b8088…4a3491b`；容器已重建。
- 前端入口：`assets/index-DFcSyG3A.js`（`index.html` sha256 `839726a6…38ca434`，线上一致）。
- 备份：`server.mjs.bak.20261103-dark`。
- 生产浏览器验收截图：`verify-ui/single-dark-390.png`、`verify-ui/mp-dark-390.png`。

## 数据背景

此前对 2225 局记录的分析显示：天黑了与普通局在物品构成、情报条数/类型、成交价/价值比上均无显著差异，与该规则只影响「竞价阶段信息可见性」一致（不改变箱子、情报和结算）。分析见 `analysis/dark-rule-conclusion.md`。

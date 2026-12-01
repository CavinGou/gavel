# 第二阶段补充：第 6 回合加赛规则对齐官方（2026-11-02 晚）

## 一、背景与结论

用户提供官方《即刻落槌》玩法说明截图，核对后发现当前实现的第 6 回合加赛规则与官方不一致：

- **官方**：第 5 回合最高价并列 → 第 6 回合**仅并列者可再次竞价**；第 6 回合出价**不得低于各自第 5 回合出价**；第 6 回合仍并列 → 本局**流拍**。
- **修复前**：多人房间所有未弃权玩家都能参加第 6 回合，且最低价被抬到「当前最高价 + 5 万」；单人模式所有机器人都能加赛、玩家最低出价取全局最高价。并列之外的玩家甚至可能在第 6 回合夺冠。

修复后：多人 + 单人两种模式均按官方规则实现，且第 5 回合允许「追平」当前最高价（官方语义下才可能产生并列），使加赛路径真实可用。**已上线并验证。**

## 二、代码改动

### 多人房间（`gavel-server/server.mjs`）

1. `minBidFor()`：
   - 第 1–4 回合维持严格加价（最低 = 当前最高 + 5 万）；
   - **第 5 回合允许追平**（最低 = 当前最高），因此可能并列；
   - **第 6 回合**并列者最低出价 = **自己第 5 回合出价**。
2. 第 5 回合并列时记录 `room.tieBreakSeatIds`（并列座位 id）并写日志，再进入第 6 回合。
3. `startRound()` 第 6 回合：仅并列者保持 `active`，其余座位退出竞价并写日志「第 6 回合加赛：仅第 5 回合并列的 X 可再次出价（不得低于各自第 5 回合出价）」。
4. `handleBid` / `handlePass`：非并列玩家在第 6 回合操作返回 `第 6 回合加赛仅限第 5 回合并列领先者。`。
5. 第 6 回合仍并列时写日志「第 6 回合加赛仍出现并列，按规则本局流拍。」后按流拍结算。
6. `roomSnapshot` 增加 `tieBreakSeatIds` 字段（供前端/排查使用）；健康检查、持久化、结算逻辑不变。

### 单人模式（`instant-auction/src`）

1. `types.ts`：`AuctionState` 新增可选 `overtimeEligible?: string[]`、`playerOvertimeEligible?: boolean`（向后兼容）。
2. `services/auctionEngine.ts`：第 6 回合只统计并列资格者（`activeStandings` 过滤）；第 5 回合并列时写入 `overtimeEligible` 并进入第 6 回合；第 6 回合唯一最高成交、仍并列流拍。
3. `services/botBidding.ts`：新增 `decideOvertimeBid()`，机器人加赛下限=自己第 5 回合出价。
4. `stores/auctionStore.ts`：`playerMinBid` 第 6 回合改为自己第 5 回合出价（未获资格返回 0）；未获资格 `placeBid` 拒绝并提示；第 5 回合并列时记录资格、未并列机器人 inactive、玩家无资格则自动推进机器人并结算（观战）。
5. `views/BiddingRoom.vue`：未获资格隐藏出价表单、显示观战说明；加赛下限提示改为「不低于你第 5 回合出价」。
6. `services/intelligenceEngine.ts`：第 6 回合公开情报文案改为官方口径。
7. 新增 `instant-auction/scripts/round6-eligibility-test.mjs`（rolldown 打包 engine/store 断言 + 20 局自然流程回归）。

## 三、部署

- 后端：`server.mjs` 上传 → 备份 `server.mjs.bak.20261102-round6` → `docker compose up -d --build`；容器 Up，本地/线上 sha256 一致（`baf8910e…ffb7a5`）；`Loaded 23 player profiles`，档案持久化不受影响。
- 前端：`npm run build -- --base=/gavel/`（vue-tsc 0 错误）→ `scp dist/*` → `chown www:www` / 755 / 644；线上入口更新为 `assets/index-xQ8Nqwe_.js`（200）。

## 四、验证结果

| 层级 | 内容 | 结果 |
| --- | --- | --- |
| 本地后端 | 4 真人构造第 5 回合并列 → 第 6 回合：资格名单、非并列者报错、下限=各自第 5 回合出价、再并列流拍、单人加价成交、结算落库 | **24/24 PASS**（`local-test/round6-rules.mjs`） |
| 生产后端（容器内直连 127.0.0.1:18002，绕开公网抖动） | 同上一套用例 | **23/23 PASS** |
| 生产协议回归 | 原有端到端套件（建房/补位/35s/断线恢复/结算/档案/AI 差异化/回归） | **77/77 PASS，0 error**（`e2e/results-v2-main-2026-11-02T13-54-57-905Z.json`） |
| 单人模式逻辑 | 引擎规则 6 项 + store 行为 6 项 + 60 局自然流程 + 100 局弃权观战集成回归 | **14/14 PASS**（`instant-auction/scripts/round6-eligibility-test.mjs`） |
| 前端构建 | `npm run build -- --base=/gavel/` | vue-tsc 0 错误、72 modules、构建成功 |
| 线上渲染回归 | 390×844 与 1280×800、首页与真人房间 | 4/4 无横向溢出、0 console 错误、0 失败请求（`verify-ui/ui-smoke.mjs`） |

关键证据（生产后端测试输出）：

- 第 5 回合 A/B 追平 850,000 → 第 6 回合 `tieBreakSeatIds=["r6-0-…","r6-1-…"]`；
- C/D 被判定无资格，出价/弃权均返回 `第 6 回合加赛仅限第 5 回合并列领先者。`；
- A/B 第 6 回合最低出价均 = 850,000（各自第 5 回合出价）；
- 两人再报同价 → 流拍（`winnerId=null`，日志「第 6 回合加赛仍出现并列，按规则本局流拍」）；
- 第二局 B 加价 50,000 → 以 900,000 成交，`profit = realTotal - price` 正确，结算/档案落库正常。

## 五、已知差异与后续建议

1. 官方规则以「每回合独立出价（可同价）」为基础；本项目沿用「standing bid 跨回合只增不减」模型，为对齐官方加赛规则，仅在**第 5 回合**开放追平（第 1–4 回合仍严格加价）。如需完全按官方「每回合独立出价」重构，属于较大改动，建议单独立项。
2. 单人模式中，无法加价的并列机器人选择「保留自己第 5 回合出价」而非弃权（符合下限允许同价的规则；若玩家不加价则再次并列→流拍）。多人服务端 AI 在低于下限时选择弃权，两者分布略有差异，可按需统一。
3. 非并列玩家在第 6 回合 UI 显示为「已弃权/观战」语义（多人房间在席位列显示 inactive），日志已明确说明原因。

## 六、证据文件

| 路径 | 说明 |
| --- | --- |
| `local-test/round6-rules.mjs` | 第 6 回合规则测试（本地/生产两用；`WS_URL=…` 指向生产） |
| `e2e/results-v2-main-2026-11-02T13-54-57-905Z.json` | 修复后生产协议回归（77/77） |
| `instant-auction/scripts/round6-eligibility-test.mjs` | 单人模式规则/集成测试（14/14） |
| `verify-ui/report.json`、`verify-ui/*.png` | 部署后渲染回归 |

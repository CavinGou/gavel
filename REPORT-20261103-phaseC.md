# 阶段 C 报告：多人房间真实数据化（2026-11-03）

## 一、目标

真人房间与单人模式使用同一套官方真实数据与规则：227 物品 / 6 品质 / 10×25 格子箱 / 真实价格 / 每回合独立出价 / 35 秒 / 买断·加赛·作废 / 真实结算；4 人房（真人 + AI 补位）；服务端权威知识裁剪（防作弊）。

## 二、交付

### 后端（`gavel-server/`）

| 文件 | 内容 |
| --- | --- |
| `real-box.mjs`（box-gen） | 前端 `boxGenerator.ts` 的 JS 移植，同种子输出与前端逐字节一致；`generateRealBox` / `validateRealBox` / `BOX_COLUMNS` / `BOX_MAX_ROWS`；零第三方依赖 |
| `server.mjs`（重写） | 真实数据 v2：生成真实箱子；每座位 knowledge（quality/outline/full）；第 1、3 回合拍卖师情报（按真实类型频率）；每回合独立出价 + 35 秒 + 超时自动弃权；买断/第 5 回合/第 6 回合加赛/作废；真实价值结算（翻倍规则）+ 10% 分红；profile/settlement 持久化与幂等；断线恢复；公开房间列表；AI 按真实估值+性格出价（移除 LLM 依赖）；快照只下发本座位已揭示物品（隐藏物品与总件数不下发） |
| `real-game-data.mjs` | 真实数据后端副本 |
| `Dockerfile` | 改为 `COPY server.mjs real-box.mjs real-game-data.mjs ./` |
| `real-box-test.mjs` | 每会场 200 箱与真实记录对比（54/54 通过） |

### 前端（`instant-auction/src/`）

| 文件 | 内容 |
| --- | --- |
| `types-multiplayer-real.ts`（新） | 协议 v2 类型（room_state 裁剪 items/clues/seats/lastRoundBids…、settlement/profile v2） |
| `stores/multiplayerStore.ts`（重写） | 连接/重连/resume、建房/加入/开局/出价/弃权、快照归一化、items→ItemGrid 映射、结算幂等写回 `realPlayerStore.applyMultiplayerRecord`（key `gavel-real-applied-settlements`） |
| `views/MultiplayerRoom.vue`（重写） | 大厅（建房/加入/公开列表/我的多人战绩）→等待房（4 席/AI 补位/房主移交）→对局（ItemGrid 棋盘、情报列表、35s 倒计时、出价/弃权、席位 submitted 与上一回合公开出价、日志、第 6 回合观战提示）→结算（盈亏/分红/items/同步提示） |
| `stores/realPlayerStore.ts` | 新增 `applyMultiplayerRecord`：把多人结算幂等写入新存档（资产、库存、图鉴、战绩、胜场盈亏） |

同时修复：`startRound()` 不再清空 `lastRoundBids`（回合进行中可显示上一回合公开出价与第 6 回合下限）。

## 三、部署（B 服务器）

1. 备份：`server.mjs.bak.20261103-real`、`Dockerfile.bak.20261103-real`、`docker-compose.yml.bak.20261103-real`。
2. 后端：上传 `server.mjs` / `real-box.mjs` / `real-game-data.mjs` / `Dockerfile` → `docker compose up -d --build`；本地/线上 sha256 一致；启动日志 `Gavel room server (real-data v2) listening...`、`Loaded 45 player profiles`；健康 `{"ok":true,"rooms":0,"profiles":45,"llmEnabled":false,"data":"/app/data"}`。
3. 前端：`npm run build -- --base=/gavel/`（vue-tsc 0 错误）→ 上传 dist → 权限修正；线上入口 `assets/index-BUX6w2Bf.js`（163,657 B，200），`index.html` sha256 与本地一致。
4. 公网 `/gavel/` 200、根站 200；旧 `players.json` 自动归一化，历史档案保留。

## 四、验证（全部通过）

| 测试 | 结果 |
| --- | --- |
| 后端箱子生成器 `gavel-server/real-box-test.mjs` | **54/54**（件数/格数/行数偏差 ≤4.2%、六色 ≤8.5%、规则率达标；与前端 TS 同种子 180 箱逐字节一致） |
| 本地多人协议 `local-test/multiplayer-real.mjs`（后端 18002） | **30/30**：2 真人+2 AI 完整局（独立出价、买断、真实结算/分红/档案/断线补发）、4 真人第 5 回合并列→第 6 回合资格/下限/作废、第 6 回合加价成交、价格求和一致 |
| 生产多人协议（容器内直连 127.0.0.1:18002） | **29/29** |
| 本地多人浏览器 E2E `verify-ui/multiplayer-e2e.mjs` | **19/19**：建房→AI 补位→棋盘/情报→出价→结算→同步写回（`applied=1`）→返回大厅；390px 无溢出、0 console error |
| 生产多人浏览器 E2E | **19/19** |
| 生产单人浏览器 E2E `verify-ui/single-e2e.mjs` | **23/23**（真实物品/棋盘/情报/仪器/卖出入展/图鉴/存档） |
| 整包构建 | `vue-tsc -b` 0 错误；`vite build` 成功 |

另外 3 真人 + 1 AI 加赛场景由 teammate 浏览器实测通过（非并列者观战、加赛下限=各自第 5 回合出价、三端结算写回）。

截图：`verify-ui/mp-board-390.png`、`verify-ui/mp-settlement-390.png`、`verify-ui/single-settlement-390.png`、`verify-ui/single-book-390.png`。

## 五、协议与数据要点

- 快照 `items` 只包含本座位有已知信息的物品；`outline` 未知时不下发真实宽高；总件数不下发（由情报/结算获得）。
- 出价在本回合内不公开，结算后通过 `lastRoundBids` 公开。
- AI 不再调用 DeepSeek（`llmEnabled=false`），按 `realTotal×0.84~1.18` 估值 + 性格/信心曲线出价，小概率弃权；第 6 回合不能加价时保留第 5 回合出价（可能再次并列→作废）。
- 结算 `results` 含每位真人 `isWinner/profit/dividend/items[{name,quality,qualityLabel,price}]`；`settlementId=st-<roomCode>-<finishedAt>`。

## 六、已知限制 / 下一阶段

1. **多人房间尚未接入 9 角色 + 17 仪器组**（协议已预留 `use_instrument`，当前返回「暂未开放」）。这是「两种模式一致」的最后一块。
2. 展览收益（金贝铢 + 方斯、单次上限 350000）未实现。
3. 「天黑了」效果暂无官方数据，仅记录/展示。
4. 旧版存档（`instant-auction-save-v1`）不迁移；旧多人结算写回代码保留兼容但新 UI 使用新存档。
5. 生产 `players.json` 含少量验收测试档案（`mp-*`、`b-*`、`c-*`、`e2e-*`），不影响真实玩家。

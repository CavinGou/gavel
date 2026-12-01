# 阶段 A 报告：单人模式真实数据版（2026-11-03）

## 一、目标

用官方真实数据（`数据记录/` 已解析为 `analysis/extracted/` 与项目数据模块）重写单人模式：227 件真实藏品、6 品质 + 特殊红、6 品类、20 种尺寸、10×25 格子箱、4 种显示状态、拍卖师情报、真实仪器与角色、真实会场概率、每回合独立出价与真实经济。

## 二、交付内容

### 数据层（已完成）

| 产物 | 说明 |
| --- | --- |
| `instant-auction/src/data/realGameData.ts` | 227 物品 / 3 会场统计（箱型、六色比例、件数格数分位、特殊规则率） / 17 仪器组 42 仪器 / 9 角色 |
| `instant-auction/src/data/realConfig.ts` | 品质/品类元数据、会场配置、买断倍率、经济常量、工具函数 |
| `gavel-server/real-game-data.mjs` | 后端副本（供 Phase C 使用） |
| `数据记录/README.md`、`analysis/data-summary.md`、`analysis/extracted/*` | 数据说明、摘要、逐局解析（2225 局）与校验 |

### 核心逻辑

| 文件 | 内容 |
| --- | --- |
| `src/types-real.ts` / `src/types-game.ts` / `src/types-save.ts` | 真实物品、对局状态、新存档结构 |
| `src/services/boxGenerator.ts`（box-gen） | 10×25 首次适配生成；按真实箱型权重/六色比例/品质×尺寸联合分布/件数格数分位；特殊规则真实出现率；`validateGeneratedBox` 等 |
| `src/services/revealEngine.ts`（reveal-engine） | 拍卖师情报（第 1/3 回合，按真实 `clueKinds` 频率）；42 件仪器效果解析；9 角色技能（含小吱跨回合记忆、黑羽随机启言）；知识状态引擎 |
| `src/services/realAuctionEngine.ts`（Lead） | 每回合独立出价；第 1–4 回合买断（2.0/1.6/1.3/1.1 严格大于）；第 5 回合价高者得；第 6 回合仅并列者、下限=各自第 5 回合出价、再并列流拍；机器人估值；真实结算与 10% 分红 |
| `src/services/realSaveService.ts` + `src/stores/realPlayerStore.ts`（Lead） | 新存档 `gavel-real-save-v1`：资产/库存/展览/227 图鉴/战绩/胜场盈亏；低保金；仪器组购买；结算入档 |
| `src/stores/realAuctionStore.ts`（Lead） | 对局状态机：生成箱子→角色技能→情报→仪器→出价→机器人→结算→确认入档 |
| `src/components/ItemGrid.vue`（grid-ui） | 10×25 棋盘；4 种显示状态（隐藏/灰轮廓/单格颜色/颜色+轮廓发光/完整名称价格）；选中/只读；390px 无溢出 |
| 页面（Lead + views-ui） | `BiddingRoom`（棋盘+情报+仪器+出价+日志+结算入口）、`Home`、`VenueSelect`、`Preparation`（9 角色/17 仪器组）、`Settlement`（真实盈亏/出售·入展）、`CollectionBook`（227 件图鉴）、`App`/`router` |

## 三、验证结果（全部通过）

| 测试 | 结果 |
| --- | --- |
| 回合引擎单测 `scripts/real-engine-test.ts` | **24/24**（买断倍率、第 5 回合、加赛资格/下限/流拍、机器人、结算、翻倍） |
| 完整对局状态机 `scripts/store-flow-test.ts` | **25/25**（生成→情报→仪器→出价→成交→结算→存档；记录/图鉴/资产正确） |
| 箱子生成器校准 `scripts/box-generator-test.mjs` | **55/55**；300 箱/会场：平均件数偏差 -0.9%/-2.4%/-0.0%，格数 -1.7%/-2.6%/-0.3%，行数 ±1.7%，六色比例最大偏差 -12.7%（海贝红，其余 ≤5.6%），特殊规则率全部在容差内 |
| 揭示引擎 `scripts/reveal-engine-test.mjs` | **81/81**（情报 9/9、仪器 42/42、角色 9/9、频率偏差 ≤25%、边界） |
| 整包构建 | `vue-tsc -b` 0 错误；`vite build --base=/gavel/` 成功 |
| 浏览器端到端 `verify-ui/single-e2e.mjs`（390×844 真机流程） | **23/23**：会场→准备（角色/仪器组）→竞拍（棋盘/情报/仪器/出价）→买断成交→结算（26 件处置）→确认→主页/图鉴；存档 `games=1`、history 1、图鉴解锁、资产正确；5 个页面均无横向溢出、0 console error |

截图：`verify-ui/single-settlement-390.png`（结算页棋盘全揭示+处置）、`verify-ui/single-book-390.png`（图鉴）。

## 四、已知限制（后续处理）

1. **多人房间尚未接入真实数据**（Phase C）：当前多人页仍用旧模型/旧存档；单人版使用新存档 `gavel-real-save-v1`，两套存档暂相互独立。
2. 「天黑了」效果未知，仅记录标记并在 UI 显示（Phase D 待定）。
3. 展览收益（金贝铢+方斯、方斯单次上限 350000）未实现（Phase D）。
4. 结算结果未持久化：直接刷新 `/settlement` 显示空态（预期）；重进需重新开局。
5. 特殊红色单价 500 万~2267 万，与常规经济尺度差异大（官方原样保留，抽中即为暴富/巨亏局）。
6. 单人模式无回合倒计时（官方为限时出价；多人房仍保留 35 秒）。

## 五、下一步（Phase C：多人真实化）

- 后端 `gavel-server`：真实箱子生成（物品/位置/品质/箱型/特殊规则/情报）+ 每座位知识状态；每回合独立出价、35 秒计时、买断/加赛/流拍；真实价值结算；profile/结算持久化沿用。
- 前端 `MultiplayerRoom`：接 ItemGrid、情报、仪器/角色（房间内准备阶段选择）、真实经济。
- AI：估值基于真实物品价格；出价差异化与 6 回合规则保持。
- 与单人版共用数据/规则常量，避免两套逻辑漂移。
- 完成后统一部署前端+后端并线上验收。

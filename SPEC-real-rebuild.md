# 真实数据全量还原：阶段设计与接口契约

> 目标：把 Web 版「即刻落槌」从虚构数据升级为官方真实数据（见 `数据记录/README.md`、`analysis/data-summary.md`）。
> 本文件冻结**阶段划分**与**模块接口**，任何字段改动先改本文件。

## 一、阶段划分（每阶段结束必须：构建通过 + 测试通过 + 可玩）

| 阶段 | 内容 | 产出 |
| --- | --- | --- |
| **A 单人模式核心** | 真实物品/品质/品类/尺寸/价格；10×25 格子箱子生成与摆放；4 种显示状态（完整/轮廓/单格颜色/颜色+轮廓发光）；拍卖师情报（第 1、3 回合）；每回合独立出价（非累计 standing bid）；买断/加赛/流拍；真实经济与结算；图鉴/存档适配 | 可玩单机版（本阶段先交付） |
| **B 仪器与角色** | 17 仪器组 42 仪器（每局选 1 组、每回合限用 1 件）；9 角色技能（按回合触发）；情报与揭示统一走 reveal 引擎 | 完整信息博弈 |
| **C 多人房间** | 后端用真实数据生成箱子（含格子布局/品质/情报），快照按玩家下发已揭示信息；前端多人房间换棋盘 UI；AI 估值基于真实价格；持久化/结算兼容 | 线上多人版 |
| **D 特殊规则与细节** | 天黑了、闪耀之心、紫翻倍/金翻倍、特殊红色、展览收益（金贝铢+方斯，方斯单次上限 350000）、图鉴 227 件 | 完整还原 |

## 二、核心数据模型（`src/types-game.ts`，新建）

```ts
export type RealQuality = 'white' | 'green' | 'blue' | 'purple' | 'gold' | 'red' | 'red_special'

/** 已知信息（来自拍卖师/仪器/角色技能），互不依赖，可叠加 */
export interface ItemKnowledge {
  quality: boolean   // 知道品质（单格颜色）
  outline: boolean   // 知道轮廓（灰色形状）
  full: boolean      // 完整信息（名称+价格+形状+品质），隐含上面两者
}

export interface PlacedItem {
  uid: string            // 本局唯一 id
  def: RealItem          // 来自 realGameData.ITEMS
  x: number              // 0..9 列
  y: number              // 0..24 行
  knowledge: ItemKnowledge
}

export interface BoxState {
  venue: 'shell' | 'coral' | 'pearl'
  boxType: string
  rows: number           // 已用行数（1..25），棋盘高度
  items: PlacedItem[]
  totalCells: number
  realTotal: number      // Σ def.price（翻倍规则在结算时应用）
  doubling: { purple: boolean; gold: boolean }
  specialRule: string | null   // '天黑了' | null
  shining: boolean
}
```

### 显示状态推导（唯一规则）

```
hidden   : 什么都没显示
outline  : 该物品占据的所有格子画灰色圆角块
color    : 只在该物品的锚点格（x,y）画品质色；其余格不显示
color+outline : 形状填品质色 + 发光边缘
full     : 形状填品质色 + 名称/价格标签（+发光边缘）
```

## 三、模块接口

### 3.1 `src/services/boxGenerator.ts`（阶段 A，负责人：box-gen）

```ts
export interface GenerateOptions {
  venue: 'shell' | 'coral' | 'pearl'
  boxType?: string        // 不传则按真实出现权重随机
  rng?: () => number      // 可注入随机源（测试/复现）
}
export interface GeneratedBox {
  venue: 'shell' | 'coral' | 'pearl'
  boxType: string
  rows: number
  items: Array<{ def: RealItem; x: number; y: number; uid: string }>
  totalCells: number
  realTotal: number
  doubling: { purple: boolean; gold: boolean }
  specialRule: string | null
  shining: boolean
}
export function generateBox(options: GenerateOptions): GeneratedBox
```

要求（用真实记录校准，见 `analysis/extracted/games-*.json.gz`）：

1. 箱型按 `realGameData.VENUES[venue].boxTypeDistribution` 抽（排除「（未选择）」）。
2. 物品数量/总格数按会场真实分布（`itemsPercentiles`/`cellsPercentiles`，取 P10~P90 内均匀抽样）。
3. 品质按该箱型真实 `colorRatios`（特殊红色用极小概率，或按会场真实比例）。
4. 从 `realGameData.ITEMS` 中提取同品质物品；**直到总格数最接近目标**（±5 格），物品数不超过目标上限。
5. 摆放：10 列网格、从 y=0 开始「从上到下、从左到右首次适配」，物品不可旋转；加入随机顺序使布局形态接近真实记录；行数 ≤25；不得重叠。
6. 箱型/特殊规则：按会场真实出现率抽 `天黑了`（珊瑚 ~9.3%、真珠 ~12.2%、海贝 0%）、闪耀之心（珊瑚 0.27%、真珠 0.33%）、紫/金翻倍（紫 ~7%、金 ~2%）。
   - 闪耀之心：所有 1x1 物品变成「珠宝类」（品类改为宝石），品质不变。
   - 天黑了：暂时只记录标记（效果待定，UI 先提示）。
7. 校验函数 `validateGeneratedBox(box)`：无重叠、在界内、Σcells 正确、Σprice 与 realTotal 一致。
8. 统计校验脚本 `scripts/box-generator-test.mjs`：生成每会场 300 箱，比较 平均件数/格数/行数/六色比例/特殊规则率 与真实记录（容差 ±10%~15%），并输出对比表。

### 3.2 `src/components/ItemGrid.vue`（阶段 A，负责人：grid-ui）

```ts
props: {
  items: PlacedItem[]      // 含 knowledge
  rows: number             // 1..25
  selectedUid?: string | null
  readonly?: boolean
}
emits: ['select', uid: string]
```

要求：

1. 10 列固定宽度（移动端 390px 下每格约 32~34px），`rows` 行；背景为暗色棋盘格纹。
2. 每个物品用绝对定位覆盖其占用的矩形（left/top/width/height 用 %），按 knowledge 渲染上述 4 种状态；颜色取自 `realGameData.QUALITY_META`。
3. 轮廓状态为灰色半透明圆角块；完整状态显示名称（小字截断）与价格（万元缩写），品质色边框；颜色+轮廓（含 color+outline）加发光边缘。
4. 点击物品 emit `select`；选中物品描边高亮；`readonly` 时不响应点击。
5. 390px 视口无横向溢出；不引入新依赖；纯 CSS 实现。
6. 附带 `src/components/ItemGridDemo.vue`（或 Story 页面）方便本地预览 4 种状态，构建后可用于截图验收。

### 3.3 `src/services/revealEngine.ts`（阶段 B，负责人：reveal）

```ts
export type ClueType = 'random_quality' | 'random_outline' | 'random_full'
  | 'color_count' | 'color_cells' | 'color_avg_value' | 'purple_gold_red_count'
  | 'total_count' | 'total_cells'

export interface ClueCard {
  id: string
  type: ClueType
  round: number
  text: string
  quality?: RealQuality
  value?: number
  count?: number
  targetUids?: string[]      // random_* 揭示的具体物品
}

export interface InstrumentDef { name: string; category: string; display: string; count: string; target: string; stat: string; effect: string }
export interface CharacterSkillEffect { display: string; target: string; count: string; rounds: string; timing: string }

export function drawAuctioneerClue(items: PlacedItem[], round: number, rng?: () => number): ClueCard
export function applyClueToItems(items: PlacedItem[], clue: ClueCard): PlacedItem[]
export function applyInstrument(items: PlacedItem[], instrument: InstrumentDef, rng?: () => number): { items: PlacedItem[]; message: string }
export function applyCharacterSkill(items: PlacedItem[], skill: CharacterSkillEffect, round: number, rng?: () => number): { items: PlacedItem[]; message: string }
```

要求：

1. 情报类型按真实记录出现频率（`realGameData.VENUES[venue].clueKinds`）加权抽取；文本沿用官方口径（如「随机展示 N 件藏品的品质」「金色 平均价值 X」）。
2. `random_quality/outline/full`：随机选尚未知道该信息的物品，设置对应 `knowledge`；`full` 同时置 quality/outline/full。
3. `color_*`：按当前箱子真实统计计算（总数量/占格数/平均价值），作为文字情报，不改 item knowledge。
4. `purple_gold_red_count`：紫+金+红件数。
5. 仪器效果解析（按 `效果原文`）：展示 N 件品质/轮廓/完整；指定品质/品类/随机藏品的数量/占格/均价/总价值；鉴定类=完整信息；统计类只产文字情报。
6. 角色技能按 `技能结构化` 的 `展示内容 × 展示对象 × 数量 × 回合` 执行。
7. 测试脚本 `scripts/reveal-engine-test.mjs`：覆盖每种情报/仪器/角色效果的 knowledge 变化与文本；边界（没有未知物品时降级为文字提示）。

### 3.4 状态机与页面（阶段 A，Lead）

- `src/services/auctionEngine.ts` 重写：**每回合独立出价**（不再 standing bid），回合结束按该回合出价判买断；第 5 回合最高价成交；并列进第 6 回合（仅并列者可出价、下限=各自第 5 回合出价、再并列流拍）。
- `src/stores/auctionStore.ts` 重写：箱子生成、情报、出价、机器人出价（按真实价值估值）、结算。
- 页面：`VenueSelect`（不变）、`Preparation`（选角色+仪器组）、`BiddingRoom`（ItemGrid + 情报 + 出价 + 席位）、`Settlement`（真实盈亏/分红/藏品入仓）、`CollectionBook`（227 件图鉴）。
- 经济：初始资产沿用 3,000,000；入场门槛/费用暂沿用现值；出价步长 5,000、最低 1,000；买断倍率 2.0/1.6/1.3/1.1；亏损分红 10%。

## 四、协作与写作用域

| 角色 | 写作用域 |
| --- | --- |
| Lead | `src/types-game.ts`、`src/data/config.ts`、`src/services/auctionEngine.ts`、`src/stores/auctionStore.ts`、`src/views/*`、`src/router/*`、部署 |
| box-gen | `src/services/boxGenerator.ts`、`scripts/box-generator-test.mjs` |
| grid-ui | `src/components/ItemGrid.vue`、`src/components/ItemGridDemo.vue` |
| reveal | `src/services/revealEngine.ts`、`scripts/reveal-engine-test.mjs` |
| verify | `scripts/*-verify.mjs`（不改 src） |

约束：所有人只读写自己的写作用域；共享文件（types-game.ts/config.ts）由 Lead 维护，需要改动先找 Lead；不得部署，不得动 `gavel-server/`。

## 五、验收标准

- `npm run build -- --base=/gavel/`：vue-tsc 0 错误。
- 生成器统计与真实记录偏差：平均件数/格数 ±10%，六色比例 ±15%，特殊规则出现率 ±30%。
- 单人可以完整跑一局：选会场→准备（角色/仪器组）→5 回合并合出价→买断/加赛/流拍→结算入档。
- 390px 视口无横向溢出、无 console 错误。

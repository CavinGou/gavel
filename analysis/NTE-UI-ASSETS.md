# 官方 UI 素材：来源、映射与集成（2026-11-03）

## 来源

官方资源备份仓库（NTE_Assets，v1.2.8 CN，镜像 `https://git.yuuki.me/Backup/NTE_Data`）：

| 素材 | 仓库路径 | 用途 |
| --- | --- | --- |
| 主页/大厅背景 | `UI/Bid/MainBGImage/YH_UI_Auction_Main_L1.png`（2340×1080） | 主页大图背景 |
| 会场场景图 | `UI/Bid/MainBGImage/YH_UI_Auction_Main_s1/s2/s3.png`（608×376） | 三会场卡片 |
| 角色头像 | `UI_Icon/AvatarImage/200/player_*.png`（200×200） | 角色选择、席位、多人房间 |
| 仪器图标 | `UI/Bid/ItemIcon/Item_*_100.png`（100×100，50 个） | 仪器组/对局仪器列表 |
| 藏品图标 | `UI/Bid/CollectionsIcon/256/<rowId>.png`（227 个） | 图鉴/仓库/棋盘/结算（见 `NTE-ICONS.md`） |

会场图对应（按官方会场卡片核对）：`s2`=海贝场（仓库）、`s3`=珊瑚场（绿厅）、`s1`=真珠场（红厅）。

> 2026-11-03 修正：此前把珊瑚/真珠的图对调了，已按官方会场截图纠正并重新生成（`coral.webp`=s3、`pearl.webp`=s1）。

## 映射与构建

- `analysis/download_nte_ui.ps1`：下载背景、9 个头像、50 个仪器图标到 `analysis/nte/ui/`。
- `analysis/build_official_art.py`：转 WebP → `instant-auction/public/images/`：
  - `bg-main.webp`（1600px，约 200KB）
  - `venues/{shell,coral,pearl}.webp`
  - `characters/<player>.webp`（9）
  - `instruments/<file>.webp`（50）
  - 共 63 个文件，约 476KB；生成 `src/data/officialArt.ts`（`homeBgUrl/venueArtUrl/characterAvatarUrl/instrumentIconUrlByName`）。

## 集成

- **Home**：主视觉使用官方拍卖行大厅背景（`bg-main.webp`）+ 暗色渐变。
- **VenueSelect**：三张会场卡片使用官方场景图（cover），锁定场灰化。
- **Preparation**：9 个角色卡片显示官方头像（按名称映射），仪器组与详情显示仪器图标。
- **BiddingRoom**：仪器列表带官方图标；席位角色显示圆形头像。
- **MultiplayerRoom**：席位头像使用角色头像，等待房/对局角色卡显示头像，仪器列表带图标。
- **CollectionBook / Warehouse / Settlement**：藏品图标（227 个，见 NTE-ICONS.md）。

## 官方玩法核对（2026-11-03）

从 TapTap/GameWith 攻略截图核对「即刻落槌」规则：

- 5 个回合、每回合对整箱出价一次；
- 第 1–4 回合出价高于第 2 名的 2.0 / 1.6 / 1.3 / 1.1 倍可直接买断；
- 第 5 回合出价最高者获得全部拍品；
- 活动使用「金贝铢」、竞拍帮手（9 角色）+ 仪器组合，3 个会场（资产门槛/入场费/产出不同）。

与当前实现一致（第 6 回合加赛为官方规则补充，攻略截图未展示并列情况）。

> 注意：NTE 还有一个独立的「拍卖行」功能（The Kapé Grand Hotel，与 3 名 NPC 实时竞价单件物品），不是「即刻落槌」活动；它的截图不能用于我们的箱子棋盘界面。

## 仓库展览柜

按官方「藏品仓库」截图（当前展示柜收益 / 15×8 展柜格子 / 展柜价值）实现：`Warehouse.vue` 使用 15×8 红色格子 + 官方藏品图标 + 拖拽/点击摆放，底部显示展柜价值。

库存同样采用「按尺寸占格」的拼图布局：10 列、从上到下首次适配摆放，大件跨格，品质色底 + 官方图标 + 尺寸角标；点击选中后显示出售/入展操作，红色藏品可拖入左侧展柜。

## 展览柜贝壳收益（2026-11-03）

按用户提供的官方展览收益表实现，**只计算贝壳，不计算激励金**：

- 每件展品按「每格贝壳/h × 格数」累计；表内 36 件藏品使用官方数值（如 永恒之心 1314/格、翠刃 599/格、超级存储盘 512/格…），未列出的藏品按品质/价格估算：
  - 特殊红：1×1 用 `价格/(格数×1000)`，其他 `价格/(格数×5000)`；
  - 普通红：`价格/(格数×500)`；
  - 其他品质：`价格/(格数×1000)`。
- 收益最多累计 **24 小时**；收益展示放在「展览柜」标题栏右侧（`6,360 贝壳 +3,180/小时 [领取]`），不再单独占一行挤压展柜；移动端隐藏每小时提示与说明，只保留金额与领取按钮。
- 存档字段：`player.shells`（已领取贝壳）、`player.exhibitionClaimedAt`（上次领取时间）。
- 验收：`verify-ui/income-test.mjs` 7/7（2 小时累计 6360 → 领取后余额 6361、待领取归零）。



在 `(orientation: landscape) and (max-height: 520px)` 下：
- HUD 页面允许整页滚动，避免主页快捷按钮/会场按钮被裁切；
- 主页隐藏重复的底部导航、隐藏副标题与 loadout 行，压缩主视觉；
- 图鉴/仓库/准备页保持面板内滚动。

## 固定视口 + 全宽布局（2026-11-03）
- `html/body/#app` 固定为视口高度且 `overflow:hidden`，**body 不再滚动**；`.app-shell` 高度撑满、`main` 作为唯一弹性区域。
- 页面左右不再居中留白：`.app-shell` 取消 1400px 最大宽度，改为全宽 + 小边距（10/12px）。
- HUD 页面（主页/会场/准备/图鉴/仓库）固定高度，列表和面板各自内部滚动（`.hud-panel-body`、书页列表、卡组列表等）。
- 竞拍页改为 HUD 壳：标题/状态条/进度固定，棋盘卡片与右侧栏各自滚动，出价面板置顶（`order:-1`），日志固定 120px 内部滚动。
- 结算、多人房间等旧页面放入固定壳后改为页面内部滚动，不再带动 body。
- 验证：生产各页面 `documentElement.scrollHeight === clientHeight`（1280×589 与 844×390 均通过），横向无溢出。

## 矮屏压缩（2026-11-03 追加）

`(orientation: landscape) and (max-height: 480px)` 下顶栏与页头进一步压缩：

- 顶栏：隐藏品牌与版本胶囊，导航单行不换行（超宽可横向滑动），资产胶囊缩小；高度 60px → **27px**；
- 页头：标题 15px、副标题隐藏，右侧按钮/胶囊压缩；高度 33~41px → **20~37px**；
- 面板头/内容 padding 同步缩小，省出的高度给内容区（844×390 下内容区 286px → **349px**）。

## 验证

- 本地与生产：`state-shots.mjs` 多页面截图（1280×589 / 844×390），无横向溢出、原生控件 0。
- 生产：单人 E2E 26/26、多人 22/22、横屏门禁 5/5、天黑了暗局 10/10 与 8/8。
- 截图：`verify-ui/state-home.png`、`state-venue.png`、`state-prepare.png`、`state-book.png`、`bidding-official-1280.png`。

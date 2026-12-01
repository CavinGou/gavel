# 官方 UI 素材接入报告（2026-11-03）

## 背景

用户要求「重新来」并提供了官方界面截图；游戏本地 pak 为 UE5 IoStore 加密（无法直接解包），因此从官方资源备份仓库接入同款 UI 素材。

## 本轮改动

### 官方素材（新增 63 个 WebP，约 476KB）

- 主页背景：官方拍卖行大厅图（`bg-main.webp`）
- 会场场景：珊瑚场 s1 / 海贝场 s2 / 真珠场 s3
- 角色头像：9 个（阿德勒/哈尼娅/达芙蒂尔/九原/小吱/哈索尔/埃德嘉/浔/黑羽）
- 仪器图标：50 个（42 仪器 + 特殊）
- 藏品图标：227 个（前一轮，`public/icons/items/`）

### 页面

- Home：主视觉背景换成官方大厅图 + 渐变遮罩。
- VenueSelect：三会场卡片显示官方场景图（未解锁灰化 + LOCKED）。
- Preparation：角色卡片显示官方头像；仪器组/详情显示仪器图标。
- BiddingRoom：仪器列表图标、席位角色头像。
- MultiplayerRoom：席位头像、角色卡头像、仪器图标。
- CollectionBook/Warehouse/Settlement：藏品图标。

### 布局修复

- 手机横屏（≤520px 高）：HUD 页面允许整页滚动，主页隐藏重复底部导航与 loadout 行，避免快捷按钮被裁切。
- 全局控件保持主题化（select/input/button appearance 重置，无原生样式）。

## 验证

| 测试 | 结果 |
| --- | --- |
| 生产单人 E2E | 26/26 |
| 生产多人 E2E | 22/22 |
| 横屏门禁 E2E | 5/5 |
| 天黑了单人 / 多人 | 10/10 / 8/8 |
| 多视口截图（1280×589、844×390） | 无横向溢出，原生控件 0 |
| 构建/类型检查 | vue-tsc 0 错误、vite build 成功 |

## 线上

- 前端入口 `assets/index-Dv5Zcttn.js`；素材目录 227 藏品图标 + 9 头像 + 50 仪器图标 + 3 会场图；`/gavel/` 200。
- 后端未改动（`server.mjs` 保持真实数据 v2）。

## 截图

`verify-ui/state-home.png`、`state-venue.png`、`state-prepare.png`、`state-book.png`、`state-warehouse.png`（含图标时）、`bidding-official-1280.png`、`rotate-gate-portrait-390.png`。

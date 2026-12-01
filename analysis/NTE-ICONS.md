# NTE 官方藏品图标：来源、映射与集成（2026-11-03）

## 结论

游戏本体的 227 件藏品图标在 `E:\TapTap\PC Games\714119\Neverness To Everness\Client\WindowsNoEditor\HT\Content\Paks` 的 UE5 IoStore（`.pak/.ucas/.utoc`）里；本地文件已加密/混淆（index 高熵、无 `Crypto.json`、自定义 pak 头），直接用 FModel/UEViewer 需要游戏 AES key + mappings。

本次改从官方资源备份仓库获取了**同一套官方图标**（NTE_Assets，v1.2.8 CN）：

- DataTable：`DataTable/BidKing/Warehouse/DT_BidKingCollectionItemConfig.json`（227 行，行 id 即图标名）
- 正常藏品图：DataTable `CollectionIcon` 指向的 `UI/Bid/CollectionsIcon/Grids/<rowId>_Grid.png`
- 轮廓/剪影图：`UI/Bid/CollectionsIcon/256/<rowId>.png`，仅作镜像缺图时的回退
- 仓库镜像：`https://git.yuuki.me/Backup/NTE_Data`（raw 可直连）

## 映射

`analysis/map_item_icons.py`：

- 用「名称归一化匹配（去掉引号/标点/空格，储存↔存储） + 品质/价格/尺寸」做唯一分配；品质别名：`ITEM_QUALITY_ORANGE → gold`，本地 `red_special → red`。
- 结果：**227/227 唯一匹配**；188 件名称与官方完全一致，39 件为译名/写法差异（如 `超级储存盘` vs `超级存储盘`）；**227 件价格、尺寸、品质全部与官方 DataTable 一致**（顺带验证了本地解析数据）。
- 产物：`analysis/nte/item-icon-map.json`（item-### ↔ bidding_item_*）。

## 下载与转换

- `analysis/download_nte_icons.ps1`：按映射下载官方 `Grids` 藏品图到 `analysis/nte/icons/Grids/`；同一脚本也可下载 `256/` 剪影图。
- `analysis/build_item_icons.py`：优先使用 `CollectionIcon/Grids`，镜像缺图的 24 件回退到 `256`；统一转成 192×192 WebP（quality 86）→ `instant-auction/public/icons/items/`，并生成 `instant-auction/src/data/itemIcons.ts`：
  - `ITEM_ICON_BY_ITEM_ID`、`ITEM_ICON_BY_NAME`
  - `itemIconUrl(itemId)`、`itemIconUrlByName(name)`

## 前端集成

- `ItemGrid.vue`：full 状态渲染官方图标 + 名称/价格渐变标签。
- `CollectionBook.vue`：图鉴 227 件全部显示官方图标（未解锁为暗色剪影，与官方图鉴一致）。
- `Warehouse.vue`：展览柜/库存卡片显示图标。
- `Settlement.vue`：处置列表显示图标。
- `BiddingRoom.vue`：选中藏品的完整信息卡显示图标。
- `MultiplayerRoom.vue`：多人结算藏品按名称显示小图标。

## 验证

- `verify-ui/icons-shots.mjs`（本地 preview）：图鉴 227 张 `<img>`、ItemGrid 10 张、仓库 3 张全部加载。
- 截图：`verify-ui/book-icons-1280.png`、`verify-ui/warehouse-icons-1280.png`、`verify-ui/grid-icons-1280.png`。
- 该轮源码同时包含另一个会话的 HUD 重绘；本地 `vue-tsc` 0 错误、`vite build` 通过、单人 E2E 26/26、多人 22/22。

## 备注

- 若要 100% 从本地 pak 提取（而非官方资源备份），需要 NTE 对应版本的 AES key 与 `.usmap` mappings；社区有 FModel 教程/密钥讨论，但当前仓库未包含这些文件。
- `256/` 是轮廓/剪影资源，局部物体摆角与正式藏品格不同；正常图标必须使用 `Grids` 版本。

# 「即刻落槌」真实数据版项目交接提示词

请先阅读本文件，再继续维护 B 服务器上的「即刻落槌」Web 游戏。本文件是跨电脑交接版本。不要重建现有项目，不要覆盖无关服务，不要输出任何 API Key 或 SSH 私钥内容。

## 目标与当前状态

- 游戏线上地址：`https://maibot.cavingou.top/gavel/`
- 真人房间入口：`https://maibot.cavingou.top/gavel/#/rooms`
- **2026-11-03：已按官方真实数据完成单人 + 多人全量重写并上线。**
  - 数据：227 件真实藏品（6 品质 + 特殊红 / 6 品类 / 20 种尺寸 / 真实价格）、3 会场真实箱型与概率、17 仪器组 42 仪器、9 角色技能；来源是 `数据记录/` 下的官方资料与 2225 局对局记录。
  - 单人：10×25 格子箱生成、4 种显示状态（未知/灰轮廓/单格颜色/颜色+轮廓发光/完整）、拍卖师情报（第 1、3 回合）、每回合独立出价、买断/加赛/流拍、真实价值结算、227 件图鉴、新存档。
  - 多人：4 人房（真人 + AI 补位）、6 位房间码、公开房间列表、服务端权威知识裁剪（隐藏物品不下发）、每回合独立出价 + 35 秒、买断/第 6 回合加赛/作废、真实价值结算与 10% 分红、profile/结算持久化、断线恢复、结算幂等写回本地存档；等待房可选 9 角色 / 17 仪器组，对局中每回合限用 1 件仪器、角色技能自动触发（效果仅本人可见）。
  - 特殊规则：闪耀之心（1×1 转珠宝类）、紫/金翻倍（价值 ×2）完整实现；「天黑了」按官方语义实现——对局中看不到其他玩家出价金额，只能看到出价高低名次（结算后公开）。
  - 已移除多人 AI 对 DeepSeek 的依赖：AI 使用真实价值估值 + 性格随机出价（不再调用 LLM，`health.llmEnabled=false`；MaiBot 的 model_config 挂载仍保留但不再读取）。
- 线上已验证（2026-11-03）：生产单人浏览器 E2E 23/23、多人浏览器 E2E 22/22（含选角/选组/用仪器/私有揭示）、生产后端协议 41/41、本地协议 42/42、容器内箱子校准 54/54、后端揭示引擎 79/79；`/gavel/` 与根站 200；MaiBot 主站未受影响。

## 数据来源与重建流程

- 原始资料：`数据记录/items.xlsx`（227 物品）、`仪器清单.xlsx`、`角色清单.xlsx`、`游戏规则.txt`、三个会场完整对局记录（海贝 360 / 珊瑚 364 / 真珠 1501 局）。
- 官方界面参考：`数据记录/ui/`（主界面、会场选择、角色选择、仪器选择、藏品仓库、藏品图鉴，1280×589 横屏截图；原始文件扩展名为 .png 但实际是 JPEG，转换副本在 `数据记录/ui/png/`）。
- 解析产物（已入库）：
  - `analysis/extracted/items.json`、`instruments.json`、`characters.json`、`venues.json`、`games-*.json.gz`（逐局布局/价值/情报/出价）、`validation.txt`。
  - `instant-auction/src/data/realGameData.ts`（+ `types-real.ts`）：前端真实数据模块。
  - `gavel-server/real-game-data.mjs`：后端副本（与前端同源）。
- 重新生成：
  ```powershell
  python analysis/extract_data2.py    # 解析 xlsx + 对局记录
  python analysis/build_game_data.py  # 生成 realGameData.ts / real-game-data.mjs
  ```
- 详细说明：`数据记录/README.md`、`analysis/data-summary.md`、`SPEC-real-rebuild.md`（阶段设计）、`SPEC-multiplayer-real.md`（多人协议 v2）。

## 服务器连接与环境变量

在另一台电脑上，先设置本地私钥位置。`codex_server_check` 私钥需要用户通过安全方式单独转移到新电脑，不能从聊天内容复制，也不包含在交接压缩包中。压缩包内附带 `known_hosts` 和 `server_public_key.pub`。

```powershell
$sshKey = 'C:\path\to\codex_server_check'
$knownHosts = '.\known_hosts'
```

> Windows 注意：若 `codex_server_check` 属主是 `Administrators` 且 ACL 含 `Authenticated Users`，OpenSSH 会报 `UNPROTECTED PRIVATE KEY FILE`。处理方式：复制到工作区 `.ssh/codex_server_check` 后执行
> `icacls .\.ssh\codex_server_check /inheritance:r /grant:r "$($env:USERNAME):(R)"`，后续命令都用 `.ssh` 下的副本（该副本是私钥，勿上传/打包/提交）。

服务器 A：
```powershell
ssh -i $sshKey -o "UserKnownHostsFile=$knownHosts" -o BatchMode=yes root@43.132.170.91
```
服务器 B（本项目部署在这里）：
```powershell
ssh -i $sshKey -o "UserKnownHostsFile=$knownHosts" -o BatchMode=yes root@119.28.129.151
```
- 端口均为 `22`，用户均为 `root`。未放置私钥时先问用户路径；不要猜密码，不要把私钥写入仓库或对话。
- 用 PowerShell 执行 SSH；当前网络偶尔瞬断，失败重试 1–3 次即可。
- 多行脚本建议用 base64 传：`ssh ... "echo <b64> | base64 -d | bash"`，避免 CRLF/中文引号问题。

## 交接包内代码路径

- 前端项目：`.\instant-auction`（构建：`npm run build -- --base=/gavel/`，必须在项目目录执行）
- 房间后端：`.\gavel-server`（`node --check server.mjs`；箱子生成器 `node real-box-test.mjs`）
- 数据与分析：`.\数据记录`、`.\analysis`
- Nginx 配置备份：服务器 `/www/server/panel/vhost/nginx/` 下 `maibot.cavingou.top.conf.bak.*`

## B 服务器部署结构

- 前端静态目录：`/www/wwwroot/gavel`
- 后端目录：`/www/wwwroot/gavel-server`
- 后端文件：`server.mjs`、`real-box.mjs`、`real-reveal.mjs`、`real-game-data.mjs`、`Dockerfile`（`COPY server.mjs real-box.mjs real-reveal.mjs real-game-data.mjs ./`）、`docker-compose.yml`、`data/`
- Docker 容器：`gavel-room`（Node 22 + `ws`）
- 内部监听：`127.0.0.1:18002`
- 健康检查：`curl -sS http://127.0.0.1:18002/health` → `{"ok":true,"rooms":N,"profiles":N,"llmEnabled":false,"data":"/app/data"}`
- 容器日志：`docker logs --tail 100 gavel-room`（启动日志含 `real-data v2` 与 `Loaded N player profiles`）
- 重建后端：`cd /www/wwwroot/gavel-server && docker compose up -d --build`
- Nginx 配置：`/www/server/panel/vhost/nginx/maibot.cavingou.top.conf`；关键路由 `/gavel/` 静态站、`/gavel-ws` 转发到 `127.0.0.1:18002`
- 玩家档案持久化：`/www/wwwroot/gavel-server/data/players.json`（容器内 `/app/data`，**不要删除**）

Docker Compose 挂载：
- `/www/wwwroot/MaiBot/docker-config/mmc/model_config.toml` → `/config/model_config.toml:ro`（现阶段 AI 不再读取，仅保留）
- `./data` → `/app/data`（可读写，玩家档案）

## 部署命令（已验证）

前端：
```powershell
scp -O -r -i $sshKey -o "UserKnownHostsFile=$knownHosts" '.\instant-auction\dist\*' root@119.28.129.151:/www/wwwroot/gavel/
```
```bash
chown -R www:www /www/wwwroot/gavel
find /www/wwwroot/gavel -type d -exec chmod 755 {} \;
find /www/wwwroot/gavel -type f -exec chmod 644 {} \;
```
后端：
```powershell
scp -O -i $sshKey -o "UserKnownHostsFile=$knownHosts" '.\gavel-server\server.mjs' '.\gavel-server\real-box.mjs' '.\gavel-server\real-reveal.mjs' '.\gavel-server\real-game-data.mjs' '.\gavel-server\Dockerfile' root@119.28.129.151:/www/wwwroot/gavel-server/
```
```bash
cd /www/wwwroot/gavel-server
cp -a server.mjs server.mjs.bak.$(date +%Y%m%d%H%M)
docker compose up -d --build
docker compose ps
curl -sS http://127.0.0.1:18002/health
```
Nginx 修改后必须 `nginx -t && nginx -s reload`。

## 规则与重要实现细节

### 规则（官方）
- 5 回合，每回合独立出价（不是累计叫价）；最低 1,000 整数；第 6 回合下限=各自第 5 回合出价。
- 第 1–4 回合：最高价严格大于第二名 × 2.0 / 1.6 / 1.3 / 1.1 即买断；仅一人出价也视为买断。
- 第 5 回合最高价成交；并列 → 第 6 回合仅并列者可出价；再并列整场作废。
- 真实价值 = Σ物品价格（紫翻倍→紫色×2；金翻倍→金色×2）；赢家 `profit = realTotal - finalPrice`；非赢家若赢家亏损，各得 10% 分红。

### 箱子
- 10 列 × 25 行网格，物品不可旋转；生成器 `boxGenerator.ts`（前端）与 `real-box.mjs`（后端，已验证与前端同种子输出逐字节一致）。
- 按会场/箱型真实权重、六色比例、品质×尺寸联合分布、件数/格数分位生成，10 列随机顺序首次适配摆放；特殊规则真实出现率：天黑了、闪耀之心、紫翻倍、金翻倍。
- 特殊规则：闪耀之心=所有 1×1 物品品类改为「宝石」（品质/价格不变）；紫翻倍/金翻倍=对应品质价值 ×2；「天黑了」=对局进行中隐藏其他玩家的出价金额，只显示出价名次（同价并列；未出价/弃权单独标注），自己的金额始终可见，结算后全部公开。详见 `analysis/dark-rule-conclusion.md`。

### 信息与揭示
- 每个座位独立 knowledge（quality/outline/full）。多人快照只下发本座位有任何已知信息的物品；outline 未知时不下发真实 w/h（防作弊）；总件数不下发（由情报/结算获得）。
- 拍卖师情报第 1、3 回合公开，按真实情报类型频率抽取：随机 N 件品质/轮廓/完整、某色总数量/所占格数/平均价值、紫金红总件数。
- 单人 42 件仪器（每局携带 1 组、每回合限用 1 件、每件本局一次）与 9 角色技能均由 `revealEngine.ts` 统一执行；多人房间同样支持：等待房 `select_character` / `select_instrument_group`，对局 `use_instrument`（每回合 1 件/每件一次），角色技能每回合自动触发，效果仅本人可见（`gavel-server/real-reveal.mjs` 为后端引擎，与前端 42/42 仪器交叉验证一致）。

### 多人服务端（`gavel-server/server.mjs`，协议 v2）
- 房间内存态；`players.json` 持久化玩家 stats/history（原子写、启动加载、写失败仅 warn）。
- 对局结束 `settlement` 广播 + 逐人 `profile`；结算幂等键 `settlementId`。
- AI：按 `realTotal × 0.84~1.18` 估值 + 性格系数与信心曲线出价，小概率弃权；不再调用 LLM。
- 断线重连：`resume_room` 恢复座位/知识/进行中的回合；已结束房间会补发 settlement。
- 「天黑了」：`room_state` 按 viewer 裁剪 `lastRoundBids`（只保留本人金额），新增 `darkBids`、`lastRoundRanks`、`seats[].bidRank`；公开日志中的金额替换为「（天黑了：金额不可见）」；对局结束后恢复完整出价。前端席位显示「第 N 高」，状态栏最高价显示「不可见（天黑了）」。
- 完整协议见 `SPEC-multiplayer-real.md`。

### 界面与移动端（2026-11-03 调整）
- **横屏要求**：触屏设备竖屏时显示全屏「请横屏游玩」遮罩（CSS `orientation: portrait` + `pointer: coarse`），旋转到横屏自动进入；桌面/窄窗口不受影响。
- **控件主题化**：全局重置 `button / select / input / textarea` 的浏览器原生外观（`appearance:none`、继承字体、主题色边框、自绘下拉箭头、聚焦态），修复多人房间会场下拉、昵称/房间码输入等原生样式问题。
- **布局占满空间**：`app-shell` 最大宽度 1400px；宽屏主页改为双列（资产/快速开始/库存 | 展览柜/战绩）；手机横屏（`max-height:520px`）压缩顶栏与卡片，会场三列同排、准备页角色 5 列、房间页保持多栏；去掉主页库存/结算处置列表的 `max-height` 内层滚动，改为整页滚动（日志、情报等实时面板仍保留局部滚动）。
- **游戏 HUD 布局（2026-11-03 下午，按官方截图重做）**：横屏/矮屏（`orientation: landscape` 且高 ≤760px）下页面固定为视口高度（`hud-page`），不再整页滚动；主页 = 左侧资产/库存信息卡 + 右侧大主卡 + 底部圆形导航；会场 = 整行三张大卡；局前准备 = 左角色 3×3 网格 + 中浅色详情 + 右仪器组列表 + 底部开始栏；图鉴 = 左筛选栏 + 右卡片网格；**藏品仓库为独立路由 `/warehouse`**：展览柜为 **15×8 金框红丝绒格子**，仅红色品质（普通红/特殊红，不同徽章与 ★ 标记区分）可入展，可拖拽/点选自由摆放并持久化坐标；库存品质渐变格（出售/入展、一键整理），底部最近战绩；首页只保留入口。截图/验证见 `verify-ui/inspect-desk-*.png`、`verify-ui/warehouse-grid-*.png` 与 `REPORT-20261103-ui.md`。
- **验证**：`verify-ui/rotate-gate-e2e.mjs`（竖屏遮罩/横屏恢复/桌面不受影响 6/6）、`verify-ui/ui-inspect.mjs`（多视口截图 + 原生控件检查）、`verify-ui/form-shots.mjs`（横屏表单/会场截图）。

### 存档
- 单人新存档：`localStorage["gavel-real-save-v1"]`（资产/库存/展览/图鉴 227/战绩/胜场盈亏/仪器组）。
- 多人结算写回同一存档：幂等键列表 `gavel-real-applied-settlements`（最多 50）。
- 旧版存档 `instant-auction-save-v1` 不再使用（旧单人/多人进度不会自动迁移；旧多人结算写回代码仅保留兼容）。
- 旧 `players.json` 档案会自动归一化（缺字段按默认值），向后兼容。

## 关键代码文件

前端：
- `src/data/realGameData.ts` / `realConfig.ts`：真实数据与配置（品质/会场/经济常量）
- `src/services/boxGenerator.ts`：箱子生成/校验（已与 2225 局校准）
- `src/services/revealEngine.ts`：情报/仪器/角色技能揭示
- `src/services/realAuctionEngine.ts`：回合规则/机器人/结算
- `src/stores/realAuctionStore.ts`：单人对局状态机
- `src/stores/realPlayerStore.ts`：存档/图鉴/结算（含 `applyMultiplayerRecord`）
- `src/stores/multiplayerStore.ts` / `src/views/MultiplayerRoom.vue`：多人前端（协议 v2）
- `src/components/ItemGrid.vue`：10×25 棋盘组件
- `src/views/{Home,VenueSelect,Preparation,BiddingRoom,Settlement,CollectionBook}.vue`
- `src/types-game.ts` / `types-real.ts` / `types-save.ts` / `types-multiplayer-real.ts`

后端：
- `gavel-server/server.mjs`：多人房间（真实数据 v2）
- `gavel-server/real-box.mjs`：后端箱子生成（与前端等价）
- `gavel-server/real-reveal.mjs`：后端揭示引擎（42 仪器 / 9 角色技能 / knowledge）
- `gavel-server/real-game-data.mjs`：真实数据副本（含 ITEMS/VENUES/INSTRUMENTS/CHARACTERS）
- `gavel-server/Dockerfile` / `docker-compose.yml`

## 常用验证

```powershell
# 线上健康
curl.exe -sS -o NUL -w "%{http_code}`n" https://maibot.cavingou.top/gavel/
curl.exe -sS -o NUL -w "%{http_code}`n" https://maibot.cavingou.top/
ssh -i $sshKey -o "UserKnownHostsFile=$knownHosts" BatchMode=yes root@119.28.129.151 "curl -sS http://127.0.0.1:18002/health"
```

本机测试（均在对应目录执行）：
- `cd instant-auction && node scripts/box-generator-test.mjs`（生成器校准，55/55）
- `cd instant-auction && node scripts/reveal-engine-test.mjs`（情报/仪器/角色，81/81）
- `cd instant-auction && npm run build -- --base=/gavel/`（类型检查 + 构建）
- `cd gavel-server && node real-box-test.mjs`（后端生成器校准，54/54）
- `cd gavel-server && node real-reveal-test.mjs`（后端揭示引擎，79/79）
- `node local-test/multiplayer-real.mjs`（本地后端协议全流程 42/42，含 C2 场景；设 `WS_URL=ws://127.0.0.1:18002/gavel-ws` 可在容器内跑生产协议测试 41/41）
- `node verify-ui/single-e2e.mjs`（浏览器单人全流程；`BASE_URL` 可指向线上）
- `node verify-ui/multiplayer-e2e.mjs`（浏览器多人全流程；`BASE_URL` 可指向线上）
- 引擎/链路单测：`scripts/real-engine-test.ts`、`scripts/store-flow-test.ts`（用 `node_modules/.bin/rolldown` 打包后 node 运行）

## 后续开发注意事项

- 保留 MaiBot 根站点与无关 Nginx location；改 Nginx 前备份。
- 前端改动必须重新 `npm run build -- --base=/gavel/` 再上传 dist。
- 后端改动（含 `real-box.mjs`/`real-reveal.mjs`/`real-game-data.mjs`）必须重新构建镜像并确认容器 `Up`；改动持久化结构前备份 `data/players.json`。
- **待办（可选增强）**：
  1. 展览收益：金贝铢 + 方斯（时间累计，方斯单次上限 350000）——官方规则截图提到，但当前目标未包含。
  2. 「天黑了」已按官方语义实现（隐藏他人出价金额、仅显示名次）；如后续拿到官方更多表现细节可再补。
  3. 私有 reveal（仪器/技能）在刷新/重连后不重放，可按需让后端在 `resume_room` 时补发最近几条。
  4. 可选：旧存档迁移、赛季排行、房间聊天/观众席、多人入场费/经济绑定。
- 数据文件由脚本生成，勿手改；更新真实数据请改 `数据记录/` 后重跑 `analysis/*.py`。

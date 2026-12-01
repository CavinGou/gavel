# 即刻落槌 · Codex 交接文档

生成时间：2026-11-04；管理后台与 SQLite 迁移更新：2026-11-10  
项目根目录：`D:\workspace\gavel`  
生产地址：`https://pmq.cavingou.top/`  
旧入口：`https://maibot.cavingou.top/gavel/` 已彻底停用并返回 404  
当前前端入口：`assets/index-CALJf7ys.js` / `assets/index-E1xLqGq5.css`；玩家端已按需拆分为 App、AccountCard、realConfig、router 等动态包
当前管理端入口：`/admin/`，主包 `assets/admin-sjbkPCuJ.js` / `assets/admin-Bz-94uK0.css`
当前服务端：`gavel-server/server.mjs`，Docker 容器 `gavel-room`，健康检查端口 `18002`

> 该项目不是 git 仓库，Codex 直接在工作区打开 `D:\workspace\gavel`，先读本文件。

---

## 1. 项目结构

```text
D:\workspace\gavel
├─ instant-auction\            Vue 3 + Vite 前端
│  ├─ src\views\Home.vue             主页（账号 / 资产 / 多人战绩 左中右三栏）
│  ├─ src\views\MultiplayerRoom.vue  会场大厅 / 等待房 / 对局页 / 结算弹窗（核心文件）
│  ├─ src\views\CollectionBook.vue   藏品图鉴
│  ├─ src\views\Warehouse.vue        藏品仓库
│  ├─ src\stores\multiplayerStore.ts 房间 WebSocket 状态机、账号、余额/仪器库存同步
│  ├─ src\stores\realPlayerStore.ts  单机存档（localStorage `gavel-real-save-v1`）
│  ├─ src\data\realGameData.ts       真实数据（227 藏品 / 仪器组 / 角色 / 会场等）
│  ├─ src\components\AccountCard.vue
│  ├─ src\components\MultiplayerRecordCard.vue
│  ├─ public\diag.html               手机视口诊断页
│  └─ public\sw.js                   PWA App Shell + 藏品图标缓存
├─ gavel-server\
│  ├─ server.mjs                 Node WebSocket 服务端（协议 v2）
│  ├─ database.mjs               SQLite 数据层、资产流水、RBAC、后台审计
│  ├─ admin-api.mjs              /admin-api 管理接口
│  ├─ admin-bootstrap.mjs        首个管理员引导脚本
│  ├─ logger.mjs                 NDJSON 审计日志、异步 gzip、24 小时清理
│  ├─ real-game-data.mjs         服务端数据副本（必须与前端 realGameData.ts 同步）
│  └─ data\                      运行时 gavel.db、备份和 JSON 灾备快照
├─ instant-auction\src\admin\    独立管理端源码（不进入玩家主包）
├─ instant-auction\dist-admin\   独立管理端构建产物
├─ verify-ui\                    CDP 无头 Chrome 验证脚本与截图
│  ├─ mobile-audit.mjs           817×375 全页面/弹窗截图
│  ├─ fresh-shot.mjs             强制刷新后截准备页
│  ├─ venue-room-e2e.mjs         大厅→等待房→对局 E2E
│  ├─ multiplayer-e2e.mjs        出价→结算→返回等待房 E2E
│  ├─ settlement-winner-shot.mjs 成交者结算与一键出售验收
│  ├─ warehouse-sell-shot.mjs    仓库多选出售验收
│  ├─ pwa-audit.mjs              PWA 安装性、离线 Shell 验收
│  ├─ auth-e2e.mjs               强制登录、按钮和路由验收
│  └─ *_*.png                    最新截图
├─ local-test\multiplayer-real.mjs  服务端 60 项回归
├─ ops\                        宝塔站点、证书续期与根路径 Nginx 扩展配置
├─ 数据记录\仪器清单.xlsx        仪器组价格来源表
└─ REPORT-20261103-venue-room.md 之前的过程记录（部分内容已过时）
```

---

## 2. 本地构建 / 预览 / 测试

```powershell
cd D:\workspace\gavel\instant-auction
npm install
npx vue-tsc -b
npm run build -- --base=/gavel/

# pmq 根域名版本
npm run build -- --base=/ --outDir dist-pmq --emptyOutDir

# 本地预览（需要同时起后端）
node node_modules\vite\bin\vite.js preview --port 4173 --host 127.0.0.1 --base=/gavel/ --strictPort
```

本地后端：

```powershell
cd D:\workspace\gavel\gavel-server
$env:GAVEL_DATA_DIR='D:\workspace\gavel\gavel-server\tmp-data-e2e'
$env:PORT='18002'
node server.mjs
```

回归测试：

```powershell
cd D:\workspace\gavel
node .\local-test\multiplayer-real.mjs
```

当前结果：**87/87 通过**。

E2E 默认全部打本地 `http://127.0.0.1:4173/gavel/`，可通过 `BASE_URL` 覆盖。
自动化登录助手永久禁止在 `pmq.cavingou.top` 注册测试账号，不提供环境变量豁免；生产用户库不得用于测试。

```powershell
$env:BASE_URL='https://pmq.cavingou.top/'
node .\verify-ui\venue-room-e2e.mjs
node .\verify-ui\multiplayer-e2e.mjs
node .\verify-ui\mobile-audit.mjs       # 817×375 全页面截图
node .\verify-ui\fresh-shot.mjs         # 清缓存+刷新后截准备页

node .\verify-ui\warehouse-sell-shot.mjs
```

注意：`venue-room-e2e.mjs` 在 817×375 下会有一项“页面显示货币”失败（顶部金额在小屏被隐藏），这是测试断言问题，不是功能崩溃。

---

## 3. 部署

SSH：`root@119.28.129.151`  
密钥：`D:\workspace\gavel\.ssh\codex_server_check`  
known_hosts：`D:\workspace\gavel\known_hosts`

前端：

```powershell
npm run build -- --base=/ --outDir dist-pmq --emptyOutDir
scp -O -r -i .\.ssh\codex_server_check -o "UserKnownHostsFile=.\known_hosts" `
  .\instant-auction\dist-pmq\* root@119.28.129.151:/www/wwwroot/pmq.cavingou.top/
```

远程：

```bash
chown -R www:www /www/wwwroot/pmq.cavingou.top
find /www/wwwroot/pmq.cavingou.top -type d -exec chmod 755 {} \;
find /www/wwwroot/pmq.cavingou.top -type f -exec chmod 644 {} \;
```

后端：

```powershell
scp -O -i .\.ssh\codex_server_check -o "UserKnownHostsFile=.\known_hosts" `
  .\gavel-server\server.mjs .\gavel-server\ai-player.mjs .\gavel-server\logger.mjs `
  .\gavel-server\real-game-data.mjs .\gavel-server\Dockerfile .\gavel-server\docker-compose.yml `
  root@119.28.129.151:/www/wwwroot/gavel-server/
```

```bash
cd /www/wwwroot/gavel-server
docker compose up -d --build
curl http://127.0.0.1:18002/health
```

宝塔站点配置：`/www/server/panel/vhost/nginx/pmq.cavingou.top.conf`  
根路径静态站点和安全 WebSocket `/gavel-ws` 已配置；旧 `/gavel/`、`/gavel-ws`、`/gavel/sw.js` 均返回 404。

---

## 4. 架构与关键状态

### 前端
- Vue 3 + Vite + TS + Pinia + hash 路由。
- 路由：`/` 主页、`/rooms` 大厅/房间/对局、`/book` 图鉴、`/warehouse` 仓库；`/prepare`、`/bidding`、`/settlement` 重定向到 `/rooms`。
- 横屏优先；竖屏显示「请横屏游玩」拦截。
- 手机目标视口：**817 × 375 CSS**（Xiaomi 17 Pro / Via 全屏，DPR 3.25）。
- 图标缓存：Service Worker + CacheStorage `gavel-item-icons-v1`。

### 后端
- `ws`，协议 v2。
- 房间状态：`waiting / playing / finished`；阶段 `lobby / accepting / resolving / revealing / finished`。
- 5 回合 + 第 6 回合加赛；35 秒回合倒计时；第 1–4 回合买断系数。
- 回合结算后有 **5 秒 `revealing` 阶段**，之后才进入下一回合（`scheduleNextRound`）。

### 数据/持久化
- 前端 localStorage：`gavel-real-save-v1`
- 房间身份：`gavel-room-player-id` / `gavel-room-code` / `gavel-room-player-name`
- 账号 token：`gavel-account-token`
- 服务端主存储：`data/gavel.db`（SQLite WAL、外键、事务、启动日备份）
  - `accounts` / `profiles`：账号与玩家档案
  - `settlements` / `warehouse_items` / `collection_entries`：结算与云仓查询索引
  - `asset_ledger`：余额、成交、入场费、仪器和后台补偿流水
  - `admin_users` / `admin_roles` / `admin_sessions`：管理后台 RBAC 与会话
  - `announcements` / `releases`：公告和 APK/PWA 版本元数据
  - `admin_audit`：管理员、对象、前后值、原因、请求 ID 和来源 IP
  - `content_versions` / `content_draft`：藏品、仪器、仪器组、角色的不可变发布版本与可编辑草稿
  - `data/players.json` / `data/accounts.json` 保留为首次迁移源和灾备快照
  - **生产用户库已投入使用，禁止清空、覆盖、回滚、批量删除或重置用户数据。**
  - 自动化测试必须使用本地 `GAVEL_DATA_DIR` 临时目录，不得对生产账号库注册测试用户或执行清理。
- 余额已统一：单人/多人共用总金贝铢；进入房间 hello 上报本地余额，服务端购买扣款后 profile 回写本地。
- 仪器组账号持久化：
  - `profile.instrumentInventory[groupName] = 剩余仪器名称数组`
  - 使用仪器后从账号库存扣除；组内剩余 ≥1 可携带
  - 补全价格 = `ceil(组价格 / 组内仪器数 × 缺少数量)`
  - 初始免费组：`初级泛用仪器组`（价格表为 2000，但按原逻辑默认拥有）
  - 17 个仪器组价格已从 `数据记录/仪器清单.xlsx` 同步到前后端两份数据文件
- 准备页补全：已拥有但有缺失的仪器组会按缺失件数计算补全价，不再误报“已经拥有”。
- 出价弹窗：移除默认最低价和可用余额行，默认从 0 开始，需手动输入到最低价才能确认；宽度限制为移动端可视范围。
- 曳尔沐「场外来电」：明确弃权视为上回合非最高；只补其他竞拍者已知、自身仍缺失的品质/轮廓/类型/完整信息，不再直接整件完整揭示。
- 管理后台结算查询：改为按对局聚合，一局一条；详情展示所有参与者盈亏、成交藏品格子；新结算保存藏品位姿，旧结算按官方尺寸自动回退排入 10×25 格子。

---

## 5. 最近完成的内容

- 主页：删除展览柜/库存块、删除大图，账号/资产/多人战绩改左中右三栏。
- 图鉴：删除顶部标题。
- 会场大厅：三个会场左中右并排。
- 对局页：
  - 底部「仪器/放弃/出价」固定贴底。
  - 席位顶部房号、离开按钮已删除。
  - 席位：头像+昵称，右侧 5 个回合格显示每回合使用的仪器图标与出价。
  - 出价全局压缩为 K/M/B。
  - 回合结算 5 秒 `revealing`：出价覆盖仪器回合区。
  - 中央情报区增加公开行：`公开 玩家x 使用了「仪器名」`。
- 修复：同一房间新开第二局仍残留上一局情报/日志/揭示。
- 结算弹窗：低高度横屏改为紧凑双栏；817×375 下统计、评级、藏品板和底部操作同时可见。
- 图标修正：「噗卡幸运星」改用官方 `UI_Icon/Item/food_0028` 素材；图标缓存升级为 `gavel-item-icons-v2`。
- 对局页：底部操作栏并入页面网格，中间三栏延伸到底部，消除大块垂直空隙。
- 对局席位列：头像/昵称 + 5 回合列；每列上行为仪器，下行为出价，金额统一 K/M/B 一位小数。
- 出价揭示：席位左侧保留头像/昵称，右侧五回合列合并显示当前回合完整金额。
- 对局情报：移除“公开 玩家xxx 使用了「xxx仪器」”动态行，仅保留情报、技能和仪器揭示结果。
- 会场门槛：服务端校验资产要求与入场费并实际扣费；出价不得超过玩家可用金贝铢。
- 会场大厅：移除全部“正在等待的房间”列表与资产不足差额文案，仅保留房间码加入。
- 会场大厅：三个会场卡撑满可用高度，顶部会场图片自适应伸展，信息与房间码操作固定在底部。
- 结算成交者：右侧藏品板扩大，新增 88×38px「一键出售」；仅出售当前勾选藏品，未勾选藏品保留。
- 结算评级：亏损为 B；盈利 0～200,000 为 A；超过 200,000 为 S。
- 结算右栏：移除“成交者藏品 / 出售价值”标题行，保留藏品板、品级筛选和选中价值。
- 结算藏品板：铺满右栏宽度，外层独立纵向滚动；品级筛选与出售栏固定可见。
- 手机横屏结算：固定双栏；左列底部放奖励金/退出/返回，右列底部放品级筛选/选中价值/出售，仅藏品板内部滚动。
- 藏品仓库：藏品支持多选；底部 72×38px「出售」仅处理勾选项，移除单格小出售按钮和「入展」按钮，入展仅支持拖曳；展柜内仅显示图标，不显示名称价格且不响应选中。
- 仓库标题：移除「展览柜」「库存藏品」标题，仅保留对应数值与操作。
- 仓库提示：移除右下角全部文字提示区域。
- 仓库出售栏：仅位于库存列下方；第一行固定 6 个品级色点，第二行显示勾选总价值与 72×38px「出售」按钮。
- 选中反馈：仓库与成交者结算使用灰色遮罩 + 居中对号；非成交者结算藏品不可选、不显示对号。
- 手机仓库：支持触摸/指针拖拽入展和展柜内移动；全局禁用双指缩放。
- 新域名：`pmq.cavingou.top` 已由宝塔创建站点并绑定 Let's Encrypt HTTPS，WebSocket 握手验证通过。
- 初始资金：新存档与新服务端档案统一为 10,000,000 金贝铢。
- 旧入口：旧前端目录、静态资源、WebSocket 和清理脚本全部删除，旧地址直接返回 404。
- PWA：加入正式图标、Manifest、App Shell 预缓存、离线导航回退和版本化缓存。
- 登录门：未登录只显示登录/注册，所有业务路由隐藏；服务端拒绝未登录建房/加入/档案操作。
- 按钮样式：统一去掉浏览器原生外观，登录/注册、保存、退出等按钮增加统一尺寸和交互状态。
- 桌面适配：1080p 提升字号与控件密度；1440p 画布限制为 2160×1280 并居中，避免内容过度拉伸。
- 桌面席位：1080p 席位高度约 82–89px，1440p 最高 112px；头像、仪器图标和出价字号同步放大。
- 最新移动端截图：`verify-ui/mobile-*.png`、`verify-ui/mobile-audit-contact.png`。

---

## 6. 已知问题 / 建议 Codex 优先处理

1. **对局页信息密度**
   - 817×375 下 4 个席位、5 个回合格、底部按钮同时存在，仍偏挤。
   - 席位昵称偶发截断；回合格内出价字号只有 7.5–8px。

2. **结算成交者视角**
   - 低高度横屏布局已修复并通过 817×375 审计；
   - 仍需要成交者账号覆盖出售筛选、选中和出售后的状态。

3. **大厅/图鉴/仓库空状态**
   - 当前截图是空账号：图鉴/仓库只验证了空布局；
   - 有真实藏品时的卡片/滚动/售卖按钮需要再用有数据的账号验证。

4. **主页**
   - 账号卡、资产、战绩三栏在 817×375 下能放下；
   - 无昵称/账号状态、已登录状态、战绩加载中的视觉还需打磨。

5. **出价弹窗**
   - 817×375 下弹窗贴上下边缘；顶部标题区偏挤。

6. **公开仪器情报会与本人私有 reveal 重复**
   - 中央情报区可能同时出现「仪器 微型品鉴仪器…」和「公开 玩家x 使用了…」；
   - 需要决定是否去重。

7. **对局中没有离开入口**
   - 按用户要求删除了席位顶部「离开」按钮；目前游戏中只能靠浏览器返回/刷新，需确认是否要另放入口。

8. **测试断言过时**
   - `venue-room-e2e.mjs` 小屏货币断言、`multiplayer-e2e.mjs` 部分文案断言需要随 UI 更新。

9. **服务端日志/线索清理**
   - 已在新一局 `startRoom` 清空 `room.logs` / `room.clues`；
   - 若还有旧局残留，优先检查客户端 `reveals` 与 `infoTimeline`。

---

## 7. Codex 接手建议顺序

1. 读 `MultiplayerRoom.vue` 的模板和样式（约 1000–1400 行模板、3200–4000 行样式）。
2. 读 `gavel-server/server.mjs` 的 `roomSnapshot / publicSeatRounds / resolveRound / scheduleNextRound / startRoom`。
3. 用 `local-test/multiplayer-real.mjs` 确认服务端回归。
4. 用 `verify-ui/mobile-audit.mjs` 生成 817×375 全页面截图，先处理结算弹窗和信息密度。
5. 每改一次前端，重新 build 并按第 3 节部署，再运行 `fresh-shot.mjs` 截当前版本（不要用旧图）。

---

## 8. PWA

- 正式入口：`https://pmq.cavingou.top/`。
- 已实现：Manifest、192/512 图标、Apple Touch Icon、App Shell 预缓存、离线导航回退、版本化缓存。
- 缓存：App Shell `gavel-app-v24`，运行时资源 `gavel-runtime-v24`，藏品图标 `gavel-item-icons-v6`。
- 安装后显示模式优先 `fullscreen`，兼容浏览器回退到 `standalone`；普通浏览器标签页无法隐藏地址栏。
- 单机、图鉴、仓库可离线使用；多人房间依赖 WebSocket，离线时不可用。
- 验收：`node .\verify-ui\pwa-audit.mjs`，当前 `6/6` 通过。
- 登录验收：`node .\verify-ui\auth-e2e.mjs`，当前 `6/6` 通过。

## 9. 24 小时审计日志

- 容器目录：`/app/logs`；宿主机目录：`/www/wwwroot/gavel-server/logs`。
- 文件：正在写入 `gavel-YYYY-MM-DD-HH.ndjson`，跨小时后压缩为 `.ndjson.gz`。
- 保留：只保留最近 24 小时，不归档；原始与压缩文件都会清理。
- 内容：
  - C2S WebSocket 操作和 S2C 响应，payload 使用 `gzip+base64`。
  - `operation.error` 包含动作、房间、回合与错误信息。
  - AI 完整 system/user Prompt、请求体、HTTP 状态、耗时、最终输出、解析结果、重试与 fallback。
  - `category=snapshot` 的紧凑箱体快照：10 列 byte grid、藏品字典、真实结果、各席位知识投影、情报和出价。
- 安全：密码、Token、Authorization、Cookie、API Key、Secret 递归脱敏；不会记录 Bearer 鉴权头。
- 日志没有公开 HTTP 路由，不会由 Nginx 静态站点暴露。
- 日志写入失败只打印服务端告警，不阻断游戏、出价或结算。
- 专项验收：

```powershell
node .\local-test\logging.mjs        # 7/7
node .\local-test\ai-player.mjs      # 18/18
node .\local-test\ai-server-e2e.mjs  # 11/11
```

## 10. 内部管理后台

当前状态：**已上线**。入口为 `https://pmq.cavingou.top/admin/`，首个 `admin` 超级管理员已创建；一次性初始密码不在仓库中保存，登录后应立即修改。

- 源码入口：`instant-auction/admin.html`、`instant-auction/src/admin/`
- 独立构建：`npm run build:admin`，输出 `instant-auction/dist-admin`
- 玩家主包不会包含管理端代码；管理端也不复用玩家账号 Token。
- 管理 API：`/admin-api/*`；公开公告和版本元数据：`/public-api/bootstrap`
- 管理员会话：HttpOnly、Secure、SameSite=Strict Cookie；写操作额外校验 CSRF。
- 角色：仅保留 `super_admin`；新增管理员自动获得超级管理员权限。
- 管理员密码长度：8-128 位。
- 补偿必须提供 `requestId` 和原因；余额、藏品、流水与后台审计在同一 SQLite 事务内。
- 补偿请求按 `requestId` 幂等，重复点击不会二次发放。
- 玩家账号支持停用、解封和重置登录令牌；停用或重置后现有 WebSocket 会话会被断开。
- 管理员可发放一次性临时密码；玩家登录后会强制修改密码，修改前不能进入业务页面。
- 云仓库支持按藏品 `uid` 精确移除，流水与审计记录完整藏品位。
- `admin_item_remove` 流水可从原 UID 恢复藏品到库存，重复恢复会被拒绝。
- 全局资产流水支持按玩家、藏品、原因、请求 ID、来源 ID 和流水类型查询。
- 系统维护页支持查看 SQLite/WAL 大小、`quick_check` 完整性和创建一致性手动备份。
- 系统维护页支持安全重启：仅当 `activeRooms=0` 时可提交，写入管理员审计，延迟退出后由 Docker `restart: unless-stopped` 自动拉起。
- 操作审计支持导出当前筛选结果为 CSV。
- 内容管理支持藏品、仪器组、仪器、角色的草稿编辑、启停、发布、回滚和版本历史。
- 内容管理支持新增实体；删除语义为先停用，历史版本仍可恢复。
- 内容管理使用图片卡片展示：藏品图、仪器组内仪器拼图、仪器图标和角色立绘。
- 藏品图上传后会按透明像素裁到最小可见矩形，再写入草稿。
- 后台新增藏品会参与箱体生成；不在官方统计中的品质/尺寸组合使用该品质最稀有官方尺寸的权重，保证非零概率但不强制每箱出现。
- 内容素材上传不要求先填修改原因；新建实体上传时会自动创建草稿并使用系统原因记录审计。
- 内容素材上传前会在浏览器内缩放到最长边 1024px；Nginx `/admin-api/` 请求体上限为 `6m`，后端单图上限为 5MB。
- 角色立绘和仪器图标支持 PNG/JPEG/WebP 上传，自动缩放到最大 1024px。
- 素材文件存入 `data/content-assets`，通过 `/content-assets/` 长缓存访问；内容版本只保存 URL。
- 至尊鉴定仪器只从品质、轮廓、完整信息均未知的藏品中选取；仅类型情报仍视为未知。
- 等待房存在离线真人席位时，前后端均禁止开局；玩家重连后才可开始。
- 入场费只在开局时扣除，每个真人各自扣一次；同一房间连续开新局会再次扣费并生成独立流水。
- 玩家当前余额低于会场门槛时不能准备；房主低于门槛时不能开局，失败动作不会扣入场费。
- 对局中同时确定品质与轮廓的藏品，以及完整揭示藏品，使用约 300° 的白色长拖尾旋转流光边框；仓库与图鉴不启用。
- 服务端启动时读取已发布内容；玩家端启动时请求 `/public-api/content`，前后端使用同一发布版本。
- 内容发布后如果当前进程尚未重启，后台会显示“等待安全重启”，避免误以为已对进行中对局生效。
- 管理端中可修改自己的密码，修改后其他设备会话失效。
- 启动时每天保留一份 `data/backups/gavel-YYYY-MM-DD.db`，保留 14 天。
- 管理端截图验收：先运行 `fresh-shot.mjs`，再运行 `admin-audit.mjs`。

本地验收：

```powershell
cd D:\workspace\gavel
node .\local-test\admin-api.mjs        # 47/47
node .\local-test\multiplayer-real.mjs # 90/90
node .\local-test\offline-start.mjs    # 2/2
node .\local-test\entry-eligibility.mjs # 4/4
node .\verify-ui\admin-audit.mjs       # 17 张截图，包含对局结算详情、内容编辑、发布、账号、藏品、流水与备份操作
node .\local-test\official-content-parity.mjs # 官方 DataTable 角色/仪器效果原文一致性
```

首个管理员只能在管理员表为空时创建：

```bash
cd /www/wwwroot/gavel-server
docker compose exec \
  -e GAVEL_ADMIN_USERNAME=admin \
  -e GAVEL_ADMIN_DISPLAY_NAME=超级管理员 \
  gavel-room node admin-bootstrap.mjs
```

脚本会输出一次性初始密码。登录 `/admin/` 后应立即在左下角钥匙按钮修改密码。

发布前必须：

1. 检查 `curl http://127.0.0.1:18002/health`，有人对局时不得重启。
2. 备份 `data/accounts.json`、`data/players.json` 和已有 `data/gavel.db`。
3. 先用生产数据副本在本地或临时目录验证迁移，不得直接拿生产库试错。
4. 发布独立 `dist-admin` 到 `/www/wwwroot/pmq.cavingou.top/admin/`。
5. 合并 `ops/nginx-pmq-extension.conf` 并执行 `nginx -t` 后再 reload。
6. 重启容器后确认账号数、玩家档案数、云仓和最近结算数量未减少。

二阶段生产发布前备份：

```text
/www/wwwroot/gavel-server/data/backups/pre-phase2-20261110-132730.db
```

三阶段生产发布前备份：

```text
/www/wwwroot/gavel-server/data/backups/pre-phase3-20261110-134213.db
```

四阶段生产发布前备份：

```text
/www/wwwroot/gavel-server/data/backups/pre-phase4-20261110-160952.db
```

四阶段素材批次发布前备份：

```text
/www/wwwroot/gavel-server/data/backups/pre-content-assets-20261110-162925.db
```

四阶段第一批边界：

- 已覆盖内容定义、启停、版本发布和运行时统一读取。
- 素材管理与现有官方映射兼容：内容实体配置了自定义素材时优先使用自定义 URL。
- 发布内容在确认无进行中对局后，需要安全重启后端切换运行版本。

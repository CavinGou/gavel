# 「即刻落槌」第二阶段工作报告（AI 出价差异化 + 多人房间持久化）

- 执行时间：2026-11-02 19:00–19:35（Asia/Shanghai）
- 执行角色：Lead（后端 + 部署 + 最终核验）+ frontend-persistence（前端）+ e2e-verifier（线上协议级验收）
- 线上地址：`https://maibot.cavingou.top/gavel/`，WebSocket `wss://maibot.cavingou.top/gavel-ws`
- 结论：**两项需求均已完成并上线验证通过**，线上健康（`/gavel/` 与根站 200），未影响单人模式与 MaiBot 主站。

## 一、用户可见变化

1. **AI 不再"永远同价"**：此前两名 AI 每轮都报当轮最低价，导致每局第 5/6 回合顶价并列、必然流拍；现在 AI 出价会按性格差异化、同回合多个人机不会报相同金额。实测两局均在第 5 回合明确成交（AI·栖夏 130 万、AI·白砾 150 万），无流拍。
2. **多人战绩**：房间大厅新增「我的多人战绩」卡片（场次 / 胜场 / 累计盈亏 + 最近 3 条记录）。
3. **对局结算**：结束视图新增「本局结算」面板，展示所有真人的角色、盈亏、分红，并提示「已同步到本地资产 / 图鉴 / 战绩」。
4. **结算真正打通本地存档**：真人房间结束后，盈亏写入玩家资产，赢家藏品进入库存与图鉴，记录进入历史战绩，场次/胜场/累计盈亏更新；刷新页面或断线重连不会重复结算，也不会丢结算。
5. **服务器持久化**：玩家档案与结算记录保存到服务器 `players.json`（Docker volume），**重启容器不再丢失多人战绩**（房间本身仍为内存态）。

## 二、代码与配置改动

| 文件 | 改动 |
| --- | --- |
| `gavel-server/server.mjs` | 新增 `players.json` 持久化（原子写 tmp+rename、启动加载、写失败仅 warn）；`settleRoom()` 结算（赢家 profit=realTotal-finalPrice、非赢家 10% 分红、stats/history 更新、防重复结算）；新增 `profile` / `settlement` / `get_profile` 消息；hello 后推送 `profile`；`resume_room` 进入已结束房间补发 settlement；AI 出价差异化 + 同回合 AI 出价去重（`aiWillingCap`/`decideAiBid`/`resolveRound`）；小修 `leaveRoom` 空房回收、`handleJoin` 跨房残留；health 增加 `profiles` 计数 |
| `gavel-server/docker-compose.yml` | 新增数据卷 `./data:/app/data` 与 `GAVEL_DATA_DIR=/app/data` |
| `instant-auction/src/types.ts` | 新增 `MultiplayerProfile / MultiplayerRoomRecord / MultiplayerSettlement / MultiplayerStats` 等协议类型 |
| `instant-auction/src/stores/multiplayerStore.ts` | `profile / settlement / appliedSettlementIds` 状态；消息归一化；`refreshProfile()`；按 `settlementId` 幂等补写本地存档（`gavel-applied-settlements`，最多 50 条） |
| `instant-auction/src/stores/playerStore.ts` | 仅新增 `applyMultiplayerRecord()`（单人模式 `confirmSettlement` 等未改动） |
| `instant-auction/src/views/MultiplayerRoom.vue` | 大厅「我的多人战绩」卡片、结束视图「本局结算」面板、样式与 390px 适配 |
| `PERSISTENCE_SPEC.md` | 新增：前后端持久化协议契约 v1（本次唯一权威接口文档） |
| `PROMPT.md` | 更新交接文档：持久化/数据卷/新消息/AI 行为/新增验证命令、修正旧电脑路径、补充 Windows 私钥 ACL 处理 |
| `instant-auction/进度文档.md` | 补充「十、真人房间（多人联机）」章节（架构/持久化/验证） |

单人模式、Nginx 配置、MaiBot 主站均未改动；Nginx 未改（无需 reload）。

## 三、部署记录（B 服务器）

1. 备份：`/www/wwwroot/gavel-server/server.mjs.bak.20261102-persist`、`docker-compose.yml.bak.20261102-persist`。
2. 后端：`scp server.mjs + docker-compose.yml` → `mkdir -p data` → `docker compose up -d --build`（两次：首次上线持久化，第二次上线 AI 去重）。
   - 容器 `gavel-room` Up，`RestartCount=0`；镜像内 `server.mjs` 与本地 sha256 一致：`2df6b236…ddf0a008`。
   - 挂载：`/www/wwwroot/gavel-server/data -> /app/data`（rw）、`model_config.toml -> /config/model_config.toml`（ro）。
   - 启动日志：`Loaded N player profiles from /app/data/players.json`、`data=/app/data`。
3. 前端：`npm run build -- --base=/gavel/` → `scp dist/*` → `chown www:www` / 755 / 644。
   - 线上入口 `index.html` sha256 `d22a6f0e…de2b1385d`、`assets/index-DpBcncK_.js` sha256 `68f118e8…486a2aaa2`，与本地构建逐字节一致。
4. 最终状态：`health {"ok":true,"rooms":N,"profiles":23,"llmEnabled":true}`；公网 `/gavel/` 200、根站 200。

## 四、验证矩阵（全部通过）

| 层级 | 内容 | 结果 | 证据 |
| --- | --- | --- | --- |
| 本地后端 | 结算落盘、赢家/非赢家路径、进程重启后档案仍在 | **23/23 PASS** | `local-test/persist-test-v2.mjs` |
| 线上协议 | 两真人 + AI 完整对局、AI 差异化、settlement/profile、断线补写、回归 38 项 | **77/77 PASS，0 error，0 LLM fallback** | `e2e/results-v2-main-2026-11-02T11-26-53-163Z.json`、`e2e/REPORT-v2.md` |
| 线上重启 | `docker restart gavel-room` 后同 playerId 档案/history 完整、get_profile 一致 | **5/5 PASS** | `e2e/results-v2-post-restart-2026-11-02T11-29-59-714Z.json`、`e2e/ssh2-post-restart-evidence.txt` |
| 线上真实容器 | Lead 独立复核两位测试玩家重启后 history 仍含全部 settlementId | **2/2 PASS** | `local-test/check-post-restart.mjs` |
| 线上结算分支 | 双真人：A 全价 300 万获胜（items 4 件、profit=realTotal-price）；B 获 10% 亏损分红（样本：realTotal 1,328,807 / 成交 3,000,000 / 分红 167,119） | **9/9 PASS** | `local-test/online-winner-branches.mjs` |
| 线上真机 UI | 真实浏览器 390×844：建房→开局→逐回合出价→结束；结算面板出现；本地存档写入幂等（只应用一次、金额正确） | **14/14 PASS** | `verify-ui/ui-e2e.mjs`、`verify-ui/settlement-e2e-390.png` |
| 渲染/回归 | 390×844 与 1280×800 无横向溢出、0 console 错误、0 失败请求；单人模式首页正常 | **4/4 PASS** | `verify-ui/ui-smoke.mjs`、`verify-ui/report.json` |

AI 差异化样本（线上主对局 `VEJHRG`，minAtAi 指 AI 决策前的最低出价）：

| 回合 | 最低价 | AI·白砾 | AI·栖夏 |
| --- | --- | --- | --- |
| R1 | 150,000 | 200,000 | 250,000 |
| R2 | 400,000 | 500,000 | 550,000 |
| R3 | 700,000 | 800,000 | 750,000 |
| R4 | 950,000 | 1,050,000 | 1,000,000 |
| R5 | 1,200,000 | 1,250,000 | 1,300,000 |

## 五、结算与存储规则（实现说明）

- 结算：`realTotal = Σ items.realValue`；赢家 `profit = realTotal - finalPrice` 并获得全部藏品；非赢家若赢家亏损，`dividend = round((finalPrice - realTotal) × 10%)`，`profit = dividend`；流拍无盈亏。成交价低于真实价值时非赢家无分红（不产生凭空收益）。
- 幂等：同一房间只结算一次（`room.settled`）；前端以 `settlementId`（`st-<roomCode>-<finishedAt>`）为幂等键写本地存档，重复消息/刷新/重连均只应用一次；断线错过的记录在下次 `profile` 时补写。
- 存储：`/www/wwwroot/gavel-server/data/players.json`，`{version, updatedAt, players:{playerId:{name, stats, history[]}}}`，每人最多 30 条历史；原子写，写失败仅 warn 不影响对局。
- 容量：`profiles=23`（含历史冒烟/测试玩家）；测试房间按服务器策略自动清理（等待/无人 5 分钟、结束 2 小时）。

## 六、回滚方案（如需）

```bash
cd /www/wwwroot/gavel-server
cp -a server.mjs.bak.20261102-persist server.mjs
cp -a docker-compose.yml.bak.20261102-persist docker-compose.yml
docker compose up -d --build
# 前端：重新上传旧 dist（如需；线上旧哈希文件仍在 /www/wwwroot/gavel/assets 下）
```

注意：回滚后 `data/players.json` 仍是新结构，旧版服务会忽略该文件（不读取），不影响运行；新结构向后兼容（老记录缺字段按默认值处理）。

## 七、已知限制与后续建议

1. 房间预算仍是独立的 300 万（房间内货币），结算盈亏回写本地资产；尚未做「按玩家本地资产/入场费限制房间预算」的经济强绑定。
2. 服务器档案按浏览器 localStorage 的随机 playerId 识别，**无登录体系**：清空浏览器存储会得到新档案；换设备不共享战绩。
3. `players.json` 为单文件 JSON（当前规模足够）；玩家数大幅增长时可换 SQLite/Redis。
4. 前端倒计时仍用服务器 `deadline` 与本地时钟求差，本机测试存在约 1.4s 偏移（显示层面，服务端判定不受影响）；建议后续用 `ping` 下发服务器时间做校正。
5. 线上 `/www/wwwroot/gavel/assets` 有 22 个历史遗留旧哈希文件（部署噪音，可择机清理）。
6. 生产容器 `gavel-room` 无 healthcheck 配置（可用 `curl /health` 手动检查）；可考虑加 compose healthcheck。
7. 结算分红规则（赢家亏损 10%）在多人模式与单人模式一致；若后续要改为「按剩余玩家均分」需产品确认。

## 八、证据文件索引

| 路径 | 说明 |
| --- | --- |
| `PERSISTENCE_SPEC.md` | 持久化协议契约（前后端接口权威定义） |
| `e2e/REPORT-v2.md` | 线上第二阶段验收报告（77/77 + 5/5） |
| `e2e/gavel-e2e-v2.mjs` | 线上协议级验收脚本（含 `--post-restart`） |
| `e2e/results-v2-main-2026-11-02T11-26-53-163Z.json` | 主验收原始结果 |
| `e2e/results-v2-post-restart-2026-11-02T11-29-59-714Z.json` | 重启后复验结果 |
| `e2e/ssh2-pre-restart-evidence.txt` / `e2e/ssh2-post-restart-evidence.txt` | SSH 只读证据 |
| `local-test/persist-test-v2.mjs` | 本地后端结算/重启持久化测试（23/23） |
| `local-test/online-winner-branches.mjs` | 线上真人获胜 + 分红分支验证（9/9） |
| `local-test/check-post-restart.mjs` | 重启后档案存活独立复核（2/2） |
| `verify-ui/ui-e2e.mjs` | 真实浏览器全流程 + 本地存档校验（14/14） |
| `verify-ui/ui-smoke.mjs`、`verify-ui/report.json`、`verify-ui/*.png` | 渲染/溢出/控制台错误检查与截图 |
| `instant-auction/dist/` | 当前线上前端构建产物（与线上 sha256 一致） |

## 九、验证命令（本机速查）

```powershell
$sshKey = (Resolve-Path .\.ssh\codex_server_check).Path
$knownHosts = (Resolve-Path .\known_hosts).Path

# 线上健康 / 档案数
ssh -i $sshKey -o "UserKnownHostsFile=$knownHosts" -o BatchMode=yes root@119.28.129.151 "curl -sS http://127.0.0.1:18002/health; echo; ls -la /www/wwwroot/gavel-server/data"

# 本地后端持久化测试（会启动本地 18999 端口服务）
node .\local-test\persist-test-v2.mjs

# 线上协议级验收（主验收 / 重启后复验）
node .\e2e\gavel-e2e-v2.mjs
node .\e2e\gavel-e2e-v2.mjs --post-restart

# 真实浏览器全流程（本地 Chrome headless）
node .\verify-ui\ui-e2e.mjs
```

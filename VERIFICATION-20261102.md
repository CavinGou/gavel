# 「即刻落槌」交接验收报告（2026-11-02，本机首次接管）

> 依据 `PROMPT.md` 交接说明执行：接管 B 服务器上的真人房间线上服务，先做「环境恢复 + 部署一致性 + 可复现构建 + 端到端验收」。
> 所有 SSH 操作均为只读；未输出任何 API Key 或私钥内容。
>
> **后续更新（同日 19:00–19:35）**：验收中发现的两项问题已修复并上线——① AI 同回合同价导致高概率流拍；② 多人房间结算缺乏持久化。第二阶段改动、部署与验证见 [`REPORT-20261102-phase2.md`](REPORT-20261102-phase2.md)；本文件中「未修改线上业务代码」等描述仅适用于第一阶段验收时点。

## 结论

| 维度 | 结果 | 说明 |
| --- | --- | --- |
| 服务器连通（A/B） | ✅ | 私钥权限修复后均可用 BatchMode 登录 |
| 线上部署 = 交接包代码 | ✅ | 前端 23 个产物、后端全部文件 sha256 逐字节一致 |
| 前端构建可复现 | ✅ | `npm ci` + `npm run build -- --base=/gavel/` 产出与线上 23/23 完全一致 |
| 公网站点与证书 | ✅ | `/gavel/` 200、根站 200、`/gavel-ws` 正常、TLS 有效期至 2027-01-02 |
| 移动端/桌面渲染 | ✅ | 390×844 与 1280×800 无横向溢出、无控制台错误、无失败请求 |
| 真人房间端到端 | ✅ | 最终轮 38/38 检查通过；2 真人 + 2 AI 完整 6 回合；断线恢复成功；0 error |
| 后端健康与 LLM | ✅ | `{"ok":true,"rooms":0,"llmEnabled":true}`；测试期间 0 条 `LLM bid fallback`、0 报错 |
| 遗留事项 | ✅ | 下文第 6 节 R1（AI 同价流拍）已在第二阶段修复并验证；R2-R5 见第二阶段报告 |

## 一、环境与访问恢复

1. 交接包内容：`gavel-server/`（后端 Node 22 + ws）、`instant-auction/`（Vue 3 前端，含 `dist/` 构建产物）、`codex_server_check`（SSH 私钥）、`known_hosts`、`server_public_key.pub`、`PROMPT.md`。
2. **私钥权限问题（本机特有，已绕过）**：原始 `codex_server_check` 属主为 `BUILTIN\Administrators`，ACL 含 `Authenticated Users`，Windows OpenSSH 以 “UNPROTECTED PRIVATE KEY FILE” 拒绝使用；当前用户无权限修改原文件 ACL（`Access is denied`），也不能提权。
   处理：复制到工作区 `.ssh/codex_server_check`，执行
   `icacls ... /inheritance:r /grant:r "<当前用户>:(R)"`，仅当前用户只读，SSH 验证通过。
   > 后续请使用 `.ssh\codex_server_check`；如需修复原文件，用管理员 PowerShell 执行同一条 icacls。`.ssh/` 是本地私钥副本，勿上传/打包/提交。
3. 验证命令（A/B 两台均返回 hostname、uptime、docker ps 正常）：
   ```powershell
   $sshKey = (Resolve-Path .\.ssh\codex_server_check).Path
   $knownHosts = (Resolve-Path .\known_hosts).Path
   ssh -i $sshKey -o "UserKnownHostsFile=$knownHosts" -o BatchMode=yes -o StrictHostKeyChecking=yes root@119.28.129.151 "hostname; uptime"
   ```

## 二、生产部署一致性核对（B 服务器 119.28.129.151）

- 前端 `/www/wwwroot/gavel`：本地 `instant-auction/dist` 的 23 个文件**全部存在且 sha256 一致**；线上另有 22 个历史构建遗留的旧哈希文件（如 `index-CA1nXFRm.js`），不影响当前页面，属部署噪音。
- 后端 `/www/wwwroot/gavel-server`：`server.mjs`、`docker-compose.yml`、`Dockerfile`、`package.json` 与交接包 sha256 完全一致；容器 `gavel-room` 镜像内 `/app/server.mjs` 哈希亦一致（`8f0ad2ce…`）。
- 容器：`gavel-room | Up`，`RestartCount=0`，`StartedAt=2026-11-02T09:49:28Z`（北京时间 17:49，早于本次验收，非本次重启）；端口 `127.0.0.1:18002`；`model_config.toml` 只读挂载可读，`[web.services.deepseek]` 段存在。
- Nginx（`/www/server/panel/vhost/nginx/maibot.cavingou.top.conf`）：
  - `location = /gavel` → 301 到 `/gavel/`；
  - `location ^~ /gavel/` → `alias /www/wwwroot/gavel/`，`Cache-Control: no-cache`；
  - `location = /gavel-ws` → `proxy_pass http://127.0.0.1:18002`，Upgrade/Connection 头正确，`proxy_read_timeout 3600s`；
  - `nginx -t` 通过；已有备份 `…conf.bak.gavel_20261102`、`…conf.bak.gavel_multiplayer_20261102`；错误日志无 gavel 相关记录。
- 静态目录权限 `www:www 755/644`，无 world-writable 文件。
- 公网：`https://maibot.cavingou.top/gavel/` 200（517 B 入口）、`https://maibot.cavingou.top/` 200；入口 JS/CSS 200 且大小与本地一致；证书 `CN=*.cavingou.top`（Let's Encrypt）有效期至 **2027-01-02**。

## 三、前端构建可复现性

在 `instant-auction` 执行（Node v24.18.0 / npm 11.16.0）：

```powershell
npm ci
npm run build -- --base=/gavel/ --outDir=dist-verify
```

- `npm ci`：58 包、0 vulnerabilities、无 peer 告警；`vue-tsc` 类型检查 0 错误；vite 构建成功（72 modules）。
- 新构建 `dist-verify` 共 23 个文件，与线上当前产物 **23/23 sha256 完全一致**，含：
  - `index.html` `3a41e5ac…b27d890`（线上 = 交接 dist = 新构建，字节级相同）；
  - `assets/index-BQN2p3o9.js` `cbfbef5f…334af09`；
  - `assets/index-CrlU4Fq_.css` `e0ce1d71…866bb585`。
- 结论：源码 ↔ 交接 dist ↔ 线上部署三方对齐，无源码漂移；可复现性依赖 `package-lock.json`，后续务必用 `npm ci`。

## 四、移动端与桌面渲染（Headless Chrome + CDP）

以真实线上页面执行 4 组视口检查（`verify-ui/ui-smoke.mjs`，产物 `verify-ui/*.png`、`verify-ui/report.json`）：

| 视口 | 页面 | 横向溢出 | 控制台错误 | 失败请求 | 渲染 |
| --- | --- | --- | --- | --- | --- |
| 390×844 | `#/rooms` | 无 | 0 | 0 | 「真人竞拍房间」+ 建/加房表单正常 |
| 390×844 | `#/` | 无 | 0 | 0 | 「玩家主页」+ 真人开房入口正常 |
| 1280×800 | `#/` | 无 | 0 | 0 | 正常 |
| 1280×800 | `#/rooms` | 无 | 0 | 0 | 正常 |

移动端首屏可见「房间服务已连接」、导航含「真人房间」，与 PROMPT.md 描述一致。

## 五、真人房间端到端（公网 WSS，只读验收）

证据：`e2e/REPORT.md`、`e2e/results-2026-11-02T10-29-38-656Z.json`（最终轮）、`e2e/gavel-e2e.mjs`。

- 最终轮 18:29:38~18:29:47（北京时间），房间 `UV96BH`：2 个独立真人客户端建房/加入/开局，自动补 2 名 AI（2 真人 + 2 AI = 4 席），完整跑满 6 回合；第 5 回合并列 → 第 6 回合加赛 → 仍并列 → 按规则流拍（`winnerId=null`，`realTotal=2,148,495` 与 3 件藏品真实价值逐件合计一致）。
- 双方终局快照逐字段一致；每回合 deadline 校正后剩余 34.8~35.0 秒；**38/38 项检查 PASS**；客户端 0 条 `type=error`。
- 断线恢复：第 1 回合后断开客户端 2（房主侧看到 `connected=false` 广播），同一 playerId 新连接 `resume_room` 成功恢复（`status=playing/round=2`，座位 `isYou=true`），约 1.4s，对局继续并正常结束。
- 服务端侧：`docker logs gavel-room` 全程仅 1 行启动日志，**0 条 `LLM bid fallback`、0 条 error/warn**；`health` 始终 `ok:true, llmEnabled:true`。说明 AI 每回合研判确实走了 LLM 且调用成功，未回退本地策略。
- 单人开局专项：房间 `YYRX7K` 验证 1 真人时补 3 名 AI、首轮最低出价 50,000，行为与 `server.mjs` 源码一致。

## 六、发现的问题与建议（均未改动，按优先级）

1. **【体验风险】AI 出价同质化导致高概率 6 回合流拍**：两局完整对局中，两名 AI 每轮出价都恰好等于当轮最低出价（150k/300k/…/900k），彼此并列；第 5 回合并列进加赛、第 6 回合仍并列 → 流拍。根因是 `server.mjs` `decideAiBid()` 对 LLM 返回金额做 `Math.max(minimum, min(llmAmount, willing))` 收敛：当 LLM 给出低于当轮最低价的金额时被抬到最低价，多个 AI 即同价；而它们又从不弃权，导致加赛必然并列。
   建议（需产品确认后实施）：当 LLM 金额 ≤ minimum 时按性格加入差异化加价（复用本地策略的 step 逻辑）或给 prompt 增加「出价需高于最低价并可小幅差异化」约束；保留第 6 回合并列流拍规则不变。
2. **【一致性】前端倒计时直接用服务器 `deadline` 与本地时钟求差**：`MultiplayerRoom.vue` L20-L21 `Math.ceil((deadline - Date.now())/1000)`。本次测试机与服务器时钟偏移约 1.4s，显示约 33.5s。功能不受影响（超时判定在服务端），但建议用 `welcome`/`ping` 下发服务器时间做偏移校正。
3. **【代码小修】两处房间生命周期边界**（只读代码观察，未被正常前端流程触发）：
   - `leaveRoom()`（约 L533-L555）：对局中最后一名真人主动发 `leave_room` 时不设置 `emptySince`，该 playing 房间可能驻留至 2 小时 TTL；
   - `handleJoin()`（约 L595-L615）：不先离开旧房间，跨房间 join 可能在旧房残留 connected 座位。
4. **【运维】线上 `assets/` 有 22 个历史遗留旧哈希文件**：可择机清理（属写操作，未执行）；建议清理前确认无旧入口页面缓存引用。
5. **【文档】`PROMPT.md` 中后端路径写作 `work/gavel-server/server.mjs`**（上一台电脑的工作区布局），实际交接包为 `./gavel-server/server.mjs`；建议下次交接时统一。另 `instant-auction/进度文档.md` 仍是单人版进度，未补「真人房间」章节。
6. **【依赖】**`package.json` 使用 `^` 版本范围，构建可复现依赖 lockfile：固定用 `npm ci`，不删除 `package-lock.json`；构建命令固定 `npm run build -- --base=/gavel/`。

## 七、证据与产物索引

| 路径 | 说明 |
| --- | --- |
| `e2e/REPORT.md` | 端到端验收详细报告（38/38 PASS、问题清单） |
| `e2e/results-2026-11-02T10-29-38-656Z.json` | 最终轮原始消息记录（含逐回合、终局快照、恢复细节） |
| `e2e/results-2026-11-02T10-24-21-091Z.json` | 更早一轮完整 6 回合对局（房间 `AYZHFQ`） |
| `e2e/gavel-e2e.mjs` | 无依赖验收脚本（`node e2e/gavel-e2e.mjs` 可复现） |
| `e2e/ssh-health-and-logs.txt`、`e2e/ssh-fallback-and-errors.txt` | SSH 只读证据：health、容器状态、日志扫描 |
| `verify-ui/ui-smoke.mjs`、`verify-ui/report.json`、`verify-ui/*.png` | Headless Chrome 渲染/溢出/控制台检查与截图 |
| `instant-auction/dist-verify/` | 本机复现构建产物（23 文件，与线上一致） |

## 八、本机常用命令

```powershell
# SSH（使用已修权限的副本）
$sshKey = (Resolve-Path .\.ssh\codex_server_check).Path
$knownHosts = (Resolve-Path .\known_hosts).Path

# 健康 / 日志 / 容器
ssh -i $sshKey -o "UserKnownHostsFile=$knownHosts" -o BatchMode=yes root@119.28.129.151 "curl -sS http://127.0.0.1:18002/health; docker ps --filter name=gavel-room; docker logs --tail 100 gavel-room"

# 前端构建（本地）
cd .\instant-auction
npm ci
npm run build -- --base=/gavel/

# 前端部署（如需）
scp -O -r -i $sshKey -o "UserKnownHostsFile=$knownHosts" '.\instant-auction\dist\*' root@119.28.129.151:/www/wwwroot/gavel/

# 后端重建（如需，会丢失进行中的房间）
ssh -i $sshKey -o "UserKnownHostsFile=$knownHosts" root@119.28.129.151 "cd /www/wwwroot/gavel-server && docker compose up -d --build"
```

## 九、本次未执行的操作（明确边界）

- 未修改线上任何文件/配置，未重启容器，未重新部署，未清理线上文件；
- 未修改 `gavel-server/`、`instant-auction/src/` 源码，未改动 `PROMPT.md`；
- 端到端测试仅在线上创建了 4 个短生命周期测试房间（已按 TTL 自动清理，验收后 `health.rooms` 回落）；
- 未读取/输出任何 API Key 或私钥内容（仅确认配置段存在、挂载可读）。

# 即刻落槌

《异环》「即刻落槌」玩法的 Web 复刻与多人竞拍服务，包含 Vue 3 玩家端、独立管理后台、Node.js WebSocket 服务端、SQLite 数据层和 uni-app Android 壳。

## 目录

- `instant-auction/`：玩家端与管理后台
- `gavel-server/`：WebSocket 服务、SQLite、AI 玩家和审计日志
- [gavel-android](https://github.com/CavinGou/gavel-android)：Android 直装版 uni-app 壳（独立私有仓库）
- `analysis/`：官方数据整理、素材映射和校验脚本
- `数据记录/`：对局与道具原始记录
- `local-test/`：服务端回归测试
- `verify-ui/`：浏览器端自动化验收脚本
- `ops/`：Nginx 与部署配置

## 本地启动

```powershell
cd instant-auction
npm install
npm run dev
```

```powershell
cd gavel-server
Copy-Item .env.example .env
npm install
node server.mjs
```

`.env` 中的 `GAVEL_LLM_API_KEY` 需要自行填写。生产数据库、日志、SSH 密钥、Android 签名和用户数据不会进入仓库。

## 构建

```powershell
cd instant-auction
npm run build -- --base=/ --outDir dist-pmq --emptyOutDir
npm run build:admin
```

## 验证

```powershell
node local-test/admin-api.mjs
node local-test/multiplayer-real.mjs
node instant-auction/scripts/reveal-engine-test.mjs
```

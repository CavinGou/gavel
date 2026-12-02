# 即刻落槌

《异环》「即刻落槌」玩法与多人竞拍服务，包含 Vue 3 玩家端、独立管理后台、Node.js WebSocket 服务端、SQLite 数据层和 uni-app Android 壳。

## 目录

- `web/`：玩家端与管理后台
- `backend/`：WebSocket 服务、SQLite、AI 玩家和审计日志
- `android/`：Android 直装版 uni-app 壳
- `tests/local/`：服务端回归测试
- `tests/ui/`：浏览器端自动化验收脚本
- `deploy/`：Nginx 与部署配置

## 本地启动

```powershell
cd web
npm install
npm run dev
```

```powershell
cd backend
Copy-Item .env.example .env
npm install
node server.mjs
```

`.env` 中的 `GAVEL_LLM_API_KEY` 需要自行填写。生产数据库、日志、SSH 密钥、Android 签名和用户数据不会进入仓库。

## 构建

```powershell
cd web
npm run build -- --base=/ --outDir dist-pmq --emptyOutDir
npm run build:admin
```

Android 壳的 H5 预览构建：

```powershell
cd android
npm install
npm run build:h5
```

正式 APK 使用 HBuilderX 云打包，具体流程见 `android/README.md`。

## 验证

```powershell
node tests/local/admin-api.mjs
node tests/local/multiplayer-real.mjs
node web/scripts/reveal-engine-test.mjs
```

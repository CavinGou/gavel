# 即刻落槌 Android 直装版

这是现有 H5 的 uni-app Android 壳。正式页面继续使用：

`https://pmq.cavingou.top/`

## 项目定位

- Android APK，不上架应用商店。
- uni-app Vue3 + Vite。
- 远程 H5 壳，不复制现有业务代码。
- 固定横屏、全屏、保持亮屏。
- 最小权限：网络、网络状态、保持唤醒。

## 本地预览

```powershell
cd D:\workspace\gavel\android
npm install
npm run dev:h5
```

H5 预览只用于检查壳页面。远程网页可能禁止 iframe，最终以 Android WebView 真机为准。

## App 构建

优先使用 HBuilderX：

1. 导入本目录。
2. DCloud AppID 已配置为 `__UNI__E61B501`。
3. 在 `manifest.json` 的可视化界面中确认：
   - 包名：`top.cavingou.pmq`
   - 版本名：`1.0.0`
   - 版本号：`1`
   - 屏幕方向：横屏
   - Android 最低版本：8.0 / API 26
   - 目标版本：按当前 HBuilderX 推荐值
4. 配置 Android 签名证书。
5. 发行 -> 原生 App 云打包 -> Android APK。

CLI 构建 App 资源：

```powershell
npm run build:app
```

如果当前 uni-app 版本不支持 `-p app`，仍可用 HBuilderX 导入打包。

## 签名证书

本机已生成固定发布证书：

```text
signing/gavel-release.jks
signing/credentials.txt
```

`signing/` 已加入 `.gitignore`。后续每个版本必须继续使用同一证书，不要把证书或密码上传到网站或公开仓库。

```powershell
keytool -genkeypair -v -keystore gavel-release.jks -alias gavel -keyalg RSA -keysize 2048 -validity 10000
```

证书和密码至少要离线备份两份。证书丢失后将无法覆盖安装升级。

## 更新机制

App 会读取：

`https://pmq.cavingou.top/app/update.json`

格式：

```json
{
  "versionCode": 2,
  "versionName": "1.0.1",
  "apkUrl": "https://pmq.cavingou.top/app/gavel-1.0.1.apk",
  "notes": "修复与优化说明"
}
```

只有远程 `versionCode` 大于 APK 内置版本时才提示更新。

## 发布

将签名 APK 和 `update.json` 上传到：

```text
/www/wwwroot/pmq.cavingou.top/app/
```

用户首次安装需要允许“安装未知来源应用”。APK 必须使用稳定 HTTPS 地址，不能使用忽略证书错误的网络请求。

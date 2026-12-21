# 日常账本 GitHub Pages 扁平上传版

这个目录可以直接部署到 GitHub Pages。**所有文件都位于同一层，没有子文件夹**，用于解决 GitHub 网页版不能直接上传整个文件夹的问题。

## 第一步：正确上传到 GitHub

1. 建议新建一个独立仓库，例如 `daily-ledger`。新仓库会产生新的网站路径，也可以避开旧版 Service Worker 和主屏幕图标缓存。
2. 在电脑上解压 `github-upload.zip` 到一个空文件夹。解压后应直接看到 `index.html`、`app.js`、`sw.js` 等文件。
3. 打开 GitHub 新仓库首页，选择 **Add file → Upload files**。
4. 打开解压后的文件夹，按 `Ctrl+A` 全选**文件**，将它们拖入 GitHub 上传区域。不要只上传 ZIP 文件，也不要再套一层文件夹。
5. 等待全部文件上传完成后点击 **Commit changes**。仓库根目录应直接出现 `index.html`。

也可以不上传 `serve.mjs` 和 `LICENSE-*.txt`，但保留它们不会影响 GitHub Pages。

## 第二步：开启 GitHub Pages

1. 进入仓库 **Settings → Pages**。
2. 在 **Build and deployment** 中选择 **Deploy from a branch**。
3. 分支选择 `main`，目录选择 **/(root)**，点击 **Save**。
4. 等待 Pages 构建完成，访问：

```text
https://你的GitHub用户名.github.io/daily-ledger/
```

例如用户名为 `demo`、仓库为 `daily-ledger`，网址就是：

```text
https://demo.github.io/daily-ledger/
```

项目部署在子路径时不需要修改代码；本包中的 Manifest、图标、脚本和 Service Worker 均使用相对路径。

## 第三步：在手机上安装新版

1. 用 iPhone Safari 打开新的 GitHub Pages 地址。
2. 确认看到新版界面，包括“预算计划”、自定义起止日期和“管理全部”入口。
3. 在 Safari 分享菜单中选择 **添加到主屏幕**。
4. 回到主屏幕，检查是否为深绿底、奶油色账本和金色 ¥ 的新图标。

旧的主屏幕快捷方式仍会保存旧图标，而且可能继续运行旧缓存。不要继续使用旧快捷方式作为主入口。先保留旧快捷方式，等新地址确认账目和功能正常后再删除它。

**不要为了刷新图标而清除 Safari 网站数据。** 账目、用途和预算计划保存在本机 localStorage，清除网站数据可能造成记录丢失。同一 GitHub Pages 用户名下的项目通常共享同源 localStorage，新仓库路径应能读取原账目；仍建议在确认新地址数据完整前保留旧快捷方式。

## 本地预览

需要 Node.js 18 或更高版本：

```powershell
node serve.mjs
```

打开 `http://localhost:4173`。不要直接双击 `index.html`，否则浏览器会限制 ES 模块、Service Worker 和离线功能。

## 主要功能

- 每日金额、用途、日期、备注记录和当日总额自动计算。
- 名称、图标、颜色和显示顺序可自定义的用途管理，支持拖动把手和方向键排序。
- 月度总额、笔数、日均、环比、每日趋势和用途占比。
- 任意起止日期的预算计划；允许跨月、跨年、重叠和复制，达到 80%/100% 时预警。
- 按金额、用途、日期和备注搜索，并支持组合筛选。
- PDF 日报/月报与真正的 XLSX 导出。
- 调用系统文件分享面板；不可用时选择保存到本地或暂不保存。
- 导出文件零留存：文件只临时存在当前页面内存中；分享成功、取消、关闭、离开页面或 10 分钟未操作后释放。手动保存到系统下载目录的副本需由用户自行管理。
- 全局“记一笔”按钮跟随当前屏幕并可自由拖动，偏好位置保存在 `daily-ledger-pwa:fab-position:v1`。
- 首次联网加载后可离线使用，包括离线生成 PDF/Excel。

## 文件说明

- `index.html`、`styles.css`、`app.js`：界面和交互。
- `core.js`：金额、日期、统计、预算、搜索等纯逻辑。
- `exporter.js`、`pdf-runtime.js`、`pdf-lib.esm.js`、`fontkit.es.js`、`xlsx.mjs`：本地按需加载的导出组件；`xlsx.mjs` 是带样式功能的 xlsx-js-style。
- `NotoSansSC-Regular.ttf`：约 10.6 MB 的固定字重静态 TrueType 字体；PDF 会完整嵌入该字体，兼容微信、桌面浏览器和常见 PDF 编辑器。
- `manifest.webmanifest`、`sw.js`：安装和离线缓存。
- `icon-*-v2.png`、`apple-touch-icon-180-v2.png`：新版不透明图标。
- `LICENSE-*.txt`：第三方组件许可证。

## 更新缓存说明

本包 Service Worker 缓存版本为 `daily-ledger-v2.5.0`。以后修改文件并重新部署时，应同时提高缓存版本。页面和主要脚本联网时优先获取新版本，离线时回退到完整缓存。

## 第三方组件

- PDF-lib：MIT。
- @pdf-lib/fontkit：MIT。
- xlsx-js-style（基于 SheetJS Community Edition）：Apache-2.0。
- Noto Sans SC TrueType 字体：SIL Open Font License 1.1。
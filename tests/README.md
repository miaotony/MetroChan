# 回归验证

使用 Node 24、Python 3、Git 和 `tar`。在仓库根目录执行：

```sh
npm ci
npm run typecheck
npm test
npm run build
cmp dist/MetroChan-offline.html release/MetroChan-offline.html
npx playwright install chromium --only-shell
TEST_SITE=dist TEST_PREFIX=/ npm run test:e2e
TEST_SITE=dist TEST_PREFIX=/MetroChan/ npm run test:e2e
npm run test:offline
```

Linux 首次安装浏览器可加 `--with-deps`。`npm run build` 和 `npm run build:web` 都应生成可部署的 `dist/`，并保留 `release/MetroChan-offline.html`。构建后用上述 `cmp` 确认站内下载文件与单独分发的副本逐字节相同。`npm run build:offline` 只生成 `release/MetroChan-offline.html`，不会更新 `dist/`，不能代替网站构建。

网站测试在回环地址启动原版和候选服务。在 `/` 和 `/MetroChan/` 两种部署路径下，都应能从候选站点页脚的「下载离线版」经相对地址 `./MetroChan-offline.html` 取得同版本文件。`npm run dev` 不应显示此入口；打开下载的 HTML 也不应有自下载入口。离线测试针对本地 HTML，不用网站服务代替，也不依赖 PWA 或 Service Worker。

`e2e/pwa.spec.ts` 对两个部署路径检查安装清单和 PNG 图标、原生安装事件、iOS 手动指引以及独立模式。使用真实 Service Worker 准备缓存，再关闭页面、断网新开分享链接，检查未访问站对的官方票价与地图；不把离线 HTML 或其他应用的缓存当作 PWA 数据。`e2e/pwa-update.spec.ts` 用隔离的本地站点验证首次安装和错版不提示、推迟或确认更新、离线恢复当前查询、其他窗口继续使用旧资源，以及关闭旧窗口后自然升级。浏览器原生确认框和 iOS 系统分享菜单仍需在真机上点按验证。

体积预算按实际文件字节数计算（不是 HTTP 传输估算）：线上资源 ≤512 KiB，不含 `dist/MetroChan-offline.html`；离线 HTML 单独计量，≤480 KiB。全部路径块 ≤145 KiB、单块 ≤12 KiB。可用 `npm run size` 重查。单测按旧版固定 SHA-256 指纹逐起点比对全部 87,153 个站对；产物测试还会检查网站外置和离线内嵌的每一块都与通过校验的源数据逐字节一致，离线打赏图解码后的像素也与原图一致。

- 原版参考固定为 `518a2400ac6cacab8e97b809f4c7bc0a8bd44779`，浅克隆请先取回这个提交。测试从 Git 临时解包，不检出或修改其他分支。
- `baselines/chromium/` 保留重构前的 16 张整页截图（macOS、锁定的 Chromium、桌面 1440×900 / 手机 390×844、亮/暗）。只有显式设置 `CAPTURE_BASELINE=1` 运行 `visual.spec.ts` 才会重拍参考图；不要用更新截图来处理失败。
- 自动比对在同一系统、字体和浏览器上分别渲染参考提交和候选页面。截图时隐藏旧版没有的「下载离线版」「添加到桌面」入口、改版详情页的「计次票怎么用」须知，以及新增的「乘车日历」标签与月度表跳转条。仅在比对参考页时补上标题左边的 Logo、调整手机标题字号，并让月度通勤的折扣选项独占一行；不改变候选页布局或存档基线。另有测试检查桌面和手机的滑块排布、5 标签单行排布、下载和安装入口。失败时在 `test-results/` 查看截图、差异和 trace。
- `TEST_SITE` 指向候选静态站点目录；`TEST_PREFIX=/MetroChan/` 检查子路径部署。固定站对结果在 `fixtures/`，不是从待测页面即时计算的期望值。
- CI 失败时，从该次运行下载 `regression-diagnostics`：其中包含已产生的 Playwright 结果和报告。离线浏览器测试的失败 trace 位于 `test-results/offline/`；即使没有生成 trace，只要该步骤已启动，就可以看 `offline-test.log`。
- 推送到 `main`（含合并 PR）会自动验证并发布 `dist/` 到 Pages，除非全部改动都在[部署说明列出的忽略路径](../docs/deploy.md)内。工作流和测试代码不忽略。其他分支、标签的推送和 PR 不自动触发；手动运行不受路径限制，可下载 `MetroChan-offline` 附件，只有在 `main` 上勾选 `deploy_pages` 才发布。

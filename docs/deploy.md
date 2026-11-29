# MetroChan 部署与回滚

`npm run build` 和 `npm run build:web` 都应一次生成可部署的网站和单独分发的离线文件：

- **网站 `dist/`**：只部署这个目录。站点根目录应直接包含 `index.html`、`assets/` 和同版本的 `MetroChan-offline.html`；同一份产物须在 `/` 和 `/MetroChan/` 下都能工作。地图和路径的 `.bin` 是应用自己的 gzip 数据，不要给这些文件手动设置 `Content-Encoding: gzip`。
- **离线文件 `release/MetroChan-offline.html`**：保留供单独分发，与 `dist/MetroChan-offline.html` 逐字节相同。`npm run build:offline` 只生成这份 `release/` 文件，不更新 `dist/`。不要部署 `release/`、`public/` 或仓库根目录。

## 发布前验证

在仓库根目录使用 Node.js 24、npm、Python 3、Git 和 `tar`。Playwright 会在本机启动原版和候选站点；Git 历史必须包含下文的参考提交。以下命令与 GitHub Actions 的验证步骤一致（Linux）：

```sh
npm ci
npm run typecheck
npm test
npm run build
npx playwright install --with-deps chromium --only-shell
TEST_SITE=dist TEST_PREFIX=/ npm run test:e2e
TEST_SITE=dist TEST_PREFIX=/MetroChan/ npm run test:e2e
npm run test:offline
```

macOS 安装浏览器时可省略 `--with-deps`。两次网站验证和离线验证都使用同一次构建的产物。视觉比对使用当前系统、同一浏览器渲染的原版和候选页；不要设置 `CAPTURE_BASELINE` 来处理失败。

发布前用 `cmp dist/MetroChan-offline.html release/MetroChan-offline.html` 核对两份文件。线上资源预算（≤512 KiB）不含 `dist/MetroChan-offline.html`；离线 HTML 按单文件预算（≤480 KiB）单独计量。

## 下载离线版

在已发布站点的页脚点击「下载离线版」，链接使用相对地址 `./MetroChan-offline.html`，因此在主站和子路径下都会下载本站同版本的 HTML。用浏览器直接打开即可查询，无需本地服务器。离线文件没有自下载入口，开发模式也不显示下载入口。

手动运行时，`upload_offline` 默认勾选。全部测试通过后，从该次 Actions 运行的 **Artifacts → MetroChan-offline** 下载压缩包，解压后打开其中的 HTML。附件保留 7 天，不创建 GitHub Release。这个选项只控制附件，不影响离线文件的测试、站内下载或 Pages 发布。

这是可复制的单文件快照，不是 PWA：无需先访问线上站点，也不注册 Service Worker。更新时下载新版 HTML 替换旧文件。

## 可安装的桌面应用（PWA）

同一个 `dist/` 还包含 `manifest.webmanifest`、`icons/` 和 `sw.js`。主站和 Pages 均使用 HTTPS，按原流程部署完整目录即可，不用改 Cloudflare、GitHub Pages 或 DNS。启动地址、作用域和图标均相对于部署目录；应用 ID 默认继承稳定的启动地址。不要显式写 `"id": "./"`：浏览器会把它解析到域名根路径，而非 `/MetroChan/`。不要把 `sw.js` 配成长期不变的静态资源，也不要把清单或脚本重写到 HTML。

页面加载后才注册 Worker。它按本次构建的内容生成缓存版本，在后台一次性保存首页、应用资源和所有官方数据块，不缓存分享大图、外部链接、带行程参数的 URL 或 `MetroChan-offline.html`。行程链接断网时读取同一份首页，再从原 URL 恢复参数。

首次安装、下载中或更新失败时不弹窗。新版缓存完整且首页版本匹配后，当前页面才提示「新版本已就绪」。选择「立即更新」会激活等待中的 Worker，只刷新确认的窗口，使用当前历史条目的临时状态恢复查询，不把站对写进地址或发送给服务器。选择「稍后」可继续使用，或从页脚重新打开弹窗；全部旧窗口关闭后仍可自然升级。其他打开的旧窗口不会被强制刷新，它们仍能读取旧版的哈希资源。仅清理本应用作用域内、不再需要的旧缓存。

本地使用 `npm run build && npm run preview`，在 `localhost` 打开验证；`npm run dev` 和离线 HTML 均不注册 Worker。修改品牌图标时，可在 Playwright Chromium 已安装的环境执行 `node scripts/pwa-icons.mjs`，从 `public/favicon.svg` 重新生成两张实心底 PNG；部署构建不依赖浏览器。

## Cloudflare Workers Builds（主站）

Cloudflare 统一用 `npm run build` 构建，仅发布 `dist/`，无需额外的 `cp` 步骤。先在 Cloudflare 的 **Workers & Pages** 中确认现有项目类型；**Workers Builds** 和 **Cloudflare Pages** 不是同一条发布流程：

| 项目类型 | 构建与发布的配置 |
| --- | --- |
| Workers Builds + Static Assets（本站） | 从仓库根目录执行 **Build command** `npm run build`、**Deploy command** `npx wrangler deploy`。Wrangler 默认读取 [`wrangler.jsonc`](../wrangler.jsonc)，向现有 `metrochan` Worker 发布 `./dist`。已有命令 `npx wrangler deploy --assets ./dist` 也会读取这份配置，无须修改后台。 |
| Cloudflare Pages 项目 | 才使用 **Build command** `npm run build` 和 **Build output directory** `dist`。不要把 Pages 的输出目录字段当成 Worker 的部署命令，也不用 `wrangler pages deploy` 发布 Worker。 |

这些是供维护者核对的设置，不是本工作流执行的步骤。GitHub Actions 不访问 Cloudflare，不更改既有构建触发器、绑定、域名或 DNS。

如果上传时报 `A compatibility_date is required`，检查生产构建使用的提交是否包含根目录的 `wrangler.jsonc`；生产命令不会自动读取 `wrangler.preview.jsonc`。生产与预览使用同一兼容日期。可在仓库根目录运行 `npm run build` 后执行 `npx wrangler deploy --dry-run` 验证生产配置，不会上传或发布。

### 构建监听路径（Build watch paths）

[路径清单](./cloudflare-build-watch-paths.json) 是主站和分支预览共用的规则。Cloudflare 不会因为提交这个文件就更新后台；这也不是 `wrangler.preview.jsonc` 的配置项。手动设置时，在 **Settings → Build → Build watch paths** 将 `path_includes`、`path_excludes` 分别填到 **Include paths**、**Exclude paths**，每个数组元素一条。一次推送同时修改文档和 `src/` 时仍会构建。不要排除整个 `tests/`，网站构建也会类型检查测试代码。

也可以从仓库根目录用 [Workers Builds API](https://developers.cloudflare.com/workers/ci-cd/builds/api-reference/#update-build-settings) 同步，不必逐条复制。先运行下面的 `jq` 查看请求内容（不联网）：

```sh
jq '{production_settings: ., previews_base_config: .}' docs/cloudflare-build-watch-paths.json
```

需要应用时，在本机设置 `CLOUDFLARE_ACCOUNT_ID`、`CLOUDFLARE_WORKER_TAG`（`metrochan` 的 `script_tag`，不是名称）和 `CLOUDFLARE_API_TOKEN`（用户创建、限目标账户的 **Workers Builds Configuration: Edit** 令牌，不要提交）。确认后执行：

```sh
jq '{production_settings: ., previews_base_config: .}' docs/cloudflare-build-watch-paths.json |
  curl --fail-with-body --silent --show-error --request PATCH \
    "https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID:?}/builds/workers/${CLOUDFLARE_WORKER_TAG:?}" \
    --header "Authorization: Bearer ${CLOUDFLARE_API_TOKEN:?}" \
    --header 'Content-Type: application/json' --data-binary @-
```

该请求只更新监听路径，不修改构建或部署命令。`previews_base_config` 默认只影响之后创建的预览，不覆盖已有分支预览。规则匹配顺序见[官方说明](https://developers.cloudflare.com/workers/ci-cd/builds/build-watch-paths/)。

## Cloudflare Worker Previews（分支预览）

`metrochan` 已启用 Worker Previews。非生产分支的推送触发构建时，Workers Builds 会创建或更新该分支的预览，不会发布到生产主站。

| 构建设置（仓库根目录） | 命令 |
| --- | --- |
| Build command | `npm run build` |
| Preview command（Wrangler 4.135.0 或更高版本） | `npx wrangler preview --config wrangler.preview.jsonc` |

预览从当前分支的 [`wrangler.preview.jsonc`](../wrangler.preview.jsonc) 读取 `assets.directory`，上传 `./dist`；预览名默认取自 Git 分支，不传 `--name`。这份配置不用于生产 **Deploy command**。

预览不继承生产环境的变量、Secrets 或数据绑定。本站只提供静态文件，因此 `previews` 为 `{}`；以后如需绑定，请为预览配置独立的测试资源。详见[官方预览配置说明](https://developers.cloudflare.com/workers/previews/configuration/)。

## GitHub Pages（备用站）

备用站 <https://miaotony.xyz/MetroChan/> 的 **Settings → Pages → Build and deployment → Source** 已设为 **GitHub Actions**。发布独立于 Cloudflare，无须改动主站 DNS。

| 触发方式 | 验证通过后的行为 |
| --- | --- |
| 推送到 `main`（含合并 PR） | 仅改动下列忽略路径时跳过整次运行；其他情况自动发布测试过的 `dist/`。 |
| **Actions → Verify MetroChan → Run workflow** | 默认只验证。如需手动发布，选择 `main` 并勾选 **Deploy the tested dist to GitHub Pages (main only)**。其他分支或标签即使勾选也不会发布。 |

推送的忽略路径在 [Pages 工作流](../.github/workflows/verify.yml) 的 `on.push.paths-ignore` 中配置：根目录的 `README.md`、`docs/**`、`video/**`、`tests/baselines/**`。只要同次推送还改了源码、工作流或测试代码，就照常运行。此规则不影响手动运行，也不读取 Cloudflare 的监听清单。

PR、其他分支的推送和标签推送不自动触发此工作流。两种触发方式都只构建一次；`/`、`/MetroChan/` 和离线 HTML 全部验证通过后，才会按上表决定是否发布同一份产物。若验证失败，备用站保留上一版，可在 Actions 日志和 `regression-diagnostics` 中排查。

## 安全回滚到重构前 v2

目标是 **`518a2400ac6cacab8e97b809f4c7bc0a8bd44779`**，即回归测试使用的重构前 v2；**不是 `v1.0` 分支**。发布前记录当前 Worker 的部署时间、版本 ID 与源提交，以及备用 Pages 的运行链接，便于核对回滚目标。

- **Worker**：在现有 Worker 的 **Deployments** 找到已确认来自该提交、包含静态资源的成功版本，执行 **Rollback**。不要仅按「上一个版本」猜测。核对主站路由、地图与票价；回滚不会撤销源码变更，后续发布前仍须修复问题。
- **GitHub Pages**：若有确认为该版本、仍保留 Pages 产物的成功 `main` 发布运行，可仅重新运行其部署作业。不要指望在旧提交上运行新工作流：该提交没有 npm 构建步骤。若无留存产物，可从固定提交在临时目录还原可发布站点：

```sh
revision=518a2400ac6cacab8e97b809f4c7bc0a8bd44779
recovery=$(mktemp -d)
git archive --format=tar -o "$recovery/site.tar" "$revision" index.html assets data favicon.svg og.png &&
  mkdir "$recovery/site" && tar -xf "$recovery/site.tar" -C "$recovery/site"
python3 -m http.server --bind 127.0.0.1 --directory "$recovery/site" 8000
```

在 `http://127.0.0.1:8000/` 检查静态资源和站到站查询。若需要从源码恢复发布，通过单独的修复分支和审查让 `main` 的构建产出该已验证站点；合并后由同一工作流验证并自动发布。不要重置或强推 `main`，也不要把未验证的本地目录直接发布到 Pages。

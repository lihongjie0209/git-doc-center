# Git Doc Center

基于 React SSR 的多站点文档服务。平台维护全局 Git 仓库池，所有主题都能访问其中任意仓库；文档解析、跨仓库聚合、站点内部路由及界面均由 npm 主题实现，没有平台级内容插件。

代码仓库：[lihongjie0209/git-doc-center](https://github.com/lihongjie0209/git-doc-center)。`0.1.x` 是 0.1 系列开发分支，首次发布标签为 `0.1.0`。安装包、Docker 镜像包和 SHA256 校验文件见 [GitHub Releases](https://github.com/lihongjie0209/git-doc-center/releases)；自动测试与打包见 [Actions](https://github.com/lihongjie0209/git-doc-center/actions)。发布流程见 [CI 文档](docs/ci.md) 和 [版本维护](docs/releasing.md)。

## 开发与启动

要求 Node.js 24+、npm、系统 Git；集成测试需要 Docker Compose 和 Chromium。

```sh
npm ci
cp examples/bootstrap.yaml bootstrap.yaml
BOOTSTRAP_CONFIG=bootstrap.yaml npm start
```

默认示例为空站点，`/health` 返回就绪状态。配置真实仓库与已发布主题后访问对应 `basePath`。服务默认监听 `3000`，可通过 `PORT` 修改；数据默认保存在 `.data`，可通过 `DATA_DIR` 修改。

生产运行：

```sh
npm run build
BOOTSTRAP_CONFIG=/run/config/bootstrap.yaml npm run start:prod
```

构建后的服务无需 tsx。运行目录仍须有生产依赖、Git 与可写持久化数据目录。

## 配置和热更新

参见 [本地启动配置](examples/bootstrap.yaml) 和 [远程全站配置](examples/workspace.yaml)。

- 启动时先读取本地 `defaults`，本地保存 Git 凭证、npmrc 路径和通知 Token。
- 可选 `remote` 从 Git 仓库读取全站配置；远程只引用本地 `credentialRef`，不允许覆盖本地启动配置。
- 远程配置完整替换 Workspace，不进行隐式深合并。启动文件本身修改需要重启。
- 定时检查配置和 Git 内容；无远程源时，也会按 `syncIntervalMs` 同步内容。
- 新配置先同步仓库、准备 npm 制品并试渲染，全部成功才切换。失败保持当前发布版本。
- 新请求使用新发布，旧请求保留旧运行环境直到完成。旧主题资源继续可用。
- 同步串行执行，相同配置与 Git refs 不产生新发布。
- SQLite 保存成功发布记录，`last-good.json` 保存最新成功配置。当前启动行为仍以本地 defaults 为基线，并重新验证远程源；不会直接执行未重新验证的历史配置。

可配置 `webhookToken`，供发布流水线发送通知：

```sh
curl -X POST http://localhost:3000/internal/refresh \
  -H "Authorization: Bearer $DOCS_REFRESH_TOKEN"
```

这是平台的通用通知协议；Git 平台原生 Webhook 的签名和请求头需要通过通知适配器或发布流水线转换，当前未提供原生事件适配器。

## 服务端与客户端 SDK

服务端主题 `load` 直接通过上下文访问全局仓库。客户端从 `@git-doc-center/theme-sdk/client` 导入 `createClient`，通过 HTTP API 动态读取。两端都使用 ref → commit → 文件的快照模型。

```ts
// 服务端：上下文由平台传入。
const repo = context.repositories.get("product");
const tags = await repo.refs("tag");
const snapshot = await repo.snapshot({ kind: "tag", name: "v1.0.0" });
const markdown = await snapshot.readText("docs/start.md");
const metadata = await snapshot.getFileMetadata("docs/start.md");
const imageUrl = snapshot.assetUrl("images/example.png");
```

```ts
// 浏览器：适用于版本选择、异步正文、目录加载。
import { createClient } from "@git-doc-center/theme-sdk/client";
const sdk = createClient();
const repositories = await sdk.repositories.list();
const snapshot = await sdk.repositories.get("product").snapshot();
const markdown = await snapshot.readText("README.md");
```

服务端 SDK 提供站点上下文及本地仓库读取；浏览器 SDK 不暴露凭证、本地路径、主题安装、配置替换或 Git 写操作。分支/Tag 来自当前已同步发布，刷新页面不会绕过后台同步周期。

## 主题开发与安装

完整可运行的参考主题位于 [fixtures/theme](fixtures/theme)。它聚合所有仓库的 README，展示 Git 编辑链接，支持 React hydration 和客户端按 Tag 动态加载正文。

```sh
npm run theme:build -- fixtures/theme
cd fixtures/theme
npm publish --registry https://npm.example.com/
```

主题需要 `src/server.ts`、`src/client.ts`，构建工具生成 `server/`、`client/` 和 `theme.manifest.json`。服务端默认导出 `{ load, Page }`。客户端入口使用 `__PAGE_DATA__` 中的数据 hydrate `#root`。当前构建工具直接在项目工作区使用，SDK 与工具包尚未发布至公共 npm。

主题 `load` 返回 `{ data, title?, status?, redirect? }`；`data` 必须可 JSON 序列化。视图通过 `{ data, options }` 接收首屏数据。主题依赖的 React 应声明为兼容的 peerDependency，平台安装配套 React 与 React DOM，避免多 React 实例导致 Hook 错误。

主题支持精确版本、NPM dist-tag 和 semver 范围；平台解析并锁定实际版本后，在独立目录安装主题，禁用安装脚本并保留平台生成的 lockfile。每个活跃制品默认由 2 个独立 Node 子进程执行 SSR，每个进程同时处理一个请求，主服务不重新加载自己的模块。主题进程异常退出后，下一次请求会重新启动该制品的渲染进程。公共 npm 和私服均支持，认证通过本地 npmrc 提供。

## 测试

```sh
npm run typecheck
npm test
npm run infra:up
npx playwright install --with-deps chromium
npm run test:integration
npm run infra:down
```

`npm test` 只运行单元/模块测试并生成 `coverage/`，每个核心与 SDK 文件的语句、分支、函数、行覆盖率门槛均为 **81%**。子进程入口 `runner.ts` 只负责导入与消息转发，由集成测试覆盖；实际渲染逻辑 `render.ts` 纳入单元覆盖率。

集成测试使用真实 Gitea、Verdaccio 和 Chromium，不以 HTTP mock 替代：

- 创建并推送两个 Git 文档仓库及一个私有配置仓库。
- 登录私服，发布多个主题版本，并验证主题安装及 React hydration。
- 从浏览器选择 Tag，通过客户端 SDK 更新正文。
- 热添加站点、升级主题、更新 Git 内容、保留旧静态资源。
- 拒绝无效配置及不兼容主题，验证当前站点继续可用。

Compose 仅绑定本机端口：Gitea `13000`、Verdaccio `14873`。配置为隔离的测试环境，不应直接用作生产 Git 或 npm 服务。测试会创建带时间戳的账户和仓库，`infra:down` 移除测试容器。

## 模块

| 目录                            | 职责                                         |
| ------------------------------- | -------------------------------------------- |
| `packages/core/src/config.ts`   | 本地启动配置、远程配置校验                   |
| `packages/core/src/git.ts`      | Git CLI 后端、全局仓库、固定版本快照及元数据 |
| `packages/core/src/cache.ts`    | 不可变 Git 对象的有界缓存与并发去重          |
| `packages/core/src/themes.ts`   | npm 安装、制品校验与独立目录                 |
| `packages/core/src/runtime.ts`  | 主题子进程通信、超时、退出处理               |
| `packages/core/src/render.ts`   | SSR、页面数据序列化、资源注入                |
| `packages/core/src/platform.ts` | 候选发布、激活、租约、更新失败处理及配置回滚 |
| `packages/core/src/state.ts`    | SQLite 发布记录                              |
| `packages/core/src/server.ts`   | HTTP 路由、客户端 API、内容和主题静态资源    |
| `packages/theme-sdk`            | 主题作者使用的类型与浏览器 SDK               |
| `packages/theme-tools`          | Vite 主题构建命令                            |

## 当前范围

这是单机可运行的首版。主题属于受信任代码，独立进程提供生命周期隔离，不是安全沙箱。所有登记仓库都可通过 SDK HTTP API 读取，部署访问控制应由入口网关提供。

当前不包含多实例协调、后台管理页面、Git LFS/submodule 展开、自动 npm 版本范围升级、历史制品自动清理、原生 Git 平台 Webhook 适配。主题版本通过远程配置修改后热替换。`rollback()` 恢复当前进程中上一份成功配置及其固定 Git refs；自动同步仍会在下一次检查时应用远程最新配置。

Git 后端选择与替换边界见 [Git 技术决策](docs/git-backend.md)。

## 主题开发演示

运行 `npm run demo`，体验两个通过本地 npm 私服安装的独立主题：

- [VitePress 风格文档站](http://localhost:3000/guide/getting-started)：跨仓库目录、Markdown、版本切换和基于 Git commit 的正文搜索。
- [OpenAPI 文档站](http://localhost:3000/openapi)：GitHub 官方真实规范，1,281 个接口，支持参数、响应、Schema 与请求调试。

完整说明和主题开发入口见 [demo/README.md](demo/README.md)。

## 一键打包 Docker 镜像

```sh
npm run docker:build
```

默认构建 `git-doc-center:local` 并自动验证镜像内的 Git、SSH、CA、Node 生产依赖和实际服务。完整 Demo 容器验证使用 `npm run docker:test:demo`。构建选项、启动配置、私服与持久化说明见 [Docker 使用指南](docs/docker.md)。

## HTML 缓存

确定可共享、可缓存的站点可以显式启用：

```yaml
cache:
  ttlSeconds: 300
```

该字段与站点的 title、theme、options 同级。默认关闭；开启后使用「发布 ID + 站点 ID + 完整请求 URL」作为缓存键，合并同页的并发首次渲染。配置、主题或 Git refs 变化会产生新的发布 ID，不复用旧发布的 HTML。缓存限制为进程内 256 项、64 MiB，只保留成功的 200 页面。

此策略用于共享的确定性页面。若以后引入身份相关的渲染，需要扩展缓存隔离维度，或保持该站点缓存关闭。

性能脚本：`npm run benchmark`；持续固定速率测试：`npm run benchmark:k6`。k6 使用固定版本的官方 Docker 镜像，无需在本机安装 k6，默认显式接受 gzip；可用 `--encoding identity` 对照未压缩响应，用 `--cases openapi_hot` 选择场景。详细结果保存在 `.data/performance`。

## 渲染并发与过载保护

本地 bootstrap 可配置以下参数（不放入远程 Workspace）：

```yaml
rendering:
  workers: 2
  maxQueued: 32
  timeoutMs: 10000
```

workers 是每个主题制品的进程数，允许 1–8；maxQueued 是每个进程池的等待上限，允许 0–256；timeoutMs 包含等待和渲染时间。未配置时使用上述默认值。队列满返回 503，超时返回 504，执行超时会终止对应子进程，下次请求重新启动。发布前会预热所有进程，旧发布继续等待已有请求结束后回收。进程越多，主题模块和解析缓存的内存副本也越多；内存受限时可设 workers: 1。

搜索在每个 Node 进程中最多执行 4 个 git grep，最多等待 32 个任务，总超时 3 秒；队列满或执行失败时搜索 API 返回 503。缓存命中不进入扫描队列。

HTML 根据 Accept-Encoding 使用 gzip，带 Vary 响应头，缓存压缩结果与整页缓存同生命周期。Markdown 解析结果按完整源内容缓存，最多 128 项、估算 8 MiB；OpenAPI 按 commit 与文件路径保留最多 2 份解析规范，每份最多缓存 64 个接口的展示数据。

## 多域名挂载与资源 SDK

同一站点可配置多个 `bindings: [{domain, basePath}]`，分别挂载到不同域名和路径。主题上下文收到实际挂载路径，整页缓存按域名与挂载隔离；原有只配置 basePath 的站点保持兼容。

全局 `repositories` 的仓库 ID 用于 Release 列表、详情与附件下载；`npmRegistries` 的 Registry ID 用于从公共/私有 NPM 包中读取精确版本的单个文件。主题服务端和客户端 SDK 均可使用，认证保留在主进程。

配置、API 和调用示例见 [全局资源与 SDK](docs/resource-sdk.md)、[域名与路径](docs/domain-mounts.md)。开发任务通过 [Herdr 工作流](docs/agent-workflow.md) 派发、交接和验收。

## 主题版本自动跟踪

`theme.version` 可以写 `latest`、`beta`、`^1.2.0`、`~1.2.3`、`1.2.x` 等。每次刷新检查移动选择器，目标变化后预热并热替换；目标不变不重建，失败保留旧发布。回滚使用历史精确版本，当前版本可通过 `/health` 的 `themeVersions` 字段 查看。

完整语义、私服认证和回滚注意事项见 [主题版本选择器](docs/theme-versions.md)。

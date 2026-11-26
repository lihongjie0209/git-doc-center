# 本地性能实测与优化边界

本记录来自当前本机 Demo，不是生产容量保证，也不是 Docker 镜像专项压测。

## 测试条件

- Intel Core Ultra 5 125H，WSL2 分配 18 个逻辑 CPU，约 15.5 GiB 内存。
- 服务与压测工具在同一台开发机，通过 HTTP loopback 访问。
- 当前服务由 tsx 启动，主题是生产构建的 npm 制品；生产镜像另外验证了编译后运行、Git/npm 主题安装及浏览器交互。
- GitHub 官方 OpenAPI 描述约 14 MB，1,281 个接口；普通文档来自两个小型 Markdown 仓库。
- 测量完整 HTTP 响应，不包括浏览器渲染、远端 GitHub API 请求、Git/npm 下载或冷磁盘读取。

## 已落地的优化

### 整页缓存和请求合并

站点显式配置 `cache.ttlSeconds` 后才开启，默认关闭。缓存键包含运行发布 ID、站点 ID、完整请求 URL。发布 ID 包含配置和全局 Git refs，内容、主题、配置或分支引用更新后，不会复用旧版本 HTML。

当前进程内限制为 256 个条目、64 MiB（按 HTML 的 UTF-8 字节数计），带 TTL 和 LRU 淘汰。实际 RSS 还包含 JavaScript 字符串、压缩结果、V8 堆与各主题解析缓存，64 MiB 并不是进程内存上限。同页首次请求合并，只缓存成功的 200 页面；错误页、重定向和异常不保留。缓存只适用于可共享的确定性页面。

### 固定 Git commit 的解析缓存

已验证的不可变对象 ID 复用 commit 解析结果，避免每次请求启动 git rev-parse。可移动的未冻结分支名称不跨更新缓存，分支切换与 force push 后仍按新的对象 ID 读取。

## 第一轮优化后的 k6 基线

使用官方 `grafana/k6:2.4.0`。六个场景顺序执行，每个 30 秒，间隔 10 秒；采用 constant-arrival-rate，预分配 64 VU，最多 128 VU。每次 iteration 发一个请求。

| 场景                            | 目标 RPS | 完成请求 |      P95 |      P99 | 错误 | 丢弃 |
| ------------------------------- | -------: | -------: | -------: | -------: | ---: | ---: |
| 文档页，HTML 缓存命中           |    1,000 |   30,001 |  1.41 ms |  3.31 ms |    0 |    0 |
| OpenAPI 页，HTML 缓存命中       |      200 |    6,000 |  4.20 ms |  6.04 ms |    0 |    0 |
| OpenAPI 页，HTML 缓存未命中     |       20 |      601 | 21.62 ms | 30.62 ms |    0 |    0 |
| 文档搜索，查询缓存命中          |    1,000 |   30,001 |  1.11 ms |  2.41 ms |    0 |    0 |
| 文档搜索，查询缓存未命中        |       40 |    1,200 | 12.61 ms | 14.12 ms |    0 |    0 |
| 14 MB JSON 搜索，查询缓存未命中 |       20 |      600 | 58.20 ms | 72.69 ms |    0 |    0 |

共 68,403 次负载请求，另有少量健康检查、快照解析及预热请求。所有场景阈值通过。原始指标的 failed_requests 与 http_req_failed rate 都为 0。

“HTML 未命中”使用唯一 URL 强制首次 SSR，但规范解析缓存和系统页缓存仍然是热的。“查询未命中”使用不同的、保证不匹配正文的关键词，使 git grep 扫描内容，不代表首次从磁盘或远程仓库加载。

完整结果：`.data/performance/k6/sustained.json`。每次运行的原始报告分别保存在 `.data/performance/k6/<运行时间>/summary.json`。

### 复现

```sh
npm run demo
# 另一个终端
npm run benchmark:k6
```

无需本机安装 k6，脚本使用 Docker。默认六个场景各 30 秒，完整运行约四分钟：

```sh
npm run benchmark:k6 -- --duration 60
DOCS_RPS=1500 OPENAPI_RPS=300 npm run benchmark:k6
npm run benchmark:k6 -- --base http://127.0.0.1:3001
```

速率覆盖变量：DOCS_RPS、OPENAPI_RPS、OPENAPI_MISS_RPS、SEARCH_RPS、SEARCH_MISS_RPS、SEARCH_LARGE_RPS。报告包含失败率、完成请求数、P95/P99 和 dropped_iterations，不把无法发出的请求忽略掉。

## 优化前后短时对照

另有 Node fetch 固定并发脚本，可用 `npm run benchmark` 运行。下面是 32 并发的短时结果；它与上面的固定速率模型不同，不能直接混合比较。

| 场景               | 优化前 P95 | 优化后 P95 | 优化前吞吐 | 优化后吞吐 |
| ------------------ | ---------: | ---------: | ---------: | ---------: |
| 文档页             |     507 ms |      35 ms |       81/s |    1,685/s |
| OpenAPI 同一接口页 |   1,500 ms |     144 ms |       40/s |      335/s |
| 搜索，查询缓存命中 |     213 ms |      18 ms |      177/s |    2,432/s |

原始数据保存在 `.data/performance/before.json` 和 `.data/performance/after.json`。这些是短时开发机数据，包含同机客户端开销与系统噪声，不应当用来承诺相同的生产 RPS。

## 第二轮已实现的优化

- 每个活跃主题制品默认 2 个 SSR 子进程，每个子进程一次处理一个任务；发布前预热所有进程。按发布隔离并等待旧请求结束，进程异常退出后仍可恢复。
- 渲染池最多排队 32 个任务，总超时 10 秒，包含等待时间。满载返回 503，超时返回 504，并终止执行超时的子进程。
- 搜索每个 Node 进程最多并行 4 个 git grep、排队 32 个；3 秒总超时包含排队，AbortSignal 取消对应 Git 进程。查询缓存命中不排队。
- Markdown 按完整源内容缓存解析、代码高亮与标题结果，最多 128 项、估算 8 MiB，客户端和服务端均可使用。
- OpenAPI 继续按 commit 与路径缓存最多 2 份规范，同时每份缓存最多 64 个接口的参数、响应、Schema 示例和 Markdown 展示数据。
- HTML 使用协商后的 gzip，压缩结果与有界整页缓存同生命周期，带 Vary: Accept-Encoding；客户端不接受 gzip 时返回原始 HTML。
- 重启与热更新并发安装同一个不可变主题制品时，复用已完成安装的制品，避免目录重命名冲突使新服务启动失败。

实际默认 OpenAPI 页原始 HTML **403,154 字节**，gzip **45,078 字节**，响应体减少 **88.8%**。这只是传输字节减少，页面仍需解析完整接口目录；不能据此推断浏览器渲染也同等加速。

参数示例见 [bootstrap.yaml](../examples/bootstrap.yaml)。进程数按每个制品计算，不是整个服务共用 2 个进程；内存受限时应配置 workers: 1。每个进程各有主题模块与规范解析缓存，旧发布排空期间还会与新发布短暂共存。

### 第二轮首次复测：保留延迟回退记录

最初沿用旧 k6 脚本，没有设置 Accept-Encoding，收到的仍是未压缩 HTML。各场景 30 秒，速率与基线相同，68,404 次负载请求全部成功，无 dropped iterations：

| 场景                 | 基线 P95 | 首次复测 P95 |
| -------------------- | -------: | -----------: |
| 文档页缓存命中       |  1.41 ms |      3.81 ms |
| OpenAPI 页缓存命中   |  4.20 ms |     18.19 ms |
| OpenAPI 页缓存未命中 | 21.62 ms |     38.54 ms |
| 搜索缓存命中         |  1.11 ms |      1.92 ms |
| 文档搜索未命中       | 12.61 ms |     15.11 ms |
| 大 JSON 搜索未命中   | 58.20 ms |     73.53 ms |

这组数据不能作为延迟优化成功的依据。报告保存在 `.data/performance/k6/optimization-first.json`，旧基线另存 `optimization-before.json`。开发机共享其他工作负载，历史基线不是同时进行的对照。

随后用相同服务、200 RPS，各 15 秒对照 OpenAPI 热点页：显式 identity 时 P95/P99 为 **20.19/73.78 ms**，gzip 时为 **1.90/4.27 ms**，均无错误和丢弃。两次总接收字节分别约 **1.21 GB / 136 MB**（包含少量预热），原始报告为 `encoding-identity.json` 与 `encoding-gzip.json`。这能验证压缩降低传输成本，但不能把全部差异归因于服务端 CPU，也不是进程池吞吐的隔离实验。

k6 脚本现默认显式接受 gzip，并支持单场景与编码对照；旧脚本无该请求头，比较新旧报告时需注意此条件：

```sh
npm run benchmark:k6 -- --duration 15 --cases openapi_hot --encoding identity
npm run benchmark:k6 -- --duration 15 --cases openapi_hot --encoding gzip
npm run benchmark:k6 -- --cases openapi_uncached_html --encoding gzip
```

进程池提升并行能力并限制过载排队，不保证单次 SSR 更快；暂未做隔离的 workers=1/2 吞吐对照，不声明吞吐翻倍。运行中一次 RSS 快照为主服务约 307 MiB、两个 Markdown 进程合计约 154 MiB、两个 OpenAPI 进程合计约 666 MiB；这是瞬时观察，不是长期内存上限。完整记录保存在 `.data/performance/optimization-memory.json`。

### 第二轮最终完整复测：显式 gzip

最新代码、生产构建主题，各场景仍为 30 秒，同样的目标 RPS，显式发送 Accept-Encoding: gzip：

| 场景                 | 目标 RPS | 请求数 |       P95 |       P99 | 错误 / 丢弃 |
| -------------------- | -------: | -----: | --------: | --------: | ----------: |
| 文档页缓存命中       |    1,000 | 30,001 |   2.40 ms |   6.43 ms |       0 / 0 |
| OpenAPI 页缓存命中   |      200 |  6,000 |   1.81 ms |   3.74 ms |       0 / 0 |
| OpenAPI 页缓存未命中 |       20 |    600 |  41.46 ms |  62.25 ms |       0 / 0 |
| 搜索缓存命中         |    1,000 | 30,004 |   1.87 ms |   6.54 ms |       0 / 0 |
| 文档搜索未命中       |       40 |  1,201 |  24.15 ms |  61.42 ms |       0 / 0 |
| 大 JSON 搜索未命中   |       20 |    601 | 110.94 ms | 135.98 ms |       0 / 0 |

共 **68,407 次负载请求**，均成功，无丢弃，所有脚本阈值通过。原始报告为 `.data/performance/k6/optimization-gzip.json`，时间目录 `2026-11-26T15-18-02.303Z/summary.json`。主服务、4 个主题进程在 SSR 场景中的一次 RSS 合计约 **956 MiB**，见 `optimization-final-memory.json`。

OpenAPI 热点页通过压缩降低了传输成本；未缓存 SSR 和搜索没有获得历史基线上的延迟改善，不能声明这轮全面提速。历史与本次并非同一时刻的隔离对照，目前无法区分共享开发机波动和代码变化的贡献。进程池已具备并行、预热和排队保护，但没有测得其独立吞吐增益。后续应先做 workers=1/2 的同窗口交替测量及 CPU/GC 分析，再决定池大小；大仓库搜索仍需要关注扫描成本。

本轮验证：59 个单元/模块测试、7 个真实 Gitea/Verdaccio 集成测试通过；核心代码行覆盖率 **98.59%**，每文件门槛仍为 81%。新增队列、进程池与压缩模块的语句、分支、函数、行覆盖率均为 100%。两个 Demo 浏览器回归、镜像依赖/真实 Git 流程、容器 npm 主题安装及交互验证通过。

## 后续优化方向

1. **OpenAPI 页面 CPU 和 hydration**：按版本独立缓存接口目录，减少每次 React SSR、IPC 与页面数据序列化；gzip 只解决传输体积。
2. **大规模正文搜索**：当前仍是 git grep 扫描；过载保护限制排队和并发，不会降低扫描的计算复杂度。出现持续高频大仓库检索、中文分词或相关性需求时再接索引引擎。
3. **大量频繁更新的仓库**：目前整个发布版本失效。可记录页面实际读取的内容依赖，缩小失效范围。

目前只验证了上述固定负载。没有做最大吞吐的阶梯寻峰、小时级 soak、分布式压测、慢磁盘或公网弱网测试，因此暂不声明容量上限、长期内存稳定性或最终用户首屏指标。

k6 模型说明：[constant-arrival-rate](https://grafana.com/docs/k6/latest/using-k6/scenarios/executors/constant-arrival-rate/)、[dropped iterations](https://grafana.com/docs/k6/latest/using-k6/scenarios/concepts/dropped-iterations/)。

# 主题的 NPM 版本选择器

站点的 `theme.version` 支持 NPM Registry 的精确版本、dist-tag 和 semver 范围。版本选择由 npm-package-arg / semver 解析，移动选择器通过本机 npm CLI 读取 registry metadata，保留既有私服、scope 与本地 npmrc 认证配置。

```yaml
sites:
  docs:
    title: 文档
    basePath: /
    theme:
      package: "@company/docs-theme"
      version: "^1.2.0"
      registry: https://npm.example.com/
```

| version 示例                               | 行为                                                 |
| ------------------------------------------ | ---------------------------------------------------- |
| `"1.2.3"`                                  | 固定到该版本，已有有效制品可离线复用                 |
| `"latest"`、`"beta"`、`"next"`、自定义 tag | 采用 registry 中标签的实际目标，可指向旧版或预发布版 |
| `"^1.2.0"`                                 | 选择最高的满足范围的已发布版本                       |
| `"~1.2.3"`、`"1.2.x"`、`"1.2"`、`"1"`      | 标准 semver 范围                                     |
| `">=1.2.0 <2"`、`"^1                       |                                                      | ^2"`、`"*"` | 比较、并集与通配范围 |
| `"1.3.0-beta.1"`、`"^1.3.0-beta.1"`        | 精确预发布或显式预发布范围                           |

普通范围默认不包含隐式预发布版本；显式 tag 可以指向预发布版本。范围选最高匹配版本，tag 则严格遵循其指向；`latest` 不等同于“版本号最大的那个版本”。YAML 中的范围与通配符建议始终加引号。

此处只支持 registry 版本选择器，不支持将 git、URL、file、workspace 或 npm alias 当成 theme.version。主题包名保持独立，不能用版本字段改写来源。NPM 单文件下载 API 仍要求精确版本，不会因主题支持选择器而改变文件缓存语义。

## 刷新与激活

1. 定时刷新、手动刷新或配置应用时，先解析移动选择器，再比较候选发布 ID。
2. 相同包、选择器和 registry 在一次刷新内合并解析；并发刷新触发也合并，避免慢私服造成轮询积压。
3. 将精确目标版本纳入发布 ID，以精确版本安装、校验包身份和 manifest、预热全部挂载与 worker。
4. 全部成功后原子替换发布，旧请求排空后回收旧进程。

因此不修改 Workspace/Git refs，仅移动 `latest` 等 tag 也能触发更新；若最终版本不变，则保持当前发布和进程池。页面请求不会每次查询或下载 npm 包。

刷新间隔沿用本地 bootstrap：有 remote 时使用 remote.intervalMs，否则使用 syncIntervalMs；也可调用已有的、受本地 webhookToken 保护的 `POST /internal/refresh`。移动选择器查询使用 npm view --prefer-online，受 30 秒查询超时与输出大小限制约束。

第一次启动使用移动选择器需要查询 registry。运行中的标签缺失、无匹配范围、registry 失败、新版本不兼容、manifest/预渲染失败均保留当前发布；refresh 返回 false。解析错误不包含 npm 原始 stderr 或认证信息。

## 精确版本锁与回滚

用户原始配置保留 selector；每个激活发布另存 `themeVersions: Record<siteId,string>`。

- `Platform.current.themeVersions`：当前各站点的实际版本。
- `/health` 的 themeVersions：可直接查看实际激活版本。
- `last-good.json` 与 SQLite 发布记录：保存原始配置和实际版本锁。
- 历史回滚：使用历史精确版本和 Git refs，不重新查询当前标签。已安装制品可直接复用。

回滚不会永久冻结自动更新；后续正常刷新仍遵循原 selector。希望长期停留在回滚版本时，应将配置改为精确版本或移动 registry 中的 tag。

旧 SQLite 数据库自动新增版本锁列，不清空历史记录；早期记录没有独立版本锁，显示为空对象，原始精确版本仍保留在配置中。回滚历史的生命周期维持现有设计：当前服务进程内保存最近 20 次激活，不新增跨重启回滚接口。

制品按精确版本缓存，不原地覆写。安装时核验实际 package.json 的包名和规范化版本；v 前缀和 build metadata 按 semver 归一化。npm 安装脚本仍禁用，React 依赖仍按平台版本固定。

## 验证

```sh
npm run typecheck
npm test
npm run test:integration
npm run docker:build
```

`tests/integration/theme-versions.test.ts` 使用真实私有 Verdaccio：唯一用户、唯一主题、独立 0600 npmrc；覆盖标签移动、范围刷新、预发布、旧制品、认证、失败保护和精确回滚，不读取 demo 凭证或清空共享私服。

实现语义参考：[npm package spec](https://docs.npmjs.com/cli/v11/using-npm/package-spec/)、[npm view](https://docs.npmjs.com/cli/v11/commands/npm-view/)、[node-semver](https://github.com/npm/node-semver)。

# 本地开发环境

- 项目：`/root/code/git-doc-center`，Git 默认分支 `main`，尚未配置远程仓库。
- Node.js 24，npm workspaces；依赖已安装。`npm run typecheck` 检查类型，`npm test` 生成覆盖率。
- `npm run test:integration` 使用本地 Gitea、Verdaccio 和浏览器。
- Herdr 0.9.5，Codex 状态集成已更新。通过 Herdr CLI 管理子 Agent；pane ID 为会话状态，不作为项目配置固定保存。
- Demo 服务：`http://localhost:3000/`；OpenAPI：`http://localhost:3000/openapi`。
- Gitea：`http://127.0.0.1:13000`；Verdaccio：`http://127.0.0.1:14873`。不要为新任务清空这些服务。
- 本地演示配置、凭证与运行数据位于被忽略的 `.data/demo/`。不要提交或输出凭证内容。
- `.data/`、构建产物、依赖、覆盖率、环境覆盖、npm 认证文件及私钥不纳入 Git。

## 常用命令

```sh
npm run typecheck
npm test
npm run test:integration
npm run demo:serve
npm run docker:build
npm run docker:test:demo
npm run benchmark:k6 -- --encoding gzip
```

Demo 正在运行时，不重复启动占用 3000 的服务。使用 `ss -ltnp '( sport = :3000 )'` 核对服务，只有确认属于本项目才安排重启。

## 基线与待办

性能优化基线已验证 59 个单元/模块测试、7 个集成测试，核心代码行覆盖率 98.59%。详见 [性能记录](performance.md)，其中保留了延迟回退和内存成本，不能把所有场景称作已经提速。

历史中断草稿保存在本地 `wip/domain-routing` 分支，仅供追溯；正确的多域名/不同路径实现已在 main 完成，不需要合并该草稿。

本轮已增加 bindings、Git Release 列表/详情/附件、NPM Registry 唯一 ID 与包内文件下载，以及两端 SDK。最终 163 个单元测试和 13 个集成测试通过，核心行覆盖率 98.79%。配置和 API 见 [资源 SDK](resource-sdk.md)，任务验收见 [任务台账](tasks/README.md)。已确认交接并移除三个子 Agent，仅保留主会话。

主题版本选择器扩展已完成：支持精确版本、dist-tag 和 semver 范围；自动刷新锁定实际版本，失败保留旧发布，SQLite 自动迁移版本锁列。最新验证为 248 个单元测试、17 个集成测试，核心行覆盖率 98.96%，Docker 私服 latest/range 与原有功能回归通过。对应子 Agent 已移除。

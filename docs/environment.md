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

被中断的域名改动保存在本地 `wip/domain-routing` 分支，尚未通过验收，不能作为已完成能力。真实需求是每个站点可配置多个「域名 + 挂载路径」组合，见 [待办任务](tasks/domain-mounts.md)。

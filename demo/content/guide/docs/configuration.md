# 站点配置

从本地安全启动，通过远程 Git 持续更新。

## 本地启动配置

本地文件提供默认全站配置、Git 访问凭证和 npm 私服认证配置。这些信息不会通过客户端 SDK 返回。

```yaml
defaults:
  repositories: {}
  sites: {}
remote:
  url: https://git.example.com/team/docs-config.git
  ref: main
  path: workspace.yaml
  intervalMs: 60000
```

## 远程配置热更新

远程配置作为完整的 Workspace 替换候选。平台同步仓库、安装主题并试渲染，成功后原子切换。失败时继续使用当前版本。

## 环境变量

| 名称             | 用途                         |
| ---------------- | ---------------------------- |
| BOOTSTRAP_CONFIG | 本地启动配置文件路径         |
| DATA_DIR         | 仓库镜像、主题制品及运行数据 |
| PORT             | SSR 服务监听端口             |

## 发布与回滚

通过 Git 提交审核配置变化。恢复上一份配置及其固定 Git refs，可以避免失败发布影响正在阅读文档的用户。

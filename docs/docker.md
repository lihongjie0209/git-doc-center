# Docker 构建、运行与验证

## 一键构建

在源码根目录执行：

```sh
npm run docker:build
```

只需要本机 Node.js 和可访问的 Docker Engine。脚本使用 Node 内置模块，不依赖本机安装 Git，也不要求先执行 npm ci。

默认生成 `git-doc-center:local`，并自动执行容器验证。自定义标签和目标平台：

```sh
npm run docker:build -- --tag registry.example.com/team/git-doc-center:1.0.0
npm run docker:build -- --platform linux/amd64
```

`--no-cache` 强制重建，`--skip-verify` 跳过验证。跨架构构建后的验证依赖 Docker 的目标架构仿真支持。

## 镜像内包含什么

多阶段构建使用 Node.js 24 的 Debian slim 镜像。构建阶段按 package-lock 安装依赖、编译 TypeScript，并删除开发依赖。运行阶段包含：

| 依赖                                | 用途                                     |
| ----------------------------------- | ---------------------------------------- |
| Node.js 24、npm                     | 编译后服务、主题 SSR 与运行时主题安装    |
| Git                                 | 仓库同步、对象读取、分支/Tag 和 git grep |
| OpenSSH client                      | SSH Git 地址所需的 ssh 客户端            |
| CA certificates                     | Git/npm 的 HTTPS 证书验证                |
| tini                                | PID 1 信号转发和子进程回收               |
| 生产 node_modules、编译后服务及 SDK | 运行时应用代码                           |

运行时不依赖 tsx、TypeScript 或 Vite。入口是 `node dist/apps/server/main.js`，通过 tini 启动。

业务 Git 内容、npm 主题制品及真实凭证不写入镜像。服务启动时同步仓库，缺失的主题按配置安装到数据目录。主题应发布预构建产物；当前安装策略不执行 lifecycle scripts，也不在运行镜像中编译原生扩展。

## 运行

先准备本地 bootstrap.yaml；格式参考 examples/bootstrap.yaml。运行示例：

```sh
docker run -d --name git-doc-center \
  --restart unless-stopped \
  -p 3001:3000 \
  --mount type=bind,src=/absolute/path/bootstrap.yaml,dst=/run/config/bootstrap.yaml,readonly \
  --mount type=volume,src=git-doc-center-data,dst=/data \
  git-doc-center:local
```

访问 `http://localhost:3001/health`。示例使用 3001，避免与本地 Demo 的 3000 冲突。

使用私服时，额外挂载 npmrc，并将本地启动配置中的 npmUserConfig 写成容器内路径：

```yaml
npmUserConfig: /run/config/npmrc
```

```sh
--mount type=bind,src=/absolute/path/npmrc,dst=/run/config/npmrc,readonly
```

SSH 仓库还需在运行时提供 SSH 身份和 known_hosts；镜像只提供客户端。公司自签 CA 也应在运行时或受控构建中配置相应信任链，不要关闭 TLS 校验。

容器中的 127.0.0.1 指向容器自身。连接宿主机的 Git/npm 时，使用可达的主机地址；Linux 本机验证脚本使用 host networking。Git、npm 的访问凭证继续由只读启动配置和 npmrc 提供。

## 环境变量与持久化

| 环境变量         | 默认值                     |
| ---------------- | -------------------------- |
| PORT             | 3000                       |
| BOOTSTRAP_CONFIG | /run/config/bootstrap.yaml |
| DATA_DIR         | /data                      |
| NODE_ENV         | production                 |

`/data` 保存仓库镜像、主题安装结果、SQLite 状态和成功配置记录。容器替换时应复用数据卷。进程内 HTML 缓存不会持久化，重新启动后按需重建。

镜像内置 HEALTHCHECK，通过就绪接口判断健康。首次同步仓库和安装主题可能需要时间，启动宽限期为 120 秒。

## 验证命令

```sh
npm run docker:verify
```

默认验证会：

1. 在镜像内运行 Git、SSH 和 tini，检查 CA bundle、React/Fastify/SQLite 以及开发工具缺席。
2. 使用镜像内的 Git 创建临时真实仓库，不依赖宿主机 Git。
3. 启动实际编译后的服务，验证 Git 同步、commit 读取、Tag 和 git grep。
4. 停止并删除验证容器及临时数据。

完整 Demo 验证需要先执行 `npm run demo:setup`：

```sh
npm run docker:test:demo
```

它会在 Linux host networking 下以 3110 端口启动临时容器，从真实 Gitea 和 Verdaccio 获取两个主题，检查文档页、OpenAPI 页、静态资源、搜索、浏览器 hydration 与高亮。默认本地 Demo 3000 保持运行，不被替换。可用 `--port` 指定其他验证端口，用 `--tag` 指定被测镜像。

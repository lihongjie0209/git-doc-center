# 发布应用包

源码项目默认分支将设为 `0.1.x`，`main` 保留。后续 `0.1.N` 在开发分支更新根 package.json 的 version，并同步 package-lock.json 顶层及 packages[""].version。workspace 当前版本独立管理。

在干净、已提交的 checkout 上安装构建依赖并执行：

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run package:release
npm run test:package
```

package:release 先构建，再生成 `.data/release/git-doc-center-$VERSION.tar.gz`，内含同名根目录。版本只读取根 manifest，要求固定合法 semver，不接受路径或命令行版本。源码清单来自 Git 的 tracked 及未忽略 untracked 文件，再限制为明确源码、示例、文档、测试、脚本和基础构建文件；编译产物只补充 dist 与 packages/theme-sdk/dist。未跟踪的新交付文件因此可在本地交接验证，CI 则从干净已提交 checkout 打包。

不复制整个工作目录；禁止符号链接（包括父目录）、.git、node_modules、.data、coverage、环境文件、npmrc、实际 bootstrap、account.json、常见私钥和日志。唯一 bootstrap 例外是版本控制的 examples/bootstrap.yaml 示例；不要在允许的源码/文档路径写入真实秘密。路径过滤不能识别任意文件内伪装的凭证，发布前仍需审查提交内容。

SHA256SUMS 中更新应用自己的条目，保留其他资产及校验条目。CI 另生成 `git-doc-center-$VERSION-docker-amd64.tar.gz`，并负责最终覆盖两个压缩包的 SHA256SUMS。test:package 定位应用条目验证 checksum，先检查 archive 路径与文件类型再解压，在独立临时目录执行生产 npm ci、启动编译服务，验证 health ready、manifest/lock 版本以及真实本地 Git fixture 文件读取。使用随机空闲端口并清理自己的进程和目录，不使用 demo 凭证或 3000 端口。

应用部署需 Node.js 24+、npm、Git、SSH 客户端和 CA：

```sh
sha256sum -c SHA256SUMS
tar -xzf git-doc-center-0.1.0.tar.gz
cd git-doc-center-0.1.0
npm ci --omit=dev --ignore-scripts --no-audit --no-fund
BOOTSTRAP_CONFIG=/absolute/path/bootstrap.yaml DATA_DIR=/absolute/path/runtime PORT=3001 node dist/apps/server/main.js
```

安装依赖需能访问配置的 npm registry。实际配置和秘密位于包外，示例见 examples/bootstrap.yaml。Docker 镜像自带依赖，导入和运行见 [Docker 文档](docker.md)。原生依赖与性能边界见 [首版说明](releases/0.1.0.md)。

由主 Agent 安排完整单元、集成与 Docker 检查；CI 全部通过后，打与根版本相同的 tag（如 `0.1.0`），由 Actions 自动发布 GitHub Release 资产。不要发布 npm 包；许可证需由项目所有者另行确定。本地打包或验证命令不会提交、打 tag、推送或操作 GitHub。

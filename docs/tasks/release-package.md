# release-package

状态：accepted；Herdr Agent：gdc-package；主Agent：gdc-lead。共享main，基线c4ae316，不切分支、不提交。

独占 package.json、package-lock.json、scripts/package-release.mjs、scripts/verify-release.mjs、docs/releases/0.1.0.md、docs/releasing.md；不要改workflow/其他源码。可以更新本任务。项目发布GitHub公共仓库与0.1.0首版；0.1.x后续开发。不要擅自选开源许可证，也不要发布NPM。

目标：设置root.version=0.1.0并同步lock（workspace现有0.1.0保留）；新增 `package:release`（build+打包）和 `test:package`（实际包验证）脚本。

应用包 `.data/release/git-doc-center-0.1.0.tar.gz`，解压为git-doc-center-0.1.0/，包含可读源码、dist编译服务、必要workspace产物、锁文件、README/示例/Dockerfile/运维文档。不能含.git、node_modules、.data、coverage、任何实际bootstrap/.env/.npmrc/私钥、测试运行凭证和日志。使用Git文件清单加显式编译产物，不盲目复制整个目录；若包含未跟踪但未忽略的新交付文件，要严格排除秘密/符号链接路径，报告策略。CI在干净已提交checkout打包。生成SHA256SUMS（用于发布文件校验）。根版本必须合法固定semver，不接受用户任意路径/未校验版本。

验证脚本必须验证checksum、archive路径和秘密排除，解包到独立临时路径，`npm ci --omit=dev --ignore-scripts --no-audit --no-fund`，使用独立配置/数据/随机空闲端口实际启动 `node dist/apps/server/main.js`；验证health ready和0.1.0包版本，退出清理自己创建的子进程和临时目录，不干扰3000/Gitea/NPM。仅复制产物的测试不够。可以额外用真实Git fixture验证编译服务读文件（不需要依赖Gitea）。需要tar使用现有成熟库/原生tar，不引入未必要依赖。

CI Agent负责Docker镜像包 `.data/release/git-doc-center-$VERSION-docker-amd64.tar.gz` 以及覆盖两个压缩包的最终SHA256SUMS；因此你的脚本生成/验证应用包时不误删/覆盖既有镜像包，校验可定位应用自身条目。Release资产不打包node_modules，部署需Node24+与Git/SSH/CA及安装生产依赖；Docker镜像自带依赖。

首版release notes准确列出已有功能、私服Gitea/Verdaccio实测、资源限额/原生依赖/已知限制和后续0.1.x开发分支。不宣称全面性能提升。docs/releasing.md说明未来0.1.N版本更新root.version和锁、CI通过后打同名tag，由Actions自动发布；源项目默认分支将设0.1.x，main保留。

你只跑打包target验证；主Agent安排全量单元/集成/Docker和公开发布。交接在Herdr直接回复实际命令/结果/产物检查/限制；主Agent独立复验后接受并移除pane。

## 实施交接（待独立验收）

- 基线：c4ae3162c5a6d95155b866f35ecece0ed603ef04；未切分支、未提交、未操作 GitHub。
- 修改仅限本任务授权文件：package.json、package-lock.json、scripts/package-release.mjs、scripts/verify-release.mjs、docs/releases/0.1.0.md、docs/releasing.md 及本任务。
- 已执行 npm run package:release；构建成功，应用包包含 243 个文件、292 个 archive entries，约 236 KiB。产物位于 .data/release/git-doc-center-0.1.0.tar.gz 和 SHA256SUMS。
- 已执行 npm run test:package：应用 checksum、archive 安全检查、根及 lock 版本 0.1.0、独立生产 npm ci、编译服务 health ready 与真实 Git fixture 固定 commit 文件读取通过。最后定向验证端口 43993；子进程及临时目录已清理。
- 额外 Node assert 负向检查：路径穿越、绝对路径、秘密文件名、秘密 archive、符号链接 archive 均拒绝。git diff --check 与六个交付文件的 prettier --check 通过。
- 清单策略：Git tracked + 未忽略 untracked，再按源码/交付根路径及秘密路径过滤，补充 dist、SDK dist；拒绝任何符号链接或其父路径。examples/bootstrap.yaml 是明确示例例外。不能识别伪装在任意源码/文档正文中的凭证，需审查最终提交内容。
- health 现有接口没有应用版本字段；验证读取包内 manifest 和锁文件版本，不修改其他源码。随机端口探测与启动之间有系统级竞争窗口，发生占用会失败并清理，不回退到 3000。
- 未运行全量单元/集成、Docker、压测或公开发布；由主 Agent 排期。未新增依赖、未选择许可证、未发布 npm。镜像资产不删除，校验文件只替换应用同名条目。
- 建议独立验收：审查授权文件 diff，在最终源码上重跑 npm run package:release 与 npm run test:package；CI Agent 合并最终镜像校验清单后再验证应用条目。

## 主 Agent 独立验收

2026-11-27：accepted（本地交付验收）。独立审查授权文件，actionlint、全仓格式、类型与编译通过；248 单元测试、17 真实 Gitea/Verdaccio 集成测试、Docker Linux/amd64 构建和默认验证、两套真实 demo 主题的镜像浏览器验证通过。重跑应用 package:release/test:package，SHA256、安全路径、独立生产 npm ci、编译服务就绪及真实 Git 文件读取通过。实现纳入首次发布准备提交；GitHub 远程流水线与公开 Release 由主 Agent 后续执行，不以静态验收替代。

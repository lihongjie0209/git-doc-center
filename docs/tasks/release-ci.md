# release-ci

状态：accepted；Herdr Agent：gdc-ci；主 Agent：gdc-lead。共享 main，基线 c4ae316，不切分支、不提交。

独占 `.github/workflows/`（替换现有 test.yaml，避免重复流水线），以及 `docs/ci.md`。不要修改 package.json、打包脚本、Dockerfile 或其他任务文件。主Agent负责公共仓库创建、源码/历史审计、最终测试和Git refs推送。

目标：GitHub Actions 在 main / 0.1.x 的 push、PR 和 0.1.* tag 时自动验证、打包；tag 0.1.0 首次发版，后续开发默认0.1.x。使用 ubuntu-24.04、Node24、npm ci --ignore-scripts、format/typecheck/build/unit coverage门槛、真实Gitea/Verdaccio集成、Playwright Chromium、Docker镜像依赖/服务验证；可增加真实demo镜像回归（npm run demo:setup 与 docker:test:demo）。流水线同ref并发合并取消旧任务，timeout合理，失败保存coverage/受控日志并always清理CI自有infra，禁止上传整个.data或认证文件。

打包接口（另一Agent正在实现）：

- root.version=0.1.0；`npm run package:release` 编译并生成 `.data/release/git-doc-center-0.1.0.tar.gz` 与 `.data/release/SHA256SUMS`。
- `npm run test:package` 验证该应用包，生产依赖安装后实际启动编译服务，使用独立临时数据与端口。
- 你负责在CI构建/验证镜像后 docker tag git-doc-center:ci git-doc-center:$VERSION，docker save+gzip产出 `.data/release/git-doc-center-$VERSION-docker-amd64.tar.gz`，SHA256SUMS覆盖两个发布压缩包，避免将SHA文件自身加入。
- 分支/PR产物上传为Actions artifacts；tag验证通过才将两个压缩包和SHA256SUMS发布GitHub Release。tag名称必须等于root.version且为0.1.N，不能是v0.1.0；不自动推送tag。
- 本轮不发布NPM包或GHCR，只发布GitHub源码仓库与Release资产；镜像包为Linux/amd64，不声称多架构。

Release job只在push tag触发，needs验证通过，权限contents:write，其余job contents:read。checkout取固定SHA，不使用pull_request_target。gh使用GITHUB_TOKEN，不需要额外PAT。先创建draft/上传验证资产，再publish；已公开Release不可clobber，失败重跑可恢复draft。release notes首版读 `docs/releases/0.1.0.md`（另一Agent写），以后无文件可generate-notes。显式校验tag/HEAD/root.version，用户输入通过env引用，避免GitHub表达式直接拼shell。

依赖Actions从官方仓库当前版本固定完整commit SHA并注释版本；主Agent已查询latest：checkout v7.0.1、setup-node v7.1.0、upload-artifact v7.0.2、download-artifact v8.0.2，可自行核实README/支持runner。需要actionlint可下载官方binary到.data，禁止占用全套测试/本地3000服务。交接必须给出静态校验结果、权限/触发/发布策略和限制，不把未实际运行的GitHub流程称为已通过。主Agent会实际触发并验收，完成后移除pane。

## 主 Agent 独立验收

2026-11-27：accepted（本地交付验收）。独立审查授权文件，actionlint、全仓格式、类型与编译通过；248 单元测试、17 真实 Gitea/Verdaccio 集成测试、Docker Linux/amd64 构建和默认验证、两套真实 demo 主题的镜像浏览器验证通过。重跑应用 package:release/test:package，SHA256、安全路径、独立生产 npm ci、编译服务就绪及真实 Git 文件读取通过。实现纳入首次发布准备提交；GitHub 远程流水线与公开 Release 由主 Agent 后续执行，不以静态验收替代。

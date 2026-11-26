# CI 与 GitHub Release

`.github/workflows/release.yaml` 是唯一验证与发布流水线，替换旧 `test.yaml`。`main`、`0.1.x` 的 push 和以这两个分支为目标的 PR 自动验证、打包；`0.1.*` tag push 验证后发布。还支持手动 workflow_dispatch 验证指定 ref：分支只验证打包；标签仍须通过完整验证和版本检查才发布，供推送事件未触发时恢复。后续开发默认在 `0.1.x`，首版 tag 为 `0.1.0`，不使用 `v` 前缀。流水线不创建或推送 tag，也不发布 npm 包或 GHCR 镜像。

## 验证与产物

验证运行于 `ubuntu-24.04`，使用 Node 24、`npm ci --ignore-scripts`。依次检查格式、类型、编译、单测和 core/SDK 每文件 statements、branches、functions、lines 均至少 81% 的覆盖率。随后启动真实 Gitea/Verdaccio，安装 Playwright Chromium，执行集成测试，构建及验证 Linux/amd64 Docker 镜像，并通过 `demo:setup`、`docker:test:demo` 回归真实 demo 镜像。最后执行 `package:release`、`test:package`，验证生产依赖安装后的应用包启动。

只有所有步骤通过才上传 `release-assets` Actions artifact，保留 7 天，含：

- `git-doc-center-$VERSION.tar.gz`：编译后的应用包。
- `git-doc-center-$VERSION-docker-amd64.tar.gz`：经验证的 `git-doc-center:ci` 重标为 `git-doc-center:$VERSION` 后，通过 `docker save | gzip` 导出。
- `SHA256SUMS`：只包含上述两个压缩包的 SHA-256，不包含校验文件本身。

下载解压 artifact 后，可运行 `sha256sum --check SHA256SUMS`，再用 `docker load < git-doc-center-0.1.0-docker-amd64.tar.gz` 导入镜像。应用包使用方法见对应 Release notes。镜像仅支持 Linux/amd64，不代表已验证多架构。

## 发布策略与恢复

只有 push tag 或手动选择 tag 的事件能进入 Release job，且必须依赖整个验证 job 成功。两个 job 都校验 checkout HEAD 等于事件 SHA；tag 还必须精确等于根 `package.json` 的 version，版本必须符合 `0.1.N`（N 为无多余前导零的非负整数），并且 tag 解引用提交必须等于事件 SHA。tag 过滤器允许的非法版本也会在这里被拒绝。

Release job 下载本次运行的已验证资产，再次校验两项校验和与文件名。使用默认 `GITHUB_TOKEN` 创建 draft；如果 `docs/releases/$VERSION.md` 存在则作为 notes，后续版本没有对应文件时使用 GitHub 自动生成 notes。资产上传后，重新下载 draft 的三个文件并验证，再公开 Release。

失败重跑可恢复同 tag 的 draft，并覆盖 draft 中同名资产。已公开的 Release 一律拒绝覆盖，包括已成功发布后的重跑；修改内容应使用新版本和新 tag。失败发生在 draft 创建后时可能保留 draft，供排查及重跑。草稿中人工加入的其他资产不由流水线管理，因此恢复前应由维护者检查。仓库必须允许 Actions 使用 `contents:write`，但不需要额外 PAT。

## 权限、安全与运行边界

默认权限仅 `contents:read`，只有 Release job 具有 `contents:write`。checkout 固定事件 SHA、不保留 Git 凭证；不使用 `pull_request_target`。GitHub 事件输入经环境变量进入 shell，并在使用时引用和校验。所有 Actions 均固定官方仓库完整提交 SHA，并在旁边标注版本。

同 workflow、同 ref 的运行自动取消旧任务。验证 timeout 为 45 分钟，发布为 15 分钟。取消或 runner 丢失等极端情况下，`always()` 清理并非绝对保证；正常成功或失败路径都会清理 CI 自有的 Compose 项目与卷，项目名包含 run ID 和 attempt，不操作本地 demo 服务。

失败时保留 coverage 和受控的 Compose 服务状态 JSON（7 天）。不上传原始容器日志、整个 `.data`、demo 账号、npmrc、bootstrap 或其他认证文件。Actions artifact 仅对明确列出的发布包路径启用隐藏路径上传；打包脚本负责保证应用归档不包含本地敏感数据。控制台测试输出仍需避免打印凭证，主 Agent 的源码与历史安全审计负责最终确认。

## 维护与验收

更新 Actions 时，从官方仓库核实版本、完整提交 SHA 和 runner 兼容性，再更新工作流中的固定值。当前使用 checkout v7.0.1、setup-node v7.1.0、upload-artifact v7.0.2、download-artifact v8.0.2。

本地可用 `npx --no-install prettier --check .github/workflows/release.yaml docs/ci.md` 和官方 `actionlint` 静态检查。静态通过不代表真实 GitHub Actions、Release API、runner 网络或 Docker 集成已通过。首次上线由主 Agent 在获准的仓库上触发分支/PR 验证，检查三项产物，再以受授权的 `0.1.0` tag 验证 draft 上传、下载校验和公开发布。创建远程仓库、推送 refs、真实发布和最终验收均由主 Agent 执行。

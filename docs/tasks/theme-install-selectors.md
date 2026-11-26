# theme-install-selectors

状态：accepted；Herdr Agent：gdc-install；主 Agent：gdc-lead。共享 main 工作树，基线 `6e2b1e5`；不切分支、不提交。

你独占：`packages/core/src/themes.ts`、`tests/unit/themes.test.ts`、`tests/integration/theme-versions.test.ts`。不要编辑config/platform/state、公共SDK、依赖文件和其他任务测试。主Agent负责平台整合，gdc-selector负责版本解析模块及依赖。

模块契约：`theme-version.ts` 将导出 `resolveThemeVersion(theme:{package,version,registry?},npmUserConfig?):Promise<string>` 以及 exactThemeVersion/isThemeVersionSelector。实现 `ThemeManager.resolveVersion(theme):Promise<string>` 委托该函数。

`ThemeManager.install(theme)` 本身也支持selector：先解析为精确版本，再按精确版本构造制品hash、package.json依赖及npm安装。固定版本应无额外view查询。缓存/新安装都校验实际 package.json 的 name/version 与预期吻合，验证manifest/入口；防止 latest 字符串目录永久命中旧版。兼容已有旧artifact.json（原本只有package、manifest），可通过已安装package.json核实身份。ThemeArtifact可以新增可选`version?:string`、`package?:string`；真实返回值提供实际版本信息。记录精确版本，保留禁用scripts、React版本固定、临时目录清理、并发同制品安装的原子逻辑。

真实集成使用现有 Verdaccio 独立用户与唯一 @docs-test 私有主题，不读取demo账号、不重置registry。覆盖直接manager标签/范围安装，标签变动生成不同artifact且旧制品仍可用、认证查询。另可验证下面平台契约（主Agent正在实现，先按此编写，等待接口就绪再跑）：

- `Release.themeVersions:Record<siteId,string>`，Workspace.config保留用户原始selector。
- 每次Platform.refresh在发布ID比较前重新resolve移动selector，配置/Git refs不变但latest变化也会激活新版本。
- 同一目标版本不重启、不换发布ID。
- 无匹配/查询失败/新主题manifest或预渲染失败，refresh=false且保持旧发布。
- rollback从历史精确themeVersions恢复，不重新查询当前tag；正常后续refresh仍遵循selector（若想持久固定版本需改配置）。

可用一个无仓库、server-only小主题测试Platform避免Git开销；主题依赖React由ThemeManager注入。每次发布包使用 --ignore-scripts、独立npmrc0600并清理本地凭证。主Agent会统一跑全量集成/镜像；你仅跑自己的targeted tests。模块覆盖四项>=81%。交接直接回复Herdr，主Agent验收后将按用户要求关闭pane。

## 主 Agent 验收

- 已审查代码并通过 Herdr 反馈修订：包名校验不允许固定版本绕过；安装身份使用规范化版本比较；范围、预发布、标签下移和 build metadata 均有回归。
- 最终 typecheck、248 个单元测试、17 个真实集成测试、格式检查通过；核心行覆盖率 98.96%，各文件四项均达到 81% 门槛。
- Docker 编译后服务验证了私服 latest/range 查询与认证，并通过原有站点、Git/NPM 资源及浏览器交互回归。
- 子 Agent 已确认 accepted 和交接完成；按用户要求关闭对应 Herdr pane。
- 实现提交：`e5b9895ccfe8c433fcb509303b9a98895ef286c4`。

# theme-selectors

状态：accepted；Herdr Agent：gdc-selector；主 Agent：gdc-lead。共享 main 工作树，基线 `6e2b1e5`；不切分支、不提交。

你独占：`packages/core/src/theme-version.ts`、`tests/unit/theme-version.test.ts`、`package.json`、`package-lock.json`（生产依赖 npm-package-arg / semver 及必要 dev 类型）。不要编辑 config、themes、platform、其他任务文件。主Agent负责配置/刷新/版本锁/回滚整合。

实现标准 npm registry 版本选择器，不手写 semver：精确版本、dist-tag（latest/beta/next/自定义标签）、^/~、比较范围、||、x/*、部分版本、显式预发布范围。使用 npm-package-arg / semver 的标准语义，拒绝 git/url/file/alias/workspace 协议和空字符串。参考官方 https://docs.npmjs.com/cli/v11/using-npm/package-spec/ 与 https://github.com/npm/node-semver。

导出契约：

```ts
export interface ThemeVersionSpec {
  package: string;
  version: string;
  registry?: string;
}
export function isThemeVersionSelector(value: string): boolean;
export function exactThemeVersion(value: string): string | undefined;
export async function resolveThemeVersion(
  theme: ThemeVersionSpec,
  npmUserConfig?: string,
): Promise<string>;
```

精确版本（包括标准 npm 可归一的 v 前缀等）直接返回规范版本，不要求联网，保留已有制品离线复用。移动 tag/range 每次调用都通过原生 npm CLI 查询最新metadata；推荐 execFile npm view `${package}@${selector}` version --json --prefer-online，继承registry/npmUserConfig配置以支持私服和scope认证。根据输出和semver挑选最大合法匹配版本，不要依赖数组顺序；预发布行为遵循npm/semver。不要缓存移动标签的解析结果；不要输出实际认证值或原始npm错误详情。超时、无匹配、非法/畸形结果均受控失败。

单测覆盖固定版本不执行命令、所有selector类型、非法来源拒绝、预发布和tag的差异、数组择优、registry/userconfig参数、失败和stderr脱敏。核心每文件四项覆盖率均>=81%。只运行自己的targeted tests，主Agent安排全套检查。主Agent和另一个Agent会立即引用上述模块导出，短暂不存在不需修改他人文件。

完成在 Herdr直接交接结果、接口、依赖、实测命令、限制；等待主Agent验收，确认后按用户要求移除pane。不创建更多子Agent。

## 主 Agent 验收

- 已审查代码并通过 Herdr 反馈修订：包名校验不允许固定版本绕过；安装身份使用规范化版本比较；范围、预发布、标签下移和 build metadata 均有回归。
- 最终 typecheck、248 个单元测试、17 个真实集成测试、格式检查通过；核心行覆盖率 98.96%，各文件四项均达到 81% 门槛。
- Docker 编译后服务验证了私服 latest/range 查询与认证，并通过原有站点、Git/NPM 资源及浏览器交互回归。
- 子 Agent 已确认 accepted 和交接完成；按用户要求关闭对应 Herdr pane。
- 实现提交：`e5b9895ccfe8c433fcb509303b9a98895ef286c4`。

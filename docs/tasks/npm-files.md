# npm-files

状态：accepted；负责人：Herdr `gdc-npm`；主 Agent：`gdc-lead`。基线 `4f9c3bd`，共享 main 工作树，不切分支、不提交。

## 目标与契约

UNPKG 风格文件服务：按全局 registry 唯一 ID、包名（含 scope）、精确版本、完整包内路径下载文件，支持公共/私有 NPM。主 Agent负责 API注册、SDK与子进程 RPC 整合。

你独占：`packages/core/src/npm-files.ts`、`tests/unit/npm-files.test.ts`、`tests/integration/npm-files.test.ts`、`docs/npm-files.md`、`package.json`/`package-lock.json`（仅本功能所需生产依赖，可安装成熟 tar 处理库）。可更新本任务记录。不要编辑 config/server/SDK/platform/runtime、其他任务文件，不重置 Verdaccio、不打印凭证。

主 Agent新增：`WorkspaceConfig.npmRegistries?:Record<string,{url:string;credentialRef?:string}>`。credentials 类型维持 string token 或 {username,password}；凭证在本地 bootstrap，远程仅引用 ID。

实现 `new NpmFileService(config:WorkspaceConfig,credentials:BootstrapConfig['credentials'],root:string)`：

- `.list():Array<{id:string;url:string}>`（不返回 credentialRef/token）
- `.readFile(registryId:string,packageName:string,version:string,path:string):Promise<ResourceFile>`
  `ResourceFile` 由主 Agent写 core/resource-file.ts：`{bytes:Buffer;contentType:string;filename:string;etag?:string}`。
  HTTP路径 `/api/npm/:registryId/files/:packageName/:version/*`，scope包名作为单参数 encodeURIComponent 编码，例如 %40scope%2Fname。SDK由主 Agent实现 fileUrl/readText/readBytes。

版本仅支持精确 semver，先不支持 latest/range；同版本包需缓存/并发合并，包含 registry身份，不能跨私服/凭证复用。合理约束压缩包大小、展开大小、文件大小、条目数、缓存容量和并发；解释采用的限额。使用成熟 tar 库避免手写不完整 tar 解析。防止路径穿越/编码绕过、absolute/反斜杠/点段、符号/硬链接和压缩炸弹；不得执行包脚本。核验完整性（metadata integrity 或 shasum）。metadata tarball指向CDN可能跨origin，认证不得泄露；禁止HTTPS降级，不接受用户任意上游URL。附件响应默认安全下载，由主 Agent处理Content-Disposition。

真实集成用现有 Verdaccio注册自己的唯一用户/包，发布至少两个版本与scope包，验证私有token/basic读取、文件二进制保真/不存在/非法路径/缓存/版本隔离。不要用 .data/demo 账号。单测覆盖错误、限额、认证与遍历；模块四项覆盖均>=81%。优先 targeted tests，不并行跑全量集成/Docker/k6。最后 Herdr直接交接文件、依赖、契约、实测命令、限制和验收建议。

## npm-files 实现交接（待主 Agent 验收）

- 独占文件已完成：core/npm-files.ts、unit/integration npm-files tests、docs/npm-files.md；package.json/lock 只新增生产 tar ^7.5.23 依赖树。未切分支或提交。
- 单测 40/40；npm-files.ts statements/functions/lines 100%，branches 97.34%，独立报告 `.data/npm-files-coverage`。
- 真实 Verdaccio 3/3：唯一用户、公共包两个版本、@docs-test 私有 scope；token/basic、匿名拒绝、二进制、缺失、非法路径、缓存/并发合并和版本隔离。npm run typecheck 与本任务四文件 Prettier 检查通过。
- 有界内存缓存，root 参数保留但不落盘；无 TTL，按 npm 精确版本不可变约定。固定限额、原始路径百分号限制、底层异常统一处理事项见 docs/npm-files.md。
- 最初真实测试使用不受保护的 scope 导致预期 401 实得 200；已改为现有 @docs-test 私有规则并重新完整通过；未修改 Verdaccio 配置或数据。
- 路由/SDK/RPC 由主 Agent 验收整合；最终状态由主 Agent 独立审查决定。

### 上游错误归一化修订

- 服务 load 边界统一捕获 fetch/body/URL/tar 等原始失败：保留已有数值 statusCode，其余转受控 502，Abort/Timeout 和常见底层超时代码转 504；不依赖 HTTP 入口处理。
- 增补 10 项定向案例，单测 50/50 通过；语句/函数/行 100%，分支 96.92%；npm run typecheck 通过。此前真实集成 3/3，本次纯错误处理修订未重复运行共享服务集成。

## 主 Agent 验收与交接确认

- 已独立审查实现与接口，审查意见已通过 Herdr 回传并修订。
- 最终单元测试 163 项、真实 Gitea/Verdaccio 集成测试 13 项通过；核心行覆盖率 98.79%，每文件四项覆盖率仍达到 81% 门槛。
- 双域名不同路径的浏览器导航、SSR/客户端 SDK、私库认证和二进制下载由整合测试覆盖。
- 子 Agent 已回复确认 accepted；按用户要求关闭了本任务的 Herdr pane，未影响主会话与演示服务。
- 实现提交：`100f839b4573cad7e8a611f55f0b810bebe3bc87`。

最终镜像验证：Git/SSH/CA 与生产依赖、两个真实主题、Release 元数据/附件、私有 NPM 单文件下载、浏览器 hydration 与搜索高亮全部通过。

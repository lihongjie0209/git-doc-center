# git-releases

状态：accepted；负责人：Herdr `gdc-releases`；主 Agent：`gdc-lead`。基线 `4f9c3bd`，共享 main 工作树，不切分支、不提交。

## 目标与契约

提供指定全局 Git 仓库 ID 的 Release 列表、按 tag 获取详情、按 asset ID 下载附件，兼容 GitHub/GitLab/Gitea。主 Agent负责 API 注册、SDK 公共类型/客户端、子进程 RPC 与主题服务端 SDK 整合。

你独占：`packages/core/src/releases.ts`、`tests/unit/releases.test.ts`、`tests/integration/releases.test.ts`、`docs/releases.md`。可更新本任务记录；不修改 config、server、SDK、git.ts、platform、runtime、依赖文件及其他任务的文件。不得打印 .data 的实际凭证，不重置共享 Gitea。

主 Agent提供 config：原 `repositories[id]` 新增 `apiUrl?:string`（HTTP(S) API base，供自建 GitLab/GitHub Enterprise/Gitea覆盖），原 provider/url/webUrl/credentialRef 不变。构造函数 `new ReleaseService(config:WorkspaceConfig,credentials:BootstrapConfig['credentials'])`。

必须实现：

- `.list(repositoryId:string, options?:{page?:number;perPage?:number}):Promise<ReleasePage>`
- `.get(repositoryId:string,tag:string):Promise<GitRelease>`
- `.download(repositoryId:string,tag:string,assetId:string):Promise<ResourceFile>`

公共类型主 Agent会写入 theme-sdk/index.ts：
`ReleaseAsset {id:string;name:string;size:number;contentType?:string;downloadUrl:string}`
`GitRelease {id:string;tagName:string;name:string;body:string;draft:boolean;prerelease:boolean;createdAt:string;publishedAt?:string;htmlUrl:string;assets:ReleaseAsset[]}`
`ReleasePage {items:GitRelease[];page:number;perPage:number;hasNext:boolean}`。
`ResourceFile` 主 Agent写入 core/resource-file.ts：`{bytes:Buffer;contentType:string;filename:string;etag?:string}`。

HTTP 约定 `/api/repositories/:id/releases?page=&perPage=`、`/api/repositories/:id/releases/:tag`、`/api/repositories/:id/releases/:tag/assets/:assetId`，tag/ID 由 encodeURIComponent 编码。asset.downloadUrl 返回同源平台代理路径，不泄露凭证。

正确处理 provider API路径、GitLab项目嵌套路径编码、分页、tag 与 ID区别、附件内容的二进制保真、私库 token/basic 认证、合理上游超时和下载大小限制、失败 statusCode（400/404/502/504等）。不得接受任意下载 URL 作为外部参数；跟随 provider 附件 URL/重定向时严格处理认证，避免跨 origin 传播凭证、HTTPS降级。文件不当作可执行页面内联。

单测 mock HTTP覆盖三 provider，真实集成用现有 Gitea 创建自己的唯一用户、仓库、release 和附件，验证私有认证、列表/详情/文件；不要用 .data/demo 账号。模块每文件覆盖四项均至少81%。优先 targeted tests，不并行跑现有全部集成、Docker、k6。最后通过 Herdr 直接交接文件、契约、测试结果、限制和需验收事项。

## 主 Agent 验收与交接确认

- 已独立审查实现与接口，审查意见已通过 Herdr 回传并修订。
- 最终单元测试 163 项、真实 Gitea/Verdaccio 集成测试 13 项通过；核心行覆盖率 98.79%，每文件四项覆盖率仍达到 81% 门槛。
- 双域名不同路径的浏览器导航、SSR/客户端 SDK、私库认证和二进制下载由整合测试覆盖。
- 子 Agent 已回复确认 accepted；按用户要求关闭了本任务的 Herdr pane，未影响主会话与演示服务。
- 实现提交：`100f839b4573cad7e8a611f55f0b810bebe3bc87`。

最终镜像验证：Git/SSH/CA 与生产依赖、两个真实主题、Release 元数据/附件、私有 NPM 单文件下载、浏览器 hydration 与搜索高亮全部通过。

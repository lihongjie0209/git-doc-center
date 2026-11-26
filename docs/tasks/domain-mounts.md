# domain-mounts

状态：accepted；负责人：Herdr `gdc-domains`；主 Agent：`gdc-lead`。基线 `4f9c3bd`，共享 main 工作树，不切分支、不提交。

## 目标与契约

同站点在 `docs.a.com/`、`www.b.cn/help/docs` 挂载；域名后缀指的是路径。配置 `site.bindings?: Array<{domain:string; basePath:string}>`，无 bindings 沿用旧 basePath 默认路由。精确域名匹配，不实现 wildcard。主 Agent负责配置 schema、SDK、运行时和共享 server 入口。

你独占：`packages/core/src/domains.ts`、`packages/core/src/site-pages.ts`、`tests/unit/domains.test.ts`、`tests/unit/site-pages.test.ts`、`docs/domain-mounts.md`。可以更新此任务记录，不修改其他文件。中断草稿在 `wip/domain-routing`，仅可 `git show` 参考，不切换分支。

需要导出：

- `normalizeDomain(value:string):string`：ASCII/IDNA、小写、允许尾点归一；拒绝 scheme/port/path/通配符等。
- `requestHostname(host:string|undefined):string`：Host 规范化，忽略端口，不信任 X-Forwarded-Host；无效返回空字符串。
- `resolveMount(sites:WorkspaceConfig['sites'],hostname:string,path:string):{siteId:string;basePath:string}|undefined`：精确 host 绑定优先于默认站点；各组最长路径、段边界匹配。
- `resolveSiteInfos(sites,hostname,active?:{siteId:string;basePath:string}): SiteInfo[]`：完整站点元信息保留 bindings，当前站点 basePath 为实际匹配值；其他站点优先选择同 hostname 上的绑定，否则首绑定/旧 basePath。
- `registerSitePages(server:FastifyInstance,platform:Platform):void`：将当前 server.ts 的 GET /*、PageCache、HtmlResponse 迁移到此文件；不要编辑 server.ts，主 Agent移除旧 handler 并调用它。缓存键含 release/site/host/实际挂载路径/full URL。

主 Agent 将进程池 `.render(siteId,config,registry,path,url,artifact,context?)` 最后参数实现为 `{hostname?:string;basePath?:string}`。匹配后相对 path 去掉实际挂载前缀、url 保留原始 URL、context 传当前 hostname/basePath。主题 SDK request.hostname + context.site.basePath 会由主 Agent桥接。

测试要覆盖多域名不同路径、同域名多站点最长路由、重复/非法 host、未知域名、fallback、路径边界、缓存隔离、调用运行时实际上下文、资源链接仍使用平台根路径。优先针对性单测，不并行跑全套集成/压测。模块覆盖门槛每文件四项 81%。最后在 Herdr 直接回复完整交接（文件、接口、实测命令、限制、待主 Agent验收）。功能实现后不要自行启动额外子 Agent。

## 主 Agent 验收与交接确认

- 已独立审查实现与接口，审查意见已通过 Herdr 回传并修订。
- 最终单元测试 163 项、真实 Gitea/Verdaccio 集成测试 13 项通过；核心行覆盖率 98.79%，每文件四项覆盖率仍达到 81% 门槛。
- 双域名不同路径的浏览器导航、SSR/客户端 SDK、私库认证和二进制下载由整合测试覆盖。
- 子 Agent 已回复确认 accepted；按用户要求关闭了本任务的 Herdr pane，未影响主会话与演示服务。
- 实现提交：`100f839b4573cad7e8a611f55f0b810bebe3bc87`。

最终镜像验证：Git/SSH/CA 与生产依赖、两个真实主题、Release 元数据/附件、私有 NPM 单文件下载、浏览器 hydration 与搜索高亮全部通过。

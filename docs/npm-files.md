# NPM 包文件服务

`NpmFileService(config, credentials, root)` 使用 `WorkspaceConfig.npmRegistries` 中的全局 registry ID。`list()` 只返回 ID 和 URL；`readFile(id, packageName, exactVersion, path)` 返回 `ResourceFile`（Buffer、内容类型、文件名、SHA-256 ETag）。`root` 保留统一服务构造接口；当前实现采用有界内存缓存，不在磁盘写入或执行包内容。

```yaml
npmRegistries:
  public:
    url: https://registry.npmjs.org
  internal:
    url: https://registry.example.com
    credentialRef: internal-npm
```

凭证仅由本地 bootstrap 提供：string 为 Bearer token，`{username,password}` 为 Basic 认证。远程配置只引用 credentialRef，缺失凭证立即失败。实例复制配置和凭证；缓存不跨实例、registry ID 或凭证共享。主服务负责在配置/凭证变化后重建服务实例。

HTTP 接口由资源路由整合：`/api/npm/:registryId/files/:packageName/:version/*`，其中包名（含 scope）必须整体 `encodeURIComponent`，例如 `encodeURIComponent('@scope/name')` 得到 `%40scope%2Fname`。文件路径按原始相对路径传给服务，HTTP 层只解码一次。仅支持精确 semver（包括 prerelease/build），不支持 tags、latest 和范围。

服务拒绝绝对路径、盘符、反斜杠、控制字符、空段、点段及任何 `%`；因此字面含百分号的合法包文件名也不提供下载。归档必须为 gzip tar，使用生产依赖 `tar` 严格解析；条目只允许 `package/` 下的普通文件与目录，拒绝符号链接、硬链接、设备和其他特殊条目、重复文件。检查整个归档后才提供文件。不会运行 install 或其他生命周期脚本。

metadata 必须匹配请求的包名及精确版本。下载后先校验 metadata 的 SRI integrity（支持 SHA-512/384/256，选最强算法），没有 integrity 时校验 SHA-1 shasum；缺少摘要或校验失败即拒绝。摘要证明与 registry metadata 一致，不是包作者签名。tarball URL 只来源于可信配置 registry 返回的 metadata，调用者不能传入下载 URL。允许 metadata 指向 CDN；只向配置 registry 的同 origin 请求附带认证，跨 origin 不传认证。每次请求以及重定向均拒绝 URL 用户信息、非 HTTP(S)、fragment 和 HTTPS 降级，最多跟随 5 次重定向，每次请求 30 秒超时。

每实例固定资源限额：

| 项目                          | 限额                                  |
| ----------------------------- | ------------------------------------- |
| metadata / tar 扩展头         | 2 MiB                                 |
| 压缩 tarball                  | 32 MiB                                |
| 解压 tar 数据（包括头与填充） | 64 MiB                                |
| 单文件                        | 32 MiB                                |
| 可见归档文件/目录条目         | 10,000                                |
| 缓存                          | 32 个包，文件总字节 128 MiB，LRU 淘汰 |
| 不同包的并发下载              | 4；超额立即返回 503                   |

同 registry/package/version 的并发请求合并为一次下载，失败后可重试；缓存键包含 registry ID。文件返回 Buffer 副本，防止调用者污染缓存。缓存无 TTL；采用 npm 精确版本不可变的约定，重建实例可刷新被上游覆盖的版本。缓存容量按文件字节计量，Map、路径、Buffer 和下载/解压临时内存另有开销；最多四个有界归档同时处理，不承诺上述容量等于进程峰值 RSS。

输入非法返回带 `statusCode=400` 的 Error，registry/版本/文件缺失为 404，并发满或凭证缺失为 503，上游失败/完整性或安全校验失败一般为 502；fetch、body 读取、URL 解析及 tar 库等上游异常在服务内部统一转为受控 502；TimeoutError、AbortError 及常见底层超时代码（包括 cause 中的错误）转为 504。已有数值 statusCode 的错误原样保留。HTTP 与主题 SDK 使用相同错误契约，通用错误消息不暴露底层 URL 或网络细节。附件路由负责安全 Content-Disposition、nosniff、sandbox 与私有缓存头。

针对性验证：

```sh
npx vitest run tests/unit/npm-files.test.ts --coverage --coverage.include=packages/core/src/npm-files.ts --coverage.reportsDirectory=.data/npm-files-coverage
npx vitest run tests/integration/npm-files.test.ts
npm run typecheck
```

真实集成使用已运行 Verdaccio（默认 `http://127.0.0.1:14873`，可通过 `NPM_REGISTRY` 覆盖），每次注册唯一用户并发布唯一公共包两个版本和 `@docs-test` 私有 scope 包。凭证仅写入忽略目录 `.data/npm-files-integration-*` 的权限 0600 npmrc，测试结束删除，不读取 demo 账号或清理共享 registry 数据。测试发布的唯一包和用户保留于 Verdaccio。

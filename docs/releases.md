# Git Release 资源

`ReleaseService(config, credentials)` 使用全局 repository ID 读取 GitHub、GitLab 或 Gitea Release，不依赖本地 Git checkout。API 注册与 SDK 调用由平台统一接入。

- `list(repositoryId, {page?, perPage?})`：默认第 1 页、每页 20 条，允许每页 1–100 条。优先采用上游 Link / X-Next-Page；无分页头时，满页表示可能有下一页。
- `get(repositoryId, tag)`：按 tag（而非 release ID）查询，支持包含 `/` 的 tag。
- `download(repositoryId, tag, assetId)`：先查询指定 release 的附件，再按附件 ID 下载，返回 Buffer、固定 `application/octet-stream`、净化后的文件名和可选 ETag。

附件的 `downloadUrl` 为同源 `/api/repositories/:id/releases/:tag/assets/:assetId`，各参数经过 URI 编码。HTTP 层应使用 attachment Content-Disposition，不能将附件作为可执行页面内联。GitLab 仅映射 release assets.links；自动生成的 source archives 不具备稳定附件 ID，不列入附件。

仓库配置 `provider`、`url`、可选 `webUrl`、`apiUrl`、`credentialRef`。非 HTTP Git URL 需要 HTTP(S) `webUrl`；`apiUrl` 是完整 API base，例如 GitHub Enterprise 的 `https://host/api/v3`、GitLab 的 `https://host/api/v4`、Gitea 的 `https://host/api/v1`。未指定时使用 provider 默认 API 路径；GitLab 项目完整嵌套路径整体编码。

自建服务部署在 URL 子路径时，请配置带安装前缀的 `apiUrl`。API base 路径以 `/api/vN`（允许尾斜杠）结尾时，会从仓库 web 路径去掉匹配的完整安装前缀。例如 `webUrl=https://host/gitlab/group/repo` 配合 `apiUrl=https://host/gitlab/api/v4`，GitLab 项目参数为 `group%2Frepo`；同样支持 Gitea `/gitea/api/v1` 和 GitHub Enterprise `/prefix/api/v3`。前缀仅按完整路径段匹配；非标准自定义 API base 不推导或剥离安装前缀。

凭证字符串使用 GitHub Bearer、GitLab PRIVATE-TOKEN 或 Gitea token；用户名/密码使用 Basic。只向 API origin 发送凭证，跨 origin 下载及重定向不携带凭证；拒绝 HTTPS 降级、URL 内嵌凭证和非 HTTP(S) URL。外部调用方只能指定附件 ID，不能直接提供下载 URL。Provider 元数据与附件每次请求限制为 32 MiB、15 秒，最多处理 5 次重定向。

错误带 `statusCode`：无效参数 400、仓库/release/附件不存在 404、上游认证/连接/格式/大小/重定向失败 502、超时 504。错误内容不包含上游响应或凭证。

定向验证：

```sh
npx vitest run tests/unit/releases.test.ts --coverage --coverage.include=packages/core/src/releases.ts
npx vitest run tests/integration/releases.test.ts
```

真实集成依赖已运行的 `infra/compose.yaml` Gitea（默认 `http://127.0.0.1:13000`，可设 `GITEA_URL`）。测试自行创建唯一用户、私库、release、二进制附件和受限 token，并在 finally 删除私库与用户，不读取 demo 凭证，不重置共享数据。

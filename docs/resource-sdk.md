# 全局资源目录与 SDK

`repositories` 与 `npmRegistries` 是全局目录，各自使用稳定、唯一的 ID。主题不需要知道凭证，也不限定只能访问一个仓库。站点通过 bindings 独立选择域名和挂载路径；资源 API 继续位于每个域名的根路径 `/api/...`。

```yaml
repositories:
  product:
    url: https://git.example.com/team/product.git
    provider: gitlab
    credentialRef: company-git
npmRegistries:
  attachments:
    url: https://npm.example.com/
    credentialRef: company-npm
sites:
  docs:
    title: 产品文档
    bindings:
      - domain: docs.a.com
        basePath: /
      - domain: www.b.cn
        basePath: /help/docs
    theme:
      package: "@company/docs-theme"
      version: 1.0.0
```

实际 token 或用户名/密码位于本地 bootstrap 的 credentials，远程 Workspace 只保存 credentialRef。NPM Registry 目录用于文件服务；既有 theme.registry + npmUserConfig 的主题安装流程继续兼容。

## HTTP 接口

| 接口                                                      | 用途                                              |
| --------------------------------------------------------- | ------------------------------------------------- |
| `GET /api/repositories/:id/releases?page=1&perPage=20`    | Release 分页列表，返回 items/page/perPage/hasNext |
| `GET /api/repositories/:id/releases/:tag`                 | 按 tag 获取详情与附件元信息                       |
| `GET /api/repositories/:id/releases/:tag/assets/:assetId` | 下载该 Release 的附件                             |
| `GET /api/npm/registries`                                 | 返回 Registry 的 ID、URL，不返回认证信息          |
| `GET /api/npm/:registryId/files/:packageName/:version/*`  | 下载指定包内的单个文件                            |

tag、packageName、ID 使用 encodeURIComponent；scoped 包名是一个编码参数，例如 `%40company%2Fattachments`。文件路径按段编码。SDK 提供 URL 构建方法，无需手动拼接。

Release 下载仅接受配置中的仓库 ID、tag、附件 ID；NPM 仅接受配置中的 Registry ID、包名、精确版本和包内路径，调用者不能传入任意下载 URL。附件默认使用 attachment、nosniff 和 sandbox 响应头。页面绑定不会改变全局仓库访问模型，也不是 API 权限隔离机制。

## 主题服务端 SDK

```ts
import { defineTheme } from "@git-doc-center/theme-sdk";

export default defineTheme({
  async load(request, context) {
    const releases = await context.repositories
      .get("product")
      .releases.list({ page: 1, perPage: 20 });
    const detail = await context.repositories
      .get("product")
      .releases.get("v1.0.0");
    const npm = context.npm.get("attachments");
    const metadata = JSON.parse(
      await npm.readText("@company/attachments", "1.0.0", "metadata.json"),
    );
    return {
      data: {
        releases,
        detail,
        metadata,
        fileUrl: npm.fileUrl(
          "@company/attachments",
          "1.0.0",
          "files/manual.pdf",
        ),
        basePath: context.site.basePath,
        hostname: request.hostname,
      },
    };
  },
  Page({ data }) {
    /* 使用主题自己的 React 页面 */ return null;
  },
});
```

其他方法：`releases.assetUrl(tag, assetId)`、`releases.readAsset(tag, assetId)`、`npm.readBytes(packageName, version, path)`、`context.npm.list()`。readBytes/readAsset 返回 Uint8Array，readText 使用 UTF-8 解码。

认证和下载服务运行在平台主进程。SSR 子进程通过关联到当前渲染请求的 IPC RPC 调用主进程，收到资源数据而非 token。候选发布在所有绑定上预渲染，主题在 load 中访问的资源也会参与发布验证。SDK 调用需 await，并受站点渲染总超时约束；较慢的附件下载可使用链接或客户端 SDK。

应用代码可从 core 导入 `createServerSDK(platform)`，使用同样的 repositories/npm 方法与 `sdk.sites.list()`。该工厂捕获当时的发布配置和 Git 快照；应在请求中创建，避免长期持有旧发布。主题的 context 自动对应当前渲染发布。

## 客户端 SDK

```ts
import { createClient } from "@git-doc-center/theme-sdk/client";
const sdk = createClient(); // 可传平台 base URL
const releases = await sdk.repositories.get("product").releases.list();
const release = await sdk.repositories.get("product").releases.get("v1.0.0");
const assetUrl = sdk.repositories
  .get("product")
  .releases.assetUrl("v1.0.0", release.assets[0].id);
const registries = await sdk.npm.list();
const npm = sdk.npm.get("attachments");
const fileUrl = npm.fileUrl(
  "@company/attachments",
  "1.0.0",
  "files/manual.pdf",
);
const content = await npm.readText(
  "@company/attachments",
  "1.0.0",
  "metadata.json",
);
```

客户端从同源平台接口读取数据，不直接向私服发送认证信息。`sdk.sites.list()` 返回可用于跨站导航的全部站点绑定信息。

## 缓存与限额

同一发布共用一个资源服务实例，HTTP 与 SSR 访问复用 NPM 包缓存和下载并发合并。配置或仓库发布版本更新后创建新实例，旧实例随旧发布请求排空而回收。NPM 缓存采用精确版本不可变约定，发布新文件应使用新版本。

Git Release 元信息实时读取 provider，不被 Git commit 固定。若主题将 Release 数据放入启用整页缓存的页面，数据新鲜度还受该站点 HTML TTL 约束；需要即时更新时使用客户端 SDK或关闭该页面的共享缓存。

Git Release 默认单次响应/附件上限 32 MiB；NPM 文件上限 32 MiB、包压缩/展开上限分别为 32/64 MiB。当前不提供 Range/断点续传、NPM dist-tag/range 解析，也不列出自动生成且没有附件 ID 的 Release 源码归档。完整限制与认证语义见 [Release](releases.md)、[NPM 文件](npm-files.md) 和 [域名挂载](domain-mounts.md)。

## 本地演示

`npm run demo:setup` 会注册 `demo` NPM Registry、发布主题包并创建 guide 的 v1.0.0 Release 附件。运行服务后：

- `/api/repositories/guide/releases`
- `/api/repositories/guide/releases/v1.0.0`
- `/api/npm/registries`

`.data/demo/resource-links.json` 只记录可访问的示例路径和精确包版本，不含凭证。不要打印或提交同目录下的实际 bootstrap、account 或 npmrc。

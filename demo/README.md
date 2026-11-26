# 两个独立 npm 主题的开发演示

本演示复用平台现有的 Git 仓库池、服务端/客户端 SDK、npm 安装、React SSR 与配置热更新。没有另建静态站点，也没有把呈现逻辑写入核心。

## 运行

```sh
npm ci
npm run demo
```

需要 Node.js 24+、Git、Docker Compose，以及第一次安装依赖和导入 GitHub 官方规范所需的网络连接。

- 文档首页：<http://localhost:3000/>
- 文档正文：<http://localhost:3000/guide/getting-started>
- OpenAPI 主题：<http://localhost:3000/openapi>
- 演示 Gitea：<http://localhost:13000/gitpress-demo>
- 演示 Verdaccio：<http://localhost:14873/>

`demo:setup` 启动本机基础设施、创建内容仓库、构建并发布两个主题包、生成私有配置仓库和本地启动配置。`demo:serve` 启动现有 SSR 应用。首次启动需要安装主题依赖，端口将在准备完成后监听。

运行后的资源保留，方便检查。`npm run infra:down` 会删除测试 Git/npm 容器和其中的数据；再次运行 `demo:setup` 可以从本地源重新创建。

## 演示一：VitePress 风格文档主题

源码：`themes/vitepress`，包名：`@docs-test/vitepress-react-theme`。

- `guide` 和 `api` 是两个不同的 Git 仓库。
- 每个仓库通过 `site.json` 声明目录，主题自由聚合成一个导航。
- Markdown、frontmatter、代码高亮和章节锚点由主题实现。
- 首屏通过服务端 SDK 加载；浏览器切换分支/Tag 时调用客户端 SDK，异步加载正文和元数据。
- 顶部搜索调用平台 `git grep` 接口，按各仓库的固定 commit 搜索正文；关键词在标题和片段中高亮，点击结果后在正文定位并高亮，可清除。
- 支持暗色模式、本页目录、编辑链接、上一页/下一页、代码复制及手机目录。

### 验证分支检索

在「快速开始」页面搜索 **星河灰度**：

1. `main` 分支可以搜到，也能在正文找到该内容。
2. 切到 `v1.0.0` 后，正文和检索结果都不包含该关键词。
3. 切到 `next` 后又能查到。
4. 刷新页面，URL 中的版本上下文会保留。

搜索是固定字符串匹配，没有中文分词、相关性排名或拼写纠错。查询受长度、单行输入、文件类型、并发数、超时和结果数量限制。未命中缓存的查询会扫描本地 Git 对象，应根据实际文档规模评估是否需要索引引擎。

## 演示二：OpenAPI 主题

源码：`themes/openapi`，包名：`@docs-test/openapi-react-theme`。

使用 [GitHub 官方 REST API OpenAPI 仓库](https://github.com/github/rest-api-description) 中的标准 JSON，**不是人工编造的接口列表**。导入文件保持原样，演示仓库同时保存：

- `openapi.json`：标准 OpenAPI 描述。
- `source.json`：上游 commit、路径、下载链接、接口及模型统计。
- `UPSTREAM-LICENSE.md`：上游许可证。

首次下载后固定上游 commit。当前导入数据约 14 MB，含 **1,281 个接口、46 个分组、1,016 个模型**；以实际页面和 `source.json` 为准。

主题提供接口分组、路径/方法搜索、参数输入、请求体、响应状态码、响应示例、Schema、cURL/JavaScript 示例、授权弹窗、浏览器请求调试、仓库版本切换与原始规范下载。接口筛选中的方法、标题、分组与路径均支持关键词高亮。

参数修改会同步更新请求示例。「发送请求」直接访问规范中的真实服务器，不经过平台代理。GitHub 公共读接口可匿名调用；鉴权、浏览器 CORS、网络和 API 速率限制仍由目标 API 决定。Token 只存在当前页内存中，不保存到 Git、服务端或浏览器存储。

### 读取 YAML 或其他标准规范

主题不依赖 GitHub 特有的数据模型。配置仓库与规范文件路径即可：

```yaml
sites:
  api-docs:
    title: API 文档
    basePath: /openapi
    theme:
      package: "@docs-test/openapi-react-theme"
      version: "0.1.0" # 替换为实际发布的版本
      registry: http://127.0.0.1:14873
    options:
      repositoryId: my-api
      specPath: openapi.yaml
```

支持 OpenAPI 3.0/3.1 的 JSON 或 YAML，以及文档内的 `$ref`、常见 `allOf`/`oneOf`/`anyOf` 示例生成。当前不自动获取外部文件/远程 `$ref`，不覆盖完整 Swagger UI 的所有扩展或所有 Schema 交互。界面中的品牌文案是演示用途，可在主题中定制。

### 大文件处理

服务端按 `commit + specPath` 缓存解析结果，缓存容量为两份规范。首屏仅包含接口目录和选中接口的解析结果，不发送 14 MB 的原始规范。接口切换使用带 `operation` 参数的 SSR URL，也可以直接分享给他人。只有主动下载原始规范时才获取完整文件。

## 主题作者从哪里开始

两个主题都采用相同的入口：

```text
src/
  server.ts   # load(request, context) -> 可序列化页面数据
  client.ts   # hydrateRoot：把首屏数据交给同一个 Page
  page.tsx    # React 组件和浏览器交互
  style.css   # 当前主题的样式
```

文档主题额外有 `markdown.ts`；API 主题额外有 `spec.ts`。这两个文件展示「解析和渲染由主题负责」的区别。

### 开发和构建

```sh
npm run theme:build -- themes/vitepress
npm run theme:build -- themes/openapi
```

构建工具生成 `server/`、`client/` 和 `theme.manifest.json`。主题依赖声明在自己的 `package.json` 中，React 使用兼容的 peerDependency。

### 发布并热更新

运行 `npm run demo:setup` 会为修改后的两个主题发布新的精确 npm 版本，并提交远程配置。若 SSR 服务正在运行，它会在下一次配置检查后热替换，无需重启。

演示生成的数据和凭证都放在忽略的 `.data/demo` 下。敏感的启动文件 `bootstrap.json` 和 npmrc 权限为 `0600`，不要将该目录提交到源码仓库。

## 验证

```sh
npm run typecheck
npm test
npx playwright install chromium
npm run demo:test
npm run demo:test:openapi
```

浏览器验证需要先运行 `demo:setup` 和 `demo:serve`，截图生成在 `demo/screenshots`。核心与 SDK 的逐文件覆盖率门槛继续保持 81%。

两个演示站已显式开启 300 秒的发布版本 HTML 缓存；用户的暗色模式、搜索弹窗和 Token 状态仍由浏览器单独管理。

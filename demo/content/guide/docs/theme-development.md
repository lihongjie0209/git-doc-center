# 主题开发

用 React，为团队构建独立的文档体验。

## 目录结构

```bash
my-theme/
├── package.json
└── src/
    ├── server.ts
    ├── client.ts
    ├── page.tsx
    └── style.css
```

## 服务端入口

`load` 只在服务端执行，通过上下文访问全局仓库。返回的数据必须可以被 JSON 序列化。

```typescript
export default {
  async load(request, context) {
    const snapshot = await context.repositories.get("guide").snapshot();
    return {
      data: { markdown: await snapshot.readText("README.md") },
      title: "我的文档",
    };
  },
  Page,
};
```

## 客户端入口

客户端读取首屏数据完成 hydration。版本切换、异步读取和全文搜索，通过客户端 SDK 请求平台接口。

```typescript
import { createClient } from "@git-doc-center/theme-sdk/client";
const repository = createClient().repositories.get("guide");
const snapshot = await repository.snapshot({ kind: "tag", name: "v1.0.0" });
const markdown = await snapshot.readText("docs/getting-started.md");
```

## 构建并发布

```bash
npm run theme:build -- themes/vitepress
npm publish --registry http://127.0.0.1:14873
```

主题的 Markdown 解析、代码高亮、布局和交互均在这个 npm 包内完成，平台核心无需了解具体的表现形式。

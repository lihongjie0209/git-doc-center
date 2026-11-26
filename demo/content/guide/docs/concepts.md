# 核心概念

三个独立的概念，让内容与界面保持清晰的边界。

## 全局仓库池

平台统一维护需要同步的仓库。所有主题都能读取全局仓库中的文件、分支、Tag 和提交信息，自由决定内容之间的关系。

## 不可变快照

分支会移动，但 commit 不会。一次读取先将分支解析到确定的 commit，再从该快照读取正文、导航和元数据。

```typescript
const repository = context.repositories.get("guide");
const snapshot = await repository.snapshot({
  kind: "branch",
  name: "main",
});
const markdown = await snapshot.readText("docs/getting-started.md");
```

## 独立主题

主题定义内容如何解析、页面如何组织，以及浏览器如何交互。平台负责 Git、npm 和 SSR 的基础运行能力。

## 站点与仓库

一个站点可以展示多个仓库，一个仓库也可以被多个站点使用。它们之间没有强制的一对一绑定。

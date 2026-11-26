# SDK 概览

相同的仓库模型，不同的运行边界。

## 服务端 SDK

主题的 load 函数通过 context 接收服务端 SDK，直接读取本地 Git 镜像。所有主题都能访问全局登记的仓库。

## 客户端 SDK

```typescript
import { createClient } from "@git-doc-center/theme-sdk/client";
const sdk = createClient();
const repositories = await sdk.repositories.list();
const sites = await sdk.sites.list();
```

## 两端的共同模型

仓库提供分支和 Tag，快照固定到 commit，再读取文件和 Git 元数据。浏览器只能调用标准 HTTP 接口，不会接触访问凭证或宿主文件系统。

## 能力列表

| 对象         | 能力                           |
| ------------ | ------------------------------ |
| repositories | 列举全局仓库，按 ID 访问       |
| repository   | 列举分支与 Tag，解析快照       |
| snapshot     | 读取正文、目录、元数据与资源   |
| search       | 在固定 commit 的文件正文中查找 |

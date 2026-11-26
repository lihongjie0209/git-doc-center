---
title: 快速开始
description: 只需几步，将 Git 仓库变成你的团队知识中心。
---

# 快速开始

只需几步，将 Git 仓库变成你的团队知识中心。保留熟悉的写作方式，为团队带来更好的阅读体验。

> **开始之前**
>
> 本指南将帮助你连接第一个文档仓库，并发布一个可访问的文档站点。不需要改变现有的 Git 工作流。

## 环境准备

在开始之前，请确保你的环境已经准备好以下工具：

- **Node.js 24+**：运行 SSR 服务与主题构建工具。
- **Git 2.39+**：连接仓库、读取内容与版本信息。
- **一个文档仓库**：支持 GitHub、GitLab 或 Gitea。

使用下面的命令检查本地环境：

```bash
node --version   # v24.x 或更高版本
git --version    # git version 2.39 或更高版本
```

## 创建你的文档

文档就是普通的 Markdown 文件。将内容放进仓库，用一个 `site.json` 文件组织导航：

```bash
my-docs/
├── site.json
└── docs/
    ├── introduction.md
    └── getting-started.md
```

主题可以自由决定内容如何组织，平台只提供标准的 Git 访问能力。JSON、YAML 和图片等资源也可以一起存放在仓库中。

## 连接 Git 仓库

在全站配置中登记你的仓库。登记后，所有主题都可以通过 SDK 访问它，不需要为每个站点重复绑定。

```yaml
repositories:
  product-docs:
    url: https://git.example.com/team/product-docs.git
    provider: gitlab
    defaultRef: main
    credentialRef: company-git
```

私有仓库的访问凭证放在本地启动配置中。远程配置只引用凭证名称，让敏感信息与文档分开维护。

## 启用一个主题

主题是一个独立的 npm 包。选择一个兼容的版本，为站点设置访问路径和主题参数：

```yaml
sites:
  docs:
    title: 团队文档中心
    basePath: /
    theme:
      package: "@company/docs-theme"
      version: "1.0.0"
```

平台会安装主题、校验协议并执行一次试渲染。只有所有准备工作成功后，新版本才会生效。

## 接下来做什么

现在，你已经拥有了一个由 Git 驱动的文档站。接下来可以了解：

| 你想做的事                 | 推荐阅读                             |
| -------------------------- | ------------------------------------ |
| 理解仓库、快照和主题的关系 | [核心概念](/guide/concepts)          |
| 为多个产品建立统一入口     | [多仓库管理](/guide/repositories)    |
| 开发属于团队自己的界面     | [主题开发](/guide/theme-development) |
| 在不同版本中搜索文档       | [全文检索](/api/search)              |

> **小提示**
>
> 顶部的版本选择器可以切换分支和 Tag。搜索始终使用当前版本的内容，你可以试着搜索版本专属关键词来验证版本差异。

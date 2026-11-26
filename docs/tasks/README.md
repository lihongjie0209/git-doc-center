# 任务台账

| ID            | 状态     | Herdr Agent  | 文件所有权                                                       |
| ------------- | -------- | ------------ | ---------------------------------------------------------------- |
| domain-mounts | accepted | gdc-domains  | domains.ts、site-pages.ts、对应单测和功能文档                    |
| git-releases  | accepted | gdc-releases | releases.ts、对应单元/真实集成测试和功能文档                     |
| npm-files     | accepted | gdc-npm      | npm-files.ts、依赖、对应单元/真实集成测试和功能文档              |
| integration   | accepted | gdc-lead     | config、公共SDK、server、runtime、render、platform、共享整合测试 |

契约与验收细节见对应任务文件。通过主 Agent独立验收后才标记 accepted。

三个子 Agent均已通过 Herdr 完成交接与确认，相关 pane 已移除。最终 API/SDK 示例见 [资源 SDK](../resource-sdk.md)。主 Agent已完成最终镜像、真实资源下载与浏览器复验，163 个单元测试、13 个集成测试通过，核心行覆盖率 98.79%。

实现提交：`100f839b4573cad7e8a611f55f0b810bebe3bc87`（main）。

## 主题版本选择器扩展

| ID                         | 状态     | Herdr Agent  | 验收范围                                                    |
| -------------------------- | -------- | ------------ | ----------------------------------------------------------- |
| theme-selectors            | accepted | gdc-selector | NPM selector/package 校验、标准解析、私服查询参数与错误脱敏 |
| theme-install-selectors    | accepted | gdc-install  | 制品身份与缓存、真实 tag/range 安装、预发布和 rollback      |
| theme-selector-integration | accepted | gdc-lead     | 配置、移动版本刷新、查询合并、持久锁、迁移、回滚与最终验证  |

最终 248 个单元测试、17 个真实集成测试通过，核心行覆盖率 98.96%，生产镜像私服标签/范围验证通过；两个子 Agent 已确认交接并移除。使用方式见 [主题版本选择器](../theme-versions.md)。

主题选择器实现提交：`e5b9895ccfe8c433fcb509303b9a98895ef286c4`。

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

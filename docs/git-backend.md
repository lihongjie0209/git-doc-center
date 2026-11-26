# Git 后端选择

第一版使用系统 Git CLI，通过 execFile 传递独立参数，不经过 shell。`simple-git` 仍然会启动 Git 进程，不是绕开进程开销的方案。

| 方案            | 优势                                                | 成本                                                  |
| --------------- | --------------------------------------------------- | ----------------------------------------------------- |
| 系统 Git CLI    | 与 Git 服务协议兼容性成熟，认证与诊断工具统一       | 未缓存操作有进程启动成本，需安装系统 Git              |
| isomorphic-git  | 纯 JavaScript，无原生编译，可在 Node/浏览器环境使用 | 需要针对 refs、历史、服务端协议和认证行为做兼容性验证 |
| nodegit/libgit2 | 进程内调用，适合大量底层对象操作                    | 原生绑定、Node ABI、镜像构建与 libgit2 维护成本       |

当前工作负载为十几个仓库，后台 fetch，前台按 commit 读本地镜像。先优化避免重复工作：不可变文件、目录、文件历史缓存；并发相同对象读取合并；请求内复用快照。Git 命令设置超时和输出上限，同一 Repository 的同步串行执行。

SDK 不暴露命令行参数。替换后端时保留 RepositoryRegistry、Repository、Snapshot 的公开契约和现有本地/Gitea 测试。需要替换的操作集中在 git.ts：sync、refs、snapshot、readText/readBytes、listDirectory、getFileMetadata。

后续若分析显示进程启动占据显著延迟，先考虑 Git 的持久化 cat-file --batch 对象读取，再用同一组真实仓库比较 libgit2 后端；不预设进程内库一定更快。

参考：[isomorphic-git](https://isomorphic-git.org/)、[nodegit 安装文档](https://www.nodegit.org/guides/install/)。

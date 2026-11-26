# Herdr 并行任务与交接

## 职责与状态

主 Agent 负责拆分任务、分配文件、协调依赖、审查交接与最终验收。子 Agent 在授权范围内实现、测试，并主动报告阻塞及接口变更。

任务状态：queued → assigned → working → review → accepted；审查发现问题时回到 changes-requested。Herdr 的 idle/done 只是终端生命周期，不代表代码已验收。

## 派发任务

每个任务记录在 `docs/tasks/<任务ID>.md`，派发内容必须包含：

- 目标、范围和不在范围内的内容。
- 基于哪个提交、依赖哪些任务及接口约定。
- 允许修改的文件；共享文件由主 Agent 另行安排串行整合。
- 验收条件和必要测试。
- 交接对象及报告方式。

目前先使用同一工作树、同一 tab 的 sibling panes。并行任务按文件划分，子 Agent 不切分支、不提交、不 stash。需要独立 worktree 时由用户确定该工作方式后再创建；不可在其他 Agent 工作期间切换共享分支。

## Herdr 操作

```sh
herdr --skill
herdr agent
herdr pane
herdr agent list
herdr pane get <已验证的主pane>
herdr pane layout --pane <已验证的主pane>
herdr pane split <已验证的主pane> --direction right --cwd /root/code/git-doc-center --no-focus
# 使用 split 返回的 pane ID；窄 pane 应选择 down。
herdr agent start <唯一任务名> --kind codex --pane <返回的pane-ID>
herdr agent prompt <任务名> '<完整任务描述>'
herdr agent get <任务名>
herdr agent read <任务名> --source recent-unwrapped --lines 120
herdr agent wait <任务名> --timeout 30000
```

不要照抄环境中的 pane ID：本次发现继承的 `HERDR_PANE_ID` 指向其他项目，实际 pane 必须通过当前项目目录与 agent 状态核对。命令超时或 stalled 后先读取状态，不重复提交同一任务。遇到 approval/question 弹窗先读取并报告，不自行回答。

主 Agent 用 `agent prompt` 向子 Agent提出问题、要求修改或确认接收交接；子 Agent 可用相同方式向已验证的主 Agent 名称/ID报告。主 Agent正在 working 时，优先让子 Agent直接回复任务结果，主 Agent通过 `agent read` 获取，避免重复派发。不要通过原始 pane input 模拟正常 agent 对话。

## 子 Agent 交接模板

```markdown
任务：<ID>
状态：review
基线提交：<SHA>
结果：<完成的行为>
修改文件：<逐项列出>
接口变化与依赖：<调用方需要知道什么>
验证：<实际执行的命令、通过/失败、覆盖率>
未完成项与风险：<包括未验证场景>
建议验收：<可复现步骤>
需主 Agent确认：<范围、接口或合并事项>
```

正常情况下直接在 Herdr 回复中交接；主 Agent 将关键结论记入任务文件。只有终端读取无法取回结果时，才要求子 Agent写临时 Markdown 文件并回传路径。

## 主 Agent 验收

1. 确认子 Agent提交的结果属于本任务，读取 diff，检查是否触碰其他任务文件。
2. 核实接口约定、实际测试证据和已知限制；按风险进行独立验证。
3. 有问题时通过 Herdr 回传明确修改项，任务标记 changes-requested。
4. 通过后记录 accepted、验收依据和提交 SHA，再明确回复子 Agent确认交接完成。
5. 主 Agent 按文件提交；只在用户指定远程仓库并授权后推送。

## 共享服务与测试

见 [本地环境](environment.md)。全套集成测试、Docker 构建和压测由主 Agent排期，避免竞争服务端口或干扰性能结果。子 Agent先运行自己负责的针对性检查。

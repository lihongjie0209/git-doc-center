# Git Doc Center: agent coordination

- The primary agent coordinates tasks, reviews handoffs, runs final checks, and confirms acceptance to the user.
- Use the installed **Herdr CLI** to create, prompt, inspect, and communicate with child agents. Read `herdr --skill` before controlling Herdr; use installed CLI help as the syntax authority. Do not substitute the built-in collaboration/spawn tools for Herdr.
- Verify `HERDR_ENV=1`. Discover the live project pane through `herdr agent list` / `herdr pane get`; inherited pane IDs can be stale. Use explicit verified IDs and keep focus unchanged (`--no-focus`). Do not control other projects' panes.
- User tasks define scope. Preparation or a readiness check does not authorize implementing queued features.
- Default to sibling panes in the current project tab and this repository directory. Do not create a worktree, workspace, or additional tab unless the user requests that topology.
- In the shared working tree, the coordinator assigns non-overlapping file ownership before concurrent edits. Shared files require a sequential integration task. Child agents must not switch branches, reset/stash changes, make commits, or edit files outside their assignment without coordinator authorization. Never run `git add .` as a child agent.
- Use the task and handoff format in `docs/agent-workflow.md`. The child reports implementation and evidence; the coordinator independently reviews, requests changes if needed, and marks accepted. An agent being idle/done is not acceptance.
- Keep actual credentials and generated runtime data under ignored local paths. Never read or print `.data/demo/account.json`, `.data/demo/npmrc`, local bootstrap credentials, tokens, or private keys in handoffs.
- Do not stop the demo on port 3000 or reset Gitea/Verdaccio data unless a task requires it and the coordinator schedules the interruption. Never run `infra:down` during unrelated work.
- Coordinate full integration tests, Docker builds, and load tests. Run performance comparisons without competing project builds/tests; don't claim capacity or improvements unsupported by measurements.
- Run checks appropriate to the change. The core and SDK retain per-file coverage thresholds of 81% for statements, branches, functions, and lines.

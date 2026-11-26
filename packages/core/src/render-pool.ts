import { ThemeRuntime, type RenderResult } from "./runtime.js";
import type { ThemeArtifact } from "./themes.js";
import { TaskQueue } from "./task-queue.js";
import type { WorkspaceConfig } from "./config.js";
import type { RepositoryRegistry } from "./git.js";
type Arguments = [
  siteId: string,
  config: WorkspaceConfig,
  registry: RepositoryRegistry,
  path: string,
  url: string,
  artifact: ThemeArtifact,
];
/** Each worker executes one job at a time; overload cannot grow an unbounded IPC backlog. */
export class RenderPool {
  readonly workers: ThemeRuntime[];
  private idle: ThemeRuntime[];
  private queue: TaskQueue;
  private closed = false;
  constructor(
    artifact: ThemeArtifact,
    count = 2,
    maxQueued = 32,
    timeoutMs = 10000,
  ) {
    this.workers = Array.from(
      { length: count },
      () => new ThemeRuntime(artifact, undefined, timeoutMs),
    );
    this.idle = [...this.workers];
    this.queue = new TaskQueue(count, maxQueued, timeoutMs);
  }
  async warm(...args: Arguments) {
    const results = await Promise.all(
      this.workers.map((worker) => worker.render(...args)),
    );
    if (results.some((result) => result.status >= 500))
      throw new Error("Theme smoke test failed");
  }
  render(...args: Arguments): Promise<RenderResult> {
    if (this.closed) return Promise.reject(new Error("Render pool closed"));
    return this.queue.run(async (signal) => {
      const worker = this.idle.shift()!;
      try {
        return await worker.render(...args, signal);
      } finally {
        this.idle.push(worker);
      }
    });
  }
  close() {
    this.closed = true;
    for (const worker of this.workers) worker.close();
  }
}

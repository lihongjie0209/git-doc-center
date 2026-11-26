import {
  ThemeRuntime,
  type RenderResult,
  type RenderRequestContext,
} from "./runtime.js";
import type { ThemeArtifact } from "./themes.js";
import { TaskQueue } from "./task-queue.js";
import type { WorkspaceConfig } from "./config.js";
import type { RepositoryRegistry } from "./git.js";
import type { ResourceHandler } from "./resource-file.js";
type Arguments = [
  siteId: string,
  config: WorkspaceConfig,
  registry: RepositoryRegistry,
  path: string,
  url: string,
  artifact: ThemeArtifact,
  context?: RenderRequestContext,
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
    resourceHandler?: ResourceHandler,
  ) {
    this.workers = Array.from(
      { length: count },
      () => new ThemeRuntime(artifact, undefined, timeoutMs, resourceHandler),
    );
    this.idle = [...this.workers];
    this.queue = new TaskQueue(count, maxQueued, timeoutMs);
  }
  async warm(...args: Arguments) {
    const results = await Promise.all(
      this.workers.map((worker) =>
        worker.render(
          args[0],
          args[1],
          args[2],
          args[3],
          args[4],
          args[5],
          undefined,
          args[6],
        ),
      ),
    );
    if (results.some((result) => result.status >= 500))
      throw new Error("Theme smoke test failed");
  }
  render(...args: Arguments): Promise<RenderResult> {
    if (this.closed) return Promise.reject(new Error("Render pool closed"));
    return this.queue.run(async (signal) => {
      const worker = this.idle.shift()!;
      try {
        return await worker.render(
          args[0],
          args[1],
          args[2],
          args[3],
          args[4],
          args[5],
          signal,
          args[6],
        );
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

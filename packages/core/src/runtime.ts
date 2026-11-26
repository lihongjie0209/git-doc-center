import { fork, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { WorkspaceConfig } from "./config.js";
import type { ThemeArtifact } from "./themes.js";
import type { RepositoryRegistry } from "./git.js";
import type { ResourceHandler } from "./resource-file.js";
export interface RenderRequestContext {
  hostname?: string;
  basePath?: string;
}
export interface RenderResult {
  html: string;
  status: number;
  redirect?: string;
}
export class ThemeRuntime {
  private child!: ChildProcess;
  private next = 0;
  private pending = new Map<
    number,
    {
      resolve: (value: RenderResult) => void;
      reject: (error: Error) => void;
      timer: NodeJS.Timeout;
      cleanup: () => void;
    }
  >();
  private alive = false;
  private stopped = false;
  constructor(
    private artifact: ThemeArtifact,
    private sourceMode = import.meta.url.endsWith(".ts"),
    private timeoutMs = 10000,
    private resourceHandler?: ResourceHandler,
  ) {
    this.spawn();
  }
  private spawn() {
    const child = fork(
      fileURLToPath(
        new URL(
          this.sourceMode ? "./runner.ts" : "./runner.js",
          import.meta.url,
        ),
      ),
      [this.artifact.serverEntry],
      {
        execArgv: this.sourceMode ? ["--import", "tsx"] : [],
        stdio: ["ignore", "ignore", "inherit", "ipc"],
        env: { PATH: process.env.PATH, NODE_ENV: "production" },
      },
    );
    this.child = child;
    this.alive = true;
    child.on("message", (message: any) => {
      if (message.type === "resource-call") {
        if (!this.pending.has(message.renderId)) return;
        const reply = (value: object) => {
          if (
            this.child === child &&
            child.connected !== false &&
            this.pending.has(message.renderId)
          )
            child.send(
              { type: "resource-result", rpcId: message.rpcId, ...value },
              () => {},
            );
        };
        void Promise.resolve()
          .then(() => {
            if (!this.resourceHandler)
              throw new Error("Resource services unavailable");
            return this.resourceHandler(message.method, message.args);
          })
          .then(
            (result) => reply({ result }),
            (error) =>
              reply({
                error: {
                  message:
                    error instanceof Error
                      ? error.message
                      : "Resource request failed",
                  statusCode: error?.statusCode,
                },
              }),
          );
        return;
      }
      const pending = this.pending.get(message.id);
      if (!pending) return;
      clearTimeout(pending.timer);
      pending.cleanup();
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error(message.error));
      else pending.resolve(message.result);
    });
    const failed = (error: Error) => {
      if (this.child === child) {
        this.alive = false;
        this.fail(error);
      }
    };
    child.on("exit", () => failed(new Error("Theme process exited")));
    child.on("error", failed);
  }
  private fail(error: Error) {
    for (const item of this.pending.values()) {
      clearTimeout(item.timer);
      item.cleanup();
      item.reject(error);
    }
    this.pending.clear();
  }
  render(
    siteId: string,
    config: WorkspaceConfig,
    registry: RepositoryRegistry,
    path: string,
    url: string,
    artifact: ThemeArtifact,
    signal?: AbortSignal,
    context?: RenderRequestContext,
  ): Promise<RenderResult> {
    if (signal?.aborted) return Promise.reject(signal.reason);
    if (this.stopped) return Promise.reject(new Error("Theme runtime closed"));
    if (!this.alive) this.spawn();
    return new Promise((resolve, reject) => {
      const id = ++this.next;
      const abort = () => {
        this.fail(signal?.reason ?? new Error("Theme render timeout"));
        this.alive = false;
        this.child.kill("SIGKILL");
      };
      const timer = setTimeout(abort, this.timeoutMs);
      const cleanup = () => signal?.removeEventListener("abort", abort);
      this.pending.set(id, { resolve, reject, timer, cleanup });
      signal?.addEventListener("abort", abort, { once: true });
      this.child.send(
        {
          id,
          siteId,
          context,
          config,
          repositories: [...registry.entries.values()].map((r) => ({
            id: r.id,
            config: r.config,
            directory: r.directory,
            frozenRefs: r.frozenRefs,
          })),
          path,
          url,
          artifact,
        },
        (error) => {
          if (error) {
            this.alive = false;
            this.fail(error);
            this.child.kill();
          }
        },
      );
    });
  }
  close() {
    this.stopped = true;
    this.fail(new Error("Theme runtime closed"));
    this.child.kill();
  }
}

import { describe, it, expect, vi, afterEach } from "vitest";
import { EventEmitter } from "node:events";
const { child } = vi.hoisted(() => ({ child: { current: null as any } }));
vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  fork: vi.fn(() => child.current),
}));
import { ThemeRuntime } from "../../packages/core/src/runtime.js";
import { RepositoryRegistry, Repository } from "../../packages/core/src/git.js";
const artifact = { id: "a", directory: "/tmp", serverEntry: "/tmp/server.mjs" };
function setup(sourceMode = true, timeoutMs?: number) {
  const process = Object.assign(new EventEmitter(), {
    send: vi.fn(),
    kill: vi.fn(),
  });
  child.current = process;
  return {
    runtime: new ThemeRuntime(artifact, sourceMode, timeoutMs),
    process,
  };
}
const config = { repositories: {}, sites: {} };
const registry = new RepositoryRegistry(
  new Map([
    [
      "a",
      new Repository(
        "a",
        { url: "/tmp", defaultRef: "main", provider: "gitea" },
        "/tmp",
      ),
    ],
  ]),
);
describe("theme process transport", () => {
  afterEach(() => vi.useRealTimers());
  it("resolves replies and rejects theme failures", async () => {
    const { runtime, process } = setup();
    const pending = runtime.render(
      "site",
      config,
      registry,
      "/",
      "/",
      artifact,
    );
    const message = process.send.mock.calls[0][0];
    expect(message.repositories[0].id).toBe("a");
    process.emit("message", { id: 999, result: {} });
    process.send.mock.calls[0][1](null);
    process.emit("message", {
      id: message.id,
      result: { html: "ok", status: 200 },
    });
    expect(await pending).toEqual({ html: "ok", status: 200 });
    const failure = runtime.render(
      "site",
      config,
      registry,
      "/",
      "/",
      artifact,
    );
    process.emit("message", { id: 2, error: "bad theme" });
    await expect(failure).rejects.toThrow("bad theme");
    runtime.close();
    expect(process.kill).toHaveBeenCalled();
  });
  it("rejects in-flight requests on exit, error, send failure, and explicit close", async () => {
    for (const event of ["exit", "error", "send", "close"]) {
      const { runtime, process } = setup();
      const pending = runtime.render(
        "site",
        config,
        registry,
        "/",
        "/",
        artifact,
      );
      const assertion = expect(pending).rejects.toThrow();
      if (event === "send")
        process.send.mock.calls[0][1](new Error("send failed"));
      else if (event === "close") runtime.close();
      else process.emit(event, new Error("child failed"));
      await assertion;
      runtime.close();
    }
  });
  it("supports compiled JavaScript runners", () => {
    const { runtime } = setup(false);
    runtime.close();
  });
  it("terminates timed-out renders", async () => {
    vi.useFakeTimers();
    const { runtime, process } = setup();
    const pending = runtime.render(
      "site",
      config,
      registry,
      "/",
      "/",
      artifact,
    );
    const assertion = expect(pending).rejects.toThrow("timeout");
    await vi.advanceTimersByTimeAsync(10001);
    await assertion;
    expect(process.kill).toHaveBeenCalled();
  });
});
it("restarts an exited theme process on the next render", async () => {
  const { runtime, process } = setup();
  process.emit("exit");
  const replacement = Object.assign(new EventEmitter(), {
    send: vi.fn(),
    kill: vi.fn(),
  });
  child.current = replacement;
  const pending = runtime.render("site", config, registry, "/", "/", artifact);
  replacement.emit("message", {
    id: 1,
    result: { html: "recovered", status: 200 },
  });
  expect((await pending).html).toBe("recovered");
  process.emit("error", new Error("late old process error"));
  runtime.close();
  await expect(
    runtime.render("site", config, registry, "/", "/", artifact),
  ).rejects.toThrow("closed");
});
it("terminates the active worker when its queue deadline aborts", async () => {
  const { runtime, process } = setup();
  const controller = new AbortController();
  const pending = runtime.render(
    "site",
    config,
    registry,
    "/",
    "/",
    artifact,
    controller.signal,
  );
  const rejected = expect(pending).rejects.toThrow("deadline");
  controller.abort(new Error("deadline"));
  await rejected;
  expect(process.kill).toHaveBeenCalledWith("SIGKILL");
  await expect(
    runtime.render(
      "site",
      config,
      registry,
      "/",
      "/",
      artifact,
      controller.signal,
    ),
  ).rejects.toThrow("deadline");
  runtime.close();
});

it("honors a configured worker timeout longer than the default", async () => {
  vi.useFakeTimers();
  try {
    const { runtime, process } = setup(true, 20000);
    const pending = runtime.render(
      "site",
      config,
      registry,
      "/",
      "/",
      artifact,
    );
    const failure = expect(pending).rejects.toThrow("timeout");
    await vi.advanceTimersByTimeAsync(10001);
    expect(process.kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10000);
    await failure;
    expect(process.kill).toHaveBeenCalled();
    runtime.close();
  } finally {
    vi.useRealTimers();
  }
});

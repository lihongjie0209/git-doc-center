import { it, expect, vi } from "vitest";
const { instances } = vi.hoisted(() => ({ instances: [] as any[] }));
vi.mock("../../packages/core/src/runtime.js", () => ({
  ThemeRuntime: class {
    render = vi.fn(async () => ({ html: "ok", status: 200 }));
    close = vi.fn();
    constructor() {
      instances.push(this);
    }
  },
}));
import { RenderPool } from "../../packages/core/src/render-pool.js";
const args = [
  "site",
  { repositories: {}, sites: {} },
  { entries: new Map() },
  "/",
  "/",
  { id: "a", directory: "/tmp", serverEntry: "/tmp/a" },
] as any;
it("prewarms every worker, distributes concurrent work and rejects after close", async () => {
  const pool = new RenderPool(args[5]);
  await pool.warm(...(args as Parameters<typeof pool.warm>));
  expect(pool.workers).toHaveLength(2);
  for (const worker of pool.workers)
    expect(worker.render).toHaveBeenCalledTimes(1);
  await Promise.all([
    pool.render(...(args as Parameters<typeof pool.render>)),
    pool.render(...(args as Parameters<typeof pool.render>)),
  ]);
  for (const worker of pool.workers)
    expect(worker.render).toHaveBeenCalledTimes(2);
  pool.close();
  for (const worker of pool.workers) expect(worker.close).toHaveBeenCalled();
  await expect(
    pool.render(...(args as Parameters<typeof pool.render>)),
  ).rejects.toThrow("closed");
});
it("rejects a failed warmup and releases workers after rendering failures", async () => {
  const pool = new RenderPool(args[5], 1);
  vi.mocked(pool.workers[0].render).mockResolvedValueOnce({
    html: "",
    status: 500,
  });
  await expect(
    pool.warm(...(args as Parameters<typeof pool.warm>)),
  ).rejects.toThrow("smoke");
  vi.mocked(pool.workers[0].render).mockRejectedValueOnce(new Error("bad"));
  await expect(
    pool.render(...(args as Parameters<typeof pool.render>)),
  ).rejects.toThrow("bad");
  await expect(
    pool.render(...(args as Parameters<typeof pool.render>)),
  ).resolves.toMatchObject({ status: 200 });
  pool.close();
});

import { it, expect, vi } from "vitest";
import { ObjectCache } from "../../packages/core/src/cache.js";
it("coalesces immutable reads, evicts least recently used objects, and retries failures", async () => {
  const cache = new ObjectCache(2);
  const load = vi.fn().mockResolvedValue("value");
  const first = cache.get("a", load);
  expect(cache.get("a", load)).toBe(first);
  expect(await first).toBe("value");
  expect(load).toHaveBeenCalledTimes(1);
  await cache.get("b", load);
  await cache.get("a", load);
  await cache.get("c", load);
  await cache.get("b", load);
  expect(load).toHaveBeenCalledTimes(4);
  await expect(
    cache.get("failure", async () => {
      throw new Error("retry");
    }),
  ).rejects.toThrow("retry");
  expect(await cache.get("failure", load)).toBe("value");
});
it("limits retained bytes and does not restore evicted in-flight reads", async () => {
  const cache = new ObjectCache(1, 2);
  const large = vi.fn().mockResolvedValue("too large");
  await cache.get("large", large);
  await cache.get("large", large);
  expect(large).toHaveBeenCalledTimes(2);
  let complete!: (text: string) => void;
  const pending = cache.get(
    "pending",
    () =>
      new Promise((resolve) => {
        complete = resolve;
      }),
  );
  await cache.get("other", async () => "ok");
  complete("late");
  expect(await pending).toBe("late");
  expect(await cache.get("pending", async () => "new")).toBe("new");
});

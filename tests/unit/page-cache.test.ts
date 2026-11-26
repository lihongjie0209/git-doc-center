import { afterEach, describe, expect, it, vi } from "vitest";
import { PageCache } from "../../packages/core/src/page-cache.js";
const page = (html = "page") => ({ status: 200, html });
afterEach(() => vi.useRealTimers());
describe("versioned HTML cache", () => {
  it("merges simultaneous misses and reuses complete HTML", async () => {
    const cache = new PageCache();
    const render = vi.fn().mockResolvedValue(page());
    const first = cache.get("release/site/url", 1000, render);
    expect(cache.get("release/site/url", 1000, render)).toBe(first);
    expect(await first).toEqual(page());
    expect(await cache.get("release/site/url", 1000, render)).toEqual(page());
    expect(render).toHaveBeenCalledTimes(1);
    await cache.get("new-release/site/url", 1000, render);
    await cache.get("new-release/site/url?ref=old", 1000, render);
    expect(render).toHaveBeenCalledTimes(3);
  });
  it("expires entries and supports explicit opt-out", async () => {
    vi.useFakeTimers();
    const cache = new PageCache();
    const render = vi.fn().mockResolvedValue(page());
    await cache.get("key", 1000, render);
    await vi.advanceTimersByTimeAsync(1001);
    await cache.get("key", 1000, render);
    expect(render).toHaveBeenCalledTimes(2);
    await Promise.all([
      cache.get("key", 0, render),
      cache.get("key", 0, render),
    ]);
    expect(render).toHaveBeenCalledTimes(4);
  });
  it("bounds entry count and bytes with least-recently-used eviction", async () => {
    const cache = new PageCache(2, 8);
    const render = vi.fn().mockResolvedValue(page("1234"));
    await cache.get("a", 1000, render);
    await cache.get("b", 1000, render);
    await cache.get("a", 1000, render);
    await cache.get("c", 1000, render);
    await cache.get("b", 1000, render);
    expect(render).toHaveBeenCalledTimes(4);
    const large = vi.fn().mockResolvedValue(page("123456789"));
    await cache.get("large", 1000, large);
    await cache.get("large", 1000, large);
    expect(large).toHaveBeenCalledTimes(2);
    const bytes = new PageCache(9, 6);
    await bytes.get("a", 1000, render);
    await bytes.get("b", 1000, render);
    await bytes.get("a", 1000, render);
    expect(render).toHaveBeenCalledTimes(7);
  });
  it("does not retain error pages, redirects, or failed renders", async () => {
    const cache = new PageCache();
    for (const value of [
      { status: 500, html: "error" },
      { status: 200, html: "", redirect: "/next" },
    ]) {
      const render = vi.fn().mockResolvedValue(value);
      await cache.get("key", 1000, render);
      await cache.get("key", 1000, render);
      expect(render).toHaveBeenCalledTimes(2);
    }
    await expect(
      cache.get("key", 1000, async () => {
        throw new Error("render failure");
      }),
    ).rejects.toThrow("render failure");
    expect(await cache.get("key", 1000, async () => page("recovered"))).toEqual(
      page("recovered"),
    );
  });
});

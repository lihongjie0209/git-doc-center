import Fastify from "fastify";
import { gunzipSync } from "node:zlib";
import { it, expect, vi } from "vitest";
import { registerSitePages } from "../../packages/core/src/site-pages.js";
import type { Platform } from "../../packages/core/src/platform.js";
function fixture(cache = 60) {
  const render = vi.fn().mockResolvedValue({
    status: 200,
    html: '<script src="/_themes/theme/client/main.js"></script><img src="/_content/repo/sha/image.png">',
  });
  const dispose = vi.fn();
  const release = {
    id: "r1",
    config: {
      sites: {
        docs: {
          basePath: "/old",
          cache: { ttlSeconds: cache },
          bindings: [
            { domain: "a.com", basePath: "/docs" },
            { domain: "b.com", basePath: "/docs" },
            { domain: "b.com", basePath: "/other" },
          ],
        },
        legacy: { basePath: "/legacy" },
        root: {
          basePath: "/",
          bindings: [{ domain: "root.com", basePath: "/" }],
        },
      },
    },
    repositories: {},
    themes: new Map(
      ["docs", "legacy", "root"].map((id) => [id, { id: "theme" }]),
    ),
    runtimes: new Map([["theme", { render }]]),
  };
  const server = Fastify({ trustProxy: true });
  registerSitePages(server, {
    acquire: () => ({ release, dispose }),
  } as unknown as Platform);
  return { server, render, dispose, release };
}
it("passes actual mount and direct host; isolates host, mount, full URL, release and site caches", async () => {
  const { server, render, dispose, release } = fixture();
  const request = (url: string, host = "a.com") =>
    server.inject({ url, headers: { host, "x-forwarded-host": "root.com" } });
  try {
    const response = await request("/docs/start?q=1", "A.COM.:443");
    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('src="/_themes/');
    expect(response.body).toContain('src="/_content/');
    expect(render.mock.calls[0]).toEqual([
      "docs",
      release.config,
      release.repositories,
      "/start",
      "/docs/start?q=1",
      { id: "theme" },
      { hostname: "a.com", basePath: "/docs" },
    ]);
    await request("/docs/start?q=1");
    expect(render).toHaveBeenCalledTimes(1);
    await request("/docs/start?q=1", "b.com");
    await request("/other/start?q=1", "b.com");
    await request("/docs/start?q=2");
    release.id = "r2";
    await request("/docs/start?q=1");
    await request("/legacy");
    expect(render).toHaveBeenCalledTimes(6);
    expect(render.mock.calls.at(-1)?.[3]).toBe("/");
    await request("/anything", "root.com");
    expect(render.mock.calls.at(-1)?.[3]).toBe("/anything");
    expect((await request("/docs-other")).statusCode).toBe(404);
    expect((await request("/docs", "unknown")).statusCode).toBe(404);
    expect(dispose).toHaveBeenCalledTimes(10);
  } finally {
    await server.close();
  }
});
it("handles redirects, gzip, no-cache rendering and failures while releasing leases", async () => {
  const { server, render, dispose } = fixture(0);
  const request = (encoding?: string) =>
    server.inject({
      url: "/docs",
      headers: {
        host: "a.com",
        ...(encoding ? { "accept-encoding": encoding } : {}),
      },
    });
  try {
    render.mockResolvedValueOnce({ status: 302, redirect: "/docs/next" });
    expect((await request()).headers.location).toBe("/docs/next");
    render.mockResolvedValueOnce({ status: 200, html: "hello".repeat(400) });
    const compressed = await request("gzip");
    expect(compressed.headers.vary).toBe("Accept-Encoding");
    expect(compressed.headers["content-encoding"]).toBe("gzip");
    expect(gunzipSync(compressed.rawPayload).toString()).toBe(
      "hello".repeat(400),
    );
    render.mockRejectedValueOnce(new Error("render failed"));
    expect((await request()).statusCode).toBe(500);
    await request();
    expect(render).toHaveBeenCalledTimes(4);
    expect(dispose).toHaveBeenCalledTimes(4);
  } finally {
    await server.close();
  }
});

import { describe, it, expect, vi } from "vitest";
import { mkdtemp, writeFile, rm, mkdir, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { createServer } from "../../packages/core/src/server.js";
import type { Platform } from "../../packages/core/src/platform.js";
describe("HTTP routing", () => {
  it("serves sites, redirects, global refs and immutable assets", async () => {
    const root = await mkdtemp(join(tmpdir(), "http-"));
    await mkdir(join(root, "client"));
    await writeFile(join(root, "client/main.js"), "export {}");
    await writeFile(join(root, "server.mjs"), "private server code");
    await symlink(join(root, "server.mjs"), join(root, "client/leak.js"));
    const render = vi
      .fn()
      .mockResolvedValue({ html: "<h1>Docs</h1>", status: 200 });
    const dispose = vi.fn();
    const refs = vi.fn().mockResolvedValue([{ name: "main" }]);
    const release = {
      id: "release",
      config: {
        sites: { docs: { basePath: "/docs" }, sub: { basePath: "/docs/sub" } },
      },
      repositories: { list: () => [{ id: "all" }], get: () => ({ refs }) },
      themes: new Map([
        ["docs", { id: "theme", directory: root }],
        ["sub", { id: "theme", directory: root }],
      ]),
      runtimes: new Map([["theme", { render }]]),
    };
    const platform = {
      current: release,
      artifacts: new Map([["theme", { id: "theme", directory: root }]]),
      acquire: () => ({ release, dispose }),
    } as unknown as Platform;
    const server = createServer(platform);
    try {
      expect((await server.inject("/health")).json().ready).toBe(true);
      expect((await server.inject("/api/repositories")).json()).toEqual([
        { id: "all" },
      ]);
      expect(
        (await server.inject("/api/repositories/all/refs?kind=tag")).statusCode,
      ).toBe(200);
      expect(refs).toHaveBeenCalledWith("tag");
      await server.inject("/api/repositories/all/refs");
      expect(refs).toHaveBeenCalledWith("branch");
      expect(
        (await server.inject("/api/repositories/all/refs?kind=bad")).statusCode,
      ).toBe(400);
      expect((await server.inject("/docs/sub/start")).body).toBe(
        "<h1>Docs</h1>",
      );
      expect(render.mock.calls[0][0]).toBe("sub");
      expect(render.mock.calls[0][3]).toBe("/start");
      await server.inject("/docs");
      expect(render.mock.calls[1][3]).toBe("/");
      expect((await server.inject("/docs-other")).statusCode).toBe(404);
      render.mockResolvedValueOnce({ status: 302, redirect: "/docs/next" });
      expect((await server.inject("/docs")).headers.location).toBe(
        "/docs/next",
      );
      render.mockResolvedValueOnce({
        status: 200,
        html: "<h1>Compressed</h1>".repeat(200),
      });
      const compressed = await server.inject({
        url: "/docs",
        headers: { "accept-encoding": "gzip" },
      });
      expect(compressed.headers["content-encoding"]).toBe("gzip");
      expect(compressed.headers.vary).toBe("Accept-Encoding");
      expect(gunzipSync(compressed.rawPayload).toString()).toContain(
        "Compressed",
      );
      const asset = await server.inject("/_themes/theme/client/main.js");
      expect(asset.body).toBe("export {}");
      expect(
        (await server.inject("/_themes/theme/client/leak.js")).statusCode,
      ).toBe(404);
      expect(
        (await server.inject("/_themes/theme/client/%2e%2e/server.mjs"))
          .statusCode,
      ).toBe(404);
      expect(asset.headers["content-type"]).toContain("javascript");
      expect(asset.headers["cache-control"]).toContain("immutable");
      expect(
        (await server.inject("/_themes/missing/client/main.js")).statusCode,
      ).toBe(404);
      expect(
        (await server.inject("/_themes/theme/missing.js")).statusCode,
      ).toBe(404);
      render.mockRejectedValueOnce(new Error("render fail"));
      expect((await server.inject("/docs")).statusCode).toBe(500);
      expect(dispose).toHaveBeenCalled();
      release.config.sites.docs.basePath = "/";
      await server.inject("/anything");
      expect(render.mock.calls.at(-1)?.[3]).toBe("/anything");
    } finally {
      await server.close();
      await rm(root, { recursive: true, force: true });
    }
  });
});
it("serves client snapshot, file, tree, metadata, and binary APIs", async () => {
  const { localRepository } = await import("../helpers.js");
  const { Repository, RepositoryRegistry } =
    await import("../../packages/core/src/git.js");
  const source = await localRepository();
  const root = await mkdtemp(join(tmpdir(), "sdk-http-"));
  const repo = new Repository(
    "docs",
    { url: source, defaultRef: "main", provider: "gitea" },
    root,
  );
  await repo.sync();
  const platform = {
    current: {
      config: { sites: { docs: { title: "Docs", basePath: "/" } } },
      repositories: new RepositoryRegistry(new Map([["docs", repo]])),
    },
    repositoryArchives: new Map([[repo.sourceKey, repo]]),
  } as unknown as Platform;
  const server = createServer(platform);
  try {
    expect((await server.inject("/api/sites")).json()).toEqual([
      { id: "docs", title: "Docs", basePath: "/" },
    ]);
    const result = await server.inject("/api/repositories/docs/snapshot");
    expect(result.statusCode).toBe(200);
    const { commitSha } = result.json();
    expect(
      (
        await server.inject(
          "/api/repositories/docs/snapshot?kind=tag&name=v1.0.0",
        )
      ).json().commitSha,
    ).toBe(commitSha);
    expect(
      (
        await server.inject(
          "/api/repositories/docs/snapshot?kind=invalid&name=x",
        )
      ).statusCode,
    ).toBe(400);
    expect(
      (await server.inject("/api/repositories/missing/snapshot")).statusCode,
    ).toBe(404);
    expect(
      (
        await server.inject(
          "/api/repositories/docs/snapshot?kind=branch&name=missing",
        )
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await server.inject(
          `/api/repositories/docs/search?commit=${commitSha}&q=Hello`,
        )
      ).json(),
    ).toEqual([{ path: "README.md", line: 1, text: "# Hello" }]);
    expect(
      (
        await server.inject(
          `/api/repositories/missing/search?commit=${commitSha}&q=Hello`,
        )
      ).statusCode,
    ).toBe(404);
    expect(
      (await server.inject("/api/repositories/docs/search?commit=bad&q=Hello"))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await server.inject(
          `/api/repositories/docs/search?commit=${"f".repeat(40)}&q=Hello`,
        )
      ).statusCode,
    ).toBe(503);
    const query = `commit=${commitSha}&path=README.md`;
    expect(
      (await server.inject(`/api/repositories/docs/file?${query}`)).json()
        .content,
    ).toBe("# Hello");
    expect(
      (
        await server.inject(
          `/api/repositories/docs/tree?commit=${commitSha}&path=`,
        )
      ).json(),
    ).toContainEqual({ name: "README.md", type: "file" });
    expect(
      (await server.inject(`/api/repositories/docs/metadata?${query}`)).json()
        .lastCommit.message,
    ).toBe("initial");
    expect(
      (
        await server.inject(
          `/api/repositories/docs/file?commit=${commitSha}&path=missing`,
        )
      ).statusCode,
    ).toBe(404);
    expect(
      (await server.inject("/api/repositories/docs/file?commit=bad&path=x"))
        .statusCode,
    ).toBe(400);
    expect(
      (await server.inject(`/api/repositories/missing/file?${query}`))
        .statusCode,
    ).toBe(404);
    const snapshot = await repo.snapshot();
    const binary = await server.inject(snapshot.assetUrl("README.md"));
    expect(binary.body).toBe("# Hello");
    expect(binary.headers["content-disposition"]).toBe("attachment");
    expect(
      (await server.inject(`/_content/missing/${commitSha}/README.md`))
        .statusCode,
    ).toBe(404);
    expect(
      (await server.inject(`/_content/${repo.sourceKey}/invalid/README.md`))
        .statusCode,
    ).toBe(404);
    expect((await server.inject(snapshot.assetUrl("missing"))).statusCode).toBe(
      404,
    );
  } finally {
    await server.close();
    await rm(source, { recursive: true, force: true });
    await rm(root, { recursive: true, force: true });
  }
});
it("shares public cached renders and invalidates them by release and exact version URL", async () => {
  const dispose = vi.fn();
  const render = vi.fn().mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    return { status: 200, html: `render-${render.mock.calls.length}` };
  });
  const release = {
    id: "release-a",
    config: { sites: { docs: { basePath: "/", cache: { ttlSeconds: 60 } } } },
    repositories: {},
    themes: new Map([["docs", { id: "theme" }]]),
    runtimes: new Map([["theme", { render }]]),
  };
  const server = createServer({
    acquire: () => ({ release, dispose }),
  } as unknown as Platform);
  try {
    const responses = await Promise.all(
      Array.from({ length: 10 }, () => server.inject("/guide")),
    );
    expect(
      responses.every(
        (response) =>
          response.statusCode === 200 && response.body === "render-1",
      ),
    ).toBe(true);
    expect(render).toHaveBeenCalledTimes(1);
    await server.inject("/guide");
    expect(render).toHaveBeenCalledTimes(1);
    await server.inject("/guide?kind=tag&ref=v1");
    await server.inject("/guide?kind=branch&ref=v1");
    expect(render).toHaveBeenCalledTimes(3);
    release.id = "release-b";
    expect((await server.inject("/guide")).body).toBe("render-4");
    expect(dispose).toHaveBeenCalledTimes(14);
  } finally {
    await server.close();
  }
});

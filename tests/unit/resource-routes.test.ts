import { it, expect, vi } from "vitest";
import Fastify from "fastify";
import { registerResourceRoutes } from "../../packages/core/src/resource-routes.js";
import { createResourceServices } from "../../packages/core/src/resource-services.js";
import type { Platform } from "../../packages/core/src/platform.js";
it("serves release metadata and byte-exact safe downloads using release-owned services", async () => {
  const file = {
    bytes: Buffer.from([0, 255, 1]),
    contentType: "text/html",
    filename: '附件"/a.html',
    etag: '"hash"',
  };
  const resources = {
    releases: {
      list: vi.fn().mockResolvedValue({ items: [] }),
      get: vi.fn().mockResolvedValue({ tagName: "v1" }),
      download: vi.fn().mockResolvedValue(file),
    },
    npm: {
      list: () => [{ id: "private", url: "http://npm.test" }],
      readFile: vi.fn().mockResolvedValue(file),
    },
  };
  const dispose = vi.fn();
  const release = { config: { repositories: {}, sites: {} }, resources };
  const platform = {
    root: "/tmp",
    bootstrap: { credentials: {} },
    acquire: () => ({ release, dispose }),
  } as unknown as Platform;
  const app = Fastify();
  registerResourceRoutes(app, platform);
  try {
    expect((await app.inject("/api/npm/registries")).json()).toHaveLength(1);
    expect(
      (await app.inject("/api/repositories/repo/releases")).statusCode,
    ).toBe(200);
    expect(resources.releases.list).toHaveBeenLastCalledWith("repo", {});
    await app.inject("/api/repositories/repo/releases?page=2&perPage=10");
    expect(resources.releases.list).toHaveBeenLastCalledWith("repo", {
      page: 2,
      perPage: 10,
    });
    expect(
      (await app.inject("/api/repositories/repo/releases/v1%2Fpreview")).json(),
    ).toEqual({ tagName: "v1" });
    expect(resources.releases.get).toHaveBeenLastCalledWith(
      "repo",
      "v1/preview",
    );
    const attachment = await app.inject(
      "/api/repositories/repo/releases/v1/assets/123",
    );
    expect(attachment.rawPayload).toEqual(file.bytes);
    expect(attachment.headers["content-disposition"]).toContain("attachment;");
    expect(attachment.headers["content-disposition"]).toContain(
      "filename*=UTF-8''%E9%99%84%E4%BB%B6%22%2Fa.html",
    );
    expect(attachment.headers["x-content-type-options"]).toBe("nosniff");
    expect(attachment.headers["content-security-policy"]).toContain("sandbox");
    expect(attachment.headers.etag).toBe('"hash"');
    resources.npm.readFile.mockResolvedValueOnce({ ...file, etag: undefined });
    const npm = await app.inject(
      "/api/npm/private/files/%40scope%2Fpkg/1.0.0/files/file.bin",
    );
    expect(npm.rawPayload).toEqual(file.bytes);
    expect(npm.headers.etag).toBeUndefined();
    expect(resources.npm.readFile).toHaveBeenLastCalledWith(
      "private",
      "@scope/pkg",
      "1.0.0",
      "files/file.bin",
    );
    resources.releases.get.mockRejectedValueOnce(
      Object.assign(new Error("missing"), { statusCode: 404 }),
    );
    expect(
      (await app.inject("/api/repositories/repo/releases/missing")).statusCode,
    ).toBe(404);
    expect(dispose).toHaveBeenCalledTimes(7);
    (release as any).resources = undefined;
    expect((await app.inject("/api/npm/registries")).json()).toEqual([]);
  } finally {
    await app.close();
  }
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { Header } from "tar";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import {
  NpmFileService,
  npmFileLimits,
} from "../../packages/core/src/npm-files.js";

const originalLimits = { ...npmFileLimits };
afterEach(() => {
  vi.unstubAllGlobals();
  Object.assign(npmFileLimits, originalLimits);
});
function archive(
  entries: Array<{ path: string; bytes?: Buffer; type?: string }> = [
    { path: "package/a.txt", bytes: Buffer.from("hello") },
  ],
) {
  const chunks: Buffer[] = [];
  for (const entry of entries) {
    const bytes = entry.bytes ?? Buffer.alloc(0);
    const header = new Header({
      path: entry.path,
      size: bytes.length,
      type: (entry.type ?? "File") as "File",
      linkpath:
        entry.type === "Link" || entry.type === "SymbolicLink"
          ? "../../outside"
          : undefined,
      mode: 0o644,
    });
    header.encode();
    chunks.push(
      Buffer.from(header.block!),
      bytes,
      Buffer.alloc((512 - (bytes.length % 512)) % 512),
    );
  }
  return gzipSync(Buffer.concat([...chunks, Buffer.alloc(1024)]));
}
function service(credential?: string | { username: string; password: string }) {
  return new NpmFileService(
    {
      repositories: {},
      sites: {},
      npmRegistries: {
        one: {
          url: "https://registry.test/base",
          ...(credential ? { credentialRef: "secret" } : {}),
        },
        two: { url: "https://registry.test/base" },
      },
    },
    credential ? { secret: credential } : {},
    "/unused",
  );
}
function upstream(bytes = archive(), overrides: Record<string, unknown> = {}) {
  const mock = vi.fn(async (url: URL) =>
    String(url).endsWith("/tar")
      ? new Response(bytes)
      : Response.json({
          name: "pkg",
          version: "1.0.0",
          dist: {
            tarball: "https://registry.test/tar",
            integrity: `sha512-${createHash("sha512").update(bytes).digest("base64")}`,
          },
          ...overrides,
        }),
  );
  vi.stubGlobal("fetch", mock);
  return mock;
}
describe("NpmFileService", () => {
  it("lists safe registry metadata and coalesces/cache-isolates downloads", async () => {
    const mock = upstream();
    const svc = service("secret-token");
    expect(svc.list()).toEqual([
      { id: "one", url: "https://registry.test/base" },
      { id: "two", url: "https://registry.test/base" },
    ]);
    const [a, b] = await Promise.all([
      svc.readFile("one", "pkg", "1.0.0", "a.txt"),
      svc.readFile("one", "pkg", "1.0.0", "a.txt"),
    ]);
    expect(a.bytes.toString()).toBe("hello");
    expect(a.etag).toBe(b.etag);
    expect(a.contentType).toBe("text/plain");
    a.bytes.fill(0);
    expect(
      (await svc.readFile("one", "pkg", "1.0.0", "a.txt")).bytes.toString(),
    ).toBe("hello");
    expect(mock).toHaveBeenCalledTimes(2);
    await svc.readFile("two", "pkg", "1.0.0", "a.txt");
    expect(mock).toHaveBeenCalledTimes(4);
    await expect(
      svc.readFile("one", "pkg", "1.0.0", "missing"),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
  it.each([
    "../a",
    "/a",
    "a\\b",
    "a/%2e%2e/b",
    "a//b",
    "./a",
    "C:/a",
    "a\u0000b",
  ])("rejects path %s", async (path) => {
    await expect(
      service().readFile("one", "pkg", "1.0.0", path),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
  it.each(["latest", "^1.0.0", "01.0.0", "1.0.0-01"])(
    "rejects version %s",
    async (version) => {
      await expect(
        service().readFile("one", "pkg", version, "a"),
      ).rejects.toMatchObject({ statusCode: 400 });
    },
  );
  it("rejects unknown registries and invalid names", async () => {
    await expect(
      service().readFile("constructor", "pkg", "1.0.0", "a"),
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(
      service().readFile("one", "..", "1.0.0", "a"),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(
      new NpmFileService({ repositories: {}, sites: {} }, {}, "unused").list(),
    ).toEqual([]);
  });
  it("uses basic authentication and strips credentials on CDN redirects", async () => {
    const bytes = archive();
    const seen: Array<[string, unknown]> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: URL, options: RequestInit) => {
        seen.push([String(url), options.headers]);
        if (String(url).includes("pkg/"))
          return Response.json({
            name: "pkg",
            version: "1.0.0",
            dist: {
              tarball: "https://registry.test/redirect",
              shasum: createHash("sha1").update(bytes).digest("hex"),
            },
          });
        if (String(url).endsWith("redirect"))
          return new Response(null, {
            status: 302,
            headers: { location: "https://cdn.test/tar" },
          });
        return new Response(bytes);
      }),
    );
    await service({ username: "user", password: "pass" }).readFile(
      "one",
      "pkg",
      "1.0.0",
      "a.txt",
    );
    expect(seen[0][1]).toEqual({
      Authorization: `Basic ${Buffer.from("user:pass").toString("base64")}`,
    });
    expect(seen[2][1]).toEqual({});
  });
  it("uses bearer auth", async () => {
    const mock = upstream();
    await service("token").readFile("one", "pkg", "1.0.0", "a.txt");
    expect((mock.mock.calls as unknown[][])[0][1]).toMatchObject({
      headers: { Authorization: "Bearer token" },
    });
  });
  it.each([
    { name: "other" },
    { version: "2.0.0" },
    { dist: {} },
    { dist: { tarball: "https://registry.test/tar", integrity: "sha512-bad" } },
    { dist: { tarball: "https://registry.test/tar", integrity: "md5-abcdef" } },
    { dist: { tarball: "https://registry.test/tar", shasum: "bad" } },
    { dist: { tarball: "http://registry.test/tar", shasum: "bad" } },
    { dist: { tarball: "https://user:pass@registry.test/tar", shasum: "bad" } },
  ])("rejects unsafe metadata %j", async (overrides) => {
    upstream(archive(), overrides);
    await expect(
      service().readFile("one", "pkg", "1.0.0", "a.txt"),
    ).rejects.toThrow();
  });
  it("rejects missing credentials", async () => {
    const svc = new NpmFileService(
      {
        repositories: {},
        sites: {},
        npmRegistries: {
          one: { url: "https://registry.test", credentialRef: "missing" },
        },
      },
      {},
      "",
    );
    await expect(svc.readFile("one", "pkg", "1.0.0", "a")).rejects.toThrow(
      "Missing npm credential",
    );
  });
  it.each([404, 401, 500])("handles upstream %s", async (status) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status })),
    );
    await expect(
      service().readFile("one", "pkg", "1.0.0", "a"),
    ).rejects.toMatchObject({ statusCode: status === 404 ? 404 : 502 });
  });
  it("rejects malformed metadata and gzip", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("oops")),
    );
    await expect(
      service().readFile("one", "pkg", "1.0.0", "a"),
    ).rejects.toThrow("Invalid npm metadata");
    upstream(Buffer.from("oops"));
    await expect(
      service().readFile("one", "pkg", "1.0.0", "a"),
    ).rejects.toThrow("gzip");
  });
  it.each(["package/../escape", "/absolute", "package/a\\b", "other/a"])(
    "rejects tar path %s",
    async (path) => {
      upstream(archive([{ path }]));
      await expect(
        service().readFile("one", "pkg", "1.0.0", "a"),
      ).rejects.toThrow("Unsafe npm archive");
    },
  );
  it.each(["SymbolicLink", "Link", "FIFO"])("rejects tar %s", async (type) => {
    upstream(archive([{ path: "package/a", type }]));
    await expect(
      service().readFile("one", "pkg", "1.0.0", "a"),
    ).rejects.toThrow("Unsafe npm archive");
  });
  it("reads a 14 MiB attachment without truncating bytes", async () => {
    expect(npmFileLimits.file).toBe(32 * 1024 * 1024);
    expect(npmFileLimits.compressed).toBe(32 * 1024 * 1024);
    const bytes = Buffer.alloc(14 * 1024 * 1024);
    for (let index = 0; index < bytes.length; index++)
      bytes[index] = index % 251;
    upstream(archive([{ path: "package/openapi.json", bytes }]));
    const result = await service().readFile(
      "one",
      "pkg",
      "1.0.0",
      "openapi.json",
    );
    expect(result.bytes.length).toBe(bytes.length);
    expect(result.bytes.equals(bytes)).toBe(true);
    expect(result.contentType).toBe("application/json");
  });
  it("handles directories, binary files and duplicate entries", async () => {
    upstream(
      archive([
        { path: "package/", type: "Directory" },
        { path: "package/bin", bytes: Buffer.from([0, 255]) },
      ]),
    );
    const result = await service().readFile("one", "pkg", "1.0.0", "bin");
    expect(result.bytes).toEqual(Buffer.from([0, 255]));
    expect(result.contentType).toBe("application/octet-stream");
    upstream(archive([{ path: "package/a" }, { path: "package/a" }]));
    await expect(
      service().readFile("one", "pkg", "1.0.0", "a"),
    ).rejects.toThrow("Duplicate");
  });
  it("enforces response, expansion, file and entry budgets", async () => {
    upstream();
    npmFileLimits.metadata = 1;
    await expect(
      service().readFile("one", "pkg", "1.0.0", "a"),
    ).rejects.toThrow("size limit");
    Object.assign(npmFileLimits, originalLimits);
    upstream();
    npmFileLimits.expanded = 1;
    await expect(
      service().readFile("one", "pkg", "1.0.0", "a"),
    ).rejects.toThrow("gzip");
    Object.assign(npmFileLimits, originalLimits);
    upstream();
    npmFileLimits.file = 1;
    await expect(
      service().readFile("one", "pkg", "1.0.0", "a"),
    ).rejects.toThrow("file exceeds");
    Object.assign(npmFileLimits, originalLimits);
    upstream();
    npmFileLimits.entries = 0;
    await expect(
      service().readFile("one", "pkg", "1.0.0", "a"),
    ).rejects.toThrow("Too many");
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("x", { headers: { "content-length": "999999999" } }),
      ),
    );
    await expect(
      service().readFile("one", "pkg", "1.0.0", "a"),
    ).rejects.toThrow("size limit");
  });
  it("bounds pending work, evicts LRU and retries failed downloads", async () => {
    upstream();
    npmFileLimits.concurrent = 0;
    await expect(
      service().readFile("one", "pkg", "1.0.0", "a"),
    ).rejects.toMatchObject({ statusCode: 503 });
    Object.assign(npmFileLimits, originalLimits);
    npmFileLimits.cachePackages = 1;
    const mock = upstream();
    const svc = service();
    await svc.readFile("one", "pkg", "1.0.0", "a.txt");
    await svc.readFile("two", "pkg", "1.0.0", "a.txt");
    await svc.readFile("one", "pkg", "1.0.0", "a.txt");
    expect(mock).toHaveBeenCalledTimes(6);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network");
      }),
    );
    const retry = service();
    await expect(
      retry.readFile("one", "pkg", "1.0.0", "a"),
    ).rejects.toMatchObject({
      statusCode: 502,
      message: "Npm upstream request failed",
    });
    upstream();
    expect(
      (await retry.readFile("one", "pkg", "1.0.0", "a.txt")).bytes.toString(),
    ).toBe("hello");
  });
  it.each([
    [new TypeError("sensitive network detail"), 502],
    [new DOMException("timeout", "TimeoutError"), 504],
    [new DOMException("abort", "AbortError"), 504],
    [
      new TypeError("fetch failed", {
        cause: Object.assign(new Error("connect"), {
          code: "UND_ERR_CONNECT_TIMEOUT",
        }),
      }),
      504,
    ],
    [Object.assign(new Error("controlled"), { statusCode: 429 }), 429],
    ["non-error failure", 502],
  ])("normalizes upstream fetch failure %#", async (error, statusCode) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw error;
      }),
    );
    await expect(
      service().readFile("one", "pkg", "1.0.0", "a"),
    ).rejects.toMatchObject({ statusCode });
  });
  it.each(["Error", "AbortError", "TimeoutError"])(
    "normalizes body read failure %s",
    async (name) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(
          async () =>
            new Response(
              new ReadableStream({
                start(controller) {
                  controller.error(new DOMException("body failed", name));
                },
              }),
            ),
        ),
      );
      await expect(
        service().readFile("one", "pkg", "1.0.0", "a"),
      ).rejects.toMatchObject({ statusCode: name === "Error" ? 502 : 504 });
    },
  );
  it("normalizes invalid tarball and redirect URLs", async () => {
    upstream(archive(), { dist: { tarball: "http://[invalid" } });
    await expect(
      service().readFile("one", "pkg", "1.0.0", "a"),
    ).rejects.toMatchObject({
      statusCode: 502,
      message: "Npm upstream request failed",
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(null, {
            status: 302,
            headers: { location: "http://[invalid" },
          }),
      ),
    );
    await expect(
      service().readFile("one", "pkg", "1.0.0", "a"),
    ).rejects.toMatchObject({ statusCode: 502 });
  });
  it("bounds redirects and rejects downgrade or missing location", async () => {
    for (const location of [
      undefined,
      "http://registry.test/tar",
      "https://registry.test/loop",
    ]) {
      vi.stubGlobal(
        "fetch",
        vi.fn(
          async () =>
            new Response(null, {
              status: 302,
              headers: location ? { location } : {},
            }),
        ),
      );
      await expect(
        service().readFile("one", "pkg", "1.0.0", "a"),
      ).rejects.toThrow();
    }
  });
});

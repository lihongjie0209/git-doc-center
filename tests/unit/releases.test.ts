import { afterEach, describe, expect, it, vi } from "vitest";
import { ReleaseService } from "../../packages/core/src/releases.js";
import type { WorkspaceConfig } from "../../packages/core/src/config.js";
const raw = {
  id: 91,
  tag_name: "v/1",
  name: "One",
  body: "notes",
  created_at: "2026-01-01",
  assets: [
    {
      id: 7,
      name: "a.bin",
      size: 3,
      browser_download_url: "https://api.example/file",
    },
  ],
};
function service(
  provider: "github" | "gitlab" | "gitea" = "github",
  credential: any = "secret",
  extra = {},
) {
  return new ReleaseService(
    {
      repositories: {
        docs: {
          provider,
          url: "https://example/group/nested/repo.git",
          apiUrl: "https://api.example/api",
          defaultRef: "main",
          credentialRef: "key",
          ...extra,
        },
      },
      sites: {},
    } as WorkspaceConfig,
    { key: credential },
  );
}
function mock(...responses: Response[]) {
  return vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation(async () => {
      const r = responses.shift();
      if (!r) throw Error("No response");
      return r;
    }),
  );
}
const json = (value: unknown, headers = {}) =>
  new Response(JSON.stringify(value), { headers });
afterEach(() => vi.unstubAllGlobals());
describe("ReleaseService", () => {
  it.each(["github", "gitlab", "gitea"] as const)(
    "maps %s metadata, paths, pagination and auth",
    async (provider) => {
      const release =
        provider === "gitlab"
          ? {
              ...raw,
              assets: {
                links: [
                  { id: 7, name: "a.bin", url: "https://api.example/file" },
                ],
              },
              description: "notes",
              _links: { self: "https://example/release" },
            }
          : raw;
      mock(
        json([release], { link: '<next>; rel="next"' }),
        json(release),
        json(release),
        new Response(new Uint8Array([0, 255, 13]), {
          headers: { etag: '"asset"' },
        }),
      );
      const svc = service(provider);
      const page = await svc.list("docs", { page: 2, perPage: 1 });
      expect(page.hasNext).toBe(true);
      expect(page.items[0].assets[0].downloadUrl).toBe(
        "/api/repositories/docs/releases/v%2F1/assets/7",
      );
      expect((await svc.get("docs", "v/1")).body).toBe("notes");
      const file = await svc.download("docs", "v/1", "7");
      expect(file.bytes).toEqual(Buffer.from([0, 255, 13]));
      expect(file.etag).toBe('"asset"');
      const calls = vi.mocked(fetch).mock.calls;
      expect(String(calls[0][0])).toContain(
        provider === "gitlab"
          ? "projects/group%2Fnested%2Frepo/releases?page=2&per_page=1"
          : `repos/group/nested/repo/releases?page=2&${provider === "gitea" ? "limit" : "per_page"}=1`,
      );
      expect(String(calls[1][0])).toContain(
        provider === "gitlab" ? "/releases/v%2F1" : "/releases/tags/v%2F1",
      );
      expect(calls[0][1]?.headers).toMatchObject(
        provider === "gitlab"
          ? { "PRIVATE-TOKEN": "secret" }
          : {
              Authorization: `${provider === "github" ? "Bearer" : "token"} secret`,
            },
      );
      if (provider === "github")
        expect(String(calls[3][0])).toContain("/releases/assets/7");
    },
  );
  it("uses basic auth, safe filenames, default metadata, GitLab next-page", async () => {
    mock(
      json([{ tag_name: "t", assets: { links: [] } }], { "x-next-page": "" }),
      json({
        tag_name: "t",
        assets: {
          links: [{ id: 1, name: 'a/\r"b', direct_asset_url: "/file" }],
        },
      }),
      new Response("ok"),
    );
    const svc = service("gitlab", { username: "u", password: "p" });
    expect(await svc.list("docs")).toMatchObject({
      page: 1,
      perPage: 20,
      hasNext: false,
      items: [{ id: "t", name: "t", body: "", assets: [], htmlUrl: "" }],
    });
    expect((await svc.download("docs", "t", "1")).filename).toBe("a___b");
    expect(vi.mocked(fetch).mock.calls[0][1]?.headers).toMatchObject({
      Authorization: "Basic dTpw",
    });
  });
  it("strips credentials across origins and follows relative redirects", async () => {
    mock(
      json(raw),
      new Response(null, {
        status: 302,
        headers: { location: "https://cdn.example/asset" },
      }),
      new Response(null, { status: 307, headers: { location: "/final" } }),
      new Response("ok"),
    );
    expect(
      (await service("gitea").download("docs", "v/1", "7")).bytes.toString(),
    ).toBe("ok");
    expect(vi.mocked(fetch).mock.calls[2][1]?.headers).not.toHaveProperty(
      "Authorization",
    );
  });
  it.each([0, -1, 1.2, NaN])("rejects invalid pagination %s", async (page) => {
    await expect(service().list("docs", { page })).rejects.toMatchObject({
      statusCode: 400,
    });
  });
  it("rejects unknown repository, missing credentials, invalid source/base/tag/assets", async () => {
    await expect(service().get("no", "t")).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(
      service("github", "", {}).get("docs", "t"),
    ).rejects.toMatchObject({ statusCode: 502 });
    await expect(
      service("github", "x", { url: "/tmp/repo" }).list("docs"),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      service("github", "x", { apiUrl: "file:///tmp" }).list("docs"),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(service().get("docs", "")).rejects.toMatchObject({
      statusCode: 400,
    });
    mock(json(raw));
    await expect(service().download("docs", "t", "none")).rejects.toMatchObject(
      { statusCode: 404 },
    );
    mock(json({ ...raw, assets: [{ id: 1 }] }));
    await expect(
      service("gitea").download("docs", "t", "1"),
    ).rejects.toMatchObject({ statusCode: 502 });
  });
  it.each([404, 401, 500])("maps upstream status %s", async (status) => {
    mock(new Response(null, { status }));
    await expect(service().list("docs")).rejects.toMatchObject({
      statusCode: status === 404 ? 404 : 502,
    });
  });
  it("rejects malformed responses and network failures", async () => {
    mock(new Response("not json"));
    await expect(service().list("docs")).rejects.toMatchObject({
      statusCode: 502,
    });
    mock(json({}));
    await expect(service().list("docs")).rejects.toMatchObject({
      statusCode: 502,
    });
    mock(json(null));
    await expect(service().get("docs", "t")).rejects.toMatchObject({
      statusCode: 502,
    });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(Error("secret")));
    await expect(service().list("docs")).rejects.toThrow(
      "Invalid provider response",
    );
  });
  it("bounds sizes, redirects and unsafe URLs", async () => {
    mock(
      new Response("x", {
        headers: { "content-length": String(33 * 1024 * 1024) },
      }),
    );
    await expect(service().list("docs")).rejects.toMatchObject({
      statusCode: 502,
    });
    mock(new Response(new Uint8Array(33 * 1024 * 1024)));
    await expect(service().list("docs")).rejects.toMatchObject({
      statusCode: 502,
    });
    for (const location of [
      undefined,
      "http://api.example/file",
      "file:///tmp/x",
      "https://u:p@api.example/",
    ]) {
      mock(
        new Response(null, {
          status: 302,
          headers: location ? { location } : {},
        }),
      );
      await expect(service().list("docs")).rejects.toMatchObject({
        statusCode: 502,
      });
    }
    mock(
      ...Array.from(
        { length: 6 },
        () =>
          new Response(null, { status: 302, headers: { location: "/again" } }),
      ),
    );
    await expect(service().list("docs")).rejects.toMatchObject({
      statusCode: 502,
    });
  });
  it("times out and clears timers", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url, init) =>
          new Promise((_resolve, reject) =>
            init.signal.addEventListener("abort", () =>
              reject(Error("aborted")),
            ),
          ),
      ),
    );
    const result = expect(service().list("docs")).rejects.toMatchObject({
      statusCode: 504,
    });
    await vi.advanceTimersByTimeAsync(15000);
    await result;
    vi.useRealTimers();
  });
  it("derives public and enterprise API bases and supports anonymous calls", async () => {
    for (const [provider, url, expected] of [
      [
        "github",
        "https://github.com/a/b.git",
        "https://api.github.com/repos/a/b/releases",
      ],
      [
        "github",
        "https://enterprise.test/a/b",
        "https://enterprise.test/api/v3/repos/a/b/releases",
      ],
      [
        "gitlab",
        "https://gitlab.test/a/b",
        "https://gitlab.test/api/v4/projects/a%2Fb/releases",
      ],
      [
        "gitea",
        "https://gitea.test/a/b",
        "https://gitea.test/api/v1/repos/a/b/releases",
      ],
    ] as const) {
      mock(json([]));
      await service(provider, "x", {
        url,
        apiUrl: undefined,
        credentialRef: undefined,
      }).list("docs", { perPage: 2 });
      expect(String(vi.mocked(fetch).mock.calls[0][0])).toContain(expected);
    }
  });
});

describe("malformed upstream metadata", () => {
  const invalidReleases = [
    { ...raw, tag_name: "\ud800" },
    null,
    [],
    42,
    "release",
    {},
    { ...raw, tag_name: 1 },
    { ...raw, tag_name: "" },
  ];
  it.each(invalidReleases.map((value, index) => [index, value] as const))(
    "rejects invalid release %s in list/get/download with 502",
    async (_index, value) => {
      for (const operation of ["list", "get", "download"] as const) {
        mock(json(operation === "list" ? [value] : value));
        const svc = service();
        const result =
          operation === "list"
            ? svc.list("docs")
            : operation === "get"
              ? svc.get("docs", "t")
              : svc.download("docs", "t", "7");
        await expect(result).rejects.toMatchObject({ statusCode: 502 });
        expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
      }
    },
  );
  const invalidAssets = [
    [{ id: "\ud800", name: "a", url: "/file" }],
    undefined,
    null,
    {},
    "assets",
    [null],
    [[]],
    ["asset"],
    [{}],
    [{ id: 0, name: "a", url: "/file" }],
    [{ id: {}, name: "a", url: "/file" }],
    [{ id: "", name: "a", url: "/file" }],
    [{ id: 1, name: 1, url: "/file" }],
    [{ id: 1, name: " ", url: "/file" }],
    [{ id: 1, name: "a" }],
    [{ id: 1, name: "a", url: 1 }],
    [{ id: 1, name: "a", url: " " }],
    [{ id: 1, name: "a", url: "http://[" }],
    [{ id: 1, name: "a", url: "javascript:alert(1)" }],
    [{ id: 1, name: "a", url: "https://user:pass@example/file" }],
    [{ id: 1, name: "a", url: "/file", size: -1 }],
    [{ id: 1, name: "a", url: "/file", size: "1" }],
    [{ id: 1, name: "a", url: "/file", content_type: {} }],
  ];
  it.each(["github", "gitlab", "gitea"] as const)(
    "rejects malformed %s assets for all operations",
    async (provider) => {
      for (const assets of invalidAssets)
        for (const operation of ["list", "get", "download"] as const) {
          const value = {
            ...raw,
            assets: provider === "gitlab" ? { links: assets } : assets,
          };
          mock(json(operation === "list" ? [value] : value));
          const svc = service(provider);
          await expect(
            operation === "list"
              ? svc.list("docs")
              : operation === "get"
                ? svc.get("docs", "t")
                : svc.download("docs", "t", "7"),
          ).rejects.toMatchObject({ statusCode: 502 });
          expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
        }
    },
  );
  it("accepts string asset IDs and valid relative download paths", async () => {
    mock(
      json({
        ...raw,
        assets: [
          {
            id: "asset-1",
            name: "file",
            url: "/file",
            size: 0,
            content_type: "application/octet-stream",
          },
        ],
      }),
    );
    expect((await service().get("docs", "t")).assets[0]).toMatchObject({
      id: "asset-1",
      name: "file",
    });
  });
});

describe("provider installation prefixes", () => {
  it.each([
    [
      "gitlab",
      "https://host/gitlab/api/v4",
      "https://host/gitlab/group/repo",
      "https://host/gitlab/api/v4/projects/group%2Frepo/releases",
    ],
    [
      "gitea",
      "https://host/gitea/api/v1/",
      "https://host/gitea/team/repo.git",
      "https://host/gitea/api/v1/repos/team/repo/releases",
    ],
    [
      "github",
      "https://host/prefix/api/v3",
      "https://host/prefix/org/repo",
      "https://host/prefix/api/v3/repos/org/repo/releases",
    ],
    [
      "gitlab",
      "https://host/tools/gitlab/api/v4",
      "https://host/tools/gitlab/group/nested/repo.git",
      "https://host/tools/gitlab/api/v4/projects/group%2Fnested%2Frepo/releases",
    ],
    [
      "gitlab",
      "https://host/gitlab/custom-api",
      "https://host/gitlab/group/repo",
      "https://host/gitlab/custom-api/projects/gitlab%2Fgroup%2Frepo/releases",
    ],
    [
      "gitlab",
      "https://host/gitlab/api/v4",
      "https://host/gitlab-other/group/repo",
      "https://host/gitlab/api/v4/projects/gitlab-other%2Fgroup%2Frepo/releases",
    ],
    [
      "gitlab",
      "https://host/api/v4",
      "https://host/gitlab/group/repo",
      "https://host/api/v4/projects/gitlab%2Fgroup%2Frepo/releases",
    ],
    [
      "gitlab",
      "https://host/gitlab/api/v4/extra",
      "https://host/gitlab/group/repo",
      "https://host/gitlab/api/v4/extra/projects/gitlab%2Fgroup%2Frepo/releases",
    ],
  ] as const)(
    "derives %s endpoint from %s and %s",
    async (provider, apiUrl, webUrl, endpoint) => {
      const release =
        provider === "gitlab" ? { ...raw, assets: { links: [] } } : raw;
      mock(json([release]), json(release));
      const svc = service(provider, "secret", {
        url: "ssh://git@host/unused.git",
        webUrl,
        apiUrl,
      });
      await svc.list("docs");
      await svc.get("docs", "v/1");
      expect(String(vi.mocked(fetch).mock.calls[0][0])).toBe(
        `${endpoint}?page=1&${provider === "gitea" ? "limit" : "per_page"}=20`,
      );
      expect(String(vi.mocked(fetch).mock.calls[1][0])).toBe(
        `${endpoint}/${provider === "gitlab" ? "" : "tags/"}v%2F1`,
      );
    },
  );
});

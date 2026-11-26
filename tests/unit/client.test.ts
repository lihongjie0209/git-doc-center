import { it, expect, vi } from "vitest";
import { createClient } from "../../packages/theme-sdk/src/client.js";
it("queries browser SDK using pinned commits and handles HTTP failures", async () => {
  const fetch = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => [],
    arrayBuffer: async () => new Uint8Array([1, 2]).buffer,
  });
  vi.stubGlobal("fetch", fetch);
  try {
    const sdk = createClient("/prefix");
    expect(await sdk.repositories.list()).toEqual([]);
    expect(await sdk.sites.list()).toEqual([]);
    const repository = sdk.repositories.get("a/b");
    await repository.refs("tag");
    expect(fetch).toHaveBeenLastCalledWith(
      "/prefix/api/repositories/a%2Fb/refs?kind=tag",
    );
    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ commitSha: "abc", sourceKey: "source" }),
    });
    const snapshot = await repository.snapshot({ kind: "tag", name: "v1" });
    expect(snapshot.commitSha).toBe("abc");
    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ content: '{"title":"docs"}' }),
    });
    expect(await snapshot.readJson("site.json")).toEqual({ title: "docs" });
    await snapshot.listDirectory();
    await snapshot.listDirectory("docs");
    await snapshot.getFileMetadata("README.md");
    expect(await snapshot.readBytes("a.png")).toEqual(new Uint8Array([1, 2]));
    expect(snapshot.assetUrl("a b.png")).toBe(
      "/prefix/_content/source/abc/a%20b.png",
    );
    await repository.snapshot();
    await snapshot.search("hello");
    const controller = new AbortController();
    await repository.search({
      query: "hello",
      commit: "abc",
      signal: controller.signal,
    });
    expect(fetch).toHaveBeenLastCalledWith(
      "/prefix/api/repositories/a%2Fb/search?q=hello&commit=abc",
      { signal: controller.signal },
    );
    await repository.search({ query: "hello", commit: "abc" });
    fetch.mockResolvedValueOnce({ ok: false, status: 500 });
    await expect(sdk.repositories.list()).rejects.toThrow("500");
    fetch.mockResolvedValueOnce({ ok: false, status: 404 });
    await expect(snapshot.readBytes("missing")).rejects.toThrow("404");
  } finally {
    vi.unstubAllGlobals();
  }
});
it("queries releases and registry files through encoded stable identifiers", async () => {
  const fetch = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => [],
    arrayBuffer: async () => new TextEncoder().encode("你好\0file").buffer,
  });
  vi.stubGlobal("fetch", fetch);
  try {
    const sdk = createClient("https://docs.example.test/");
    await sdk.npm.list();
    const release = sdk.repositories.get("company").releases;
    await release.list({ page: 2, perPage: 10 });
    expect(fetch).toHaveBeenLastCalledWith(
      "https://docs.example.test/api/repositories/company/releases?page=2&perPage=10",
    );
    await release.list({ page: undefined });
    expect(fetch).toHaveBeenLastCalledWith(
      "https://docs.example.test/api/repositories/company/releases?",
    );
    await release.get("v1/preview");
    expect(fetch).toHaveBeenLastCalledWith(
      "https://docs.example.test/api/repositories/company/releases/v1%2Fpreview",
    );
    expect(release.assetUrl("v1", "123")).toBe(
      "https://docs.example.test/api/repositories/company/releases/v1/assets/123",
    );
    expect(await release.readAsset("v1", "123")).toBeInstanceOf(Uint8Array);
    const npm = sdk.npm.get("private");
    expect(npm.fileUrl("@company/attachments", "1.2.3", "files/a b.pdf")).toBe(
      "https://docs.example.test/api/npm/private/files/%40company%2Fattachments/1.2.3/files/a%20b.pdf",
    );
    expect(await npm.readText("pkg", "1.2.3", "file.txt")).toBe("你好\0file");
    expect(await npm.readBytes("pkg", "1.2.3", "file.bin")).toBeInstanceOf(
      Uint8Array,
    );
    fetch.mockResolvedValueOnce({ ok: false, status: 404 });
    await expect(npm.readBytes("pkg", "1.2.3", "missing")).rejects.toThrow(
      "404",
    );
    for (const path of [
      "",
      "/etc/passwd",
      "../secret",
      "a/./b",
      "a\\b",
      "a\0b",
      "a//b",
    ])
      expect(() => npm.fileUrl("pkg", "1.2.3", path)).toThrow("path");
  } finally {
    vi.unstubAllGlobals();
  }
});

import { it, expect, vi } from "vitest";
import {
  createThemeSDK,
  createServerSDK,
} from "../../packages/core/src/server-sdk.js";
import { Repository, RepositoryRegistry } from "../../packages/core/src/git.js";
import type { Platform } from "../../packages/core/src/platform.js";
const config = {
  repositories: {
    repo: { url: "/tmp", provider: "gitea" as const, defaultRef: "main" },
  },
  npmRegistries: {
    private: { url: "http://registry.test", credentialRef: "secret" },
  },
  sites: {},
};
it("provides content and resource services while keeping local credentials out of registry metadata", async () => {
  const repo = new Repository("repo", config.repositories.repo, "/tmp");
  const refs = vi.spyOn(repo, "refs").mockResolvedValue([]);
  const snapshot = vi
    .spyOn(repo, "snapshot")
    .mockResolvedValue({ commitSha: "a" } as any);
  const registry = new RepositoryRegistry(new Map([["repo", repo]]));
  const call = vi
    .fn()
    .mockResolvedValue({ base64: Buffer.from("你好").toString("base64") });
  const sdk = createThemeSDK(config, registry, call);
  expect(sdk.repositories.list()).toHaveLength(1);
  await sdk.repositories.get("repo").refs("tag");
  await sdk.repositories.get("repo").snapshot();
  expect(refs).toHaveBeenCalledWith("tag");
  expect(snapshot).toHaveBeenCalled();
  const releases = sdk.repositories.get("repo").releases;
  await releases.list({ page: 1 });
  await releases.get("v1");
  expect(releases.assetUrl("v1", "1")).toContain("/repo/releases/v1/assets/1");
  expect(await releases.readAsset("v1", "1")).toEqual(
    new TextEncoder().encode("你好"),
  );
  expect(sdk.npm.list()).toEqual([
    { id: "private", url: "http://registry.test" },
  ]);
  expect(
    sdk.npm.get("private").fileUrl("@scope/pkg", "1.0.0", "a b.txt"),
  ).toContain("%40scope%2Fpkg/1.0.0/a%20b.txt");
  expect(await sdk.npm.get("private").readText("pkg", "1.0.0", "a.txt")).toBe(
    "你好",
  );
  expect(
    await sdk.npm.get("private").readBytes("pkg", "1.0.0", "a.txt"),
  ).toEqual(new TextEncoder().encode("你好"));
  expect(() => sdk.npm.get("missing")).toThrow("not found");
  expect(() => sdk.npm.get("__proto__")).toThrow("not found");
  expect(
    createThemeSDK(
      { repositories: {}, sites: {} },
      new RepositoryRegistry(new Map()),
      call,
    ).npm.list(),
  ).toEqual([]);
  expect(() => createServerSDK({} as Platform)).toThrow("not started");
  const release = {
    config: {
      ...config,
      sites: { docs: { title: "Docs", basePath: "/", options: {} } },
    },
    repositories: registry,
    resources: { call },
  };
  const server = createServerSDK({ current: release } as unknown as Platform);
  expect(server.sites.list()).toEqual([
    { id: "docs", title: "Docs", basePath: "/", options: {} },
  ]);
  expect(server.npm.list()).toHaveLength(1);
  const noResources = createServerSDK({
    current: { config, repositories: registry },
    bootstrap: { credentials: {} },
    root: "/tmp",
  } as unknown as Platform);
  expect(noResources.npm.list()).toHaveLength(1);
});

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
const { install, render, close, resolveVersion } = vi.hoisted(() => ({
  install: vi.fn(),
  resolveVersion: vi.fn(async (theme: { version: string }) => theme.version),
  render: vi.fn(),
  close: vi.fn(),
}));
vi.mock("../../packages/core/src/themes.js", () => ({
  ThemeManager: class {
    install = install;
    resolveVersion = resolveVersion;
  },
}));
vi.mock("../../packages/core/src/runtime.js", () => ({
  ThemeRuntime: class {
    render = render;
    close = close;
  },
}));
import { Platform } from "../../packages/core/src/platform.js";
import {
  bootstrapSchema,
  workspaceSchema,
} from "../../packages/core/src/config.js";
import { git } from "../../packages/core/src/git.js";
import { localRepository, emptyConfig } from "../helpers.js";
const site = {
  title: "Docs",
  basePath: "/",
  theme: { package: "@test/theme", version: "1.0.0" },
};
describe("atomic releases", () => {
  let root: string;
  const platforms: Platform[] = [];
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "platform-"));
    install
      .mockReset()
      .mockResolvedValue({ id: "theme", serverEntry: "/unused" });
    render.mockReset().mockResolvedValue({ status: 200, html: "" });
    close.mockReset();
    resolveVersion
      .mockReset()
      .mockImplementation(async (theme: { version: string }) => theme.version);
  });
  afterEach(async () => {
    for (const platform of platforms.splice(0)) await platform.close();
    await rm(root, { recursive: true, force: true });
  });
  function platform(defaults = emptyConfig, remote?: object) {
    const p = new Platform(bootstrapSchema.parse({ defaults, remote }), root);
    platforms.push(p);
    return p;
  }
  it("activates complete releases and drains previous requests", async () => {
    const p = platform();
    expect(() => p.acquire()).toThrow("not started");
    await p.start();
    const config = workspaceSchema.parse({
      repositories: {},
      sites: { docs: site },
    });
    await p.apply(config);
    const lease = p.acquire();
    const old = p.current;
    await p.apply({
      ...config,
      sites: { docs: { ...config.sites.docs, title: "Updated" } },
    });
    expect(p.current).not.toBe(old);
    expect(old?.retired).toBe(true);
    expect(close).not.toHaveBeenCalled();
    lease.dispose();
    lease.dispose();
    expect(close).toHaveBeenCalledTimes(2);
    await p.rollback();
    expect(p.current?.config.sites.docs.title).toBe("Docs");
  });
  it("preserves the current release on install or smoke failure and serializes updates", async () => {
    const p = platform();
    await p.start();
    const old = p.current;
    const config = workspaceSchema.parse({
      repositories: {},
      sites: { docs: site, other: { ...site, basePath: "/other" } },
    });
    render.mockResolvedValueOnce({ status: 500 });
    await expect(p.apply(config)).rejects.toThrow("smoke");
    expect(p.current).toBe(old);
    expect(close).toHaveBeenCalled();
    install.mockRejectedValueOnce(new Error("install failed"));
    await expect(p.apply(config)).rejects.toThrow("install failed");
    expect(p.current).toBe(old);
    await Promise.all([p.apply(config), p.apply(emptyConfig)]);
    expect(p.current?.config).toEqual(emptyConfig);
    expect(await p.refresh()).toBe(true);
  });
  it("validates local credential references and rollback availability", async () => {
    const p = platform();
    await p.start();
    await expect(p.rollback()).rejects.toThrow("No previous");
    await expect(
      p.apply(
        workspaceSchema.parse({
          repositories: { docs: { url: "/unused", credentialRef: "missing" } },
          sites: {},
        }),
      ),
    ).rejects.toThrow("Missing credential");
  });
  it("starts from local defaults, applies remote Git config, and retains last good after invalid updates", async () => {
    const source = await localRepository();
    try {
      const config = {
        repositories: { docs: { url: source, provider: "gitea" } },
        sites: { docs: site },
      };
      await writeFile(join(source, "workspace.yaml"), JSON.stringify(config));
      await git(["add", "."], source);
      await git(["commit", "-m", "config"], source);
      const p = platform(emptyConfig, { url: source, intervalMs: 100000 });
      await p.start();
      expect(p.current?.config.sites.docs.title).toBe("Docs");
      await writeFile(join(source, "workspace.yaml"), "invalid: true");
      await git(["add", "."], source);
      await git(["commit", "-m", "invalid"], source);
      const old = p.current;
      expect(await p.refresh()).toBe(false);
      expect(p.current).toBe(old);
      expect(p.lastError).toBeDefined();
    } finally {
      await rm(source, { recursive: true, force: true });
    }
  });
  it("keeps local defaults when remote credentials are missing", async () => {
    const p = platform(emptyConfig, {
      url: "/unused",
      credentialRef: "missing",
      intervalMs: 100000,
    });
    await p.start();
    expect(p.current?.config).toEqual(emptyConfig);
    expect(p.lastError).toContain("credential");
  });
});
it("validates NPM credentials and prewarms every declared domain mount", async () => {
  const root = await mkdtemp(join(tmpdir(), "platform-bindings-"));
  const p = new Platform(
    bootstrapSchema.parse({ defaults: emptyConfig }),
    root,
  );
  install.mockResolvedValue({ id: "theme", serverEntry: "/unused" });
  render.mockResolvedValue({ html: "", status: 200 });
  try {
    await p.start();
    await expect(
      p.apply({
        ...emptyConfig,
        npmRegistries: {
          private: { url: "https://npm.test", credentialRef: "missing" },
        },
      }),
    ).rejects.toThrow("Missing credential");
    const config = workspaceSchema.parse({
      repositories: {},
      npmRegistries: { public: { url: "https://registry.npmjs.org" } },
      sites: {
        docs: {
          ...site,
          bindings: [
            { domain: "a.test", basePath: "/" },
            { domain: "b.test", basePath: "/docs" },
          ],
        },
      },
    });
    render.mockClear();
    await p.apply(config);
    expect(render).toHaveBeenCalledTimes(4);
    expect(render.mock.calls.map((call) => call[7])).toContainEqual({
      hostname: "b.test",
      basePath: "/docs",
    });
    expect(p.current?.resources.npm.list()).toEqual([
      { id: "public", url: "https://registry.npmjs.org" },
    ]);
  } finally {
    await p.close();
    await rm(root, { recursive: true, force: true });
  }
});
it("refreshes moving selectors independently of config/refs and rolls back exact versions", async () => {
  const root = await mkdtemp(join(tmpdir(), "platform-selectors-"));
  const config = workspaceSchema.parse({
    repositories: {},
    sites: { docs: { ...site, theme: { ...site.theme, version: "latest" } } },
  });
  const p = new Platform(bootstrapSchema.parse({ defaults: config }), root);
  resolveVersion.mockReset().mockResolvedValue("1.0.0");
  install
    .mockReset()
    .mockResolvedValue({ id: "theme", serverEntry: "/unused" });
  render.mockReset().mockResolvedValue({ html: "", status: 200 });
  try {
    await p.start();
    const first = p.current;
    expect(first?.themeVersions).toEqual({ docs: "1.0.0" });
    expect(first?.config.sites.docs.theme.version).toBe("latest");
    install.mockClear();
    expect(await p.refresh()).toBe(true);
    expect(p.current).toBe(first);
    expect(install).not.toHaveBeenCalled();
    resolveVersion.mockResolvedValue("1.1.0");
    expect(await p.refresh()).toBe(true);
    expect(p.current?.id).not.toBe(first?.id);
    expect(install).toHaveBeenLastCalledWith({
      ...config.sites.docs.theme,
      version: "1.1.0",
    });
    expect(p.releases()[0].themeVersions).toEqual({ docs: "1.1.0" });
    resolveVersion.mockClear().mockResolvedValue("2.0.0");
    await p.rollback();
    expect(resolveVersion).not.toHaveBeenCalled();
    expect(p.current?.themeVersions.docs).toBe("1.0.0");
    expect(p.current?.config.sites.docs.theme.version).toBe("latest");
    expect(await p.refresh()).toBe(true);
    expect(p.current?.themeVersions.docs).toBe("2.0.0");
    const good = p.current;
    resolveVersion.mockRejectedValueOnce(new Error("Registry unavailable"));
    expect(await p.refresh()).toBe(false);
    expect(p.current).toBe(good);
    expect(p.lastError).toContain("Registry unavailable");
    resolveVersion.mockResolvedValue("3.0.0");
    render.mockResolvedValueOnce({ html: "", status: 500 });
    expect(await p.refresh()).toBe(false);
    expect(p.current).toBe(good);
    const saved = JSON.parse(
      await import("node:fs/promises").then((fs) =>
        fs.readFile(join(root, "last-good.json"), "utf8"),
      ),
    );
    expect(saved.themeVersions).toEqual({ docs: "2.0.0" });
    expect(saved.config.sites.docs.theme.version).toBe("latest");
    const history = (p as any).history;
    history[history.length - 1].themeVersions = {};
    await expect(p.rollback()).rejects.toThrow("Missing pinned theme version");
    expect(p.current).toBe(good);
  } finally {
    await p.close();
    await rm(root, { recursive: true, force: true });
  }
});
it("resolves shared selectors once per refresh and preserves per-site locks", async () => {
  const root = await mkdtemp(join(tmpdir(), "platform-shared-selector-"));
  const config = workspaceSchema.parse({
    repositories: {},
    sites: {
      a: { ...site, theme: { ...site.theme, version: "^1.0.0" } },
      b: {
        ...site,
        basePath: "/b",
        theme: { ...site.theme, version: "^1.0.0" },
      },
    },
  });
  const p = new Platform(bootstrapSchema.parse({ defaults: config }), root);
  resolveVersion.mockReset().mockResolvedValue("1.2.3");
  install
    .mockReset()
    .mockResolvedValue({ id: "theme", serverEntry: "/unused" });
  render.mockReset().mockResolvedValue({ html: "", status: 200 });
  try {
    await p.start();
    expect(resolveVersion).toHaveBeenCalledTimes(1);
    expect(p.current?.themeVersions).toEqual({ a: "1.2.3", b: "1.2.3" });
  } finally {
    await p.close();
    await rm(root, { recursive: true, force: true });
  }
});
it("coalesces overlapping refresh triggers while a moving selector is resolving", async () => {
  const root = await mkdtemp(join(tmpdir(), "platform-selector-coalesce-"));
  const config = workspaceSchema.parse({
    repositories: {},
    sites: { docs: { ...site, theme: { ...site.theme, version: "latest" } } },
  });
  const p = new Platform(bootstrapSchema.parse({ defaults: config }), root);
  resolveVersion.mockReset().mockResolvedValue("1.0.0");
  install
    .mockReset()
    .mockResolvedValue({ id: "theme", serverEntry: "/unused" });
  render.mockReset().mockResolvedValue({ html: "", status: 200 });
  try {
    await p.start();
    resolveVersion.mockClear();
    let finish!: (version: string) => void;
    resolveVersion.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        }),
    );
    const first = p.refresh(),
      second = p.refresh();
    expect(first).toBe(second);
    await vi.waitFor(() => expect(resolveVersion).toHaveBeenCalledTimes(1));
    finish("1.1.0");
    expect(await first).toBe(true);
    expect(p.current?.themeVersions.docs).toBe("1.1.0");
    resolveVersion.mockResolvedValue("1.1.0");
    expect(await p.refresh()).toBe(true);
    expect(resolveVersion).toHaveBeenCalledTimes(2);
  } finally {
    await p.close();
    await rm(root, { recursive: true, force: true });
  }
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Platform } from "../../packages/core/src/platform.js";
import { bootstrapSchema } from "../../packages/core/src/config.js";
import { ThemeManager } from "../../packages/core/src/themes.js";

const exec = promisify(execFile);
const registry = process.env.NPM_REGISTRY ?? "http://127.0.0.1:14873";
const suffix = `${Date.now().toString(36)}-${process.pid}`;
const username = `theme-selectors-${suffix}`;
const name = `@docs-test/theme-selectors-${suffix}`;
let root: string, npmrc: string, manager: ThemeManager;
async function npm(args: string[], cwd = root) {
  await exec(
    "npm",
    [
      ...args,
      "--registry",
      registry,
      "--userconfig",
      npmrc,
      "--ignore-scripts",
    ],
    { cwd, timeout: 120000 },
  );
}
async function publish(version: string, broken?: "manifest" | "render") {
  const directory = join(root, version);
  await mkdir(directory);
  await writeFile(
    join(directory, "package.json"),
    JSON.stringify({
      name,
      version,
      type: "module",
      scripts: { install: "exit 99" },
    }),
  );
  await writeFile(
    join(directory, "theme.manifest.json"),
    JSON.stringify({
      apiVersion: broken === "manifest" ? 999 : 1,
      serverEntry: "server.mjs",
    }),
  );
  await writeFile(
    join(directory, "server.mjs"),
    `export const version = "${version}"; export default { load() { ${broken === "render" ? "throw new Error('render failed')" : "return {data: version}"} }, Page({data}) { return data; } };`,
  );
  await npm(["publish", "--tag", "candidate"], directory);
}
describe("real private Verdaccio theme selectors", () => {
  beforeAll(async () => {
    await mkdir(".data", { recursive: true });
    root = await mkdtemp(resolve(".data/theme-selectors-"));
    const response = await fetch(
      `${registry}/-/user/org.couchdb.user:${username}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: username,
          password: "integration-only-123",
          email: `${username}@example.test`,
          type: "user",
          roles: [],
        }),
      },
    );
    expect(response.ok).toBe(true);
    const { token } = (await response.json()) as { token: string };
    npmrc = join(root, "npmrc");
    await writeFile(
      npmrc,
      `registry=${registry}/\n//${new URL(registry).host}/:_authToken=${token}\n`,
      { mode: 0o600 },
    );
    await publish("1.0.0");
    await publish("1.1.0");
    await npm(["dist-tag", "add", `${name}@1.0.0`, "latest"]);
    manager = new ThemeManager(join(root, "artifacts"), npmrc);
  });
  afterAll(async () => {
    if (root) await rm(root, { recursive: true, force: true });
  });
  it("authenticates metadata queries and resolves tags/ranges to immutable artifacts", async () => {
    expect(
      (await fetch(`${registry}/${encodeURIComponent(name)}`)).status,
    ).toBe(401);
    const spec = { package: name, registry, version: "latest" };
    await expect(
      new ThemeManager(join(root, "anonymous")).resolveVersion(spec),
    ).rejects.toThrow();
    const first = await manager.install(spec);
    expect(first.version).toBe("1.0.0");
    const ranged = await manager.install({ ...spec, version: "^1.0.0" });
    expect(ranged.version).toBe("1.1.0");
    await npm(["dist-tag", "add", `${name}@1.1.0`, "latest"]);
    const second = await manager.install(spec);
    expect(second.id).toBe(ranged.id);
    expect(second.id).not.toBe(first.id);
    expect(await readFile(first.serverEntry, "utf8")).toContain("1.0.0");
    expect(await manager.install({ ...spec, version: "1.0.0" })).toEqual(first);
    await expect(
      manager.install({ ...spec, version: "^9.0.0" }),
    ).rejects.toThrow();
  });
  it("refreshes moving tags, keeps successful releases and rolls back exact versions", async () => {
    await npm(["dist-tag", "add", `${name}@1.0.0`, "latest"]);
    const platform = new Platform(
      bootstrapSchema.parse({
        npmUserConfig: npmrc,
        defaults: {
          repositories: {},
          sites: {
            portal: {
              title: "Selectors",
              basePath: "/",
              theme: { package: name, version: "latest", registry },
            },
          },
        },
      }),
      join(root, "platform"),
    );
    try {
      await platform.start();
      const first = platform.current!;
      expect(first.themeVersions).toEqual({ portal: "1.0.0" });
      expect(first.config.sites.portal.theme.version).toBe("latest");
      expect(await platform.refresh()).toBe(true);
      expect(platform.current).toBe(first);
      await npm(["dist-tag", "add", `${name}@1.1.0`, "latest"]);
      expect(await platform.refresh()).toBe(true);
      const second = platform.current!;
      expect(second.id).not.toBe(first.id);
      expect(second.themeVersions.portal).toBe("1.1.0");
      expect(await platform.refresh()).toBe(true);
      expect(platform.current).toBe(second);
      for (const [version, broken] of [
        ["2.0.0", "manifest"],
        ["3.0.0", "render"],
      ] as const) {
        await publish(version, broken);
        await npm(["dist-tag", "add", `${name}@${version}`, "latest"]);
        expect(await platform.refresh()).toBe(false);
        expect(platform.current).toBe(second);
      }
      await npm(["dist-tag", "rm", name, "latest"]);
      expect(await platform.refresh()).toBe(false);
      expect(platform.current).toBe(second);
      await platform.rollback();
      expect(platform.current!.id).toBe(first.id);
      expect(platform.current!.themeVersions.portal).toBe("1.0.0");
      await npm(["dist-tag", "add", `${name}@1.1.0`, "latest"]);
      expect(await platform.refresh()).toBe(true);
      expect(platform.current!.themeVersions.portal).toBe("1.1.0");
    } finally {
      await platform.close();
    }
  });
  it("refreshes ranges, excludes implicit prereleases and follows explicit tags in either direction", async () => {
    const config = bootstrapSchema.parse({
      npmUserConfig: npmrc,
      defaults: {
        repositories: {},
        sites: {
          portal: {
            title: "Range selectors",
            basePath: "/",
            theme: { package: name, version: "^1.0.0", registry },
          },
        },
      },
    });
    const platform = new Platform(config, join(root, "range-platform"));
    try {
      await platform.start();
      const first = platform.current!;
      expect(first.themeVersions.portal).toBe("1.1.0");
      await publish("1.2.0");
      expect(await platform.refresh()).toBe(true);
      const stable = platform.current!;
      expect(stable.id).not.toBe(first.id);
      expect(stable.themeVersions.portal).toBe("1.2.0");
      expect(stable.config.sites.portal.theme.version).toBe("^1.0.0");
      await publish("1.3.0-beta.1");
      expect(await platform.refresh()).toBe(true);
      expect(platform.current).toBe(stable);
      await npm(["dist-tag", "add", `${name}@1.3.0-beta.1`, "next"]);
      const tagged = structuredClone(stable.config);
      tagged.sites.portal.theme.version = "next";
      await platform.apply(tagged);
      expect(platform.current!.themeVersions.portal).toBe("1.3.0-beta.1");
      expect(platform.current!.config.sites.portal.theme.version).toBe("next");
      await npm(["dist-tag", "add", `${name}@1.0.0`, "next"]);
      expect(await platform.refresh()).toBe(true);
      expect(platform.current!.themeVersions.portal).toBe("1.0.0");
      expect(platform.current!.themes.get("portal")!.version).toBe("1.0.0");
      const lowered = platform.current;
      expect(await platform.refresh()).toBe(true);
      expect(platform.current).toBe(lowered);
    } finally {
      await platform.close();
    }
  }, 120000);
  it("installs an actual build-metadata tarball using normalized fixed identity", async () => {
    await publish("4.0.0+build.123");
    const artifact = await manager.install({
      package: name,
      version: "v4.0.0+build.123",
      registry,
    });
    expect(artifact.version).toBe("4.0.0");
    const pkg = JSON.parse(
      await readFile(join(artifact.directory, "package.json"), "utf8"),
    );
    // npm publish may normalize the registry key while retaining metadata in the tarball.
    expect(["4.0.0", "4.0.0+build.123"]).toContain(pkg.version);
    expect(await readFile(artifact.serverEntry, "utf8")).toContain(
      "4.0.0+build.123",
    );
    expect(
      await manager.install({ package: name, version: "4.0.0", registry }),
    ).toEqual(artifact);
  });
});

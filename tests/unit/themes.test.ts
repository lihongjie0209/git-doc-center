import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mkdtemp, mkdir, writeFile, rm, readdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
const { install } = vi.hoisted(() => ({ install: vi.fn() }));
vi.mock("node:child_process", () => ({
  execFile: Object.assign(vi.fn(), {
    [Symbol.for("nodejs.util.promisify.custom")]: install,
  }),
}));
import { ThemeManager, inside } from "../../packages/core/src/themes.js";
describe("theme artifacts", () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "themes-"));
    install.mockReset();
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });
  function fixture(manifest: object) {
    install.mockImplementation(
      async (_: string, args: string[], options: { cwd: string }) => {
        const directory = join(options.cwd, "node_modules", "@test/theme");
        await mkdir(directory, { recursive: true });
        await writeFile(
          join(directory, "theme.manifest.json"),
          JSON.stringify(manifest),
        );
        await writeFile(join(directory, "server.mjs"), "export default {}");
        await mkdir(join(directory, "client"));
        await writeFile(join(directory, "client/main.js"), "");
        return { stdout: "" };
      },
    );
  }
  it("installs isolated packages and reuses validated artifacts", async () => {
    fixture({
      apiVersion: 1,
      serverEntry: "server.mjs",
      clientEntry: "client/main.js",
    });
    const manager = new ThemeManager(root, "/tmp/local-npmrc");
    const spec = {
      package: "@test/theme",
      version: "1.0.0",
      registry: "https://npm.example.com",
    };
    const artifact = await manager.install(spec);
    expect(artifact.serverEntry).toContain("server.mjs");
    expect(artifact.clientEntry).toBe("client/main.js");
    expect(await manager.install(spec)).toEqual(artifact);
    expect(install).toHaveBeenCalledTimes(1);
    expect(install.mock.calls[0][1]).toContain("--ignore-scripts");
    expect(install.mock.calls[0][1]).toContain("--userconfig");
  });
  it("reuses the winner when two services install the same immutable artifact", async () => {
    fixture({ apiVersion: 1, serverEntry: "server.mjs" });
    const spec = { package: "@test/theme", version: "1.0.0" };
    const [a, b] = await Promise.all([
      new ThemeManager(root).install(spec),
      new ThemeManager(root).install(spec),
    ]);
    expect(a).toEqual(b);
    expect(
      (await readdir(root)).filter((name) => name.startsWith("prepare-")),
    ).toEqual([]);
  });
  it("supports server-only packages", async () => {
    fixture({ apiVersion: 1, serverEntry: "server.mjs" });
    expect(
      (
        await new ThemeManager(root).install({
          package: "@test/theme",
          version: "1.0.0",
        })
      ).clientEntry,
    ).toBeUndefined();
  });
  it("rejects incompatible, missing and escaping entries without activating", async () => {
    for (const manifest of [
      { apiVersion: 2, serverEntry: "server.mjs" },
      { apiVersion: 1, serverEntry: "../secret" },
      { apiVersion: 1, serverEntry: "missing.js" },
    ]) {
      fixture(manifest);
      await expect(
        new ThemeManager(root).install({
          package: "@test/theme",
          version: "1.0.0",
        }),
      ).rejects.toThrow();
      expect(await readdir(root)).toEqual([]);
    }
    expect(() => inside(root, "/etc/passwd")).toThrow();
    expect(() => inside(root, "..")).toThrow();
    install.mockRejectedValue(new Error("registry unavailable"));
    await expect(
      new ThemeManager(root).install({
        package: "@test/theme",
        version: "1.0.0",
      }),
    ).rejects.toThrow("registry unavailable");
  });
});

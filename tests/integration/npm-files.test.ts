import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { NpmFileService } from "../../packages/core/src/npm-files.js";

const exec = promisify(execFile);
const registry = process.env.NPM_REGISTRY ?? "http://127.0.0.1:14873";
const suffix = `${Date.now().toString(36)}-${process.pid}`;
const username = `npm-files-${suffix}`;
const password = "npm-files-integration-only-123";
const plain = `npm-files-${suffix}`;
const scoped = `@docs-test/npm-files-${suffix}`;
const binary = Buffer.from([0, 1, 127, 128, 255, 13, 10]);
let root: string, svc: NpmFileService, basic: NpmFileService;
describe("real Verdaccio npm file downloads", () => {
  beforeAll(async () => {
    await mkdir(".data", { recursive: true });
    root = await mkdtemp(".data/npm-files-integration-");
    const response = await fetch(
      `${registry}/-/user/org.couchdb.user:${username}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: username,
          password,
          email: `${username}@example.com`,
          type: "user",
          roles: [],
        }),
      },
    );
    expect(response.ok).toBe(true);
    const { token } = (await response.json()) as { token: string };
    const npmrc = join(process.cwd(), root, "npmrc");
    await writeFile(
      npmrc,
      `registry=${registry}/\n//${new URL(registry).host}/:_authToken=${token}\n`,
      { mode: 0o600 },
    );
    for (const [name, version] of [
      [plain, "1.0.0"],
      [plain, "1.1.0"],
      [scoped, "1.0.0"],
    ]) {
      const directory = join(
        root,
        `${name === plain ? "plain" : "scope"}-${version}`,
      );
      await mkdir(directory, { recursive: true });
      await writeFile(
        join(directory, "package.json"),
        JSON.stringify({
          name,
          version,
          files: ["data.bin", "version.txt"],
          scripts: { install: "exit 99" },
        }),
      );
      await writeFile(join(directory, "data.bin"), binary);
      await writeFile(join(directory, "version.txt"), version);
      await exec(
        "npm",
        [
          "publish",
          "--registry",
          registry,
          "--userconfig",
          npmrc,
          "--ignore-scripts",
        ],
        { cwd: directory, timeout: 60000 },
      );
    }
    const config = {
      repositories: {},
      sites: {},
      npmRegistries: { private: { url: registry, credentialRef: "auth" } },
    };
    svc = new NpmFileService(config, { auth: token }, root);
    basic = new NpmFileService(config, { auth: { username, password } }, root);
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    if (root) await rm(root, { recursive: true, force: true });
  });
  it("requires private authentication and reads token/basic binary bytes", async () => {
    expect(
      (await fetch(`${registry}/${encodeURIComponent(scoped)}`)).status,
    ).toBe(401);
    expect(
      (await svc.readFile("private", scoped, "1.0.0", "data.bin")).bytes,
    ).toEqual(binary);
    expect(
      (await basic.readFile("private", scoped, "1.0.0", "data.bin")).bytes,
    ).toEqual(binary);
    const anonymous = new NpmFileService(
      {
        repositories: {},
        sites: {},
        npmRegistries: { private: { url: registry } },
      },
      {},
      root,
    );
    await expect(
      anonymous.readFile("private", scoped, "1.0.0", "data.bin"),
    ).rejects.toMatchObject({ statusCode: 502 });
  });
  it("isolates exact versions and caches concurrent reads", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    const results = await Promise.all([
      svc.readFile("private", plain, "1.0.0", "version.txt"),
      svc.readFile("private", plain, "1.0.0", "data.bin"),
    ]);
    expect(results[0].bytes.toString()).toBe("1.0.0");
    expect(results[1].bytes).toEqual(binary);
    expect(spy).toHaveBeenCalledTimes(2);
    await svc.readFile("private", plain, "1.0.0", "version.txt");
    expect(spy).toHaveBeenCalledTimes(2);
    expect(
      (
        await svc.readFile("private", plain, "1.1.0", "version.txt")
      ).bytes.toString(),
    ).toBe("1.1.0");
    expect(spy).toHaveBeenCalledTimes(4);
    spy.mockRestore();
  });
  it("rejects missing versions/files and traversal", async () => {
    await expect(
      svc.readFile("private", plain, "9.9.9", "data.bin"),
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(
      svc.readFile("private", plain, "1.0.0", "missing.bin"),
    ).rejects.toMatchObject({ statusCode: 404 });
    for (const path of [
      "../package.json",
      "%2e%2e/package.json",
      "/package.json",
      "a\\b",
    ])
      await expect(
        svc.readFile("private", plain, "1.0.0", path),
      ).rejects.toMatchObject({ statusCode: 400 });
  });
});

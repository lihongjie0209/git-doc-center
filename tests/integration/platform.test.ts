import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, writeFile, rm, cp } from "node:fs/promises";
import { createServer as createNetServer } from "node:net";
import { pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServerSDK } from "../../packages/core/src/server-sdk.js";
import { createClient } from "../../packages/theme-sdk/src/client.js";
import { chromium, type Browser } from "@playwright/test";
import {
  Platform,
  bootstrapSchema,
  createServer,
  git,
} from "../../packages/core/src/index.js";
import type { WorkspaceConfig } from "../../packages/core/src/config.js";
import { localRepository } from "../helpers.js";
const exec = promisify(execFile);
const gitea = process.env.GITEA_URL ?? "http://127.0.0.1:13000";
const registry = process.env.NPM_REGISTRY ?? "http://127.0.0.1:14873";
const suffix = Date.now().toString(36);
const username = `docs-${suffix}`;
const password = "integration-only-password-123";
const credential = { username, password };
const auth = `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`;
describe("Gitea + Verdaccio end-to-end", () => {
  let root: string,
    npmrc: string,
    themeName: string,
    platform: Platform,
    browser: Browser;
  let npmToken: string;
  let server: ReturnType<typeof createServer>, address: string;
  const sources: string[] = [];
  const repos: Record<string, string> = {};
  async function repository(name: string, isPrivate = false) {
    const response = await fetch(`${gitea}/api/v1/user/repos`, {
      method: "POST",
      headers: { Authorization: auth, "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        private: isPrivate,
        default_branch: "main",
      }),
    });
    expect(response.status).toBe(201);
    const source = await localRepository();
    sources.push(source);
    const url = `${gitea}/${username}/${name}.git`;
    await git(["remote", "add", "origin", url], source);
    await git(["push", "--all", "origin"], source, credential);
    await git(["push", "--tags", "origin"], source, credential);
    repos[name] = source;
    return url;
  }
  async function publish(version: string, invalid = false) {
    const directory = join(root, `theme-${version}`);
    await cp(resolve("fixtures/theme"), directory, { recursive: true });
    const pkg = JSON.parse(
      await readFile(join(directory, "package.json"), "utf8"),
    );
    pkg.name = themeName;
    pkg.version = version;
    await writeFile(join(directory, "package.json"), JSON.stringify(pkg));
    const serverPath = join(directory, "server/main.mjs");
    await writeFile(
      serverPath,
      (await readFile(serverPath, "utf8")).replaceAll(
        "context.site.title",
        `context.site.title + " [theme-${version}]"`,
      ),
    );
    if (invalid)
      await writeFile(
        join(directory, "theme.manifest.json"),
        JSON.stringify({ apiVersion: 999, serverEntry: "server/main.mjs" }),
      );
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
      { cwd: directory, timeout: 120000 },
    );
  }
  async function pushConfig(config: unknown) {
    await writeFile(
      join(repos.config, "workspace.yaml"),
      JSON.stringify(config),
    );
    await git(["add", "."], repos.config);
    await git(
      ["commit", "--allow-empty", "-m", "update configuration"],
      repos.config,
    );
    await git(["push", "origin", "main"], repos.config, credential);
  }
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "docs-e2e-"));
    await exec("docker", [
      "compose",
      "-f",
      "infra/compose.yaml",
      "exec",
      "-T",
      "--user",
      "git",
      "gitea",
      "gitea",
      "admin",
      "user",
      "create",
      "--username",
      username,
      "--password",
      password,
      "--email",
      `${username}@example.com`,
      "--admin",
      "--must-change-password=false",
    ]);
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
    npmToken = token;
    npmrc = join(root, ".npmrc");
    await writeFile(
      npmrc,
      `registry=${registry}/\n//${new URL(registry).host}/:_authToken=${token}\n`,
    );
    themeName = `@docs-test/theme-${suffix}`;
    await exec(process.execPath, [
      "--import",
      "tsx",
      "packages/theme-tools/src/cli.ts",
      "fixtures/theme",
    ]);
    await publish("1.0.0");
    expect(
      (await fetch(`${registry}/${encodeURIComponent(themeName)}`)).status,
    ).toBe(401);
    await publish("1.1.0");
    await publish("9.0.0", true);
    const first = await repository("first");
    const second = await repository("second");
    const remote = await repository("config", true);
    const defaults = { repositories: {}, sites: {} };
    const config = {
      repositories: {
        first: { url: first, provider: "gitea", defaultRef: "main" },
        second: { url: second, provider: "gitea", defaultRef: "main" },
      },
      sites: {
        portal: {
          title: "Global portal",
          basePath: "/",
          cache: { ttlSeconds: 60 },
          theme: { package: themeName, version: "1.0.0", registry },
        },
      },
    };
    await pushConfig(config);
    platform = new Platform(
      bootstrapSchema.parse({
        defaults,
        credentials: { config: credential, releases: credential, npm: token },
        npmUserConfig: npmrc,
        remote: { url: remote, credentialRef: "config", intervalMs: 3600000 },
      }),
      join(root, "data"),
    );
    await platform.start();
    expect(platform.lastError).toBeUndefined();
    server = createServer(platform);
    address = await server.listen({ host: "127.0.0.1", port: 0 });
    browser = await chromium.launch({
      headless: true,
      args: [
        "--no-sandbox",
        "--host-resolver-rules=MAP docs-a.test 127.0.0.1,MAP docs-b.test 127.0.0.1",
      ],
    });
  }, 240000);
  afterAll(async () => {
    await browser?.close();
    await server?.close();
    await platform?.close();
    await Promise.all(
      [...sources, root]
        .filter(Boolean)
        .map((path) => rm(path, { recursive: true, force: true })),
    );
  });
  it("reads all global repositories, branches, tags, metadata, and hydrates React", async () => {
    const response = await fetch(address);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("Global portal");
    expect(html).toContain("[theme-1.0.0]");
    expect(html).toContain("first");
    expect(html).toContain("second");
    expect(html).toContain("/_edit/branch/main/README.md");
    const refs = await fetch(`${address}/api/repositories/first/refs?kind=tag`);
    expect(await refs.json()).toContainEqual({ kind: "tag", name: "v1.0.0" });
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(address);
    expect(
      await page
        .locator("body")
        .evaluate((node) => getComputedStyle(node).backgroundColor),
    ).toBe("rgb(245, 247, 251)");
    await page.locator("#counter").click();
    await expect
      .poll(() => page.locator("#counter").textContent())
      .toBe("Clicks: 1");
    await page.locator("#version").selectOption("v1.0.0");
    await expect
      .poll(() => page.locator("#preview").textContent())
      .toBe("# Hello");
    expect(errors).toEqual([]);
    await page.close();
  });
  it("hot-replaces configuration and npm theme while keeping old assets accessible", async () => {
    const oldHtml = await (await fetch(address)).text();
    const oldAsset = /src="([^\"]+main.js)"/.exec(oldHtml)![1];
    const config: WorkspaceConfig = structuredClone(platform.current!.config);
    config.sites.portal.title = "Updated portal";
    config.sites.portal.theme.version = "1.1.0";
    config.sites.extra = {
      ...config.sites.portal,
      title: "Extra site",
      basePath: "/extra",
    };
    await pushConfig(config);
    expect(await platform.refresh()).toBe(true);
    expect(await (await fetch(address)).text()).toContain("Updated portal");
    expect(await (await fetch(address)).text()).toContain("[theme-1.1.0]");
    expect(await (await fetch(`${address}/extra`)).text()).toContain(
      "Extra site",
    );
    expect((await fetch(`${address}${oldAsset}`)).status).toBe(200);
    const page = await browser.newPage();
    await page.goto(address);
    expect(
      await page
        .locator("body")
        .evaluate((node) => getComputedStyle(node).backgroundColor),
    ).toBe("rgb(245, 247, 251)");
    await page.locator("#counter").click();
    await expect
      .poll(() => page.locator("#counter").textContent())
      .toBe("Clicks: 1");
    await page.close();
    expect(
      (
        await fetch(
          `${address}/_themes/${platform.current!.themes.get("portal")!.id}/server/main.mjs`,
        )
      ).status,
    ).toBe(404);
  });
  it("refreshes changed Git content and keeps prior snapshots immutable", async () => {
    const old = await platform.current!.repositories.get("first").snapshot();
    await writeFile(join(repos.first, "README.md"), "# Changed from Gitea");
    await git(["add", "."], repos.first);
    await git(["commit", "-m", "content update"], repos.first);
    await git(["push", "origin", "main"], repos.first, credential);
    expect(await platform.refresh()).toBe(true);
    expect(await (await fetch(address)).text()).toContain("Changed from Gitea");
    expect(await old.readText("README.md")).toBe("# Hello");
  });
  it("recovers the active SSR worker after an unexpected exit", async () => {
    const release = platform.current!;
    const runtime = release.runtimes.get(release.themes.get("portal")!.id)!;
    const child = (runtime as any).workers[0].child;
    const exited = new Promise((resolve) => child.once("exit", resolve));
    child.kill("SIGKILL");
    await exited;
    const response = await fetch(address);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("Updated portal");
  });
  it("renders using the compiled production theme runner", async () => {
    const { ThemeRuntime } = await import(
      pathToFileURL(resolve("dist/packages/core/src/runtime.js")).href
    );
    const release = platform.current!;
    const artifact = release.themes.get("portal")!;
    const runtime = new ThemeRuntime(artifact);
    try {
      const result = await runtime.render(
        "portal",
        release.config,
        release.repositories,
        "/",
        "/",
        artifact,
      );
      expect(result.status).toBe(200);
      expect(result.html).toContain("Updated portal");
    } finally {
      runtime.close();
    }
  });
  it("rejects broken configuration and npm releases without replacing active sites", async () => {
    const current = platform.current;
    await pushConfig({ invalid: true });
    expect(await platform.refresh()).toBe(false);
    expect(platform.current).toBe(current);
    const config = structuredClone(current!.config);
    config.sites.portal.theme.version = "9.0.0";
    await pushConfig(config);
    expect(await platform.refresh()).toBe(false);
    expect(platform.current).toBe(current);
    expect((await fetch(address)).status).toBe(200);
    await platform.rollback();
    expect((await fetch(address)).status).toBe(200);
    expect(
      await (
        await platform.current!.repositories.get("first").snapshot()
      ).readText("README.md"),
    ).toBe("# Hello");
  });
  it("mounts one actual npm theme at two host-specific paths with isolated HTML and working browser assets", async () => {
    const original = platform.current!.config;
    const config = structuredClone(original);
    config.sites.portal.bindings = [
      { domain: "docs-a.test", basePath: "/" },
      { domain: "docs-b.test", basePath: "/help/docs" },
    ];
    const page = await browser.newPage();
    try {
      await platform.apply(config);
      const port = new URL(address).port;
      for (const [host, path] of [
        ["docs-a.test", "/"],
        ["docs-b.test", "/help/docs"],
      ]) {
        const url = `http://${host}:${port}${path}`;
        const response = await page.goto(url);
        expect(response?.status()).toBe(200);
        expect(await page.locator("#site-home").getAttribute("href")).toBe(
          path,
        );
        expect(await page.locator("#mount-info").textContent()).toBe(
          `${host}:${path}`,
        );
        await page.click("#counter");
        await expect
          .poll(() => page.locator("#counter").textContent())
          .toBe("Clicks: 1");
        await page.selectOption("#version", "v1.0.0");
        await expect
          .poll(() => page.locator("#preview").textContent())
          .toBe("# Hello");
        await page.click("#site-home");
        expect(new URL(page.url()).pathname).toBe(path);
      }
      expect(
        (
          await server.inject({
            url: "/help/docs",
            headers: { host: "docs-b.test" },
          })
        ).statusCode,
      ).toBe(200);
      expect(
        (await server.inject({ url: "/", headers: { host: "unknown.test" } }))
          .statusCode,
      ).toBe(404);
      expect(
        (
          await server.inject({
            url: "/help/docstuff",
            headers: { host: "docs-b.test" },
          })
        ).statusCode,
      ).toBe(404);
      const sites = (
        await server.inject({
          url: "/api/sites",
          headers: { host: "docs-b.test" },
        })
      ).json() as any[];
      expect(sites.find((site) => site.id === "portal").basePath).toBe(
        "/help/docs",
      );
      expect(sites.find((site) => site.id === "portal").bindings).toHaveLength(
        2,
      );
    } finally {
      await page.close();
      await platform.apply(original);
    }
  });
  it("serves real Git release attachments and private NPM files through HTTP, both SDKs, and SSR worker RPC", async () => {
    const original = platform.current!.config;
    const config = structuredClone(original);
    const response = await fetch(
      `${gitea}/api/v1/repos/${username}/first/releases`,
      {
        method: "POST",
        headers: { Authorization: auth, "Content-Type": "application/json" },
        body: JSON.stringify({
          tag_name: "v1.0.0",
          name: "SDK release",
          body: "Release body",
          draft: false,
          prerelease: false,
        }),
      },
    );
    expect(response.status).toBe(201);
    const release = (await response.json()) as any;
    const attachment = Buffer.from([0, 255, 1, 13, 10]);
    const form = new FormData();
    form.set("attachment", new Blob([attachment]), "attachment.bin");
    const uploaded = await fetch(
      `${gitea}/api/v1/repos/${username}/first/releases/${release.id}/assets`,
      { method: "POST", headers: { Authorization: auth }, body: form },
    );
    expect(uploaded.status).toBe(201);
    const asset = (await uploaded.json()) as any;
    config.repositories.first.credentialRef = "releases";
    config.npmRegistries = { private: { url: registry, credentialRef: "npm" } };
    config.sites.portal.options.resourceDemo = {
      repositoryId: "first",
      tag: "v1.0.0",
      registryId: "private",
      packageName: themeName,
    };
    const page = await browser.newPage();
    try {
      await platform.apply(config);
      const html = await (await fetch(address)).text();
      expect(html).toContain("SDK release");
      expect(html).toContain(themeName);
      expect(html).not.toContain(npmToken);
      const client = createClient(address),
        repo = client.repositories.get("first");
      expect((await repo.releases.list()).items[0].tagName).toBe("v1.0.0");
      expect((await repo.releases.get("v1.0.0")).body).toBe("Release body");
      expect(
        Buffer.from(await repo.releases.readAsset("v1.0.0", String(asset.id))),
      ).toEqual(attachment);
      const download = await fetch(
        repo.releases.assetUrl("v1.0.0", String(asset.id)),
      );
      expect(download.headers.get("content-disposition")).toContain(
        "attachment;",
      );
      expect(
        JSON.parse(
          await client.npm
            .get("private")
            .readText(themeName, "1.0.0", "package.json"),
        ).name,
      ).toBe(themeName);
      expect(await client.npm.list()).toEqual([
        { id: "private", url: registry },
      ]);
      const serverSdk = createServerSDK(platform);
      expect(
        (await serverSdk.repositories.get("first").releases.list()).items,
      ).toHaveLength(1);
      expect(
        Buffer.from(
          await serverSdk.repositories
            .get("first")
            .releases.readAsset("v1.0.0", String(asset.id)),
        ),
      ).toEqual(attachment);
      expect(
        JSON.parse(
          await serverSdk.npm
            .get("private")
            .readText(themeName, "1.0.0", "package.json"),
        ).name,
      ).toBe(themeName);
      await page.goto(address);
      await page.click("#load-resources");
      await expect
        .poll(() => page.locator("#client-resources").textContent())
        .toBe(`SDK release:${themeName}`);
    } finally {
      await page.close();
      await platform.apply(original);
    }
  });
});

it("runs the compiled production server", async () => {
  const root = await mkdtemp(join(tmpdir(), "docs-prod-"));
  const socket = createNetServer();
  await new Promise<void>((resolve) => socket.listen(0, "127.0.0.1", resolve));
  const port = (socket.address() as { port: number }).port;
  await new Promise<void>((resolve) => socket.close(() => resolve()));
  await writeFile(
    join(root, "bootstrap.json"),
    JSON.stringify({ defaults: { repositories: {}, sites: {} } }),
  );
  const processHandle = spawn(process.execPath, ["dist/apps/server/main.js"], {
    env: {
      ...process.env,
      PORT: String(port),
      BOOTSTRAP_CONFIG: join(root, "bootstrap.json"),
      DATA_DIR: join(root, "data"),
    },
    stdio: "ignore",
  });
  try {
    await expect
      .poll(
        async () => {
          try {
            return (await fetch(`http://127.0.0.1:${port}/health`)).status;
          } catch {
            return 0;
          }
        },
        { timeout: 15000 },
      )
      .toBe(200);
  } finally {
    const exited = new Promise((resolve) => processHandle.on("exit", resolve));
    processHandle.kill("SIGTERM");
    await exited;
    await rm(root, { recursive: true, force: true });
  }
});

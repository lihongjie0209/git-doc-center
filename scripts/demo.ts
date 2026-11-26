import { importGitHubOpenAPI } from "./import-openapi.js";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, readFile, writeFile, cp } from "node:fs/promises";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { git } from "../packages/core/src/git.js";
const exec = promisify(execFile);
const root = resolve(".data/demo");
const gitea = "http://127.0.0.1:13000";
const registry = "http://127.0.0.1:14873";
await mkdir(root, { recursive: true });
let account: { username: string; password: string; version: string };
try {
  account = JSON.parse(await readFile(join(root, "account.json"), "utf8"));
} catch {
  account = {
    username: "gitpress-demo",
    password: randomBytes(24).toString("hex"),
    version: `0.1.${Date.now()}`,
  };
  await writeFile(join(root, "account.json"), JSON.stringify(account), {
    mode: 0o600,
  });
}
const basic = `Basic ${Buffer.from(`${account.username}:${account.password}`).toString("base64")}`;
try {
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
    account.username,
    "--password",
    account.password,
    "--email",
    "demo@gitpress.local",
    "--admin",
    "--must-change-password=false",
  ]);
} catch {
  const check = await fetch(`${gitea}/api/v1/user`, {
    headers: { Authorization: basic },
  });
  if (!check.ok) throw new Error("Cannot authenticate demo Git account");
}
const npmUsername = `${account.username}-${Date.now()}`;
const authResponse = await fetch(
  `${registry}/-/user/org.couchdb.user:${npmUsername}`,
  {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: npmUsername,
      password: account.password,
      email: "demo@gitpress.local",
      type: "user",
      roles: [],
    }),
  },
);
if (!authResponse.ok)
  throw new Error(
    `Cannot authenticate npm demo account: ${authResponse.status}`,
  );
const { token } = (await authResponse.json()) as { token: string };
const npmrc = join(root, "npmrc");
await writeFile(
  npmrc,
  `registry=${registry}/\n//127.0.0.1:14873/:_authToken=${token}\n`,
  { mode: 0o600 },
);
console.log("Building VitePress-style React theme…");
await exec(process.execPath, [
  "--import",
  "tsx",
  "packages/theme-tools/src/cli.ts",
  "themes/vitepress",
]);
// Publish a fresh immutable version on each setup run, leaving source package version stable.
const version = `0.1.${Date.now()}`;
const packageDirectory = join(root, "publish");
await mkdir(packageDirectory, { recursive: true });
for (const name of ["server", "client", "theme.manifest.json"])
  await cp(resolve("themes/vitepress", name), join(packageDirectory, name), {
    recursive: true,
    force: true,
  });
const pkg = JSON.parse(await readFile("themes/vitepress/package.json", "utf8"));
pkg.version = version;
await writeFile(join(packageDirectory, "package.json"), JSON.stringify(pkg));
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
  { cwd: packageDirectory, timeout: 120000 },
);
console.log(`Published ${pkg.name}@${version} to local Verdaccio`);
async function createRepository(name: string, isPrivate = false) {
  const result = await fetch(`${gitea}/api/v1/user/repos`, {
    method: "POST",
    headers: { Authorization: basic, "Content-Type": "application/json" },
    body: JSON.stringify({ name, private: isPrivate, default_branch: "main" }),
  });
  if (![201, 409].includes(result.status))
    throw new Error(`Create ${name}: ${result.status}`);
  const directory = join(root, "sources", name);
  await mkdir(directory, { recursive: true });
  await git(["init", "-b", "main"], directory);
  await git(["config", "user.name", "GitPress Team"], directory);
  await git(["config", "user.email", "team@gitpress.local"], directory);
  const url = `${gitea}/${account.username}/${name}.git`;
  return { directory, url };
}
const repositories: Record<
  string,
  { url: string; provider: string; defaultRef: string }
> = {};
for (const name of ["guide", "api"]) {
  const { directory, url } = await createRepository(name);
  await git(["checkout", "-B", "main"], directory);
  await cp(resolve("demo/content", name), directory, {
    recursive: true,
    force: true,
  });
  await git(["add", "."], directory);
  await git(
    ["commit", "--allow-empty", "-m", "docs: initial documentation release"],
    directory,
  );
  await git(["tag", "-f", "v1.0.0"], directory);
  if (name === "guide") {
    const path = join(directory, "docs/getting-started.md");
    const text = await readFile(path, "utf8");
    await writeFile(
      path,
      text.replace(
        "## 接下来做什么",
        "## 灰度发布\n\n当前 main 分支新增了灰度发布说明。星河灰度是仅在新版本中出现的演示关键词，用于验证正文与搜索结果的版本隔离。\n\n先在预览环境审核内容，再将全站配置指向已验证的主题版本。整个过程不需要重启 SSR 主服务。\n\n## 接下来做什么",
      ),
    );
  }
  await git(["add", "."], directory);
  await git(
    [
      "commit",
      "--allow-empty",
      "-m",
      "docs: publish current guide with version-aware search",
    ],
    directory,
  );
  await git(["tag", "-f", "v1.1.0"], directory);
  await git(["branch", "-f", "next"], directory);
  await git(
    ["push", "--force", url, "main", "next", "--tags"],
    directory,
    account,
  );
  repositories[name] = { url, provider: "gitea", defaultRef: "main" };
}
console.log("Importing the official GitHub REST OpenAPI description…");
const upstream = await importGitHubOpenAPI(join(root, "upstream"));
const apiRepository = await createRepository("openapi");
await cp(join(root, "upstream"), apiRepository.directory, {
  recursive: true,
  force: true,
});
await writeFile(
  join(apiRepository.directory, "README.md"),
  `# GitHub REST API OpenAPI demo\n\nImported unchanged from ${upstream.webUrl}\n\n${upstream.operations} operations; ${upstream.schemas} schemas. See UPSTREAM-LICENSE.md for license.\n`,
);
await git(["add", "."], apiRepository.directory);
await git(
  [
    "commit",
    "--allow-empty",
    "-m",
    "docs: import official GitHub REST OpenAPI specification",
  ],
  apiRepository.directory,
);
await git(["tag", "-f", "v1.0.0"], apiRepository.directory);
await git(["branch", "-f", "next"], apiRepository.directory);
await git(
  ["push", "--force", apiRepository.url, "main", "next", "--tags"],
  apiRepository.directory,
  account,
);
repositories.openapi = {
  url: apiRepository.url,
  provider: "gitea",
  defaultRef: "main",
};
await exec(process.execPath, [
  "--import",
  "tsx",
  "packages/theme-tools/src/cli.ts",
  "themes/openapi",
]);
const apiPackageDirectory = join(root, "publish-openapi");
await mkdir(apiPackageDirectory, { recursive: true });
for (const name of ["server", "client", "theme.manifest.json"])
  await cp(resolve("themes/openapi", name), join(apiPackageDirectory, name), {
    recursive: true,
    force: true,
  });
const apiPackage = JSON.parse(
  await readFile("themes/openapi/package.json", "utf8"),
);
apiPackage.version = version;
await writeFile(
  join(apiPackageDirectory, "package.json"),
  JSON.stringify(apiPackage),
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
  { cwd: apiPackageDirectory, timeout: 120000 },
);
console.log(
  `Imported ${upstream.operations} operations and ${upstream.schemas} schemas from GitHub (${upstream.bytes} bytes)`,
);
// Seed an actual release attachment for the resource API demo.
const releaseApi = `${gitea}/api/v1/repos/${account.username}/guide/releases`;
let releaseResponse = await fetch(`${releaseApi}/tags/v1.0.0`, {
  headers: { Authorization: basic },
});
if (releaseResponse.status === 404)
  releaseResponse = await fetch(releaseApi, {
    method: "POST",
    headers: { Authorization: basic, "Content-Type": "application/json" },
    body: JSON.stringify({
      tag_name: "v1.0.0",
      name: "Documentation v1.0.0",
      body: "Demo documentation release and downloadable attachment",
      draft: false,
      prerelease: false,
    }),
  });
if (!releaseResponse.ok)
  throw new Error(`Demo release setup failed: ${releaseResponse.status}`);
const demoRelease = (await releaseResponse.json()) as {
  id: number;
  assets?: Array<{ id: number; name: string }>;
};
let demoAsset = demoRelease.assets?.find(
  (asset) => asset.name === "getting-started.md",
);
if (!demoAsset) {
  const form = new FormData();
  form.set(
    "attachment",
    new Blob([await readFile("demo/content/guide/docs/getting-started.md")]),
    "getting-started.md",
  );
  const uploaded = await fetch(`${releaseApi}/${demoRelease.id}/assets`, {
    method: "POST",
    headers: { Authorization: basic },
    body: form,
  });
  if (!uploaded.ok)
    throw new Error(`Demo release attachment failed: ${uploaded.status}`);
  demoAsset = (await uploaded.json()) as { id: number; name: string };
}
await writeFile(
  join(root, "resource-links.json"),
  JSON.stringify(
    {
      releases: "/api/repositories/guide/releases",
      release: "/api/repositories/guide/releases/v1.0.0",
      attachment: `/api/repositories/guide/releases/v1.0.0/assets/${demoAsset.id}`,
      npmFile: `/api/npm/demo/files/${encodeURIComponent(pkg.name)}/${version}/package.json`,
    },
    null,
    2,
  ),
);
const workspace = {
  repositories,
  npmRegistries: { demo: { url: registry, credentialRef: "demo-npm" } },
  sites: {
    docs: {
      title: "GitPress 文档中心",
      basePath: "/",
      theme: { package: pkg.name, version, registry },
      options: {},
      cache: { ttlSeconds: 300 },
    },
    openapi: {
      title: "GitHub REST API · OpenAPI Demo",
      basePath: "/openapi",
      theme: { package: apiPackage.name, version, registry },
      cache: { ttlSeconds: 300 },
      options: {
        repositoryId: "openapi",
        specPath: "openapi.json",
        sourcePath: "source.json",
      },
    },
  },
};
const configuration = await createRepository("configuration", true);
await writeFile(
  join(configuration.directory, "workspace.yaml"),
  JSON.stringify(workspace, null, 2),
);
await git(["add", "."], configuration.directory);
await git(
  ["commit", "--allow-empty", "-m", "config: activate VitePress-style theme"],
  configuration.directory,
);
await git(
  ["push", "--force", configuration.url, "main"],
  configuration.directory,
  account,
);
await writeFile(
  join(root, "bootstrap.json"),
  JSON.stringify(
    {
      defaults: workspace,
      credentials: {
        "demo-git": { username: account.username, password: account.password },
        "demo-npm": token,
      },
      npmUserConfig: npmrc,
      remote: {
        url: configuration.url,
        ref: "main",
        path: "workspace.yaml",
        credentialRef: "demo-git",
        intervalMs: 15000,
      },
    },
    null,
    2,
  ),
  { mode: 0o600 },
);
console.log("Demo ready. Start with: npm run demo:serve");

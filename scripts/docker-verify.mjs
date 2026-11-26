import { parseArgs } from "node:util";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
const { values } = parseArgs({
  options: {
    tag: {
      type: "string",
      default: process.env.IMAGE_TAG ?? "git-doc-center:local",
    },
    demo: { type: "boolean" },
    port: { type: "string", default: "3110" },
  },
});
const root = fileURLToPath(new URL("..", import.meta.url));
process.chdir(root);
const image = values.tag;
if (
  !/^\d+$/.test(values.port) ||
  Number(values.port) < 1 ||
  Number(values.port) > 65535
)
  throw new Error("Invalid verification port");
const temporary = await mkdtemp(
  join(
    await mkdir(join(root, ".data"), { recursive: true }).then(() =>
      join(root, ".data"),
    ),
    "docker-check-",
  ),
);
const name = `git-doc-center-verify-${process.pid}`;
let started = false;
function docker(args, options = {}) {
  return execFileSync("docker", args, {
    cwd: root,
    encoding: "utf8",
    timeout: 180000,
    ...options,
  });
}
async function poll(operation, timeout = 120000) {
  const end = Date.now() + timeout;
  let error;
  while (Date.now() < end) {
    try {
      return await operation();
    } catch (value) {
      error = value;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  throw error ?? new Error("Verification timeout");
}
try {
  console.log(
    docker([
      "run",
      "--rm",
      image,
      "node",
      "--input-type=module",
      "-e",
      `
    import {execFileSync} from 'node:child_process';import{createRequire}from'node:module';import{existsSync,statSync}from'node:fs';
    const require=createRequire(import.meta.url);require('fastify');require('react-dom/server');await import('node:sqlite');
    if(!statSync('/etc/ssl/certs/ca-certificates.crt').size)throw Error('Missing CA certificates');
    if(existsSync('/app/node_modules/tsx')||existsSync('/app/node_modules/typescript')||existsSync('/app/node_modules/vite'))throw Error('Development dependencies leaked into runtime image');
    console.log(process.version,execFileSync('git',['--version'],{encoding:'utf8'}).trim());
    execFileSync('ssh',['-V'],{stdio:'inherit'});execFileSync('tini',['--version'],{stdio:'inherit'});
    console.log('PASS: runtime dependencies, HTTPS trust store, no development toolchain');
  `,
    ]).trim(),
  );
  let config;
  const mounts = [];
  const runtimeArgs = [];
  if (values.demo) {
    if (process.platform !== "linux")
      throw new Error(
        "--demo uses Linux host networking; use the default portable image verification on other platforms",
      );
    config = JSON.parse(await readFile(".data/demo/bootstrap.json", "utf8"));
    const npmrc = config.npmUserConfig;
    config.npmUserConfig = "/run/config/npmrc";
    mounts.push(
      "--mount",
      `type=bind,src=${npmrc},dst=/run/config/npmrc,readonly`,
    );
    runtimeArgs.push("--network", "host", "--env", `PORT=${values.port}`);
  } else {
    docker([
      "run",
      "--rm",
      "--mount",
      `type=bind,src=${temporary},dst=/verify`,
      image,
      "sh",
      "-ec",
      `
      git init -b main /verify/source >/dev/null
      git -C /verify/source config user.name 'Image Verification'
      git -C /verify/source config user.email 'image@example.test'
      printf '# Container Git verification\\n' > /verify/source/README.md
      git -C /verify/source add README.md
      git -C /verify/source commit -m 'fixture' >/dev/null
      git -C /verify/source tag v1.0.0
    `,
    ]);
    config = {
      defaults: {
        repositories: {
          fixture: {
            url: "/verify/source",
            provider: "gitea",
            defaultRef: "main",
          },
        },
        sites: {},
      },
    };
    mounts.push("--mount", `type=bind,src=${temporary},dst=/verify,readonly`);
  }
  const bootstrap = join(temporary, "bootstrap.json");
  await writeFile(bootstrap, JSON.stringify(config), { mode: 0o600 });
  docker([
    "run",
    "--detach",
    "--rm",
    "--name",
    name,
    ...runtimeArgs,
    "--mount",
    `type=bind,src=${bootstrap},dst=/run/config/bootstrap.yaml,readonly`,
    ...mounts,
    image,
  ]);
  started = true;
  const port = values.demo ? values.port : "3000";
  function inContainer(code) {
    return docker(["exec", name, "node", "--input-type=module", "-e", code], {
      timeout: 30000,
      stdio: ["ignore", "pipe", "pipe"],
    });
  }
  await poll(async () => {
    const output = inContainer(
      `const r=await fetch('http://127.0.0.1:${port}/health');if(!r.ok||!(await r.json()).ready)process.exit(1);console.log('ready')`,
    );
    if (!output.includes("ready")) throw new Error("Not ready");
  });
  if (values.demo) {
    console.log(
      inContainer(`
      const base='http://127.0.0.1:${port}';for(const [path,text]of[['/guide/getting-started','快速开始'],['/openapi','GitHub v3 REST API']]){
        const r=await fetch(base+path);const html=await r.text();if(r.status!==200||!html.includes(text))throw Error(path+' failed');
        const script=/src="([^\"]+main.js)"/.exec(html)?.[1];if(!script||(await fetch(base+script)).status!==200)throw Error('Theme client assets failed');console.log('PASS: '+path+' SSR and theme assets');
      }
      const snapshot=await(await fetch(base+'/api/repositories/guide/snapshot')).json();const result=await(await fetch(base+'/api/repositories/guide/search?'+new URLSearchParams({commit:snapshot.commitSha,q:'星河灰度'}))).json();if(!Array.isArray(result)||!result.length)throw Error('Git search failed');console.log('PASS: real Gitea content, private npm themes, Git search');
      const releaseResponse=await fetch(base+'/api/repositories/guide/releases/v1.0.0');const release=await releaseResponse.json();if(!releaseResponse.ok||!release.assets?.length)throw Error('Release metadata failed');const attachment=await fetch(base+release.assets[0].downloadUrl);if(!attachment.ok||!attachment.headers.get('content-disposition')?.includes('attachment')||(await attachment.arrayBuffer()).byteLength===0)throw Error('Release attachment failed');
      const packageName=${JSON.stringify(config.defaults.sites.docs.theme.package)};const version=${JSON.stringify(config.defaults.sites.docs.theme.version)};const npmFile=await fetch(base+'/api/npm/demo/files/'+encodeURIComponent(packageName)+'/'+version+'/package.json');if(!npmFile.ok||(await npmFile.json()).name!==packageName)throw Error('Private npm file failed');console.log('PASS: container release metadata/attachment and private npm single-file download');
      const {resolveThemeVersion}=await import('/app/dist/packages/core/src/theme-version.js');
      const themeRegistry=${JSON.stringify(config.defaults.sites.docs.theme.registry)};
      const latest=await resolveThemeVersion({package:packageName,version:'latest',registry:themeRegistry},'/run/config/npmrc');
      const ranged=await resolveThemeVersion({package:packageName,version:'^'+version,registry:themeRegistry},'/run/config/npmrc');
      if(!latest||!ranged)throw Error('Production theme selector resolution failed');console.log('PASS: compiled production latest/range resolution with private npm authentication');
    `).trim(),
    );
    const { chromium, expect } = await import("@playwright/test");
    const browser = await chromium.launch({
      headless: true,
      args: ["--no-sandbox"],
    });
    try {
      const page = await browser.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(`http://127.0.0.1:${port}/guide/getting-started`);
      await page
        .getByRole("button", { name: "搜索文档", exact: false })
        .first()
        .click();
      await page.getByRole("textbox", { name: "搜索关键词" }).fill("星河灰度");
      await expect(page.locator(".search-results mark").first()).toBeVisible();
      await page.goto(`http://127.0.0.1:${port}/openapi`);
      await page.getByLabel("搜索接口", { exact: true }).fill("list issues");
      await expect(
        page.locator(".api-nav-operation mark").first(),
      ).toBeVisible();
      expect(errors).toEqual([]);
      console.log(
        "PASS: container React hydration and search highlights in both themes",
      );
    } finally {
      await browser.close();
    }
  } else {
    console.log(
      inContainer(`
      const base='http://127.0.0.1:3000';const request=async path=>{const r=await fetch(base+path);if(!r.ok)throw Error('HTTP '+r.status);return r.json()};
      const snapshot=await request('/api/repositories/fixture/snapshot');
      const query=new URLSearchParams({commit:snapshot.commitSha,path:'README.md'});
      if(!(await request('/api/repositories/fixture/file?'+query)).content.includes('Container Git verification'))throw Error('Git content mismatch');
      const tags=await request('/api/repositories/fixture/refs?kind=tag');if(!tags.some(tag=>tag.name==='v1.0.0'))throw Error('Missing Git tag');
      const hits=await request('/api/repositories/fixture/search?'+new URLSearchParams({commit:snapshot.commitSha,q:'Container'}));if(!hits.length)throw Error('Git grep failed');
      console.log('PASS: compiled HTTP server, real Git sync, fixed commit read, tags and git grep inside image');
    `).trim(),
    );
  }
  console.log(
    `PASS: ${image}${values.demo ? " including both real demo themes" : ""}`,
  );
} catch (error) {
  if (started) {
    try {
      console.error(docker(["logs", "--tail", "40", name]));
    } catch {}
  }
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (started)
    spawnSync("docker", ["stop", "--time", "15", name], { stdio: "ignore" });
  // Fixture files may be root-owned on a non-root host; remove them using the same image.
  try {
    docker([
      "run",
      "--rm",
      "--mount",
      `type=bind,src=${temporary},dst=/verify`,
      image,
      "sh",
      "-ec",
      "rm -rf /verify/source",
    ]);
  } catch {}
  await rm(temporary, { recursive: true, force: true });
}

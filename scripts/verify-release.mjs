import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extract } from "tar";
import { releaseInfo, inspectArchive } from "./package-release.mjs";
if (process.argv.length !== 2) throw Error("No arguments accepted");
const { version, name, output } = await releaseInfo();
const archive = join(output, name + ".tar.gz");
const sums = (await readFile(join(output, "SHA256SUMS"), "utf8"))
  .split("\n")
  .filter((line) => line.endsWith(`  ${name}.tar.gz`));
const hash = createHash("sha256")
  .update(await readFile(archive))
  .digest("hex");
if (sums.length !== 1 || sums[0] !== `${hash}  ${name}.tar.gz`)
  throw Error("Application checksum mismatch");
const count = await inspectArchive(archive, name);
const temporary = await mkdtemp(join(tmpdir(), "gdc-release-check-"));
let child;
let logs = "";
let interrupted = false;
const stop = () => {
  interrupted = true;
  child?.kill("SIGTERM");
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
try {
  await extract({ file: archive, cwd: temporary, strict: true });
  const app = join(temporary, name);
  const pkg = JSON.parse(await readFile(join(app, "package.json"), "utf8"));
  const lock = JSON.parse(
    await readFile(join(app, "package-lock.json"), "utf8"),
  );
  if (
    pkg.version !== version ||
    lock.version !== version ||
    lock.packages[""].version !== version
  )
    throw Error("Package version mismatch");
  execFileSync(
    "npm",
    ["ci", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"],
    {
      cwd: app,
      stdio: "pipe",
      timeout: 180000,
      env: { ...process.env, NODE_ENV: "production" },
    },
  );
  const fixture = join(temporary, "source");
  execFileSync("git", ["init", "-b", "main", fixture], { stdio: "pipe" });
  await writeFile(
    join(fixture, "README.md"),
    "# Release package Git fixture\n",
  );
  const git = (args) =>
    execFileSync("git", ["-C", fixture, ...args], { stdio: "pipe" });
  git(["add", "README.md"]);
  git([
    "-c",
    "user.name=Package Verify",
    "-c",
    "user.email=verify@example.test",
    "commit",
    "-m",
    "fixture",
  ]);
  const config = join(temporary, "bootstrap.json");
  await writeFile(
    config,
    JSON.stringify({
      defaults: {
        repositories: {
          fixture: { url: fixture, provider: "gitea", defaultRef: "main" },
        },
        sites: {},
      },
    }),
    { mode: 0o600 },
  );
  const listener = createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const port = listener.address().port;
  await new Promise((resolve, reject) =>
    listener.close((error) => (error ? reject(error) : resolve())),
  );
  if (interrupted) throw Error("Verification interrupted");
  child = spawn(process.execPath, ["dist/apps/server/main.js"], {
    cwd: app,
    env: {
      ...process.env,
      NODE_ENV: "production",
      PORT: String(port),
      BOOTSTRAP_CONFIG: config,
      DATA_DIR: join(temporary, "runtime"),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (data) => {
    logs = (logs + data).slice(-16000);
  });
  child.stderr.on("data", (data) => {
    logs = (logs + data).slice(-16000);
  });
  let spawnError;
  child.on("error", (error) => {
    spawnError = error;
  });
  const request = async (path) => {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) throw Error(`HTTP ${response.status}`);
    return response.json();
  };
  const deadline = Date.now() + 45000;
  for (;;) {
    if (
      interrupted ||
      spawnError ||
      child.exitCode !== null ||
      child.signalCode !== null
    )
      throw spawnError ?? Error("Compiled server exited");
    try {
      if ((await request("/health")).ready) break;
    } catch {}
    if (Date.now() > deadline) throw Error("Health readiness timeout");
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  const snapshot = await request("/api/repositories/fixture/snapshot");
  const file = await request(
    "/api/repositories/fixture/file?" +
      new URLSearchParams({ commit: snapshot.commitSha, path: "README.md" }),
  );
  if (!file.content.includes("Release package Git fixture"))
    throw Error("Compiled Git read failed");
  console.log(
    `PASS: ${name}; ${count} safe archive entries; SHA256; root/lock version ${version}; isolated production npm ci; compiled health ready; real Git file read on port ${port}`,
  );
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  process.off("SIGINT", stop);
  process.off("SIGTERM", stop);
  if (child && child.exitCode === null && child.signalCode === null) {
    const exited = once(child, "exit");
    child.kill("SIGTERM");
    const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
    try {
      await exited;
    } finally {
      clearTimeout(timer);
    }
  }
  await rm(temporary, { recursive: true, force: true });
}

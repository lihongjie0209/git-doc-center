import { parseArgs } from "node:util";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
const { values } = parseArgs({
  options: {
    duration: { type: "string", default: "30" },
    base: { type: "string" },
    cases: { type: "string" },
    encoding: { type: "string" },
    image: {
      type: "string",
      default: process.env.K6_IMAGE || "grafana/k6:2.4.0",
    },
  },
});
if (
  !/^\d+$/.test(values.duration) ||
  Number(values.duration) < 5 ||
  Number(values.duration) > 600
)
  throw new Error("--duration must be 5–600 seconds per scenario");
const root = fileURLToPath(new URL("..", import.meta.url));
process.chdir(root);
const output = resolve(
  ".data/performance/k6",
  new Date().toISOString().replaceAll(":", "-"),
);
await mkdir(output, { recursive: true });
const base =
  values.base ||
  process.env.BENCH_URL ||
  (process.platform === "linux"
    ? "http://127.0.0.1:3000"
    : "http://host.docker.internal:3000");
const args = ["run", "--rm", "--name", `git-doc-center-k6-${process.pid}`];
if (process.platform === "linux") args.push("--network", "host");
args.push(
  "--user",
  `${process.getuid?.() ?? 0}:${process.getgid?.() ?? 0}`,
  "--mount",
  `type=bind,src=${resolve("tests/performance")},dst=/scripts,readonly`,
  "--mount",
  `type=bind,src=${output},dst=/results`,
  "-e",
  `BASE_URL=${base}`,
  "-e",
  `DURATION_SECONDS=${values.duration}`,
);
if (values.cases) args.push("-e", `CASES=${values.cases}`);
if (values.encoding) args.push("-e", `ACCEPT_ENCODING=${values.encoding}`);
for (const key of [
  "DOCS_RPS",
  "OPENAPI_RPS",
  "OPENAPI_MISS_RPS",
  "SEARCH_RPS",
  "SEARCH_MISS_RPS",
  "SEARCH_LARGE_RPS",
])
  if (process.env[key]) args.push("-e", `${key}=${process.env[key]}`);
args.push(
  values.image,
  "run",
  "--quiet",
  "--no-usage-report",
  "/scripts/k6.js",
);
console.log(
  `k6 image: ${values.image}\nReport directory: ${output}\nRunning selected arrival-rate scenarios; each lasts ${values.duration}s.`,
);
const child = spawn("docker", args, { stdio: "inherit" });
const status = await new Promise((resolve, reject) => {
  child.on("error", reject);
  child.on("exit", resolve);
});
try {
  const report = await readFile(resolve(output, "summary.json"), "utf8");
  await writeFile(".data/performance/k6/latest.json", report);
  console.log(`Saved: ${output}/summary.json`);
} catch {}
process.exitCode = typeof status === "number" ? status : 1;

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import os from "node:os";
const base = process.env.BENCH_URL ?? "http://127.0.0.1:3000";
const runId = Date.now().toString(36);
const commits = {};
for (const id of ["guide", "openapi"])
  commits[id] = (
    await (await fetch(`${base}/api/repositories/${id}/snapshot`)).json()
  ).commitSha;
const spec = JSON.parse(
  await readFile(".data/demo/upstream/openapi.json", "utf8"),
);
const operations = Object.values(spec.paths)
  .flatMap((item) =>
    Object.entries(item)
      .filter(([method]) =>
        ["get", "post", "put", "patch", "delete", "head"].includes(method),
      )
      .map(([, value]) => value.operationId),
  )
  .filter(Boolean);
const sampleIds = Array.from(
  { length: 32 },
  (_, i) => operations[Math.floor((i * operations.length) / 32)],
);
function search(id, q) {
  return `/api/repositories/${id}/search?${new URLSearchParams({ commit: commits[id], q })}`;
}
const cases = [
  {
    name: "docs SSR",
    path: () => "/guide/getting-started",
    counts: [40, 120, 192],
  },
  {
    name: "OpenAPI SSR / same operation",
    path: () => "/openapi",
    counts: [25, 80, 128],
  },
  {
    name: "OpenAPI SSR / varied operations",
    path: (i) =>
      `/openapi?${new URLSearchParams({ operation: sampleIds[i % sampleIds.length] })}`,
    counts: [25, 80, 128],
  },
  {
    name: "search guide / cached query",
    path: () => search("guide", "热更新"),
    counts: [40, 120, 192],
  },
  {
    name: "search guide / uncached query",
    path: (i) => search("guide", `absent-${runId}-${i}`),
    counts: [25, 80, 128],
  },
  {
    name: "search 14 MB OpenAPI / uncached query",
    path: (i) => search("openapi", `absent-${runId}-${i}`),
    counts: [12, 32, 64],
  },
];
const results = [];
const percentile = (values, p) =>
  Number(
    values[
      Math.min(values.length - 1, Math.ceil(values.length * p) - 1)
    ].toFixed(2),
  );
for (const test of cases) {
  for (let warm = 0; warm < 4; warm++)
    await (await fetch(base + test.path(warm))).arrayBuffer();
  for (const [phase, concurrency] of [1, 8, 32].entries()) {
    const count = test.counts[phase];
    const latencies = [];
    const statuses = {};
    let bytes = 0;
    let next = 0;
    const begin = performance.now();
    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        while (next < count) {
          const i = next++;
          const start = performance.now();
          try {
            const response = await fetch(base + test.path(i + phase * 10000), {
              signal: AbortSignal.timeout(20000),
            });
            const bodyBytes = (await response.arrayBuffer()).byteLength;
            bytes += bodyBytes;
            statuses[response.status] = (statuses[response.status] ?? 0) + 1;
          } catch {
            statuses.networkError = (statuses.networkError ?? 0) + 1;
          }
          latencies.push(performance.now() - start);
        }
      }),
    );
    const elapsed = performance.now() - begin;
    latencies.sort((a, b) => a - b);
    const row = {
      name: test.name,
      concurrency,
      requests: count,
      rps: Number(((count * 1000) / elapsed).toFixed(1)),
      p50Ms: percentile(latencies, 0.5),
      p95Ms: percentile(latencies, 0.95),
      p99Ms: percentile(latencies, 0.99),
      meanBodyBytes: Math.round(bytes / count),
      statuses,
    };
    results.push(row);
    console.log(JSON.stringify(row));
  }
}
const mainPid = Number(
  /pid=(\d+)/.exec(
    execFileSync("ss", ["-ltnp", "( sport = :3000 )"], { encoding: "utf8" }),
  )?.[1],
);
const memory = [];
async function processMemory(pid) {
  try {
    const status = await readFile(`/proc/${pid}/status`, "utf8");
    const args = (await readFile(`/proc/${pid}/cmdline`, "utf8")).split("\0");
    memory.push({
      pid,
      role:
        pid === mainPid
          ? "HTTP server"
          : (args
              .find((arg) => arg.includes("themes/") && arg.endsWith(".mjs"))
              ?.split("/node_modules/")[1] ?? "child"),
      rssMiB: Number(
        (Number(/VmRSS:\s+(\d+)/.exec(status)?.[1] ?? 0) / 1024).toFixed(1),
      ),
    });
    for (const child of (
      await readFile(`/proc/${pid}/task/${pid}/children`, "utf8")
    )
      .trim()
      .split(/\s+/)
      .filter(Boolean))
      await processMemory(Number(child));
  } catch {}
}
if (mainPid) await processMemory(mainPid);
const output = {
  time: new Date().toISOString(),
  base,
  environment: {
    node: process.version,
    cpu: os.cpus()[0].model,
    logicalCpus: os.cpus().length,
    totalMemoryGiB: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
  },
  notes: [
    "Same-host loopback load generator; full response bodies consumed",
    "Warm running development launcher (tsx), production theme bundles",
    "Fixed request counts; not a sustained capacity test",
    "Uncached means query-cache miss, not cold disk or OS page cache",
    "No external GitHub API calls or Git/npm downloads in request measurements",
  ],
  results,
  memory,
};
await mkdir(".data/performance", { recursive: true });
await writeFile(
  ".data/performance/latest.json",
  JSON.stringify(output, null, 2),
);
console.log(JSON.stringify({ memory }));

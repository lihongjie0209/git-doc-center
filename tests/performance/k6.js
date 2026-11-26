import http from "k6/http";
import { check } from "k6";
import exec from "k6/execution";
import { Counter, Rate, Trend } from "k6/metrics";
const base = __ENV.BASE_URL || "http://127.0.0.1:3000";
const seconds = Number(__ENV.DURATION_SECONDS || 30);
const allDefinitions = [
  ["docs_hot", Number(__ENV.DOCS_RPS || 1000), 100],
  ["openapi_hot", Number(__ENV.OPENAPI_RPS || 200), 200],
  ["openapi_uncached_html", Number(__ENV.OPENAPI_MISS_RPS || 20), 600],
  ["search_hot", Number(__ENV.SEARCH_RPS || 1000), 100],
  ["search_docs_uncached", Number(__ENV.SEARCH_MISS_RPS || 40), 600],
  ["search_large_uncached", Number(__ENV.SEARCH_LARGE_RPS || 20), 1000],
];
const requestedCases = (__ENV.CASES || "").split(",").filter(Boolean);
if (
  requestedCases.some(
    (name) => !allDefinitions.some(([known]) => known === name),
  )
)
  throw new Error("Unknown CASES scenario");
const definitions = allDefinitions.filter(
  ([name]) => !requestedCases.length || requestedCases.includes(name),
);
if (!Number.isInteger(seconds) || seconds < 5 || seconds > 600)
  throw new Error("DURATION_SECONDS must be 5–600");
for (const [name, rate] of definitions)
  if (!Number.isInteger(rate) || rate < 1 || rate > 10000)
    throw new Error(`Invalid rate for ${name}`);
const completed = new Counter("completed_requests");
const duration = new Trend("endpoint_duration", true);
const failed = new Rate("failed_requests");
const scenarios = {};
const thresholds = {};
for (const [index, [name, rate, p95]] of definitions.entries()) {
  scenarios[name] = {
    executor: "constant-arrival-rate",
    exec: "request",
    rate,
    timeUnit: "1s",
    duration: `${seconds}s`,
    startTime: `${index * (seconds + 10)}s`,
    gracefulStop: "10s",
    preAllocatedVUs: 64,
    maxVUs: 128,
    tags: { case: name },
  };
  thresholds[`endpoint_duration{case:${name}}`] = [`p(95)<${p95}`];
  thresholds[`failed_requests{case:${name}}`] = ["rate==0"];
  thresholds[`completed_requests{case:${name}}`] = [`count>=${rate * seconds}`];
  thresholds[`dropped_iterations{scenario:${name}}`] = ["count==0"];
}
export const options = {
  scenarios,
  thresholds,
  discardResponseBodies: true,
  summaryTrendStats: ["avg", "min", "med", "max", "p(95)", "p(99)"],
  systemTags: ["status", "method", "name", "scenario", "expected_response"],
};
http.setResponseCallback(http.expectedStatuses(200));
export function setup() {
  const health = http.get(`${base}/health`, {
    responseType: "text",
    tags: { name: "setup-health" },
  });
  if (health.status !== 200 || !health.json("ready"))
    throw new Error("Service not ready");
  const commits = {};
  for (const id of ["guide", "openapi"]) {
    const response = http.get(`${base}/api/repositories/${id}/snapshot`, {
      responseType: "text",
      tags: { name: "setup-snapshot" },
    });
    if (response.status !== 200) throw new Error(`Cannot resolve ${id}`);
    commits[id] = response.json("commitSha");
  }
  for (const path of [
    "/guide/getting-started",
    "/openapi",
    `/api/repositories/guide/search?commit=${commits.guide}&q=${encodeURIComponent("热更新")}`,
  ]) {
    const response = http.get(base + path, { tags: { name: "setup-warmup" } });
    if (response.status !== 200) throw new Error(`Warmup failed: ${path}`);
  }
  return {
    commits,
    runId: String(Date.now()),
    release: health.json("release"),
  };
}
export function request(data) {
  const name = exec.scenario.name;
  const unique = `${data.runId}-${name}-${exec.scenario.iterationInTest}`;
  let path;
  if (name === "docs_hot") path = "/guide/getting-started";
  else if (name === "openapi_hot") path = "/openapi";
  else if (name === "openapi_uncached_html")
    path = `/openapi?loadtest=${unique}`;
  else {
    const repository = name === "search_large_uncached" ? "openapi" : "guide";
    const query = name === "search_hot" ? "热更新" : `absent-${unique}`;
    path = `/api/repositories/${repository}/search?commit=${data.commits[repository]}&q=${encodeURIComponent(query)}`;
  }
  const response = http.get(base + path, {
    timeout: "10s",
    tags: { name },
    headers: { "Accept-Encoding": __ENV.ACCEPT_ENCODING || "gzip" },
  });
  const expectedType = name.startsWith("search")
    ? "application/json"
    : "text/html";
  const ok = check(
    response,
    {
      "status 200": (r) => r.status === 200,
      "expected content type": (r) =>
        String(r.headers["Content-Type"] || "").includes(expectedType),
    },
    { case: name },
  );
  duration.add(response.timings.duration, { case: name });
  failed.add(!ok, { case: name });
  completed.add(1, { case: name });
}
export function handleSummary(data) {
  const report = {
    ...data,
    testPlan: {
      base,
      seconds,
      definitions,
      notes: [
        "Sequential constant-arrival-rate scenarios with 10s gaps",
        "Every iteration performs one HTTP request; arrival rate is target RPS",
        "HTML cache miss uses unique URL; spec parsing and OS page cache remain warm",
        "Unique search queries force query-cache misses, not cold disk reads",
        "Load generator and service share a host; no production capacity guarantee",
      ],
    },
  };
  const lines = [
    "case | target RPS | requests | P95 ms | P99 ms | errors | dropped",
  ];
  for (const [name, rate] of definitions) {
    const get = (metric) =>
      data.metrics[`${metric}{case:${name}}`]?.values || {};
    const time = get("endpoint_duration");
    const total = get("completed_requests");
    const errors = get("failed_requests");
    const drops =
      data.metrics[`dropped_iterations{scenario:${name}}`]?.values || {};
    lines.push(
      `${name} | ${rate} | ${total.count || 0} | ${(time["p(95)"] || 0).toFixed(2)} | ${(time["p(99)"] || 0).toFixed(2)} | ${Math.round((errors.rate || 0) * (total.count || 0))} | ${drops.count || 0}`,
    );
  }
  return {
    "/results/summary.json": JSON.stringify(report, null, 2),
    stdout: lines.join("\n") + "\n",
  };
}

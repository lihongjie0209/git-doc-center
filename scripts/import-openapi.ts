import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
export async function importGitHubOpenAPI(root: string) {
  await mkdir(root, { recursive: true });
  try {
    return JSON.parse(await readFile(join(root, "source.json"), "utf8"));
  } catch {}
  const path = "descriptions/api.github.com/api.github.com.json";
  const response = await fetch(
    `https://api.github.com/repos/github/rest-api-description/commits?path=${encodeURIComponent(path)}&per_page=1`,
  );
  if (!response.ok)
    throw new Error(`GitHub source lookup failed: ${response.status}`);
  const commits = (await response.json()) as Array<{ sha: string }>;
  const commit = commits[0].sha;
  const url = `https://raw.githubusercontent.com/github/rest-api-description/${commit}/${path}`;
  const download = await fetch(url);
  if (!download.ok)
    throw new Error(`OpenAPI download failed: ${download.status}`);
  const text = await download.text();
  const spec = JSON.parse(text);
  const methods = new Set([
    "get",
    "post",
    "put",
    "patch",
    "delete",
    "head",
    "options",
    "trace",
  ]);
  const operations = Object.values(spec.paths as Record<string, object>).reduce(
    (count, item) =>
      count + Object.keys(item).filter((method) => methods.has(method)).length,
    0,
  );
  const source = {
    repository: "github/rest-api-description",
    commit,
    path,
    url,
    webUrl: `https://github.com/github/rest-api-description/blob/${commit}/${path}`,
    bytes: Buffer.byteLength(text),
    paths: Object.keys(spec.paths).length,
    operations,
    schemas: Object.keys(spec.components?.schemas ?? {}).length,
    importedAt: new Date().toISOString(),
  };
  await writeFile(join(root, "openapi.json"), text);
  const license = await fetch(
    `https://api.github.com/repos/github/rest-api-description/license?ref=${commit}`,
  );
  if (!license.ok) throw new Error("Cannot retrieve upstream license");
  const licenseData = (await license.json()) as { content: string };
  await writeFile(
    join(root, "UPSTREAM-LICENSE.md"),
    Buffer.from(licenseData.content, "base64"),
  );
  await writeFile(join(root, "source.json"), JSON.stringify(source, null, 2));
  return source;
}

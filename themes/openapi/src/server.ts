import MarkdownIt from "markdown-it";
import type {
  ThemeContext,
  GitRef,
} from "../../../packages/theme-sdk/src/index.js";
import {
  parseSpec,
  summarize,
  resolveRef,
  schemaRows,
  schemaExample,
  type Value,
} from "./spec.js";
import { Page } from "./page.js";
import type { ApiData } from "./types.js";
const markdown = new MarkdownIt({ html: false, linkify: true });
const cache = new Map<
  string,
  {
    spec: Value;
    operations: ReturnType<typeof summarize>;
    details: Map<string, ApiData["selected"]>;
  }
>();
export async function load(
  request: { path: string; url: string },
  context: ThemeContext,
) {
  const options = context.site.options;
  const repositoryId = String(options.repositoryId ?? "openapi");
  const specPath = String(options.specPath ?? "openapi.json");
  const repository = context.repositories.get(repositoryId);
  const url = new URL(request.url, "http://localhost");
  const kind = url.searchParams.get("kind");
  const name = url.searchParams.get("ref");
  const ref: GitRef =
    name && (kind === "tag" || kind === "branch")
      ? { kind, name }
      : {
          kind: "branch",
          name: context.repositories
            .list()
            .find((item) => item.id === repositoryId)!.defaultRef,
        };
  const snapshot = await repository.snapshot(ref);
  const key = `${snapshot.commitSha}:${specPath}`;
  let parsed = cache.get(key);
  if (!parsed) {
    const spec = parseSpec(await snapshot.readText(specPath));
    parsed = { spec, operations: summarize(spec), details: new Map() };
    cache.set(key, parsed);
    if (cache.size > 2) cache.delete(cache.keys().next().value!);
  }
  const { spec, operations } = parsed;
  if (!operations.length)
    throw new Error("OpenAPI description contains no operations");
  const operationId = url.searchParams.get("operation");
  const selected =
    operations.find((item) => item.id === operationId) ??
    operations.find(
      (item) => item.path === "/repos/{owner}/{repo}" && item.method === "get",
    ) ??
    operations[0];
  let detail = parsed.details.get(selected.id);
  if (!detail) {
    detail = prepareOperation(spec, selected);
    parsed.details.set(selected.id, detail);
    if (parsed.details.size > 64)
      parsed.details.delete(parsed.details.keys().next().value!);
  }
  let source: Value | undefined;
  if (options.sourcePath)
    source = await snapshot.readJson(String(options.sourcePath));
  const data: ApiData = {
    title: spec.info?.title ?? "OpenAPI Reference",
    description: spec.info?.description ?? "",
    version: spec.info?.version ?? "",
    openapi: spec.openapi,
    basePath: context.site.basePath,
    repositoryId,
    commit: snapshot.commitSha,
    refs: [
      ...(await repository.refs("branch")),
      ...(await repository.refs("tag")),
    ] as GitRef[],
    ref,
    specPath,
    rawUrl: snapshot.assetUrl(specPath),
    operations,
    schemaCount: Object.keys(spec.components?.schemas ?? {}).length,
    source,
    notFound:
      !!operationId && !operations.some((item) => item.id === operationId),
    selected: detail,
  };
  return {
    title: `${selected.summary} | ${data.title}`,
    lang: "zh-CN",
    status: data.notFound ? 404 : 200,
    data,
  };
}
function prepareOperation(
  spec: Value,
  selected: ReturnType<typeof summarize>[number],
): ApiData["selected"] {
  const pathItem = resolveRef(spec, spec.paths[selected.path]);
  const operation = pathItem[selected.method];
  const parameters = [
    ...(pathItem.parameters ?? []),
    ...(operation.parameters ?? []),
  ]
    .map((item) => resolveRef(spec, item))
    .map((item) => ({
      name: item.name,
      in: item.in,
      required: !!item.required,
      description: item.description ?? "",
      schema: resolveRef(spec, item.schema),
      example:
        item.example ??
        item.schema?.example ??
        item.schema?.default ??
        (item.name === "owner"
          ? "octocat"
          : item.name === "repo"
            ? "Hello-World"
            : item.in === "path"
              ? "example"
              : ""),
    }));
  const responses = Object.entries(operation.responses ?? {}).map(
    ([code, raw]) => {
      const response = resolveRef(spec, raw as Value);
      const content =
        response.content?.["application/json"] ??
        (Object.values(response.content ?? {})[0] as Value | undefined);
      const exampleRef = Object.values(content?.examples ?? {})[0] as
        Value | undefined;
      return {
        code,
        description: response.description ?? "",
        example:
          content?.example ??
          (exampleRef ? resolveRef(spec, exampleRef).value : undefined) ??
          schemaExample(spec, content?.schema),
        properties: schemaRows(spec, content?.schema),
      };
    },
  );
  const rawBody = resolveRef(spec, operation.requestBody);
  const bodyContent =
    rawBody.content?.["application/json"] ??
    (Object.values(rawBody.content ?? {})[0] as Value | undefined);
  const requestBody = operation.requestBody
    ? {
        description: rawBody.description ?? "",
        required: rawBody.required,
        example:
          bodyContent?.example ?? schemaExample(spec, bodyContent?.schema),
        properties: schemaRows(spec, bodyContent?.schema),
      }
    : undefined;
  return {
    ...selected,
    descriptionHtml: markdown.render(operation.description ?? ""),
    parameters,
    requestBody,
    responses,
    security: operation.security ?? spec.security ?? [],
    servers: (
      operation.servers ??
      pathItem.servers ??
      spec.servers ?? [{ url: "/" }]
    ).map((server: Value) => server.url),
    externalUrl: operation.externalDocs?.url,
  };
}
export default { load, Page };

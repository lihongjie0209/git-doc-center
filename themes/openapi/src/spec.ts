import { parse } from "yaml";
export type Value = Record<string, any>;
export const methods = [
  "get",
  "post",
  "put",
  "patch",
  "delete",
  "head",
  "options",
  "trace",
];
export interface OperationSummary {
  id: string;
  method: string;
  path: string;
  summary: string;
  tag: string;
  deprecated: boolean;
}
export function parseSpec(text: string): Value {
  const spec = text.trimStart().startsWith("{")
    ? JSON.parse(text)
    : parse(text);
  if (
    !spec ||
    !/^3\.[01]\./.test(spec.openapi ?? "") ||
    !spec.paths ||
    typeof spec.paths !== "object"
  )
    throw new Error("Expected an OpenAPI 3.0 or 3.1 JSON/YAML document");
  return spec;
}
export function resolveRef(spec: Value, value: Value | undefined): Value {
  if (!value?.$ref) return value ?? {};
  const ref = value.$ref as string;
  if (!ref.startsWith("#/"))
    return { description: `External reference: ${ref}`, ...value };
  const result = ref
    .slice(2)
    .split("/")
    .reduce(
      (node: any, key) => node?.[key.replace(/~1/g, "/").replace(/~0/g, "~")],
      spec,
    );
  return result ?? { description: `Unresolved reference: ${ref}` };
}
export function summarize(spec: Value): OperationSummary[] {
  return Object.entries(spec.paths).flatMap(([path, item]) =>
    methods
      .filter((method) => (item as Value)[method])
      .map((method) => {
        const operation = (item as Value)[method];
        return {
          id: operation.operationId ?? `${method}:${path}`,
          method,
          path,
          summary: operation.summary ?? path,
          tag: operation.tags?.[0] ?? "General",
          deprecated: !!operation.deprecated,
        };
      }),
  );
}
export function schemaExample(
  spec: Value,
  input: Value = {},
  depth = 0,
  seen = new Set<string>(),
): any {
  if (depth > 4 || (input.$ref && seen.has(input.$ref))) return null;
  const nextSeen = new Set(seen);
  if (input.$ref) nextSeen.add(input.$ref);
  const schema = resolveRef(spec, input);
  if (schema.example !== undefined) return schema.example;
  if (schema.default !== undefined) return schema.default;
  if (schema.enum?.length) return schema.enum[0];
  if (schema.allOf)
    return Object.assign(
      {},
      ...schema.allOf.map((part: Value) =>
        schemaExample(spec, part, depth + 1, nextSeen),
      ),
    );
  if (schema.oneOf || schema.anyOf)
    return schemaExample(
      spec,
      (schema.oneOf ?? schema.anyOf)[0],
      depth + 1,
      nextSeen,
    );
  if (schema.type === "array")
    return [schemaExample(spec, schema.items ?? {}, depth + 1, nextSeen)];
  if (schema.type === "object" || schema.properties)
    return Object.fromEntries(
      Object.entries(schema.properties ?? {})
        .slice(0, 14)
        .map(([name, value]) => [
          name,
          schemaExample(spec, value as Value, depth + 1, nextSeen),
        ]),
    );
  if (schema.type === "integer" || schema.type === "number") return 1;
  if (schema.type === "boolean") return true;
  return schema.format === "date-time"
    ? "2026-11-26T08:00:00Z"
    : schema.format === "uri"
      ? "https://example.com"
      : "string";
}
export function schemaRows(spec: Value, input: Value = {}, depth = 0): Value[] {
  if (depth > 3) return [];
  const schema = resolveRef(spec, input);
  if (schema.allOf)
    return schema.allOf.flatMap((part: Value) =>
      schemaRows(spec, part, depth + 1),
    );
  if (schema.type === "array") return schemaRows(spec, schema.items, depth + 1);
  return Object.entries(schema.properties ?? {}).map(([name, value]) => {
    const property = resolveRef(spec, value as Value);
    return {
      name,
      type:
        property.type ??
        (property.allOf
          ? "object"
          : property.oneOf || property.anyOf
            ? "union"
            : "object"),
      format: property.format,
      required: schema.required?.includes(name) ?? false,
      description: property.description ?? "",
      enum: property.enum,
      nullable: property.nullable,
    };
  });
}

import { describe, expect, it } from "vitest";
import {
  parseSpec,
  resolveRef,
  summarize,
  schemaExample,
  schemaRows,
} from "../../themes/openapi/src/spec.js";
import { load } from "../../themes/openapi/src/server.js";
import type { ThemeContext } from "../../packages/theme-sdk/src/index.js";
const spec = {
  openapi: "3.0.3",
  info: { title: "Real-style API", version: "1.0" },
  servers: [{ url: "https://api.example.com" }],
  paths: {
    "/users/{id}": {
      parameters: [
        { name: "id", in: "path", required: true, schema: { type: "integer" } },
      ],
      get: {
        operationId: "getUser",
        summary: "Get user",
        tags: ["Users"],
        description: "Safe **Markdown** <script>bad()</script>",
        responses: {
          "200": {
            description: "Success",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/User" },
              },
            },
          },
        },
      },
    },
    "/users": {
      post: {
        operationId: "createUser",
        tags: ["Users"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/User" },
            },
          },
        },
        responses: { "201": { description: "Created" } },
      },
    },
  },
  components: {
    schemas: {
      User: {
        type: "object",
        required: ["id"],
        properties: {
          id: { type: "integer", example: 42 },
          name: { type: "string", example: "Ada" },
          friend: { $ref: "#/components/schemas/User" },
        },
      },
    },
  },
};
describe("OpenAPI demo theme", () => {
  it("accepts standard JSON and YAML and rejects unsupported documents", () => {
    expect(parseSpec(JSON.stringify(spec)).openapi).toBe("3.0.3");
    expect(
      parseSpec("openapi: 3.1.0\ninfo: {title: Test}\npaths: {}").openapi,
    ).toBe("3.1.0");
    expect(() => parseSpec("swagger: 2.0\npaths: {}")).toThrow("OpenAPI");
    expect(summarize(spec)).toHaveLength(2);
    expect(summarize(spec)[0].path).toBe("/users/{id}");
  });
  it("resolves local refs and creates finite schema examples with recursive models", () => {
    expect(resolveRef(spec, { $ref: "#/components/schemas/User" }).type).toBe(
      "object",
    );
    expect(
      resolveRef(spec, { $ref: "other.yaml#/User" }).description,
    ).toContain("External");
    expect(resolveRef(spec, { $ref: "#/missing" }).description).toContain(
      "Unresolved",
    );
    expect(schemaExample(spec, { $ref: "#/components/schemas/User" })).toEqual({
      id: 42,
      name: "Ada",
      friend: null,
    });
    expect(
      schemaRows(spec, {
        type: "array",
        items: { $ref: "#/components/schemas/User" },
      })[0],
    ).toMatchObject({ name: "id", required: true });
    expect(
      schemaExample(spec, {
        allOf: [{ type: "object", properties: { flag: { type: "boolean" } } }],
      }),
    ).toEqual({ flag: true });
  });
  const context = {
    site: {
      title: "API",
      basePath: "/openapi",
      options: { repositoryId: "api", specPath: "spec.yaml" },
    },
    repositories: {
      list: () => [{ id: "api", defaultRef: "main" }],
      get: () => ({
        refs: async () => [{ kind: "branch", name: "main" }],
        snapshot: async () => ({
          commitSha: "test-commit",
          readText: async () => JSON.stringify(spec),
          assetUrl: () => "/raw-spec",
        }),
      }),
    },
  } as unknown as ThemeContext;
  it("loads only the chosen operation, resolved parameters and responses", async () => {
    const result = await load(
      { path: "/", url: "/openapi?operation=getUser" },
      context,
    );
    expect(result.status).toBe(200);
    expect(result.data.operations).toHaveLength(2);
    expect(result.data.selected.parameters[0]).toMatchObject({
      name: "id",
      in: "path",
      required: true,
    });
    expect(result.data.selected.responses[0].example).toMatchObject({ id: 42 });
    expect(result.data.selected.descriptionHtml).not.toContain("<script>");
    expect((result.data as any).spec).toBeUndefined();
    const post = await load(
      { path: "/", url: "/openapi?operation=createUser" },
      context,
    );
    expect(post.data.selected.requestBody?.example).toMatchObject({
      name: "Ada",
    });
    expect(
      (await load({ path: "/", url: "/openapi?operation=missing" }, context))
        .status,
    ).toBe(404);
  });
});

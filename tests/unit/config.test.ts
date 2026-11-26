import { describe, it, expect } from "vitest";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  parseWorkspace,
  readBootstrap,
  bootstrapSchema,
} from "../../packages/core/src/config.js";
describe("configuration", () => {
  it("parses YAML with defaults", () => {
    const config = parseWorkspace(
      "repositories:\n  docs:\n    url: https://example.com/docs.git\nsites: {}",
    );
    expect(config.repositories.docs.defaultRef).toBe("main");
    expect(config.repositories.docs.provider).toBe("github");
  });
  it("rejects ambiguous routes and invalid packages", () => {
    const site = {
      title: "a",
      basePath: "/",
      theme: { package: "@a/theme", version: "1.0.0" },
    };
    expect(() =>
      parseWorkspace(
        JSON.stringify({ repositories: {}, sites: { a: site, b: site } }),
      ),
    ).toThrow("Duplicate");
    expect(() =>
      parseWorkspace(
        JSON.stringify({
          repositories: {},
          sites: { a: { ...site, basePath: "/a/" } },
        }),
      ),
    ).toThrow("basePath");
    expect(() =>
      parseWorkspace(
        JSON.stringify({
          repositories: {},
          sites: {
            a: { ...site, theme: { package: "--evil", version: "latest" } },
          },
        }),
      ),
    ).toThrow();
    expect(() =>
      parseWorkspace("repositories: {}\nsites: {}\ncredentials: {}"),
    ).toThrow();
  });
  it("keeps credentials local and remote optional", async () => {
    const root = await mkdtemp(join(tmpdir(), "config-"));
    try {
      const path = join(root, "bootstrap.yaml");
      await writeFile(
        path,
        "defaults:\n  repositories: {}\n  sites: {}\ncredentials:\n  git: local-secret\nremote:\n  url: https://example.com/config.git",
      );
      const config = await readBootstrap(path);
      expect(config.credentials.git).toBe("local-secret");
      expect(config.remote?.intervalMs).toBe(60000);
      expect(
        bootstrapSchema.parse({ defaults: { repositories: {}, sites: {} } })
          .credentials,
      ).toEqual({});
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
it("validates binding pairs and stable registry identifiers without accepting embedded credentials", () => {
  const theme = { package: "theme", version: "1.0.0" };
  const parse = (sites: object, npmRegistries?: object) =>
    parseWorkspace(JSON.stringify({ repositories: {}, sites, npmRegistries }));
  const site = {
    title: "Docs",
    theme,
    bindings: [
      { domain: "DOCS.Example.COM.", basePath: "/" },
      { domain: "www.example.cn", basePath: "/help/docs" },
    ],
  };
  expect(parse({ docs: site }).sites.docs.bindings?.[0].domain).toBe(
    "docs.example.com",
  );
  expect(parse({ docs: site }).sites.docs.basePath).toBe("/");
  expect(
    parse({
      a: { ...site, bindings: [{ domain: "a.test", basePath: "/" }] },
      b: { ...site, bindings: [{ domain: "b.test", basePath: "/" }] },
    }).sites,
  ).toHaveProperty("b");
  for (const value of [
    { ...site, bindings: [] },
    { ...site, bindings: [{ domain: "https://example.com", basePath: "/" }] },
    { ...site, bindings: [{ domain: "example.com", basePath: "/a/" }] },
    { ...site, bindings: [{ domain: "example.com", basePath: "/a?b" }] },
    { ...site, bindings: [{ domain: "example.com", basePath: "//a" }] },
    { ...site, bindings: [{ domain: "example.com", basePath: "/a/../b" }] },
    {
      ...site,
      bindings: [
        { domain: "EXAMPLE.COM", basePath: "/" },
        { domain: "example.com.", basePath: "/" },
      ],
    },
  ])
    expect(() => parse({ docs: value })).toThrow();
  expect(() => parse({ a: site, b: site })).toThrow("Duplicate");
  expect(
    parse(
      {},
      {
        private: {
          url: "http://127.0.0.1:14873/",
          credentialRef: "npm-secret",
        },
      },
    ).npmRegistries,
  ).toHaveProperty("private");
  for (const url of [
    "https://token@example.com",
    "file:///tmp/npm",
    "https://example.com/?token=secret",
    "https://example.com/#fragment",
  ])
    expect(() => parse({}, { private: { url } })).toThrow();
  expect(() =>
    parse({}, { "bad/id": { url: "https://registry.npmjs.org" } }),
  ).toThrow();
});
it("accepts npm tags and semver ranges only for theme selectors", () => {
  const theme = { package: "@company/theme" };
  for (const version of [
    "latest",
    "next",
    "beta",
    "custom-channel",
    "^1.2.0",
    "~1.2.3",
    ">=1 <2",
    "1.2.x",
    "*",
    "1",
    "1.2",
    "1.2.3 || ^2",
    "1.2.3-beta.1",
    "^1.2.3-beta.1",
    "  latest  ",
  ]) {
    const config = parseWorkspace(
      JSON.stringify({
        repositories: {},
        sites: { docs: { title: "Docs", theme: { ...theme, version } } },
      }),
    );
    expect(config.sites.docs.theme.version).toBe(version.trim());
  }
  for (const version of [
    "",
    "  ",
    "file:../theme",
    "git+https://example.com/theme.git",
    "https://example.com/theme.tgz",
    "npm:other@latest",
    "workspace:*",
  ]) {
    expect(() =>
      parseWorkspace(
        JSON.stringify({
          repositories: {},
          sites: { docs: { title: "Docs", theme: { ...theme, version } } },
        }),
      ),
    ).toThrow();
  }
  for (const name of [
    "--evil",
    "_evil",
    "../theme",
    "https://example.com/theme.tgz",
  ]) {
    expect(() =>
      parseWorkspace(
        JSON.stringify({
          repositories: {},
          sites: {
            docs: {
              title: "Docs",
              theme: { package: name, version: "latest" },
            },
          },
        }),
      ),
    ).toThrow();
  }
});

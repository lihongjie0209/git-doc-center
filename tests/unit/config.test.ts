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

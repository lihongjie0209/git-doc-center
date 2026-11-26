import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderPage } from "../../packages/core/src/render.js";
import { defineTheme } from "../../packages/core/src/sdk.js";
import { Repository } from "../../packages/core/src/git.js";
import { localRepository } from "../helpers.js";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
const message = {
  siteId: "docs",
  config: { sites: { docs: { title: "<Docs>", options: {} } } },
  repositories: [],
  path: "/",
  url: "/",
  artifact: {
    id: "abc",
    clientEntry: "client/main.js",
    styles: ["client/style.css"],
  },
};
describe("React SSR", () => {
  it("escapes metadata and hydration JSON and renders the same props", async () => {
    const theme = defineTheme({
      async load() {
        return { data: "</script><script>alert(1)</script>" };
      },
      Page({ data }) {
        return createElement("h1", null, data);
      },
    });
    const result = await renderPage(theme, message);
    expect(result.status).toBe(200);
    expect(result.html).toContain("&lt;Docs&gt;");
    expect(result.html).toContain("\\u003c/script>");
    expect(result.html).toContain("/_themes/abc/client/main.js");
    expect(result.html).toContain("/_themes/abc/client/style.css");
  });
  it("supports redirects, custom statuses, and no client bundle", async () => {
    const result = await renderPage(
      {
        async load() {
          return { data: null, redirect: "/next" };
        },
        Page() {
          throw new Error("must not render");
        },
      },
      { ...message, artifact: {} },
    );
    expect(result.status).toBe(302);
    expect(result.redirect).toBe("/next");
    expect(result.html).not.toContain('type="module"');
    expect(
      (
        await renderPage(
          {
            async load() {
              return { data: null, title: "Missing", status: 404 };
            },
            Page() {
              return null;
            },
          },
          message,
        )
      ).status,
    ).toBe(404);
  });
  it("exposes the entire repository pool and pins repeated snapshots per render", async () => {
    const source = await localRepository();
    const root = await mkdtemp(join(tmpdir(), "render-"));
    try {
      const repo = new Repository(
        "one",
        { url: source, defaultRef: "main", provider: "gitea" },
        root,
      );
      await repo.sync();
      const theme = defineTheme({
        async load(_request, context) {
          expect(context.sites).toHaveLength(1);
          expect(context.repositories.list()).toHaveLength(2);
          const repository = context.repositories.get("two");
          const first = await repository.snapshot();
          expect(await repository.snapshot()).toBe(first);
          expect(
            await repository.snapshot({ kind: "tag", name: "v1.0.0" }),
          ).not.toBe(first);
          return { data: await first.readText("README.md") };
        },
        Page({ data }) {
          return createElement("article", null, data);
        },
      });
      const result = await renderPage(theme, {
        ...message,
        repositories: ["one", "two"].map((id) => ({
          id,
          config: repo.config,
          directory: repo.directory,
        })),
      });
      expect(result.html).toContain("# Hello");
    } finally {
      await rm(source, { recursive: true, force: true });
      await rm(root, { recursive: true, force: true });
    }
  });
});

import { describe, expect, it } from "vitest";
import { renderMarkdown } from "../../themes/vitepress/src/markdown.js";
import { load } from "../../themes/vitepress/src/server.js";
import type { ThemeContext } from "../../packages/theme-sdk/src/index.js";
import type { ThemeData } from "../../themes/vitepress/src/types.js";
describe("VitePress-style theme contract", () => {
  it("renders safe Markdown with frontmatter, code highlighting, and stable unique heading anchors", () => {
    const result = renderMarkdown(
      '---\ntitle: 测试页面\ndescription: 页面描述\n---\n# Title\n## 中文标题\n## 中文标题\n<script>alert(1)</script>\n[bad](javascript:alert(1))\n```typescript\nconst value = "safe";\n```',
    );
    expect(result.title).toBe("测试页面");
    expect(result.description).toBe("页面描述");
    expect(result.headings.map((heading) => heading.id)).toEqual([
      "中文标题",
      "中文标题-1",
    ]);
    expect(result.html).not.toContain("<script>");
    expect(result.html).not.toContain('href="javascript:');
    expect(result.html).toContain("hljs-keyword");
  });
  it("reuses parsed content while isolating changed documents and bounding entries", () => {
    const first = renderMarkdown("# Cached\nBody");
    expect(renderMarkdown("# Cached\nBody")).toBe(first);
    expect(renderMarkdown("# Changed\nBody").title).toBe("Changed");
    for (let i = 0; i < 130; i++) renderMarkdown(`# Page ${i}`);
    expect(renderMarkdown("# Cached\nBody")).not.toBe(first);
  });
  function context(empty = false) {
    const manifest = {
      title: "Docs",
      description: "Demo",
      groups: [
        {
          text: "Guide",
          items: [
            { text: "Start", path: "start.md", route: "/guide/start" },
            { text: "Next", path: "next.md", route: "/guide/next" },
          ],
        },
      ],
    };
    const snapshot = {
      commitSha: "a".repeat(40),
      listDirectory: async () => [{ name: "site.json" }],
      readJson: async () => manifest,
      readText: async () => "# Start\n## Section\nBody",
      getFileMetadata: async () => ({
        links: {},
        lastCommit: { committedAt: "2026-11-26" },
      }),
    };
    return {
      site: { title: "Docs", basePath: "/", options: {} },
      repositories: {
        list: () => (empty ? [] : [{ id: "guide", defaultRef: "main" }]),
        get: () => ({
          refs: async () => [
            { kind: "branch", name: "main" },
            { kind: "tag", name: "v1" },
          ],
          snapshot: async () => snapshot,
        }),
      },
    } as unknown as ThemeContext;
  }
  it("assembles global navigation and returns SSR data, metadata, and pagination", async () => {
    const result = await load(
      { path: "/guide/start", url: "/guide/start?kind=tag&ref=v1" },
      context(),
    );
    const data = result.data as ThemeData;
    expect(result.status).toBe(200);
    expect(result.lang).toBe("zh-CN");
    expect(data.ref).toEqual({ kind: "tag", name: "v1" });
    expect(data.document?.html).toContain("Body");
    expect(data.document?.next?.route).toBe("/guide/next");
    expect(data.collections).toHaveLength(1);
  });
  it("returns useful 404s and renders the home route independently of a document", async () => {
    expect((await load({ path: "/", url: "/" }, context())).status).toBe(200);
    expect(
      (await load({ path: "/missing", url: "/missing" }, context())).status,
    ).toBe(404);
    expect((await load({ path: "/", url: "/" }, context(true))).status).toBe(
      404,
    );
  });
});

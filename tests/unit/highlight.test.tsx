import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  HighlightedText,
  searchSnippet,
  splitHighlights,
} from "../../themes/shared/highlight.js";
describe("search highlighting", () => {
  it("marks all case-insensitive and Chinese matches without losing source text", () => {
    const parts = splitHighlights("API api 灰度 灰度", ["api", "灰度"]);
    expect(
      parts.filter((part) => part.matched).map((part) => part.text),
    ).toEqual(["API", "api", "灰度", "灰度"]);
    expect(parts.map((part) => part.text).join("")).toBe("API api 灰度 灰度");
  });
  it("treats regex metacharacters as literal text and handles overlapping terms", () => {
    expect(
      splitHighlights("a+b [test] aab", ["a+b", "[test]"])
        .filter((part) => part.matched)
        .map((part) => part.text),
    ).toEqual(["a+b", "[test]"]);
    expect(
      splitHighlights("OpenAPI", ["OpenAPI", "API"]).filter(
        (part) => part.matched,
      ),
    ).toEqual([{ text: "OpenAPI", matched: true }]);
    expect(splitHighlights("content", "  ")).toEqual([
      { text: "content", matched: false },
    ]);
  });
  it("escapes markup in both query and results instead of executing HTML", () => {
    const html = renderToStaticMarkup(
      <HighlightedText text={"<img src=x onerror=alert(1)>"} terms={"<img"} />,
    );
    expect(html).toContain('<mark class="search-highlight">&lt;img</mark>');
    expect(html).not.toContain("<img");
  });
  it("keeps a match visible in compact snippets", () => {
    const snippet = searchSnippet(
      `${"前文".repeat(60)}关键词${"后文".repeat(80)}`,
      "关键词",
    );
    expect(snippet).toContain("关键词");
    expect(snippet.indexOf("关键词")).toBeLessThanOrEqual(31);
    expect(snippet.startsWith("…")).toBe(true);
    expect(snippet.endsWith("…")).toBe(true);
    expect(searchSnippet("  Simple text  ", "missing")).toBe("Simple text");
  });
});

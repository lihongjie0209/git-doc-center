import MarkdownIt from "markdown-it";
import hljs from "highlight.js/lib/core";
import typescript from "highlight.js/lib/languages/typescript";
import bash from "highlight.js/lib/languages/bash";
import yaml from "highlight.js/lib/languages/yaml";
import json from "highlight.js/lib/languages/json";
import { parse } from "yaml";
import type { Heading } from "./types.js";
hljs.registerLanguage("typescript", typescript);
hljs.registerLanguage("ts", typescript);
hljs.registerLanguage("bash", bash);
hljs.registerLanguage("sh", bash);
hljs.registerLanguage("yaml", yaml);
hljs.registerLanguage("json", json);
const md = new MarkdownIt({
  html: false,
  linkify: true,
  highlight(code, language) {
    return hljs.getLanguage(language)
      ? hljs.highlight(code, { language }).value
      : "";
  },
});
const results = new Map<
  string,
  { value: ReturnType<typeof parseMarkdown>; bytes: number }
>();
let cacheBytes = 0;
export function renderMarkdown(source: string) {
  const key = source;
  const hit = results.get(key);
  if (hit) {
    results.delete(key);
    results.set(key, hit);
    return hit.value;
  }
  const value = parseMarkdown(source);
  const bytes = 2 * (source.length + JSON.stringify(value).length);
  if (bytes <= 8 * 1024 * 1024) {
    results.set(key, { value, bytes });
    cacheBytes += bytes;
    while (results.size > 128 || cacheBytes > 8 * 1024 * 1024) {
      const oldest = results.keys().next().value!;
      cacheBytes -= results.get(oldest)!.bytes;
      results.delete(oldest);
    }
  }
  return value;
}
function parseMarkdown(source: string) {
  let frontmatter: { title?: string; description?: string } = {};
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(source);
  if (match) {
    frontmatter = parse(match[1]) ?? {};
    source = source.slice(match[0].length);
  }
  const headings: Heading[] = [];
  const counts = new Map<string, number>();
  const tokens = md.parse(source, {});
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token.type === "heading_open") {
      const text = tokens[index + 1].content;
      const stem = text
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s-]/gu, "")
        .trim()
        .replace(/\s+/g, "-");
      const count = counts.get(stem) ?? 0;
      counts.set(stem, count + 1);
      const id = count ? `${stem}-${count}` : stem;
      token.attrSet("id", id);
      if (token.tag !== "h1")
        headings.push({ id, text, level: Number(token.tag.slice(1)) });
    }
  }
  // The theme owns presentation; platform only supplies raw repository content.
  const html = md.renderer.render(tokens, md.options, {});
  return {
    html,
    headings,
    title: frontmatter.title ?? /^# (.+)$/m.exec(source)?.[1] ?? "文档",
    description: frontmatter.description ?? "",
  };
}

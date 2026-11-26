import { Fragment } from "react";
function pattern(terms: string | string[]) {
  const values = [
    ...new Set(
      (Array.isArray(terms) ? terms : [terms])
        .map((term) => term.trim())
        .filter(Boolean),
    ),
  ].sort((a, b) => b.length - a.length);
  return values.length
    ? new RegExp(
        values
          .map((value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
          .join("|"),
        "giu",
      )
    : undefined;
}
export function splitHighlights(text: string, terms: string | string[]) {
  const regex = pattern(terms);
  if (!regex) return [{ text, matched: false }];
  const parts: Array<{ text: string; matched: boolean }> = [];
  let offset = 0;
  for (const match of text.matchAll(regex)) {
    if (match.index > offset)
      parts.push({ text: text.slice(offset, match.index), matched: false });
    parts.push({ text: match[0], matched: true });
    offset = match.index + match[0].length;
  }
  if (offset < text.length)
    parts.push({ text: text.slice(offset), matched: false });
  return parts;
}
export function HighlightedText({
  text,
  terms,
}: {
  text: string;
  terms: string | string[];
}) {
  return (
    <>
      {splitHighlights(text, terms).map((part, index) =>
        part.matched ? (
          <mark className="search-highlight" key={index}>
            {part.text}
          </mark>
        ) : (
          <Fragment key={index}>{part.text}</Fragment>
        ),
      )}
    </>
  );
}
export function searchSnippet(text: string, term: string) {
  const normalized = text.trim().replace(/\s+/g, " ");
  const match = pattern(term)?.exec(normalized);
  const start = Math.max(0, (match?.index ?? 0) - 30);
  const end = Math.min(normalized.length, start + 170);
  return `${start ? "…" : ""}${normalized.slice(start, end)}${end < normalized.length ? "…" : ""}`;
}
/** Mark text nodes only; neither the query nor the content is interpreted as HTML. */
export function highlightDocument(root: HTMLElement, query: string) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let node: Node | null;
  while ((node = walker.nextNode()))
    if (!node.parentElement?.closest("button,script,style,mark"))
      nodes.push(node as Text);
  const marks: HTMLElement[] = [];
  for (const node of nodes) {
    const parts = splitHighlights(node.data, query);
    if (!parts.some((part) => part.matched)) continue;
    const fragment = document.createDocumentFragment();
    for (const part of parts) {
      if (!part.matched) fragment.append(document.createTextNode(part.text));
      else {
        const mark = document.createElement("mark");
        mark.className = "search-highlight";
        mark.textContent = part.text;
        fragment.append(mark);
        marks.push(mark);
      }
    }
    node.replaceWith(fragment);
  }
  return {
    first: marks[0],
    clear() {
      for (const mark of marks) {
        const parent = mark.parentNode;
        mark.replaceWith(document.createTextNode(mark.textContent ?? ""));
        parent?.normalize();
      }
    },
  };
}

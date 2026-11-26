import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { Repository, RepositoryRegistry } from "./git.js";
import type { ThemeDefinition } from "./sdk.js";
import type { ResourceHandler } from "./resource-file.js";
import { createThemeSDK } from "./theme-resources.js";
import { resolveSiteInfos } from "./domains.js";

const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
export async function renderPage(
  theme: ThemeDefinition,
  message: any,
  engine = { createElement, renderToString },
  call: ResourceHandler = async () => {
    throw new Error("Resource services unavailable");
  },
) {
  const snapshots = new Map<string, Promise<any>>();
  const entries = new Map<string, Repository>();
  for (const entry of message.repositories) {
    const repo = new Repository(entry.id, entry.config, "/unused");
    Object.defineProperty(repo, "directory", { value: entry.directory });
    repo.frozenRefs = entry.frozenRefs;
    const original = repo.snapshot.bind(repo);
    repo.snapshot = (ref) => {
      const key = `${entry.id}:${JSON.stringify(ref ?? null)}`;
      if (!snapshots.has(key)) snapshots.set(key, original(ref));
      return snapshots.get(key)!;
    };
    entries.set(entry.id, repo);
  }
  const sites = resolveSiteInfos(
    message.config.sites,
    message.context?.hostname ?? "",
    message.context?.basePath === undefined
      ? undefined
      : { siteId: message.siteId, basePath: message.context.basePath },
  );
  const site = sites.find((item) => item.id === message.siteId)!;
  const sdk = createThemeSDK(
    message.config,
    new RepositoryRegistry(entries),
    call,
  );
  const page = await theme.load(
    {
      path: message.path,
      url: message.url,
      hostname: message.context?.hostname,
    },
    { site, sites, ...sdk },
  );
  const body = page.redirect
    ? ""
    : engine.renderToString(
        engine.createElement(theme.Page, {
          data: page.data,
          options: site.options,
        }),
      );
  const data = JSON.stringify({
    data: page.data,
    options: site.options,
  }).replace(/</g, "\\u003c");
  const script = message.artifact.clientEntry
    ? `<script type="module" src="/_themes/${message.artifact.id}/${escape(message.artifact.clientEntry)}"></script>`
    : "";
  const styles = (message.artifact.styles ?? [])
    .map(
      (path: string) =>
        `<link rel="stylesheet" href="/_themes/${message.artifact.id}/${escape(path)}">`,
    )
    .join("");
  const html = `<!doctype html><html lang="${escape(page.lang ?? "en")}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>${escape(page.title ?? site.title)}</title>${styles}</head><body><div id="root">${body}</div><script type="application/json" id="__PAGE_DATA__">${data}</script>${script}</body></html>`;
  return {
    html,
    status: page.status ?? (page.redirect ? 302 : 200),
    redirect: page.redirect,
  };
}

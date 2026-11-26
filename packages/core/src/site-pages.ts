import type { FastifyInstance } from "fastify";
import type { Platform } from "./platform.js";
import { PageCache } from "./page-cache.js";
import { HtmlResponse } from "./html-response.js";
import { requestHostname, resolveMount } from "./domains.js";

export function registerSitePages(
  server: FastifyInstance,
  platform: Platform,
): void {
  const pages = new PageCache();
  const html = new HtmlResponse();
  server.get("/*", async (request, reply) => {
    const lease = platform.acquire();
    try {
      const path = new URL(request.url, "http://localhost").pathname;
      const hostname = requestHostname(request.headers.host);
      const match = resolveMount(lease.release.config.sites, hostname, path);
      if (!match) return reply.code(404).send({ error: "Site not found" });
      const { siteId: id, basePath } = match;
      const site = lease.release.config.sites[id];
      const artifact = lease.release.themes.get(id)!;
      const result = await pages.get(
        JSON.stringify([lease.release.id, id, hostname, basePath, request.url]),
        (site.cache?.ttlSeconds ?? 0) * 1000,
        () =>
          lease.release.runtimes
            .get(artifact.id)!
            .render(
              id,
              lease.release.config,
              lease.release.repositories,
              basePath === "/" ? path : path.slice(basePath.length) || "/",
              request.url,
              artifact,
              { hostname, basePath },
            ),
      );
      if (result.redirect)
        return reply
          .code(result.status)
          .header("Location", result.redirect)
          .send();
      const response = await html.body(
        result,
        request.headers["accept-encoding"],
      );
      reply.header("Vary", "Accept-Encoding");
      if (response.encoding)
        reply.header("Content-Encoding", response.encoding);
      return reply.code(result.status).type("text/html").send(response.body);
    } finally {
      lease.dispose();
    }
  });
}

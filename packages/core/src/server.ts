import { timingSafeEqual } from "node:crypto";
import Fastify from "fastify";
import { readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { inside } from "./themes.js";
import type { Platform } from "./platform.js";
import { PageCache } from "./page-cache.js";
import { HtmlResponse } from "./html-response.js";
export function createServer(platform: Platform) {
  const server = Fastify({ logger: false });
  const pages = new PageCache();
  const html = new HtmlResponse();
  server.post("/internal/refresh", async (request, reply) => {
    const token = platform.bootstrap.webhookToken;
    if (!token) return reply.code(404).send();
    const provided = Buffer.from(request.headers.authorization ?? "");
    const expected = Buffer.from(`Bearer ${token}`);
    if (
      provided.length !== expected.length ||
      !timingSafeEqual(provided, expected)
    )
      return reply.code(401).send({ error: "Unauthorized" });
    const success = await platform.refresh();
    return reply.code(success ? 200 : 409).send({ success });
  });
  server.get("/health", async () => ({
    ready: !!platform.current,
    release: platform.current?.id,
  }));
  server.get("/api/sites", async () =>
    Object.entries(platform.current!.config.sites).map(([id, site]) => ({
      id,
      title: site.title,
      basePath: site.basePath,
    })),
  );
  server.get("/api/repositories", async () =>
    platform.current!.repositories.list(),
  );
  server.get<{ Params: { id: string }; Querystring: { kind?: string } }>(
    "/api/repositories/:id/refs",
    async (request, reply) => {
      if (request.query.kind && !["branch", "tag"].includes(request.query.kind))
        return reply.code(400).send({ error: "Invalid ref kind" });
      try {
        return await platform
          .current!.repositories.get(request.params.id)
          .refs(request.query.kind === "tag" ? "tag" : "branch");
      } catch {
        return reply.code(404).send({ error: "Repository not found" });
      }
    },
  );
  server.get<{
    Params: { id: string };
    Querystring: { kind?: string; name?: string };
  }>("/api/repositories/:id/snapshot", async (request, reply) => {
    const repository = platform.current!.repositories.entries.get(
      request.params.id,
    );
    if (!repository)
      return reply.code(404).send({ error: "Repository not found" });
    const { kind, name } = request.query;
    if (
      (kind || name) &&
      (!name || !["branch", "tag", "commit"].includes(kind!))
    )
      return reply.code(400).send({ error: "Invalid ref" });
    try {
      const snapshot = await repository.snapshot(
        kind
          ? { kind: kind as "branch" | "tag" | "commit", name: name! }
          : undefined,
      );
      return { commitSha: snapshot.commitSha, sourceKey: repository.sourceKey };
    } catch {
      return reply.code(404).send({ error: "Ref not found" });
    }
  });
  server.get<{
    Params: { id: string };
    Querystring: { commit: string; q: string };
  }>("/api/repositories/:id/search", async (request, reply) => {
    const repository = platform.current!.repositories.entries.get(
      request.params.id,
    );
    if (!repository)
      return reply.code(404).send({ error: "Repository not found" });
    const { commit, q } = request.query;
    if (
      !/^[a-f0-9]{40}$/.test(commit ?? "") ||
      typeof q !== "string" ||
      q.trim().length < 2 ||
      q.length > 120 ||
      /[\0\r\n]/.test(q)
    )
      return reply.code(400).send({ error: "Invalid search query" });
    try {
      return await (
        await repository.snapshot({ kind: "commit", name: commit })
      ).search(q);
    } catch {
      return reply.code(503).send({ error: "Search temporarily unavailable" });
    }
  });
  for (const operation of ["file", "tree", "metadata"] as const) {
    server.get<{
      Params: { id: string };
      Querystring: { commit: string; path: string };
    }>(`/api/repositories/:id/${operation}`, async (request, reply) => {
      const repository = platform.current!.repositories.entries.get(
        request.params.id,
      );
      if (!repository)
        return reply.code(404).send({ error: "Repository not found" });
      if (
        !/^[a-f0-9]{40}$/.test(request.query.commit ?? "") ||
        typeof request.query.path !== "string"
      )
        return reply.code(400).send({ error: "Invalid file query" });
      try {
        const snapshot = await repository.snapshot({
          kind: "commit",
          name: request.query.commit,
        });
        if (operation === "file")
          return { content: await snapshot.readText(request.query.path) };
        if (operation === "tree")
          return await snapshot.listDirectory(request.query.path || undefined);
        return await snapshot.getFileMetadata(request.query.path);
      } catch {
        return reply.code(404).send({ error: "File not found" });
      }
    });
  }
  server.get<{ Params: { source: string; commit: string; "*": string } }>(
    "/_content/:source/:commit/*",
    async (request, reply) => {
      const repo = platform.repositoryArchives.get(request.params.source);
      if (!repo) return reply.code(404).send();
      try {
        const snapshot = await repo.snapshot({
          kind: "commit",
          name: request.params.commit,
        });
        const data = await snapshot.readBytes(request.params["*"]);
        const extension = request.params["*"].split(".").pop();
        const types: Record<string, string> = {
          png: "image/png",
          jpg: "image/jpeg",
          jpeg: "image/jpeg",
          webp: "image/webp",
          svg: "image/svg+xml",
          pdf: "application/pdf",
        };
        reply
          .header("Cache-Control", "public, max-age=31536000, immutable")
          .header("X-Content-Type-Options", "nosniff");
        // Active documents are downloads; repository content must not execute on the site origin.
        if (!types[extension!])
          reply.header("Content-Disposition", "attachment");
        if (extension === "svg")
          reply.header(
            "Content-Security-Policy",
            "sandbox; default-src 'none'; style-src 'unsafe-inline'",
          );
        return reply
          .type(types[extension!] ?? "application/octet-stream")
          .send(data);
      } catch {
        return reply.code(404).send();
      }
    },
  );
  server.get<{ Params: { id: string; "*": string } }>(
    "/_themes/:id/*",
    async (request, reply) => {
      const artifact = platform.artifacts.get(request.params.id);
      if (!artifact) return reply.code(404).send();
      try {
        if (!request.params["*"].startsWith("client/"))
          return reply.code(404).send();
        const clientRoot = await realpath(join(artifact.directory, "client"));
        const path = await realpath(
          inside(clientRoot, request.params["*"].slice("client/".length)),
        );
        inside(clientRoot, path);
        const types: Record<string, string> = {
          js: "text/javascript",
          css: "text/css",
          json: "application/json",
        };
        reply
          .type(types[path.split(".").pop()!] ?? "application/octet-stream")
          .header("Cache-Control", "public, max-age=31536000, immutable");
        return await readFile(path);
      } catch {
        return reply.code(404).send();
      }
    },
  );
  server.get("/*", async (request, reply) => {
    const lease = platform.acquire();
    try {
      const path = new URL(request.url, "http://localhost").pathname;
      const match = Object.entries(lease.release.config.sites)
        .sort((a, b) => b[1].basePath.length - a[1].basePath.length)
        .find(
          ([, site]) =>
            site.basePath === "/" ||
            path === site.basePath ||
            path.startsWith(`${site.basePath}/`),
        );
      if (!match) return reply.code(404).send({ error: "Site not found" });
      const [id, site] = match;
      const artifact = lease.release.themes.get(id)!;
      const result = await pages.get(
        JSON.stringify([lease.release.id, id, request.url]),
        (site.cache?.ttlSeconds ?? 0) * 1000,
        () =>
          lease.release.runtimes
            .get(artifact.id)!
            .render(
              id,
              lease.release.config,
              lease.release.repositories,
              site.basePath === "/"
                ? path
                : path.slice(site.basePath.length) || "/",
              request.url,
              artifact,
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
  return server;
}

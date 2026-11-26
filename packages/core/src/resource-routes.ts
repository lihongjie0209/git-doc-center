import type { FastifyInstance, FastifyReply } from "fastify";
import type { Platform } from "./platform.js";
import type { ResourceFile } from "./resource-file.js";
import { createResourceServices } from "./resource-services.js";
function sendFile(reply: FastifyReply, file: ResourceFile) {
  const filename = file.filename.slice(0, 200);
  const fallback = filename.replace(/[^\x20-\x7e]|["\\/;]/g, "_");
  const encoded = encodeURIComponent(filename).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  reply
    .type(file.contentType)
    .header(
      "Content-Disposition",
      `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`,
    )
    .header("X-Content-Type-Options", "nosniff")
    .header("Content-Security-Policy", "sandbox; default-src 'none'")
    .header("Cache-Control", "private, max-age=60");
  if (file.etag) reply.header("ETag", file.etag);
  return reply.send(file.bytes);
}
export function registerResourceRoutes(
  server: FastifyInstance,
  platform: Platform,
) {
  const use = async <T>(
    operation: (
      services: ReturnType<typeof createResourceServices>,
    ) => Promise<T> | T,
  ) => {
    const lease = platform.acquire();
    try {
      return await operation(
        lease.release.resources ??
          createResourceServices(
            lease.release.config,
            platform.bootstrap.credentials,
            platform.root,
          ),
      );
    } finally {
      lease.dispose();
    }
  };
  server.get("/api/npm/registries", () =>
    use((services) => services.npm.list()),
  );
  server.get<{
    Params: { id: string };
    Querystring: { page?: string; perPage?: string };
  }>("/api/repositories/:id/releases", (request) =>
    use((services) =>
      services.releases.list(request.params.id, {
        ...(request.query.page === undefined
          ? {}
          : { page: Number(request.query.page) }),
        ...(request.query.perPage === undefined
          ? {}
          : { perPage: Number(request.query.perPage) }),
      }),
    ),
  );
  server.get<{ Params: { id: string; tag: string } }>(
    "/api/repositories/:id/releases/:tag",
    (request) =>
      use((services) =>
        services.releases.get(request.params.id, request.params.tag),
      ),
  );
  server.get<{ Params: { id: string; tag: string; assetId: string } }>(
    "/api/repositories/:id/releases/:tag/assets/:assetId",
    (request, reply) =>
      use(async (services) =>
        sendFile(
          reply,
          await services.releases.download(
            request.params.id,
            request.params.tag,
            request.params.assetId,
          ),
        ),
      ),
  );
  server.get<{
    Params: {
      registryId: string;
      packageName: string;
      version: string;
      "*": string;
    };
  }>("/api/npm/:registryId/files/:packageName/:version/*", (request, reply) =>
    use(async (services) =>
      sendFile(
        reply,
        await services.npm.readFile(
          request.params.registryId,
          request.params.packageName,
          request.params.version,
          request.params["*"],
        ),
      ),
    ),
  );
}

import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { Parser } from "tar";
import type { BootstrapConfig, WorkspaceConfig } from "./config.js";
import type { ResourceFile } from "./resource-file.js";

/** Fixed per-service resource budgets. Archives are never extracted to disk. */
export const npmFileLimits = {
  metadata: 2 * 1024 * 1024,
  compressed: 32 * 1024 * 1024,
  expanded: 64 * 1024 * 1024,
  file: 32 * 1024 * 1024,
  entries: 10000,
  cacheBytes: 128 * 1024 * 1024,
  cachePackages: 32,
  concurrent: 4,
};
function fail(message: string, statusCode = 502): never {
  throw Object.assign(new Error(message), { statusCode });
}
function upstreamFailure(error: unknown): never {
  if (
    error &&
    typeof error === "object" &&
    "statusCode" in error &&
    typeof error.statusCode === "number"
  )
    throw error;
  let current = error;
  for (
    let depth = 0;
    depth < 5 && current && typeof current === "object";
    depth++
  ) {
    const detail = current as { name?: string; code?: string; cause?: unknown };
    if (
      ["AbortError", "TimeoutError"].includes(detail.name ?? "") ||
      [
        "ABORT_ERR",
        "ETIMEDOUT",
        "UND_ERR_CONNECT_TIMEOUT",
        "UND_ERR_HEADERS_TIMEOUT",
        "UND_ERR_BODY_TIMEOUT",
      ].includes(detail.code ?? "")
    ) {
      fail("Npm upstream request timed out or aborted", 504);
    }
    current = detail.cause;
  }
  fail("Npm upstream request failed", 502);
}

function safePath(path: string): boolean {
  return (
    !!path &&
    !/[\\%\x00-\x1f\x7f]/.test(path) &&
    !path.startsWith("/") &&
    !path.split("/").some((part) => !part || part === "." || part === "..") &&
    !/^[a-z]:/i.test(path)
  );
}
function contentType(path: string): string {
  const extension = path.split(".").pop()?.toLowerCase();
  return (
    (
      {
        json: "application/json",
        js: "text/javascript",
        mjs: "text/javascript",
        css: "text/css",
        html: "text/html",
        txt: "text/plain",
        md: "text/markdown",
        svg: "image/svg+xml",
        png: "image/png",
        jpg: "image/jpeg",
        jpeg: "image/jpeg",
        wasm: "application/wasm",
        pdf: "application/pdf",
      } as Record<string, string>
    )[extension ?? ""] ?? "application/octet-stream"
  );
}
type PackageFiles = { files: Map<string, Buffer>; size: number };

export class NpmFileService {
  private readonly registries: NonNullable<WorkspaceConfig["npmRegistries"]>;
  private readonly credentials: BootstrapConfig["credentials"];
  private readonly cache = new Map<string, PackageFiles>();
  private readonly pending = new Map<string, Promise<PackageFiles>>();
  private cacheSize = 0;
  constructor(
    config: WorkspaceConfig,
    credentials: BootstrapConfig["credentials"],
    _root: string,
  ) {
    this.registries = structuredClone(config.npmRegistries ?? {});
    this.credentials = structuredClone(credentials);
  }
  list(): Array<{ id: string; url: string }> {
    return Object.entries(this.registries).map(([id, registry]) => ({
      id,
      url: registry.url,
    }));
  }
  async readFile(
    registryId: string,
    packageName: string,
    version: string,
    path: string,
  ): Promise<ResourceFile> {
    if (!Object.hasOwn(this.registries, registryId))
      fail("Unknown npm registry", 404);
    if (
      !/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/.test(packageName) ||
      packageName.split("/").some((p) => p === "." || p === "..") ||
      !/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*)?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?$/.test(
        version,
      ) ||
      !safePath(path)
    )
      fail("Invalid npm file request", 400);
    const key = JSON.stringify([registryId, packageName, version]);
    let archive = this.cache.get(key);
    if (archive) {
      this.cache.delete(key);
      this.cache.set(key, archive);
    } else {
      let pending = this.pending.get(key);
      if (!pending) {
        if (this.pending.size >= npmFileLimits.concurrent)
          fail("Npm download capacity exceeded", 503);
        pending = this.load(registryId, packageName, version)
          .catch(upstreamFailure)
          .then((result) => {
            while (
              this.cache.size >= npmFileLimits.cachePackages ||
              this.cacheSize + result.size > npmFileLimits.cacheBytes
            ) {
              const oldest = this.cache.keys().next().value!;
              this.cacheSize -= this.cache.get(oldest)!.size;
              this.cache.delete(oldest);
            }
            this.cache.set(key, result);
            this.cacheSize += result.size;
            return result;
          })
          .finally(() => {
            this.pending.delete(key);
          });
        this.pending.set(key, pending);
      }
      archive = await pending;
    }
    const bytes = archive.files.get(path);
    if (!bytes) fail("Npm file not found", 404);
    return {
      bytes: Buffer.from(bytes),
      contentType: contentType(path),
      filename: path.split("/").pop()!,
      etag: `"${createHash("sha256").update(bytes).digest("hex")}"`,
    };
  }
  private async download(
    url: URL,
    registry: URL,
    authorization: string | undefined,
    limit: number,
  ): Promise<Buffer> {
    for (let redirects = 0; redirects <= 5; redirects++) {
      if (
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.hash ||
        (registry.protocol === "https:" && url.protocol !== "https:")
      )
        fail("Unsafe npm upstream URL");
      const response = await fetch(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(30000),
        headers:
          url.origin === registry.origin && authorization
            ? { Authorization: authorization }
            : {},
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        await response.body?.cancel();
        const location = response.headers.get("location");
        if (!location) fail("Invalid npm redirect");
        const next = new URL(location, url);
        if (url.protocol === "https:" && next.protocol !== "https:")
          fail("Unsafe npm upstream URL");
        url = next;
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        fail(
          "Npm upstream request failed",
          response.status === 404 ? 404 : 502,
        );
      }
      if (Number(response.headers.get("content-length")) > limit) {
        await response.body?.cancel();
        fail("Npm response exceeds size limit");
      }
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of response.body ?? []) {
        size += chunk.length;
        if (size > limit) {
          fail("Npm response exceeds size limit");
        }
        chunks.push(Buffer.from(chunk));
      }
      return Buffer.concat(chunks);
    }
    fail("Too many npm redirects");
  }
  private async load(
    id: string,
    name: string,
    version: string,
  ): Promise<PackageFiles> {
    const entry = this.registries[id];
    const registry = new URL(
      entry.url.endsWith("/") ? entry.url : `${entry.url}/`,
    );
    const credential = entry.credentialRef
      ? this.credentials[entry.credentialRef]
      : undefined;
    if (entry.credentialRef && !credential) fail("Missing npm credential", 503);
    const authorization =
      typeof credential === "string"
        ? `Bearer ${credential}`
        : credential
          ? `Basic ${Buffer.from(`${credential.username}:${credential.password}`).toString("base64")}`
          : undefined;
    const metadataBytes = await this.download(
      new URL(
        `${encodeURIComponent(name)}/${encodeURIComponent(version)}`,
        registry,
      ),
      registry,
      authorization,
      npmFileLimits.metadata,
    );
    let metadata;
    try {
      metadata = JSON.parse(metadataBytes.toString("utf8"));
    } catch {
      fail("Invalid npm metadata");
    }
    if (
      metadata?.name !== name ||
      metadata?.version !== version ||
      typeof metadata?.dist?.tarball !== "string"
    )
      fail("Npm metadata identity mismatch");
    const bytes = await this.download(
      new URL(metadata.dist.tarball, registry),
      registry,
      authorization,
      npmFileLimits.compressed,
    );
    const dist = metadata.dist;
    if (typeof dist.integrity === "string") {
      const hashes = dist.integrity
        .split(/\s+/)
        .map((value: string) =>
          /^(sha512|sha384|sha256)-([A-Za-z0-9+/]+={0,2})$/.exec(value),
        )
        .filter(Boolean) as RegExpExecArray[];
      const algorithm = ["sha512", "sha384", "sha256"].find((alg) =>
        hashes.some((hash) => hash[1] === alg),
      );
      if (
        !algorithm ||
        !hashes.some(
          (hash) =>
            hash[1] === algorithm &&
            createHash(algorithm).update(bytes).digest("base64") === hash[2],
        )
      )
        fail("Npm integrity mismatch");
    } else if (
      typeof dist.shasum !== "string" ||
      !/^[a-f0-9]{40}$/i.test(dist.shasum) ||
      createHash("sha1").update(bytes).digest("hex") !==
        dist.shasum.toLowerCase()
    )
      fail("Npm integrity mismatch");
    let tar: Buffer;
    try {
      tar = gunzipSync(bytes, { maxOutputLength: npmFileLimits.expanded });
    } catch {
      fail("Invalid or oversized npm gzip archive");
    }
    return this.unpack(tar);
  }
  private async unpack(bytes: Buffer): Promise<PackageFiles> {
    const files = new Map<string, Buffer>();
    let size = 0,
      entries = 0;
    await new Promise<void>((resolve, reject) => {
      const parser = new Parser({
        strict: true,
        maxMetaEntrySize: npmFileLimits.metadata,
        onReadEntry: (entry) => {
          try {
            if (++entries > npmFileLimits.entries)
              fail("Too many npm archive entries");
            const path = entry.path.replace(/\/$/, "");
            if (
              !safePath(path) ||
              (!path.startsWith("package/") && path !== "package") ||
              !["File", "Directory"].includes(entry.type)
            )
              fail("Unsafe npm archive entry");
            if (entry.type === "Directory") {
              entry.resume();
              return;
            }
            if (
              entry.size > npmFileLimits.file ||
              size + entry.size > npmFileLimits.expanded
            )
              fail("Npm archive file exceeds size limit");
            const relative = path.slice(8);
            if (!relative || files.has(relative))
              fail("Duplicate or invalid npm archive entry");
            size += entry.size;
            const chunks: Buffer[] = [];
            entry.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
            entry.on("end", () => {
              files.set(relative, Buffer.concat(chunks));
            });
          } catch (error) {
            reject(error);
            entry.resume();
          }
        },
      });
      parser.on("error", reject);
      parser.on("end", resolve);
      parser.end(bytes);
    });
    return { files, size };
  }
}

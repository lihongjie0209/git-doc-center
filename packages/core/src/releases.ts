import type { BootstrapConfig, WorkspaceConfig } from "./config.js";
import type { GitRelease, ReleasePage } from "../../theme-sdk/src/index.js";
import type { ResourceFile } from "./resource-file.js";

const fail = (statusCode: number, message: string): never => {
  throw Object.assign(new Error(message), { statusCode });
};
const MAX_BYTES = 32 * 1024 * 1024;
type Raw = Record<string, any>;
/** Provider metadata and bounded binary downloads. Credentials never leave the API origin. */
export class ReleaseService {
  constructor(
    private config: WorkspaceConfig,
    private credentials: BootstrapConfig["credentials"],
  ) {}
  private context(id: string) {
    const repo = this.config.repositories[id];
    if (!repo) return fail(404, "Unknown repository");
    let source: URL;
    try {
      source = new URL(repo.webUrl ?? repo.url);
    } catch {
      return fail(400, "Repository needs an HTTP web URL");
    }
    if (
      !["http:", "https:"].includes(source.protocol) ||
      source.username ||
      source.password
    )
      return fail(400, "Repository needs an HTTP web URL");
    const base = new URL(
      repo.apiUrl ??
        (repo.provider === "github"
          ? source.hostname === "github.com"
            ? "https://api.github.com"
            : `${source.origin}/api/v3`
          : `${source.origin}/api/${repo.provider === "gitlab" ? "v4" : "v1"}`),
    );
    // Only standard versioned API paths identify a provider installation root.
    const installationPrefix = base.pathname.match(/^(.*)\/api\/v\d+\/?$/)?.[1];
    let repositoryPath = source.pathname;
    if (
      installationPrefix &&
      repositoryPath.startsWith(`${installationPrefix}/`)
    )
      repositoryPath = repositoryPath.slice(installationPrefix.length);
    const path = repositoryPath.replace(/^\/+|\/+$/g, "").replace(/\.git$/, "");
    if (
      !["http:", "https:"].includes(base.protocol) ||
      base.username ||
      base.password ||
      !path
    )
      return fail(400, "Invalid provider URL");
    const endpoint = `${base.href.replace(/\/$/, "")}/${repo.provider === "gitlab" ? `projects/${encodeURIComponent(path)}` : `repos/${path.split("/").map(encodeURIComponent).join("/")}`}/releases`;
    const credential = repo.credentialRef
      ? this.credentials[repo.credentialRef]
      : undefined;
    if (repo.credentialRef && !credential)
      return fail(502, "Missing provider credential");
    const authorization = credential
      ? typeof credential === "string"
        ? `${repo.provider === "github" ? "Bearer" : "token"} ${credential}`
        : `Basic ${Buffer.from(`${credential.username}:${credential.password}`).toString("base64")}`
      : undefined;
    return { repo, base, endpoint, authorization, credential };
  }
  private async request(
    url: string,
    ctx: ReturnType<ReleaseService["context"]>,
    binary = false,
  ) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      let target = new URL(url);
      for (let hop = 0; hop < 6; hop++) {
        if (
          !["http:", "https:"].includes(target.protocol) ||
          target.username ||
          target.password ||
          (ctx.base.protocol === "https:" && target.protocol !== "https:")
        )
          return fail(502, "Unsafe provider URL");
        const headers: Record<string, string> = {
          Accept: binary ? "application/octet-stream" : "application/json",
        };
        if (target.origin === ctx.base.origin && ctx.authorization) {
          if (
            ctx.repo.provider === "gitlab" &&
            typeof ctx.credential === "string"
          )
            headers["PRIVATE-TOKEN"] = ctx.credential;
          else headers.Authorization = ctx.authorization;
        }
        const response = await fetch(target, {
          headers,
          redirect: "manual",
          signal: controller.signal,
        });
        if ([301, 302, 303, 307, 308].includes(response.status)) {
          const location = response.headers.get("location");
          await response.body?.cancel();
          if (!location) return fail(502, "Invalid provider redirect");
          const next = new URL(location, target);
          if (target.protocol === "https:" && next.protocol !== "https:")
            return fail(502, "Unsafe provider redirect");
          target = next;
          continue;
        }
        if (!response.ok) {
          await response.body?.cancel();
          return fail(
            response.status === 404 ? 404 : 502,
            "Provider request failed",
          );
        }
        if (Number(response.headers.get("content-length")) > MAX_BYTES) {
          await response.body?.cancel();
          return fail(502, "Provider response too large");
        }
        const chunks: Buffer[] = [];
        let size = 0;
        if (response.body)
          for await (const chunk of response.body) {
            size += chunk.length;
            if (size > MAX_BYTES)
              return fail(502, "Provider response too large");
            chunks.push(Buffer.from(chunk));
          }
        return { bytes: Buffer.concat(chunks), headers: response.headers };
      }
      return fail(502, "Too many provider redirects");
    } catch (error) {
      if (controller.signal.aborted)
        return fail(504, "Provider request timed out");
      if (error && typeof error === "object" && "statusCode" in error)
        throw error;
      return fail(502, "Invalid provider response");
    } finally {
      clearTimeout(timer);
    }
  }
  private async json(url: string, ctx: ReturnType<ReleaseService["context"]>) {
    const response = await this.request(url, ctx);
    try {
      return {
        data: JSON.parse(response.bytes.toString()),
        headers: response.headers,
      };
    } catch {
      return fail(502, "Invalid provider JSON");
    }
  }
  private assets(raw: Raw, gitlab: boolean): Raw[] {
    const assets = gitlab ? raw.assets?.links : raw.assets;
    if (!Array.isArray(assets)) return fail(502, "Invalid release assets");
    for (const asset of assets) {
      if (
        !asset ||
        typeof asset !== "object" ||
        Array.isArray(asset) ||
        !(
          (typeof asset.id === "string" && asset.id.trim().length > 0) ||
          (typeof asset.id === "number" &&
            Number.isSafeInteger(asset.id) &&
            asset.id > 0)
        ) ||
        typeof asset.name !== "string" ||
        !asset.name.trim()
      )
        return fail(502, "Invalid release asset");
      try {
        encodeURIComponent(String(asset.id));
      } catch {
        return fail(502, "Invalid release asset");
      }
      const url =
        asset.direct_asset_url ?? asset.browser_download_url ?? asset.url;
      if (typeof url !== "string" || !url.trim())
        return fail(502, "Invalid release asset URL");
      try {
        const parsed = new URL(url, "https://provider.invalid");
        if (
          !["http:", "https:"].includes(parsed.protocol) ||
          parsed.username ||
          parsed.password
        )
          return fail(502, "Invalid release asset URL");
      } catch {
        return fail(502, "Invalid release asset URL");
      }
      if (
        (asset.size !== undefined &&
          (typeof asset.size !== "number" ||
            !Number.isSafeInteger(asset.size) ||
            asset.size < 0)) ||
        (asset.content_type !== undefined &&
          typeof asset.content_type !== "string")
      )
        return fail(502, "Invalid release asset");
    }
    return assets;
  }
  private validate(raw: unknown, gitlab: boolean): asserts raw is Raw {
    if (
      !raw ||
      typeof raw !== "object" ||
      Array.isArray(raw) ||
      typeof (raw as Raw).tag_name !== "string" ||
      !(raw as Raw).tag_name.trim()
    )
      return fail(502, "Invalid release");
    try {
      encodeURIComponent((raw as Raw).tag_name);
    } catch {
      return fail(502, "Invalid release");
    }
    this.assets(raw as Raw, gitlab);
  }
  private normalize(id: string, raw: Raw, gitlab: boolean): GitRelease {
    this.validate(raw, gitlab);
    const tag = raw.tag_name;
    return {
      id: String(raw.id ?? tag),
      tagName: tag,
      name: raw.name ?? tag,
      body: raw.description ?? raw.body ?? "",
      draft: raw.draft ?? false,
      prerelease: raw.prerelease ?? false,
      createdAt: raw.created_at,
      publishedAt: raw.released_at ?? raw.published_at ?? undefined,
      htmlUrl: raw._links?.self ?? raw.html_url ?? "",
      assets: this.assets(raw, gitlab).map((a) => ({
        id: String(a.id),
        name: a.name,
        size: a.size ?? 0,
        contentType: a.content_type,
        downloadUrl: `/api/repositories/${encodeURIComponent(id)}/releases/${encodeURIComponent(tag)}/assets/${encodeURIComponent(String(a.id))}`,
      })),
    };
  }
  async list(
    id: string,
    options: { page?: number; perPage?: number } = {},
  ): Promise<ReleasePage> {
    const page = options.page ?? 1,
      perPage = options.perPage ?? 20;
    if (
      !Number.isInteger(page) ||
      page < 1 ||
      !Number.isInteger(perPage) ||
      perPage < 1 ||
      perPage > 100
    )
      return fail(400, "Invalid release pagination");
    const ctx = this.context(id),
      gitlab = ctx.repo.provider === "gitlab";
    const { data, headers } = await this.json(
      `${ctx.endpoint}?page=${page}&${ctx.repo.provider === "gitea" ? "limit" : "per_page"}=${perPage}`,
      ctx,
    );
    if (!Array.isArray(data)) return fail(502, "Invalid release list");
    const hasNext = headers.has("x-next-page")
      ? Boolean(headers.get("x-next-page"))
      : headers.has("link")
        ? /rel="next"/.test(headers.get("link")!)
        : data.length === perPage;
    return {
      items: data.map((raw) => this.normalize(id, raw, gitlab)),
      page,
      perPage,
      hasNext,
    };
  }
  private async raw(id: string, tag: string) {
    if (!tag || tag.length > 1024) return fail(400, "Invalid release tag");
    const ctx = this.context(id);
    const { data } = await this.json(
      `${ctx.endpoint}/${ctx.repo.provider === "gitlab" ? "" : "tags/"}${encodeURIComponent(tag)}`,
      ctx,
    );
    this.validate(data, ctx.repo.provider === "gitlab");
    return { ctx, data };
  }
  async get(id: string, tag: string): Promise<GitRelease> {
    const { ctx, data } = await this.raw(id, tag);
    return this.normalize(id, data, ctx.repo.provider === "gitlab");
  }
  async download(
    id: string,
    tag: string,
    assetId: string,
  ): Promise<ResourceFile> {
    const { ctx, data } = await this.raw(id, tag);
    const asset = this.assets(data, ctx.repo.provider === "gitlab").find(
      (a) => String(a.id) === assetId,
    );
    if (!asset) return fail(404, "Unknown release asset");
    const url =
      ctx.repo.provider === "github"
        ? `${ctx.endpoint}/assets/${encodeURIComponent(assetId)}`
        : (asset.direct_asset_url ?? asset.browser_download_url ?? asset.url);
    if (typeof url !== "string") return fail(502, "Invalid release asset URL");
    let resolved: string;
    try {
      resolved = new URL(url, ctx.base).href;
    } catch {
      return fail(502, "Invalid release asset URL");
    }
    const result = await this.request(resolved, ctx, true);
    return {
      bytes: result.bytes,
      contentType: "application/octet-stream",
      filename: String(asset.name ?? "download").replace(
        /[\x00-\x1f\x7f/\\"]/g,
        "_",
      ),
      etag: result.headers.get("etag") ?? undefined,
    };
  }
}

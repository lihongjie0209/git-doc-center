import {
  npmFileUrl,
  releaseAssetUrl,
  type RepositoryInfo,
  type GitRef,
  type FileGitMetadata,
  type ReleasePage,
  type GitRelease,
  type NpmRegistryInfo,
  type SiteInfo,
} from "./index.js";
export function createClient(baseUrl = "") {
  baseUrl = baseUrl.replace(/\/+$/, "");
  async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
    const response = signal
      ? await fetch(`${baseUrl}${path}`, { signal })
      : await fetch(`${baseUrl}${path}`);
    if (!response.ok) throw new Error(`SDK request failed: ${response.status}`);
    return response.json() as Promise<T>;
  }
  async function readBytes(path: string) {
    const response = await fetch(`${baseUrl}${path}`);
    if (!response.ok) throw new Error(`SDK request failed: ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  }
  function repository(id: string) {
    const base = `/api/repositories/${encodeURIComponent(id)}`;
    return {
      releases: {
        list: (options: { page?: number; perPage?: number } = {}) =>
          get<ReleasePage>(
            `${base}/releases?${new URLSearchParams(
              Object.entries(options)
                .filter(([, value]) => value !== undefined)
                .map(([key, value]) => [key, String(value)]),
            )}`,
          ),
        get: (tag: string) =>
          get<GitRelease>(`${base}/releases/${encodeURIComponent(tag)}`),
        assetUrl: (tag: string, assetId: string) =>
          `${baseUrl}${releaseAssetUrl(id, tag, assetId)}`,
        readAsset: (tag: string, assetId: string) =>
          readBytes(releaseAssetUrl(id, tag, assetId)),
      },
      search: ({
        query,
        commit,
        signal,
      }: {
        query: string;
        commit: string;
        signal?: AbortSignal;
      }) =>
        get<Array<{ path: string; line: number; text: string }>>(
          `${base}/search?${new URLSearchParams({ q: query, commit })}`,
          signal,
        ),
      refs: (kind: "branch" | "tag") =>
        get<Array<{ kind: string; name: string }>>(`${base}/refs?kind=${kind}`),
      async snapshot(ref?: GitRef) {
        const query = new URLSearchParams(
          ref ? { kind: ref.kind, name: ref.name } : {},
        );
        const resolved = await get<{ commitSha: string; sourceKey: string }>(
          `${base}/snapshot?${query}`,
        );
        const fileQuery = (path: string) =>
          new URLSearchParams({ commit: resolved.commitSha, path }).toString();
        const assetUrl = (path: string) =>
          `${baseUrl}/_content/${resolved.sourceKey}/${resolved.commitSha}/${path.split("/").map(encodeURIComponent).join("/")}`;
        const readText = async (path: string) =>
          (await get<{ content: string }>(`${base}/file?${fileQuery(path)}`))
            .content;
        return {
          commitSha: resolved.commitSha,
          search: (query: string) =>
            get<Array<{ path: string; line: number; text: string }>>(
              `${base}/search?${new URLSearchParams({ q: query, commit: resolved.commitSha })}`,
            ),
          readText,
          async readJson<T = unknown>(path: string): Promise<T> {
            return JSON.parse(await readText(path));
          },
          async readBytes(path: string) {
            const response = await fetch(assetUrl(path));
            if (!response.ok)
              throw new Error(`SDK request failed: ${response.status}`);
            return new Uint8Array(await response.arrayBuffer());
          },
          listDirectory: (path = "") =>
            get<Array<{ name: string; type: string }>>(
              `${base}/tree?${fileQuery(path)}`,
            ),
          getFileMetadata: (path: string) =>
            get<FileGitMetadata>(`${base}/metadata?${fileQuery(path)}`),
          assetUrl,
        };
      },
    };
  }
  return {
    npm: {
      list: () => get<NpmRegistryInfo[]>("/api/npm/registries"),
      get: (id: string) => ({
        fileUrl: (name: string, version: string, path: string) =>
          `${baseUrl}${npmFileUrl(id, name, version, path)}`,
        readBytes: (name: string, version: string, path: string) =>
          readBytes(npmFileUrl(id, name, version, path)),
        readText: async (name: string, version: string, path: string) =>
          new TextDecoder().decode(
            await readBytes(npmFileUrl(id, name, version, path)),
          ),
      }),
    },
    repositories: {
      list: () => get<RepositoryInfo[]>("/api/repositories"),
      get: repository,
    },
    sites: {
      list: () =>
        get<Array<Pick<SiteInfo, "id" | "title" | "basePath" | "bindings">>>(
          "/api/sites",
        ),
    },
  };
}

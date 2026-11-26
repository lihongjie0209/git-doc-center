import type { RepositoryInfo, GitRef, FileGitMetadata } from "./index.js";
export function createClient(baseUrl = "") {
  async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
    const response = signal
      ? await fetch(`${baseUrl}${path}`, { signal })
      : await fetch(`${baseUrl}${path}`);
    if (!response.ok) throw new Error(`SDK request failed: ${response.status}`);
    return response.json() as Promise<T>;
  }
  function repository(id: string) {
    const base = `/api/repositories/${encodeURIComponent(id)}`;
    return {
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
    repositories: {
      list: () => get<RepositoryInfo[]>("/api/repositories"),
      get: repository,
    },
    sites: {
      list: () =>
        get<Array<{ id: string; title: string; basePath: string }>>(
          "/api/sites",
        ),
    },
  };
}

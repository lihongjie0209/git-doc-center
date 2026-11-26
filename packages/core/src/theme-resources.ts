import {
  npmFileUrl,
  releaseAssetUrl,
  type RepositoryClient,
  type NpmClient,
} from "../../theme-sdk/src/index.js";
import type { RepositoryRegistry } from "./git.js";
import type { WorkspaceConfig } from "./config.js";
import type { ResourceHandler } from "./resource-file.js";
/** Wrap content access with server-owned resource calls; credentials never enter a theme process. */
export function createThemeSDK(
  config: WorkspaceConfig,
  registry: RepositoryRegistry,
  call: ResourceHandler,
) {
  const readBytes = async (
    method: "npm.readFile" | "releases.download",
    args: string[],
  ) => {
    const result = (await call(method, args)) as { base64: string };
    return new Uint8Array(Buffer.from(result.base64, "base64"));
  };
  const npm: NpmClient = {
    list: () =>
      Object.entries(config.npmRegistries ?? {}).map(([id, settings]) => ({
        id,
        url: settings.url,
      })),
    get: (id) => {
      if (!Object.hasOwn(config.npmRegistries ?? {}, id))
        throw new Error("NPM registry not found");
      return {
        fileUrl: (name, version, path) => npmFileUrl(id, name, version, path),
        readBytes: (name, version, path) =>
          readBytes("npm.readFile", [id, name, version, path]),
        readText: async (name, version, path) =>
          new TextDecoder().decode(
            await readBytes("npm.readFile", [id, name, version, path]),
          ),
      };
    },
  };
  return {
    repositories: {
      list: () => registry.list(),
      get: (id: string): RepositoryClient => {
        const repository = registry.get(id);
        return {
          refs: (kind) => repository.refs(kind),
          snapshot: (ref) => repository.snapshot(ref),
          releases: {
            list: (options) =>
              call("releases.list", [id, options]) as ReturnType<
                RepositoryClient["releases"]["list"]
              >,
            get: (tag) =>
              call("releases.get", [id, tag]) as ReturnType<
                RepositoryClient["releases"]["get"]
              >,
            assetUrl: (tag, assetId) => releaseAssetUrl(id, tag, assetId),
            readAsset: (tag, assetId) =>
              readBytes("releases.download", [id, tag, assetId]),
          },
        };
      },
    },
    npm,
  };
}

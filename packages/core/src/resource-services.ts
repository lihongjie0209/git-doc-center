import { join } from "node:path";
import type { WorkspaceConfig, BootstrapConfig } from "./config.js";
import { ReleaseService } from "./releases.js";
import { NpmFileService } from "./npm-files.js";
import type { ResourceFile, ResourceHandler } from "./resource-file.js";
export function createResourceServices(
  config: WorkspaceConfig,
  credentials: BootstrapConfig["credentials"],
  root: string,
) {
  const releases = new ReleaseService(config, credentials);
  const npm = new NpmFileService(config, credentials, join(root, "npm-files"));
  const encoded = (file: ResourceFile) => ({
    base64: file.bytes.toString("base64"),
    contentType: file.contentType,
    filename: file.filename,
  });
  const call: ResourceHandler = async (method, args) => {
    const count =
      method === "npm.readFile"
        ? 4
        : method === "releases.download"
          ? 3
          : method === "releases.get"
            ? 2
            : 1;
    if (
      !Array.isArray(args) ||
      args.slice(0, count).length !== count ||
      args.slice(0, count).some((value) => typeof value !== "string" || !value)
    )
      throw Object.assign(new Error("Invalid resource arguments"), {
        statusCode: 400,
      });
    const [id, second, third, fourth] = args as string[];
    switch (method) {
      case "releases.list": {
        const options = args[1];
        if (
          options != null &&
          (typeof options !== "object" || Array.isArray(options))
        )
          throw Object.assign(new Error("Invalid release options"), {
            statusCode: 400,
          });
        return releases.list(
          id,
          options == null
            ? undefined
            : (options as { page?: number; perPage?: number }),
        );
      }
      case "releases.get":
        return releases.get(id, second);
      case "releases.download":
        return encoded(await releases.download(id, second, third));
      case "npm.readFile":
        return encoded(await npm.readFile(id, second, third, fourth));
      default:
        throw Object.assign(new Error("Unknown resource operation"), {
          statusCode: 400,
        });
    }
  };
  return { releases, npm, call };
}

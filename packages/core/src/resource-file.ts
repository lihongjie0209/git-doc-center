/** Downloads are buffered within provider-specific size limits; never serialized with credentials. */
export interface ResourceFile {
  bytes: Buffer;
  contentType: string;
  filename: string;
  etag?: string;
}
export type ResourceMethod =
  "releases.list" | "releases.get" | "releases.download" | "npm.readFile";
export type ResourceHandler = (
  method: ResourceMethod,
  args: unknown[],
) => Promise<unknown>;

import type { ReactNode } from "react";
export type GitRef = { kind: "branch" | "tag" | "commit"; name: string };
export interface RepositoryInfo {
  id: string;
  defaultRef: string;
  provider: string;
}
export interface FileGitMetadata {
  lastCommit: {
    sha: string;
    message: string;
    author: { name: string };
    committedAt: string;
    webUrl: string;
  };
  links: { view: string; permalink: string; edit?: string; history?: string };
}
export interface ContentSnapshot {
  commitSha: string;
  search(
    query: string,
  ): Promise<Array<{ path: string; line: number; text: string }>>;
  readText(path: string): Promise<string>;
  readBytes(path: string): Promise<Uint8Array>;
  readJson<T = unknown>(path: string): Promise<T>;
  listDirectory(path?: string): Promise<Array<{ name: string; type: string }>>;
  getFileMetadata(path: string): Promise<FileGitMetadata>;
  assetUrl(path: string): string;
}
export interface RepositoryClient {
  refs(kind: "branch" | "tag"): Promise<Array<{ kind: string; name: string }>>;
  snapshot(ref?: GitRef): Promise<ContentSnapshot>;
  releases: ReleaseClient;
}
export interface SiteInfo {
  id: string;
  title: string;
  basePath: string;
  bindings?: SiteBinding[];
  options: Record<string, unknown>;
}
export interface ThemeContext {
  site: SiteInfo;
  sites: SiteInfo[];
  repositories: { list(): RepositoryInfo[]; get(id: string): RepositoryClient };
  npm: NpmClient;
}
export interface PageResult {
  lang?: string;
  data: unknown;
  title?: string;
  status?: number;
  redirect?: string;
}
export interface SiteBinding {
  domain: string;
  basePath: string;
}
export interface ThemeRequest {
  path: string;
  url: string;
  hostname?: string;
}
export interface ThemeDefinition {
  load(request: ThemeRequest, context: ThemeContext): Promise<PageResult>;
  Page(props: { data: any; options: Record<string, unknown> }): ReactNode;
}
export function defineTheme(theme: ThemeDefinition) {
  return theme;
}

export interface ReleaseAsset {
  id: string;
  name: string;
  size: number;
  contentType?: string;
  downloadUrl: string;
}
export interface GitRelease {
  id: string;
  tagName: string;
  name: string;
  body: string;
  draft: boolean;
  prerelease: boolean;
  createdAt: string;
  publishedAt?: string;
  htmlUrl: string;
  assets: ReleaseAsset[];
}
export interface ReleasePage {
  items: GitRelease[];
  page: number;
  perPage: number;
  hasNext: boolean;
}
export interface ReleaseClient {
  list(options?: { page?: number; perPage?: number }): Promise<ReleasePage>;
  get(tag: string): Promise<GitRelease>;
  assetUrl(tag: string, assetId: string): string;
  readAsset(tag: string, assetId: string): Promise<Uint8Array>;
}
export interface NpmRegistryInfo {
  id: string;
  url: string;
}
export interface NpmRegistryClient {
  fileUrl(packageName: string, version: string, path: string): string;
  readText(packageName: string, version: string, path: string): Promise<string>;
  readBytes(
    packageName: string,
    version: string,
    path: string,
  ): Promise<Uint8Array>;
}
export interface NpmClient {
  list(): NpmRegistryInfo[];
  get(id: string): NpmRegistryClient;
}
export function releaseAssetUrl(
  repositoryId: string,
  tag: string,
  assetId: string,
): string {
  return `/api/repositories/${encodeURIComponent(repositoryId)}/releases/${encodeURIComponent(tag)}/assets/${encodeURIComponent(assetId)}`;
}
export function npmFileUrl(
  registryId: string,
  packageName: string,
  version: string,
  path: string,
): string {
  if (
    !path ||
    path.startsWith("/") ||
    /[\\\0]/.test(path) ||
    path.split("/").some((part) => !part || part === "." || part === "..")
  )
    throw new Error("Invalid package file path");
  return `/api/npm/${encodeURIComponent(registryId)}/files/${encodeURIComponent(packageName)}/${encodeURIComponent(version)}/${path.split("/").map(encodeURIComponent).join("/")}`;
}

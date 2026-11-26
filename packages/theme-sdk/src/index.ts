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
}
export interface SiteInfo {
  id: string;
  title: string;
  basePath: string;
  options: Record<string, unknown>;
}
export interface ThemeContext {
  site: SiteInfo;
  sites: SiteInfo[];
  repositories: { list(): RepositoryInfo[]; get(id: string): RepositoryClient };
}
export interface PageResult {
  lang?: string;
  data: unknown;
  title?: string;
  status?: number;
  redirect?: string;
}
export interface ThemeDefinition {
  load(
    request: { path: string; url: string },
    context: ThemeContext,
  ): Promise<PageResult>;
  Page(props: { data: any; options: Record<string, unknown> }): ReactNode;
}
export function defineTheme(theme: ThemeDefinition) {
  return theme;
}

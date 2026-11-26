import type {
  FileGitMetadata,
  GitRef,
} from "../../../packages/theme-sdk/src/index.js";
export interface Entry {
  text: string;
  path: string;
  route: string;
}
export interface Collection {
  id: string;
  title: string;
  description: string;
  groups: { text: string; items: Entry[] }[];
  commitSha: string;
}
export interface Heading {
  id: string;
  text: string;
  level: number;
}
export interface ThemeData {
  title: string;
  basePath: string;
  route: string;
  collections: Collection[];
  refs: GitRef[];
  ref: GitRef;
  home: boolean;
  notFound: boolean;
  document?: {
    title: string;
    description: string;
    html: string;
    headings: Heading[];
    repositoryId: string;
    path: string;
    commitSha: string;
    metadata: FileGitMetadata;
    previous?: Entry;
    next?: Entry;
  };
}
export interface SearchHit {
  path: string;
  line: number;
  text: string;
}

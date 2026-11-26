import { searchSnapshot } from "./search.js";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { ObjectCache } from "./cache.js";
import type { WorkspaceConfig } from "./config.js";
const exec = promisify(execFile);
const objects = new ObjectCache();
export type GitCredential = string | { username: string; password: string };
export async function git(
  args: string[],
  cwd?: string,
  token?: GitCredential,
): Promise<string> {
  const auth = token
    ? {
        GIT_CONFIG_COUNT: "1",
        GIT_CONFIG_KEY_0: "http.extraHeader",
        GIT_CONFIG_VALUE_0: `Authorization: Basic ${Buffer.from(typeof token === "string" ? `oauth2:${token}` : `${token.username}:${token.password}`).toString("base64")}`,
      }
    : {};
  const result = await exec("git", args, {
    cwd,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", ...auth },
    timeout: 60000,
    maxBuffer: 32 * 1024 * 1024,
  });
  return result.stdout;
}
export function safePath(path: string): string {
  if (
    !path ||
    path.startsWith("/") ||
    path.includes("\\") ||
    path.includes("\0") ||
    path.split("/").some((p) => p === ".." || p === ".")
  )
    throw new Error("Invalid repository path");
  return path;
}
export type RepositoryConfig = WorkspaceConfig["repositories"][string];
export class Repository {
  readonly directory: string;
  private pending = Promise.resolve();
  frozenRefs?: Record<string, string>;
  get sourceKey() {
    return createHash("sha256").update(this.config.url).digest("hex");
  }
  async freezeRefs() {
    const output = await git(
      [
        "for-each-ref",
        "--format=%(refname)%00%(objectname)%00%(*objectname)",
        "refs/heads/",
        "refs/tags/",
      ],
      this.directory,
    );
    this.frozenRefs = Object.fromEntries(
      output
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((line) => {
          const [name, sha, peeled] = line.split("\0");
          return [name, peeled || sha];
        }),
    );
  }
  constructor(
    readonly id: string,
    readonly config: RepositoryConfig,
    root: string,
    private token?: GitCredential,
  ) {
    this.directory = join(
      root,
      createHash("sha256").update(config.url).digest("hex"),
    );
  }
  async sync(): Promise<void> {
    const operation = this.pending.then(async () => {
      await mkdir(this.directory, { recursive: true });
      await git(["init", "--bare", this.directory]);
      await git(
        [
          "fetch",
          "--prune",
          "--force",
          this.config.url,
          "+refs/heads/*:refs/heads/*",
          "+refs/tags/*:refs/tags/*",
        ],
        this.directory,
        this.token,
      );
    });
    this.pending = operation.catch(() => {});
    return operation;
  }
  async refs(kind: "branch" | "tag") {
    const prefix = kind === "branch" ? "refs/heads/" : "refs/tags/";
    return (
      this.frozenRefs
        ? Object.keys(this.frozenRefs).filter((ref) => ref.startsWith(prefix))
        : (
            await git(
              ["for-each-ref", "--format=%(refname)", prefix],
              this.directory,
            )
          )
            .trim()
            .split("\n")
            .filter(Boolean)
    ).map((ref) => ({ kind, name: ref.slice(prefix.length) }));
  }
  async snapshot(
    ref: { kind: "branch" | "tag" | "commit"; name: string } = {
      kind: "branch",
      name: this.config.defaultRef,
    },
  ) {
    if (ref.kind === "commit" && !/^[a-f0-9]{40}$/.test(ref.name))
      throw new Error("Invalid commit");
    const revision =
      ref.kind === "commit"
        ? ref.name
        : `refs/${ref.kind === "branch" ? "heads" : "tags"}/${ref.name}`;
    const resolved =
      this.frozenRefs && ref.kind !== "commit"
        ? this.frozenRefs[revision]
        : revision;
    if (!resolved) throw new Error("Unknown ref");
    const verify = () =>
      git(
        ["rev-parse", "--verify", "--end-of-options", `${resolved}^{commit}`],
        this.directory,
      );
    // Only immutable object IDs can survive ref updates in the shared cache.
    const sha = (
      await (/^[a-f0-9]{40}$/.test(resolved)
        ? objects.get(`${this.directory}:commit:${resolved}`, verify)
        : verify())
    ).trim();
    return new Snapshot(this, sha, ref);
  }
}
export class Snapshot {
  constructor(
    readonly repository: Repository,
    readonly commitSha: string,
    readonly ref: { kind: string; name: string },
  ) {}
  search(query: string) {
    return searchSnapshot(this.repository.directory, this.commitSha, query);
  }
  async readText(path: string) {
    const args = ["show", `${this.commitSha}:${safePath(path)}`];
    return objects.get(
      `${this.repository.directory}:${JSON.stringify(args)}`,
      () => git(args, this.repository.directory),
    );
  }
  async readBytes(path: string) {
    const result = await exec(
      "git",
      ["show", `${this.commitSha}:${safePath(path)}`],
      {
        cwd: this.repository.directory,
        encoding: "buffer",
        timeout: 10000,
        maxBuffer: 32 * 1024 * 1024,
      },
    );
    return result.stdout;
  }
  assetUrl(path: string) {
    return `/_content/${this.repository.sourceKey}/${this.commitSha}/${safePath(path).split("/").map(encodeURIComponent).join("/")}`;
  }
  async readJson<T = unknown>(path: string): Promise<T> {
    return JSON.parse(await this.readText(path));
  }
  async listDirectory(path?: string) {
    const target = path
      ? `${this.commitSha}:${safePath(path)}`
      : this.commitSha;
    return (
      await objects.get(`${this.repository.directory}:tree:${target}`, () =>
        git(["ls-tree", "-z", target], this.repository.directory),
      )
    )
      .split("\0")
      .filter(Boolean)
      .map((entry) => {
        const [header, name] = entry.split("\t");
        return { name, type: header.includes(" tree ") ? "directory" : "file" };
      });
  }
  async getFileMetadata(path: string) {
    safePath(path);
    await this.readText(path);
    const fields = (
      await objects.get(
        `${this.repository.directory}:metadata:${this.commitSha}:${path}`,
        () =>
          git(
            [
              "log",
              "-1",
              "--format=%H%x00%s%x00%aN%x00%cI",
              this.commitSha,
              "--",
              path,
            ],
            this.repository.directory,
          ),
      )
    )
      .trim()
      .split("\0");
    const base = (
      this.repository.config.webUrl ??
      this.repository.config.url.replace(/\.git$/, "")
    ).replace(/\/$/, "");
    const encoded = path.split("/").map(encodeURIComponent).join("/");
    const ref = encodeURIComponent(this.ref.name);
    const provider = this.repository.config.provider;
    const prefix = provider === "gitlab" ? "/-/" : "/";
    const view = provider === "gitea" ? "src" : "blob";
    const revision = provider === "gitea" ? `${this.ref.kind}/${ref}` : ref;
    const history = `${base}${prefix}commits/${revision}/${encoded}`;
    return {
      lastCommit: {
        sha: fields[0],
        message: fields[1],
        author: { name: fields[2] },
        committedAt: fields[3],
        webUrl: `${base}${prefix}commit/${fields[0]}`,
      },
      links: {
        history,
        view: `${base}${prefix}${view}/${revision}/${encoded}`,
        permalink: `${base}${prefix}${view}/${provider === "gitea" ? "commit/" : ""}${this.commitSha}/${encoded}`,
        ...(this.ref.kind === "branch"
          ? {
              edit: `${base}${prefix}${provider === "gitea" ? "_edit" : "edit"}/${provider === "gitea" ? "branch/" : ""}${ref}/${encoded}`,
            }
          : {}),
      },
    };
  }
}
export class RepositoryRegistry {
  constructor(readonly entries: Map<string, Repository>) {}
  list() {
    return [...this.entries.values()].map((r) => ({
      id: r.id,
      defaultRef: r.config.defaultRef,
      provider: r.config.provider,
    }));
  }
  get(id: string) {
    const repo = this.entries.get(id);
    if (!repo) throw new Error(`Unknown repository: ${id}`);
    return repo;
  }
}

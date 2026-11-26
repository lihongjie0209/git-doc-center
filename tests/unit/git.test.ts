import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  Repository,
  RepositoryRegistry,
  safePath,
  git,
} from "../../packages/core/src/git.js";
import { localRepository } from "../helpers.js";
describe("Git backend", () => {
  let source: string, root: string, repo: Repository;
  beforeAll(async () => {
    source = await localRepository();
    root = await mkdtemp(join(tmpdir(), "mirrors-"));
    repo = new Repository(
      "docs",
      {
        url: source,
        defaultRef: "main",
        provider: "github",
        webUrl: "https://github.com/company/docs",
      },
      root,
    );
    await Promise.all([repo.sync(), repo.sync()]);
  });
  afterAll(async () => {
    await rm(source, { recursive: true, force: true });
    await rm(root, { recursive: true, force: true });
  });
  it("lists branches and tags and exposes all global repositories", async () => {
    expect(await repo.refs("branch")).toContainEqual({
      kind: "branch",
      name: "feature/docs",
    });
    expect(await repo.refs("tag")).toEqual([{ kind: "tag", name: "v1.0.0" }]);
    const registry = new RepositoryRegistry(new Map([["docs", repo]]));
    expect(registry.list()).toEqual([
      { id: "docs", defaultRef: "main", provider: "github" },
    ]);
    expect(registry.get("docs")).toBe(repo);
    expect(() => registry.get("missing")).toThrow("Unknown");
  });
  it("reads content at immutable snapshots and file metadata", async () => {
    const snapshot = await repo.snapshot();
    expect(await snapshot.readText("README.md")).toBe("# Hello");
    expect(await snapshot.readJson("site.json")).toEqual({
      title: "Test docs",
    });
    expect(await snapshot.listDirectory()).toContainEqual({
      name: "README.md",
      type: "file",
    });
    const metadata = await snapshot.getFileMetadata("README.md");
    expect(metadata.lastCommit.message).toBe("initial");
    expect(metadata.links.edit).toContain("/edit/main/README.md");
    const tag = await repo.snapshot({ kind: "tag", name: "v1.0.0" });
    expect((await tag.getFileMetadata("README.md")).links.edit).toBeUndefined();
    expect(
      (await repo.snapshot({ kind: "commit", name: snapshot.commitSha }))
        .commitSha,
    ).toBe(snapshot.commitSha);
    await writeFile(join(source, "README.md"), "# Updated");
    await mkdir(join(source, "docs"));
    await writeFile(join(source, "docs/a.md"), "Nested");
    await git(["add", "."], source);
    await git(["commit", "-m", "update"], source);
    await repo.sync();
    expect(await snapshot.readText("README.md")).toBe("# Hello");
    const current = await repo.snapshot();
    expect(await current.readText("README.md")).toBe("# Updated");
    expect(await current.listDirectory()).toContainEqual({
      name: "docs",
      type: "directory",
    });
    expect(await current.listDirectory("docs")).toEqual([
      { name: "a.md", type: "file" },
    ]);
  });
  it("normalizes GitLab and Gitea links", async () => {
    for (const provider of ["gitlab", "gitea"] as const) {
      const alternate = new Repository(
        provider,
        { ...repo.config, provider, webUrl: undefined },
        root,
      );
      const links = (
        await (await alternate.snapshot()).getFileMetadata("README.md")
      ).links;
      expect(links.view).toContain(
        provider === "gitlab" ? "/-/blob/main/" : "/src/branch/main/",
      );
      expect(links.permalink).toContain(
        provider === "gitlab" ? "/-/blob/" : "/src/commit/",
      );
      expect(links.edit).toContain(
        provider === "gitlab" ? "/-/edit/main/" : "/_edit/branch/main/",
      );
    }
  });
  it("rejects unsafe paths and revisions", async () => {
    for (const path of [
      "",
      "/etc/passwd",
      "../secret",
      "a/../b",
      "./foo",
      "a\\b",
      "a\0b",
    ])
      expect(() => safePath(path)).toThrow();
    await expect(
      repo.snapshot({ kind: "commit", name: "--help" }),
    ).rejects.toThrow("Invalid commit");
    await expect(
      repo.snapshot({ kind: "branch", name: "missing" }),
    ).rejects.toThrow();
    await expect((await repo.snapshot()).readText("missing")).rejects.toThrow();
  });
});
it("freezes ref catalogs and serves binary assets without corrupting bytes", async () => {
  const source = await localRepository();
  const root = await mkdtemp(join(tmpdir(), "frozen-"));
  try {
    const repo = new Repository(
      "docs",
      { url: source, defaultRef: "main", provider: "gitea" },
      root,
    );
    await repo.sync();
    await repo.freezeRefs();
    const old = await repo.snapshot();
    await writeFile(join(source, "image.png"), Buffer.from([0, 255, 128, 1]));
    await git(["add", "."], source);
    await git(["commit", "-m", "binary"], source);
    await git(["branch", "new"], source);
    await repo.sync();
    expect((await repo.snapshot()).commitSha).toBe(old.commitSha);
    expect(await repo.refs("branch")).not.toContainEqual({
      kind: "branch",
      name: "new",
    });
    await expect(
      repo.snapshot({ kind: "branch", name: "new" }),
    ).rejects.toThrow("Unknown ref");
    await repo.freezeRefs();
    const snapshot = await repo.snapshot();
    expect(await snapshot.readBytes("image.png")).toEqual(
      Buffer.from([0, 255, 128, 1]),
    );
    expect(snapshot.assetUrl("image.png")).toContain(
      `/${snapshot.commitSha}/image.png`,
    );
    expect(await repo.refs("tag")).toHaveLength(1);
  } finally {
    await rm(source, { recursive: true, force: true });
    await rm(root, { recursive: true, force: true });
  }
});

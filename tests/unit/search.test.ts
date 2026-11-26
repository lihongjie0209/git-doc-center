import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { localRepository } from "../helpers.js";
import { Repository, git } from "../../packages/core/src/git.js";
import { searchSnapshot } from "../../packages/core/src/search.js";
describe("Git snapshot full-text search", () => {
  let source: string, root: string, repository: Repository;
  beforeAll(async () => {
    source = await localRepository();
    root = await mkdtemp(join(tmpdir(), "search-"));
    await mkdir(join(source, "docs"));
    await writeFile(
      join(source, "docs/notes.md"),
      "# Notes\n灰度发布使用固定快照\nUniqueSearchTerm\n",
    );
    await writeFile(join(source, "docs/raw.bin"), "UniqueSearchTerm");
    await writeFile(
      join(source, "docs/binary.md"),
      Buffer.from("UniqueSearchTerm\0binary"),
    );
    await git(["add", "."], source);
    await git(["commit", "-m", "searchable content"], source);
    repository = new Repository(
      "docs",
      { url: source, defaultRef: "main", provider: "gitea" },
      root,
    );
    await repository.sync();
  });
  afterAll(async () => {
    await rm(source, { recursive: true, force: true });
    await rm(root, { recursive: true, force: true });
  });
  it("finds actual body text with filename and line number and excludes other versions", async () => {
    const main = await repository.snapshot();
    const tag = await repository.snapshot({ kind: "tag", name: "v1.0.0" });
    expect(await main.search("灰度发布")).toEqual([
      { path: "docs/notes.md", line: 2, text: "灰度发布使用固定快照" },
    ]);
    expect(await tag.search("灰度发布")).toEqual([]);
    expect(await main.search("uniquesearchterm")).toEqual([
      { path: "docs/notes.md", line: 3, text: "UniqueSearchTerm" },
    ]);
    expect(await main.search("UniqueSearchTerm")).toEqual(
      await main.search("uniquesearchterm"),
    );
    expect(await main.search(".*")).toEqual([]);
  });
  it("rejects unsafe or unbounded input and reports backend failure", async () => {
    const snapshot = await repository.snapshot();
    for (const value of ["", "a", "x".repeat(121), "a\nb", "a\0b"])
      await expect(snapshot.search(value)).rejects.toThrow("2–120");
    await expect(
      searchSnapshot(repository.directory, "--help", "hello"),
    ).rejects.toThrow("Invalid commit");
    await expect(
      searchSnapshot("/missing-directory", snapshot.commitSha, "hello"),
    ).rejects.toThrow();
  });
  it("bounds concurrent scans and caps result count and snippet length", async () => {
    const snapshot = await repository.snapshot();
    expect(
      await Promise.all(
        Array.from({ length: 12 }, (_, index) =>
          snapshot.search(`missing-${index}`),
        ),
      ),
    ).toHaveLength(12);
    for (let index = 0; index < 25; index++)
      await writeFile(
        join(source, `docs/result-${index}.md`),
        `${"context ".repeat(50)}NeedleLimit${" after".repeat(100)}\n`,
      );
    await git(["add", "."], source);
    await git(["commit", "-m", "many matches"], source);
    await repository.sync();
    const hits = await (await repository.snapshot()).search("NeedleLimit");
    expect(hits).toHaveLength(20);
    expect(hits.every((hit) => hit.text.length <= 240)).toBe(true);
    expect(hits[0].text).toContain("NeedleLimit");
  });
});

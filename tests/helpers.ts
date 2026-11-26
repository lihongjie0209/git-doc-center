import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git } from "../packages/core/src/git.js";
export async function localRepository() {
  const directory = await mkdtemp(join(tmpdir(), "docs-test-"));
  await git(["init", "-b", "main"], directory);
  await git(["config", "user.email", "test@example.com"], directory);
  await git(["config", "user.name", "Test Author"], directory);
  await writeFile(join(directory, "README.md"), "# Hello");
  await writeFile(
    join(directory, "site.json"),
    JSON.stringify({ title: "Test docs" }),
  );
  await git(["add", "."], directory);
  await git(["commit", "-m", "initial"], directory);
  await git(["tag", "v1.0.0"], directory);
  await git(["branch", "feature/docs"], directory);
  return directory;
}
export const emptyConfig = { repositories: {}, sites: {} };

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  copyFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { create, list } from "tar";
import semver from "semver";

export const root = fileURLToPath(new URL("..", import.meta.url));
export async function releaseInfo() {
  const { version } = JSON.parse(
    await readFile(join(root, "package.json"), "utf8"),
  );
  if (typeof version !== "string" || semver.valid(version) !== version)
    throw Error("Root version must be a fixed semver");
  return {
    version,
    name: `git-doc-center-${version}`,
    output: join(root, ".data/release"),
  };
}
export function safePath(path) {
  if (
    path.endsWith("/examples/bootstrap.yaml") ||
    path === "examples/bootstrap.yaml"
  )
    path = path.slice(0, -"bootstrap.yaml".length) + "bootstrap.example.yaml";
  const parts = path.split("/");
  return (
    path.length > 0 &&
    !path.includes("\\") &&
    !path.startsWith("/") &&
    parts.every(
      (p) =>
        p &&
        p !== "." &&
        p !== ".." &&
        !/^(?:\.git|node_modules|\.data|coverage|\.env(?:\..*)?|\.?npmrc|bootstrap\.(?:json|ya?ml)|account\.json|credentials?(?:\.[^/]*)?|secrets?(?:\.[^/]*)?|tokens?(?:\.[^/]*)?|id_rsa|id_ecdsa|id_dsa|id_ed25519)$/i.test(
          p,
        ),
    ) &&
    !/\.(?:log|pem|key|p12|pfx)$/i.test(path)
  );
}
export async function inspectArchive(archive, name) {
  let count = 0;
  let unsafe;
  await list({
    file: archive,
    strict: true,
    onReadEntry(entry) {
      const path = entry.path.replace(/\/$/, "");
      if (
        !safePath(path) ||
        !(path === name || path.startsWith(name + "/")) ||
        !["File", "Directory"].includes(entry.type)
      )
        unsafe = entry.path;
      count++;
    },
  });
  if (unsafe) throw Error(`Unsafe archive entry: ${unsafe}`);
  if (!count) throw Error("Empty archive");
  return count;
}
async function packageRelease() {
  const { name, output } = await releaseInfo();
  const staging = await mkdtemp(join(tmpdir(), "gdc-package-"));
  try {
    const tracked = execFileSync(
      "git",
      ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
      { cwd: root, encoding: "utf8" },
    )
      .split("\0")
      .filter(Boolean);
    // Untracked deliveries are restricted to source/documentation roots and known root files.
    const allowed =
      /^(?:apps\/|packages\/|themes\/|fixtures\/|examples\/|docs\/|scripts\/|demo\/|infra\/|tests\/|README\.md$|Dockerfile$|package(?:-lock)?\.json$|tsconfig[^/]*\.json$|vitest[^/]*\.[cm]?ts$|\.dockerignore$|\.gitignore$)/;
    const files = new Set(
      tracked.filter(
        (p) =>
          allowed.test(p) && (safePath(p) || p === "examples/bootstrap.yaml"),
      ),
    );
    async function compiled(dir) {
      for (const item of await readdir(join(root, dir), {
        withFileTypes: true,
      })) {
        const path = `${dir}/${item.name}`;
        if (item.isDirectory()) await compiled(path);
        else if (item.isFile() && safePath(path)) files.add(path);
        else throw Error(`Unsafe compiled artifact: ${path}`);
      }
    }
    await compiled("dist");
    await compiled("packages/theme-sdk/dist");
    for (const path of files) {
      // Check every ancestor, not just the leaf: never traverse a symlink.
      let current = root;
      for (const part of path.split("/")) {
        current = join(current, part);
        if ((await lstat(current)).isSymbolicLink())
          throw Error(`Symlink rejected: ${path}`);
      }
      if (!(await lstat(current)).isFile())
        throw Error(`Non-file rejected: ${path}`);
      const target = join(staging, name, path);
      await mkdir(dirname(target), { recursive: true });
      await copyFile(current, target);
    }
    await mkdir(output, { recursive: true });
    const archive = join(output, name + ".tar.gz");
    await create({ gzip: true, cwd: staging, file: archive, portable: true }, [
      name,
    ]);
    await inspectArchive(archive, name);
    const hash = createHash("sha256")
      .update(await readFile(archive))
      .digest("hex");
    const sums = join(output, "SHA256SUMS");
    let previous = "";
    try {
      previous = await readFile(sums, "utf8");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    const retained = previous
      .split("\n")
      .filter((line) => line && !line.endsWith(`  ${name}.tar.gz`));
    await writeFile(
      sums,
      [...retained, `${hash}  ${name}.tar.gz`, ""].join("\n"),
    );
    console.log(`Packaged ${files.size} files: ${archive}`);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  if (process.argv.length !== 2) throw Error("No arguments accepted");
  await packageRelease();
}

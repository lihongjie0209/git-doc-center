import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, readFile, writeFile, rename, rm } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const exec = promisify(execFile);
const manifestSchema = z.object({
  apiVersion: z.literal(1),
  serverEntry: z.string(),
  clientEntry: z.string().startsWith("client/").optional(),
  styles: z.array(z.string().startsWith("client/")).default([]),
});
export interface ThemeArtifact {
  id: string;
  directory: string;
  serverEntry: string;
  clientEntry?: string;
  styles?: string[];
}
export function inside(root: string, path: string): string {
  const target = resolve(root, path);
  if (!target.startsWith(resolve(root) + sep))
    throw new Error("Path outside artifact");
  return target;
}
export class ThemeManager {
  constructor(
    private root: string,
    private npmUserConfig?: string,
  ) {}
  async install(theme: {
    package: string;
    version: string;
    registry?: string;
  }): Promise<ThemeArtifact> {
    const id = createHash("sha256")
      .update(
        JSON.stringify({ theme, react: require("react/package.json").version }),
      )
      .digest("hex");
    const directory = join(this.root, id);
    try {
      return await this.load(id, directory);
    } catch {
      /* prepare a fresh immutable artifact */
    }
    await mkdir(this.root, { recursive: true });
    const temporary = join(this.root, `prepare-${randomUUID()}`);
    await mkdir(temporary);
    try {
      await writeFile(
        join(temporary, "package.json"),
        JSON.stringify({
          private: true,
          dependencies: {
            [theme.package]: theme.version,
            react: require("react/package.json").version,
            "react-dom": require("react-dom/package.json").version,
          },
        }),
      );
      const args = ["install", "--ignore-scripts", "--no-audit", "--no-fund"];
      if (theme.registry) args.push("--registry", theme.registry);
      if (this.npmUserConfig) args.push("--userconfig", this.npmUserConfig);
      await exec("npm", args, {
        cwd: temporary,
        timeout: 120000,
        maxBuffer: 2 * 1024 * 1024,
      });
      const packageRoot = join(temporary, "node_modules", theme.package);
      const manifest = manifestSchema.parse(
        JSON.parse(
          await readFile(join(packageRoot, "theme.manifest.json"), "utf8"),
        ),
      );
      await readFile(inside(packageRoot, manifest.serverEntry));
      if (manifest.clientEntry)
        await readFile(inside(packageRoot, manifest.clientEntry));
      for (const style of manifest.styles)
        await readFile(inside(packageRoot, style));
      await writeFile(
        join(temporary, "artifact.json"),
        JSON.stringify({ package: theme.package, manifest }),
      );
      try {
        await rename(temporary, directory);
      } catch (error) {
        // Another service may have installed the same immutable artifact while we prepared it.
        if (
          !["EEXIST", "ENOTEMPTY"].includes(
            (error as NodeJS.ErrnoException).code ?? "",
          )
        )
          throw error;
        return await this.load(id, directory);
      }
      return this.load(id, directory);
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }
  private async load(id: string, directory: string): Promise<ThemeArtifact> {
    const record = JSON.parse(
      await readFile(join(directory, "artifact.json"), "utf8"),
    );
    const root = join(directory, "node_modules", record.package);
    const manifest = manifestSchema.parse(record.manifest);
    return {
      id,
      directory: root,
      serverEntry: inside(root, manifest.serverEntry),
      clientEntry: manifest.clientEntry,
      styles: manifest.styles,
    };
  }
}

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, readFile, writeFile, rename, rm } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { exactThemeVersion, resolveThemeVersion } from "./theme-version.js";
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
  package?: string;
  version?: string;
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
  async resolveVersion(theme: {
    package: string;
    version: string;
    registry?: string;
  }): Promise<string> {
    return resolveThemeVersion(theme, this.npmUserConfig);
  }
  async install(theme: {
    package: string;
    version: string;
    registry?: string;
  }): Promise<ThemeArtifact> {
    theme = { ...theme, version: await this.resolveVersion(theme) };
    const id = createHash("sha256")
      .update(
        JSON.stringify({ theme, react: require("react/package.json").version }),
      )
      .digest("hex");
    const directory = join(this.root, id);
    try {
      return await this.load(id, directory, theme);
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
      const manifest = await this.validate(temporary, theme);
      await writeFile(
        join(temporary, "artifact.json"),
        JSON.stringify({
          package: theme.package,
          version: theme.version,
          manifest,
        }),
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
        return await this.load(id, directory, theme);
      }
      return this.load(id, directory, theme);
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }
  private async validate(
    directory: string,
    theme: { package: string; version: string },
  ) {
    const root = inside(directory, `node_modules/${theme.package}`);
    const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
    if (
      pkg.name !== theme.package ||
      typeof pkg.version !== "string" ||
      exactThemeVersion(pkg.version) !== theme.version
    )
      throw new Error("Installed theme package identity mismatch");
    const manifest = manifestSchema.parse(
      JSON.parse(await readFile(join(root, "theme.manifest.json"), "utf8")),
    );
    await readFile(inside(root, manifest.serverEntry));
    if (manifest.clientEntry)
      await readFile(inside(root, manifest.clientEntry));
    for (const style of manifest.styles) await readFile(inside(root, style));
    return manifest;
  }
  private async load(
    id: string,
    directory: string,
    theme: { package: string; version: string },
  ): Promise<ThemeArtifact> {
    const record = JSON.parse(
      await readFile(join(directory, "artifact.json"), "utf8"),
    );
    if (
      record.package !== theme.package ||
      (record.version !== undefined && record.version !== theme.version)
    )
      throw new Error("Cached theme identity mismatch");
    const manifest = await this.validate(directory, theme);
    const root = inside(directory, `node_modules/${theme.package}`);
    return {
      id,
      package: theme.package,
      version: theme.version,
      directory: root,
      serverEntry: inside(root, manifest.serverEntry),
      clientEntry: manifest.clientEntry,
      styles: manifest.styles,
    };
  }
}

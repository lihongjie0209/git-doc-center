import { execFile } from "node:child_process";
import { promisify } from "node:util";
import npa from "npm-package-arg";
import semver from "semver";

export interface ThemeVersionSpec {
  package: string;
  version: string;
  registry?: string;
}

const execFileAsync = promisify(execFile);

function selector(value: string) {
  if (!value.trim()) throw new Error("Invalid theme version selector");
  try {
    const parsed = npa.resolve("theme-selector", value);
    if (
      parsed.type === "version" ||
      parsed.type === "range" ||
      parsed.type === "tag"
    ) {
      return parsed;
    }
  } catch {
    // Never expose parser input: selectors may contain credentials in URLs.
  }
  throw new Error("Invalid theme version selector");
}

export function isThemePackageName(value: string): boolean {
  try {
    const parsed = npa.resolve(value, "*");
    return parsed.name === value && parsed.registry === true;
  } catch {
    return false;
  }
}

export function isThemeVersionSelector(value: string): boolean {
  try {
    selector(value);
    return true;
  } catch {
    return false;
  }
}

export function exactThemeVersion(value: string): string | undefined {
  try {
    const parsed = selector(value);
    return parsed.type === "version"
      ? (semver.valid(parsed.fetchSpec) ?? undefined)
      : undefined;
  } catch {
    return undefined;
  }
}

export async function resolveThemeVersion(
  theme: ThemeVersionSpec,
  npmUserConfig?: string,
): Promise<string> {
  if (!isThemePackageName(theme.package)) {
    throw new Error("Invalid theme package name");
  }
  const parsed = selector(theme.version);
  const exact = exactThemeVersion(theme.version);
  if (exact) return exact;
  const args = [
    "view",
    `${theme.package}@${parsed.rawSpec}`,
    "version",
    "--json",
    "--prefer-online",
  ];
  if (theme.registry) args.push("--registry", theme.registry);
  if (npmUserConfig) args.push("--userconfig", npmUserConfig);
  try {
    const { stdout } = await execFileAsync("npm", args, {
      timeout: 30_000,
      maxBuffer: 4 * 1024 * 1024,
      encoding: "utf8",
    });
    const data: unknown = JSON.parse(stdout);
    const values = Array.isArray(data) ? data : [data];
    if (
      !values.length ||
      values.some((v) => typeof v !== "string" || !semver.valid(v))
    ) {
      throw new Error();
    }
    const versions = values as string[];
    // npm view package@tag returns the actual tag target, including prereleases.
    // Multiple distinct results for a tag are ambiguous and must not be guessed.
    if (parsed.type === "tag") {
      const unique = [...new Set(versions.map((v) => semver.valid(v)!))];
      if (unique.length !== 1) throw new Error();
      return unique[0]!;
    }
    const matched = semver.maxSatisfying(versions, parsed.fetchSpec);
    if (!matched) throw new Error();
    return matched;
  } catch {
    // npm errors include stderr, registry credentials and local config paths.
    throw new Error("Unable to resolve theme version from npm registry");
  }
}

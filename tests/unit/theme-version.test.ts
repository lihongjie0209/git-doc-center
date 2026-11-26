import { beforeEach, describe, expect, it, vi } from "vitest";

const { run } = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock("node:child_process", () => ({ execFile: vi.fn() }));
vi.mock("node:util", () => ({ promisify: () => run }));
import {
  exactThemeVersion,
  isThemePackageName,
  isThemeVersionSelector,
  resolveThemeVersion,
} from "../../packages/core/src/theme-version.js";

beforeEach(() => run.mockReset());
const theme = (version: string) => ({ package: "@org/theme", version });
const output = (value: unknown) =>
  run.mockResolvedValue({ stdout: JSON.stringify(value) });

describe("theme version selectors", () => {
  it.each([
    "1.2.3",
    "v1.2.3",
    "1.0.0-beta.1",
    "latest",
    "beta",
    "next",
    "custom-tag",
    "^1.2",
    "~1.2.3",
    ">=1 <3",
    "1 || 3",
    "1.x",
    "*",
    "1",
    "1.2",
    ">=2.0.0-beta.1 <2.0.0",
  ])("accepts %s", (value) => {
    expect(isThemeVersionSelector(value)).toBe(true);
  });
  it.each([
    "",
    "   ",
    "git+https://example.test/a.git",
    "https://user:secret@example.test/a.tgz",
    "file:../x",
    "../x",
    "npm:other@1",
    "workspace:*",
    "bad tag",
  ])("rejects %s", async (value) => {
    expect(isThemeVersionSelector(value)).toBe(false);
    expect(exactThemeVersion(value)).toBeUndefined();
    await expect(resolveThemeVersion(theme(value))).rejects.toThrow(
      "Invalid theme version selector",
    );
    expect(run).not.toHaveBeenCalled();
  });
  it.each([
    ["v1.2.3", "1.2.3"],
    ["1.2.3-beta.1", "1.2.3-beta.1"],
  ])("resolves fixed %s offline", async (input, expected) => {
    expect(exactThemeVersion(input)).toBe(expected);
    expect(await resolveThemeVersion(theme(input))).toBe(expected);
    expect(run).not.toHaveBeenCalled();
  });
  it("does not treat moving selectors as exact", () => {
    expect(exactThemeVersion("latest")).toBeUndefined();
    expect(exactThemeVersion("^1")).toBeUndefined();
  });
  it.each(["latest", "beta", "next", "custom-tag"])(
    "uses actual %s target, including prerelease and older versions",
    async (tag) => {
      output("1.0.0-beta.2");
      expect(await resolveThemeVersion(theme(tag))).toBe("1.0.0-beta.2");
      output("0.5.0");
      expect(await resolveThemeVersion(theme(tag))).toBe("0.5.0");
      expect(run).toHaveBeenCalledTimes(2);
      expect(run.mock.calls[0]![1][1]).toBe(`@org/theme@${tag}`);
    },
  );
  it.each(["^1", "~1.2.0", ">=1 <2", "1 || 3", "1.x", "1.*", "1", "1.2"])(
    "filters and selects maximum for %s",
    async (range) => {
      output(["1.2.3", "1.2.9", "1.2.4", "1.3.0-beta.1", "9.0.0"]);
      expect(await resolveThemeVersion(theme(range))).toBe("1.2.9");
    },
  );
  it("excludes implicit prereleases and accepts explicit prerelease ranges", async () => {
    output(["2.0.0-beta.2", "1.9.0", "2.0.0-beta.1"]);
    expect(await resolveThemeVersion(theme("*"))).toBe("1.9.0");
    expect(await resolveThemeVersion(theme(">=2.0.0-beta.1 <2.0.0"))).toBe(
      "2.0.0-beta.2",
    );
  });
  it("passes registry and private npm user config without shell interpolation", async () => {
    output("1.2.3");
    expect(
      await resolveThemeVersion(
        { ...theme("latest"), registry: "https://registry.test" },
        "/private/npmrc",
      ),
    ).toBe("1.2.3");
    expect(run).toHaveBeenCalledWith(
      "npm",
      [
        "view",
        "@org/theme@latest",
        "version",
        "--json",
        "--prefer-online",
        "--registry",
        "https://registry.test",
        "--userconfig",
        "/private/npmrc",
      ],
      { timeout: 30000, maxBuffer: 4194304, encoding: "utf8" },
    );
  });
  it.each(["theme", "@org/theme", "theme-name", "theme.name"])(
    "accepts package name %s",
    (name) => expect(isThemePackageName(name)).toBe(true),
  );
  it.each([
    "",
    " ",
    "https://secret@example.test/a",
    "pkg@latest",
    "--evil",
    "--bad",
    "../theme",
    "file:theme",
    "@org",
    "pkg@1.2.3",
    "bad name",
    "npm:theme",
    "git+https://example.test/theme.git",
  ])(
    "rejects invalid package %s for fixed and moving versions",
    async (name) => {
      expect(isThemePackageName(name)).toBe(false);
      for (const version of ["1.2.3", "v1.2.3", "latest", "^1"]) {
        await expect(
          resolveThemeVersion({ package: name, version }),
        ).rejects.toThrow("Invalid theme package name");
      }
      expect(run).not.toHaveBeenCalled();
    },
  );
  it.each([
    null,
    {},
    [],
    ["1.2.3", "invalid"],
    123,
    "invalid",
    ["1.0.0", "2.0.0"],
  ])("rejects malformed or ambiguous tag metadata %j", async (data) => {
    output(data);
    await expect(resolveThemeVersion(theme("latest"))).rejects.toThrow(
      "Unable to resolve theme version from npm registry",
    );
  });
  it("rejects unmatched ranges", async () => {
    output(["2.0.0", "1.0.0-beta.1"]);
    await expect(resolveThemeVersion(theme("^1"))).rejects.toThrow(
      "Unable to resolve theme version from npm registry",
    );
  });
  it("sanitizes malformed JSON, stderr, timeouts and command errors", async () => {
    run
      .mockResolvedValueOnce({ stdout: "secret invalid json" })
      .mockRejectedValueOnce(
        Object.assign(new Error("token=SECRET"), {
          stderr: "password=SECRET",
          killed: true,
        }),
      );
    for (let i = 0; i < 2; i++) {
      await expect(resolveThemeVersion(theme("latest"))).rejects.toEqual(
        new Error("Unable to resolve theme version from npm registry"),
      );
    }
  });
});

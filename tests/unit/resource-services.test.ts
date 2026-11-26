import { it, expect, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  get: vi.fn(),
  download: vi.fn(),
  file: vi.fn(),
}));
vi.mock("../../packages/core/src/releases.js", () => ({
  ReleaseService: class {
    list = mocks.list;
    get = mocks.get;
    download = mocks.download;
  },
}));
vi.mock("../../packages/core/src/npm-files.js", () => ({
  NpmFileService: class {
    readFile = mocks.file;
  },
}));
import { createResourceServices } from "../../packages/core/src/resource-services.js";
it("dispatches only supported resource methods and serializes bytes without credentials", async () => {
  const services = createResourceServices(
    { repositories: {}, sites: {} },
    { secret: "never-serialize" },
    "/tmp",
  );
  mocks.list.mockResolvedValue({ items: [] });
  mocks.get.mockResolvedValue({ tagName: "v1" });
  const file = {
    bytes: Buffer.from([0, 255, 1]),
    contentType: "application/octet-stream",
    filename: "a.bin",
  };
  mocks.download.mockResolvedValue(file);
  mocks.file.mockResolvedValue(file);
  expect(await services.call("releases.list", ["repo", { page: 2 }])).toEqual({
    items: [],
  });
  expect(mocks.list).toHaveBeenCalledWith("repo", { page: 2 });
  await services.call("releases.list", ["repo", null]);
  expect(mocks.list).toHaveBeenLastCalledWith("repo", undefined);
  for (const options of [1, "bad", []])
    await expect(
      services.call("releases.list", ["repo", options]),
    ).rejects.toMatchObject({ statusCode: 400 });
  expect(await services.call("releases.get", ["repo", "v1"])).toEqual({
    tagName: "v1",
  });
  for (const [method, args] of [
    ["releases.download", ["repo", "v1", "1"]],
    ["npm.readFile", ["registry", "pkg", "1.0.0", "a.bin"]],
  ] as const) {
    const result = await services.call(method, [...args]);
    expect(result).toEqual({
      base64: Buffer.from([0, 255, 1]).toString("base64"),
      filename: "a.bin",
      contentType: file.contentType,
    });
    expect(JSON.stringify(result)).not.toContain("never-serialize");
  }
  for (const args of [null, [], [1], ["repo", 1], ["repo", ""]])
    await expect(
      services.call("releases.get", args as any),
    ).rejects.toMatchObject({ statusCode: 400 });
  await expect(services.call("unknown" as any, ["repo"])).rejects.toMatchObject(
    { statusCode: 400 },
  );
});

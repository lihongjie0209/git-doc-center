import { it, expect } from "vitest";
import { StateStore } from "../../packages/core/src/state.js";
it("persists ordered release records and returns decoded configurations", () => {
  const state = new StateStore(":memory:");
  state.record("one", { repositories: {}, sites: {} });
  state.record("two", { repositories: {}, sites: {} });
  expect(state.list().map((row) => row.id)).toEqual(["two", "one"]);
  expect(state.list(1)).toHaveLength(1);
  expect(state.list()[0].config).toEqual({ repositories: {}, sites: {} });
  state.close();
});
it("migrates existing state databases and persists exact theme versions", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const root = await mkdtemp(join(tmpdir(), "state-migration-"));
  const path = join(root, "state.sqlite");
  try {
    const old = new DatabaseSync(path);
    old.exec(
      "CREATE TABLE releases (sequence INTEGER PRIMARY KEY, id TEXT NOT NULL, config TEXT NOT NULL, created_at TEXT NOT NULL)",
    );
    old
      .prepare("INSERT INTO releases (id,config,created_at) VALUES (?,?,?)")
      .run(
        "legacy",
        JSON.stringify({ repositories: {}, sites: {} }),
        new Date().toISOString(),
      );
    old.close();
    const state = new StateStore(path);
    expect(state.list()[0].themeVersions).toEqual({});
    state.record("locked", { repositories: {}, sites: {} }, { docs: "1.2.3" });
    state.close();
    const reopened = new StateStore(path);
    expect(reopened.list()[0].themeVersions).toEqual({ docs: "1.2.3" });
    reopened.close();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

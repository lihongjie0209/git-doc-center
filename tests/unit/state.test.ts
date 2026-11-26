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

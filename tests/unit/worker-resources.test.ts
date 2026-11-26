import { it, expect, vi } from "vitest";
import { createWorkerResources } from "../../packages/core/src/worker-resources.js";
it("correlates resource replies without treating page-render messages as resource data", async () => {
  const send = vi.fn();
  const bridge = createWorkerResources(send);
  expect(bridge.accept({ id: 1, result: "page" })).toBe(false);
  const a = bridge.call(7, "releases.list", ["repo"]),
    b = bridge.call(8, "npm.readFile", ["reg", "pkg", "1.0.0", "a"]);
  expect(send.mock.calls[0][0]).toEqual({
    type: "resource-call",
    rpcId: 1,
    renderId: 7,
    method: "releases.list",
    args: ["repo"],
  });
  send.mock.calls[0][1](null);
  expect(
    bridge.accept({ type: "resource-result", rpcId: 999, result: "ignored" }),
  ).toBe(true);
  bridge.accept({
    type: "resource-result",
    rpcId: 2,
    result: { base64: "AQI=" },
  });
  bridge.accept({ type: "resource-result", rpcId: 1, result: { items: [] } });
  await expect(a).resolves.toEqual({ items: [] });
  await expect(b).resolves.toEqual({ base64: "AQI=" });
  const failure = bridge.call(9, "releases.get", ["repo", "missing"]);
  const rejected = expect(failure).rejects.toMatchObject({
    message: "missing",
    statusCode: 404,
  });
  bridge.accept({
    type: "resource-result",
    rpcId: 3,
    error: { message: "missing", statusCode: 404 },
  });
  await rejected;
  const broken = bridge.call(10, "releases.list", ["repo"]);
  const sendFailure = expect(broken).rejects.toThrow("disconnected");
  send.mock.calls[3][1](new Error("disconnected"));
  await sendFailure;
  expect(bridge.accept({ type: "resource-result", rpcId: 4, result: 0 })).toBe(
    true,
  );
});

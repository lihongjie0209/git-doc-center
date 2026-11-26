import { it, expect, vi } from "vitest";
import { createServer } from "../../packages/core/src/server.js";
import type { Platform } from "../../packages/core/src/platform.js";
it("authenticates refresh notifications using only the local bootstrap token", async () => {
  const refresh = vi.fn().mockResolvedValue(true);
  const bootstrap = { webhookToken: undefined as string | undefined };
  const server = createServer({ bootstrap, refresh } as unknown as Platform);
  try {
    expect(
      (await server.inject({ method: "POST", url: "/internal/refresh" }))
        .statusCode,
    ).toBe(404);
    bootstrap.webhookToken = "test-only-long-token";
    expect(
      (
        await server.inject({
          method: "POST",
          url: "/internal/refresh",
          headers: { authorization: "Bearer incorrect" },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await server.inject({
          method: "POST",
          url: "/internal/refresh",
          headers: { authorization: "Bearer test-only-long-token" },
        })
      ).statusCode,
    ).toBe(200);
    refresh.mockResolvedValueOnce(false);
    expect(
      (
        await server.inject({
          method: "POST",
          url: "/internal/refresh",
          headers: { authorization: "Bearer test-only-long-token" },
        })
      ).statusCode,
    ).toBe(409);
  } finally {
    await server.close();
  }
});

import { it, expect, vi } from "vitest";
import { gunzipSync } from "node:zlib";
vi.mock("node:zlib", async (original) => {
  const actual = await original<typeof import("node:zlib")>();
  return {
    ...actual,
    gzip: Object.assign(
      (text: string, options: unknown, callback: Function) => {
        if (text.startsWith("FAIL")) callback(new Error("compression failed"));
        else actual.gzip(text, options as any, callback as any);
      },
      {},
    ),
  };
});
import { HtmlResponse } from "../../packages/core/src/html-response.js";
it("negotiates and reuses gzip without mixing page versions", async () => {
  const encoder = new HtmlResponse();
  const page = { html: "你好世界".repeat(1000), status: 200 };
  const [a, b] = await Promise.all([
    encoder.body(page, "br, gzip"),
    encoder.body(page, "gzip;q=0.8"),
  ]);
  expect(a.body).toBe(b.body);
  expect(gunzipSync(a.body as Buffer).toString()).toBe(page.html);
  expect(a.encoding).toBe("gzip");
  expect((await encoder.body(page)).body).toBe(page.html);
  for (const accept of [
    "gzip;q=0",
    "gzip;q=invalid",
    "gzip;q=2",
    "gzip;q=-1",
    "gzip;q=0.5, identity;q=1",
  ])
    expect((await encoder.body(page, accept)).encoding).toBeUndefined();
  expect((await encoder.body(page, "*;q=0.5")).encoding).toBe("gzip");
  await expect(encoder.body(page, "*;q=0")).rejects.toMatchObject({
    statusCode: 406,
  });
  expect(
    (await encoder.body({ html: "short", status: 200 }, "gzip")).encoding,
  ).toBeUndefined();
  expect(
    (await encoder.body({ html: "short", status: 200 }, "gzip,identity;q=0"))
      .encoding,
  ).toBe("gzip");
});

it("evicts failed encoding promises so they can be retried", async () => {
  const encoder = new HtmlResponse();
  const page = { html: "FAIL".repeat(1000), status: 200 };
  await expect(encoder.body(page, "gzip")).rejects.toThrow(
    "compression failed",
  );
  page.html = "works".repeat(1000);
  expect((await encoder.body(page, "gzip")).encoding).toBe("gzip");
});

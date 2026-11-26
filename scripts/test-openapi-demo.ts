import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
const base = process.env.DEMO_URL ?? "http://127.0.0.1:3000";
const browser = await chromium.launch({
  headless: true,
  args: ["--no-sandbox"],
});
await mkdir("demo/screenshots", { recursive: true });
const page = await browser.newPage({ viewport: { width: 1536, height: 1100 } });
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
try {
  const response = await page.goto(`${base}/openapi`);
  expect(response?.status()).toBe(200);
  await expect(
    page.getByRole("heading", { name: "GitHub v3 REST API" }),
  ).toBeVisible();
  await expect(page.locator(".operation-heading h2")).toContainText(
    "Get a repository",
  );
  expect(await page.locator(".api-nav-group").count()).toBeGreaterThan(20);
  await expect(page.getByLabel("参数 owner", { exact: true })).toHaveValue(
    "octocat",
  );
  await expect(page.getByLabel("参数 repo", { exact: true })).toHaveValue(
    "Hello-World",
  );
  await page.screenshot({
    path: "demo/screenshots/openapi.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "JavaScript", exact: true }).click();
  await expect(page.locator(".api-request-panel pre")).toContainText("fetch(");
  await page.getByRole("button", { name: "Schema", exact: true }).click();
  await expect(page.locator(".schema-property").first()).toBeVisible();
  await page.getByRole("button", { name: "Authorize", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByLabel("搜索接口", { exact: true }).fill("list issues");
  await expect(page.locator(".api-nav-operation").first()).toBeVisible();
  await expect(page.locator(".api-nav-operation mark").first()).toBeVisible();
  await page.screenshot({ path: "demo/screenshots/openapi-search.png" });
  await page.getByLabel("搜索接口", { exact: true }).fill("/repos/");
  await expect(page.locator(".api-nav-path mark").first()).toHaveText(
    "/repos/",
  );
  await page.getByLabel("搜索接口", { exact: true }).fill("list issues");
  await page.locator(".api-nav-operation").first().click();
  await expect(page.locator(".operation-heading h2")).toContainText(/list/i);
  expect(new URL(page.url()).searchParams.has("operation")).toBe(true);
  await page
    .getByLabel("OpenAPI 仓库版本", { exact: true })
    .selectOption("tag:v1.0.0");
  await expect(page.getByLabel("OpenAPI 仓库版本")).toHaveValue("tag:v1.0.0");
  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
  });
  await mobile.goto(`${base}/openapi`);
  expect(
    await mobile.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await mobile.screenshot({
    path: "demo/screenshots/openapi-mobile.png",
    fullPage: true,
  });
  await mobile.getByRole("button", { name: "切换接口目录" }).click();
  await expect(mobile.locator(".api-sidebar")).toHaveClass(/open/);
  await mobile.close();
  expect(errors).toEqual([]);
  console.log(
    "PASS: real GitHub OpenAPI SSR, large operation catalog, parameters, schema refs, code tabs, auth UI, filtering, operation routes, Git version switching, mobile layout",
  );
} finally {
  await browser.close();
}

import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
const base = process.env.DEMO_URL ?? "http://127.0.0.1:3000";
const browser = await chromium.launch({
  headless: true,
  args: ["--no-sandbox"],
});
await mkdir("demo/screenshots", { recursive: true });
const page = await browser.newPage({
  viewport: { width: 1440, height: 1080 },
  deviceScaleFactor: 1,
});
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
try {
  const home = await page.goto(base);
  expect(home?.status()).toBe(200);
  await expect(page.locator("h1")).toContainText("知识有序");
  await page.screenshot({ path: "demo/screenshots/home.png", fullPage: true });
  await page.getByRole("link", { name: "开始阅读", exact: true }).click();
  await expect(page.locator("h1")).toHaveText("快速开始");
  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    "rgb(255, 255, 255)",
  );
  await expect(page.locator('aside[aria-label="文档目录"]')).toBeVisible();
  await page.screenshot({ path: "demo/screenshots/docs.png", fullPage: true });
  const editLink = page.getByRole("link", { name: "在 Git 上编辑此页" });
  expect(await editLink.getAttribute("href")).toContain("/_edit/branch/main/");
  await page
    .getByRole("button", { name: "搜索文档", exact: false })
    .first()
    .click();
  await page.getByRole("textbox", { name: "搜索关键词" }).fill("星河灰度");
  await expect(
    page.getByRole("dialog").locator(".search-results a").first(),
  ).toBeVisible();
  await expect(page.locator(".search-results mark").first()).toHaveText(
    "星河灰度",
  );
  await page.screenshot({ path: "demo/screenshots/search.png" });
  await page.locator(".search-results a").first().click();
  await expect(page.locator(".markdown mark").first()).toHaveText("星河灰度");
  await page.getByRole("button", { name: "清除高亮" }).click();
  await expect(page.locator(".markdown mark")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByLabel("文档版本", { exact: true }).selectOption("tag:v1.0.0");
  await expect(page.locator(".source-info")).toContainText("v1.0.0");
  await expect(page.locator(".markdown")).not.toContainText("星河灰度");
  await page
    .getByRole("button", { name: "搜索文档", exact: false })
    .first()
    .click();
  await page.getByRole("textbox", { name: "搜索关键词" }).fill("星河灰度");
  await expect(page.getByRole("status").first()).toContainText("没有找到");
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.locator(".source-info")).toContainText("v1.0.0");
  await expect(page.locator(".markdown")).not.toContainText("星河灰度");
  await page
    .getByLabel("文档版本", { exact: true })
    .selectOption("branch:next");
  await expect(page.locator(".source-info")).toContainText("next");
  await expect(page.locator(".markdown")).toContainText("星河灰度");
  await page.getByRole("button", { name: "切换深色模式" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-appearance", "dark");
  await page.screenshot({ path: "demo/screenshots/dark.png", fullPage: true });
  await page.getByRole("link", { name: "SDK 概览", exact: true }).click();
  await expect(page.locator("h1")).toHaveText("SDK 概览");
  await expect(page.locator(".source-info")).toContainText("api");
  await page.goto(`${base}/does-not-exist`);
  await expect(page.locator(".not-found")).toBeVisible();
  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    deviceScaleFactor: 1,
  });
  await mobile.goto(`${base}/guide/getting-started`);
  await expect(mobile.locator("h1")).toHaveText("快速开始");
  expect(
    await mobile.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await mobile.screenshot({
    path: "demo/screenshots/mobile.png",
    fullPage: true,
  });
  await mobile.getByRole("button", { name: "切换目录" }).click();
  await expect(mobile.locator(".sidebar")).toHaveClass(/is-open/);
  await mobile
    .locator(".sidebar")
    .getByRole("link", { name: "核心概念", exact: true })
    .click();
  await expect(mobile.locator("h1")).toHaveText("核心概念");
  await mobile.close();
  expect(errors).toEqual([]);
  console.log(
    "PASS: SSR, cross-repository navigation, body search, branch/tag isolation, reload, appearance, 404, mobile layout and navigation",
  );
} finally {
  await browser.close();
}

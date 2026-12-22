/* B3-33: the menu footer names the deploy, and the tag it prints is the same
   single constant the service worker keys its cache on (no second copy).     */
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const url = "file://" + path.resolve(__dirname, "..", "index.html");
const { GYM_VERSION } = require("../version.js");

test("the theme-color metas carry the app's own background in both themes (v199)", async ({ page }) => {
  /* the phone's chrome tint must match the app background (--bg); stale
     cool-palette values here made the status bar clash with the warm UI. */
  const contents = () => page.evaluate(() =>
    Array.from(document.querySelectorAll('meta[name="theme-color"]')).map((m) => m.getAttribute("content")));
  await page.goto(url);
  await page.evaluate(() => localStorage.setItem("gym-theme", "dark"));
  await page.reload();
  expect(await contents()).toEqual(["#121417", "#121417"]);
  await page.locator("#menuBtn").click();
  await page.locator("#themeToggle").click();
  expect(await contents()).toEqual(["#f7f7f8", "#f7f7f8"]);
});

test("the service worker takes its cache name from version.js, not a second literal", () => {
  const sw = fs.readFileSync(path.resolve(__dirname, "..", "sw.js"), "utf8");
  expect(sw).toMatch(/importScripts\("\.\/version\.js"\);/);
  expect(sw).toMatch(/const CACHE = GYM_VERSION;/);
  expect(sw, "no hardcoded cache name in sw.js").not.toMatch(/const CACHE = "gym-v\d+"/);
  expect(sw).toMatch(/"\.\/version\.js"/); // it must be cached like every other asset
});

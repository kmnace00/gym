/* A partial workout's logged sets must reach history (Dec 9 decision).
   The finish screen always counted them, but Progress/CSV/PRs read
   liftHistory, which bankLift only wrote for COMPLETED lifts — so a partial
   finish under-counted every downstream number permanently. The sets were
   performed; finish now banks every lift with logged sets. */
const { test, expect } = require("@playwright/test");
const path = require("path");

const url = "file://" + path.resolve(__dirname, "..", "index.html");

test("finishing a partial lift writes its sets to history and Progress", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.clock.install({ time: new Date("2026-12-04T10:00:00") }); // Friday
  await page.goto(url);
  await page.evaluate(() => localStorage.setItem("gym-tool-v2", JSON.stringify({
    v: 5, cur: "fri", idx: 0, split: "3", state: {}, liftHistory: {},
    active: { id: "ses_p", date: "2026-12-04", day: "fri", startedAt: Date.parse("2026-12-04T10:00:00"), endedAt: null, accSec: 0, runningSince: Date.parse("2026-12-04T10:00:00"), status: "active" }
  })));
  await page.reload();

  /* one set of the first lift's three, then finish as partial */
  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click();
  await page.clock.runFor(400);
  await page.locator("#skipRest").click();
  await page.clock.runFor(400);
  await page.locator("#backBtn").click();
  await page.locator("#finishBtn").click();
  await expect(page.locator("#sumTitle")).toContainText("partial, 0 of 8 lifts");
  await page.locator("#sumDone").click();

  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")));
  const entry = saved.liftHistory["fri:0"] && saved.liftHistory["fri:0"][0];
  expect(entry, "the partial lift is banked").toBeTruthy();
  expect(entry.setsDone).toBe(1);
  expect(entry.sets).toHaveLength(1);
  expect(entry.sid).toBe("ses_p");

  /* and the banked set is what Progress/CSV/PRs read */
  await page.locator("#progressBtn").click();
  await expect(page.locator("#pSessions")).toHaveText("1");
  await expect(page.locator("#pSets")).toHaveText("1");
  await expect(page.locator("#pSub")).toContainText("1 workout");
  expect(errors).toEqual([]);
});

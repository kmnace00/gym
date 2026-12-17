/* Short-height (landscape phone) regression guard: at 844x390 the portrait
   one-screen layout cannot fit, so it must degrade to scrolling regions —
   never crushed rows, overlapping text, or unreachable actions. Found in
   the Nov 12 expert critique: day rows crushed to 21px, Set Done 20px
   off-screen, the rest card overflowing both ends. */
const { test, expect } = require("@playwright/test");
const path = require("path");

const url = "file://" + path.resolve(__dirname, "..", "index.html");

test.use({ viewport: { width: 844, height: 390 } });

test("day view: lift rows keep their height, page does not scroll", async ({ page }) => {
  await page.goto(url);
  const rows = await page.evaluate(() => [...document.querySelectorAll(".liftrow")].map((r) => Math.round(r.getBoundingClientRect().height)));
  expect(rows.length).toBe(8);
  for (const h of rows) expect(h, "row must not crush below the 44px target").toBeGreaterThanOrEqual(44);
  const pageScrolls = await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight + 1);
  expect(pageScrolls).toBe(false);
});

test("lift view: set rows keep their height, Set Done is reachable", async ({ page }) => {
  await page.goto(url);
  await page.locator(".liftrow").first().click();
  const rows = await page.evaluate(() => [...document.querySelectorAll("#setLog .setrow")].map((r) => Math.round(r.getBoundingClientRect().height)));
  for (const h of rows) expect(h).toBeGreaterThanOrEqual(44);
  await page.locator("#doneBtn").scrollIntoViewIfNeeded();
  const done = await page.locator("#doneBtn").boundingBox();
  expect(done).not.toBeNull();
  expect(done.y).toBeGreaterThanOrEqual(0);
  expect(done.y + done.height).toBeLessThanOrEqual(390 + 1);
});

test("rest view: clock visible at rest, footer reachable by scrolling the card", async ({ page }) => {
  await page.goto(url);
  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click();
  await expect(page.locator("#timerBar")).toHaveClass(/active/);
  const clock = await page.evaluate(() => { const r = document.getElementById("restTime").getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; });
  expect(clock.top).toBeGreaterThanOrEqual(0);
  expect(clock.bottom).toBeLessThanOrEqual(390 + 1);
  await page.locator("#undoBtn").scrollIntoViewIfNeeded();
  const undo = await page.locator("#undoBtn").boundingBox();
  expect(undo).not.toBeNull();
  expect(undo.y + undo.height).toBeLessThanOrEqual(390 + 1);
  await page.locator("#restTime").scrollIntoViewIfNeeded();
  const clock2 = await page.evaluate(() => { const r = document.getElementById("restTime").getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; });
  expect(clock2.top).toBeGreaterThanOrEqual(0);
  expect(clock2.bottom).toBeLessThanOrEqual(390 + 1);
});

/* ND-1 composition at landscape/short height (survey round 10 angle-2):
   the v407 pin (features.spec.js, portrait) proves the partials cue and the
   PR hint ride together in #restMsg; here the same seed must hold at
   844x390 — the <=560px tiers clamp the guide and switch the rest timer to
   internal scroll, so a composed two-line message is the regression risk.
   Fri idx 4 = Pec deck fly (partial:1, 3 sets, load 100); earlier sets are
   100 x 6 (metric 87.5), so the final 100 x 8 (100) beats both today's sets
   and the seeded 50 x 6 history best (66.7) — the PR fires beside the cue. */
test("rest view: ND-1 partials + PR message fits, End rest reachable at 844x390", async ({ page }) => {
  await page.goto(url);
  await page.evaluate((o) => localStorage.setItem("gym-tool-v2", JSON.stringify(o)), {
    v: 4, cur: "fri", idx: 4, bodyweight: 165, sessionLog: [],
    state: { "fri:4": { done: 2, load: 100, reps: 8, rir: 1, sets: [{ load: 100, reps: 6, rir: 1 }, { load: 100, reps: 6, rir: 1 }], lastRir: 1 } },
    liftHistory: { "fri:4": [{ date: "2026-10-01", load: 50, reps: 6, rir: 2, hitTop: false, setsDone: 3 }] }
  });
  await page.reload();
  await page.locator(".liftrow").nth(4).click();
  await page.locator("#doneBtn").click();
  await expect(page.locator("#timerBar")).toHaveClass(/active/);
  await expect(page.locator("#restMsg")).toContainText("partials");
  await expect(page.locator("#restMsg")).toContainText("New PR");
  await expect(page.locator("#restMsg")).not.toContainText("Stretch");

  /* page never scrolls (house bound, as the day-view pin above); the timer
     scrolls internally instead — the message span and its .tlabel container
     sit fully inside the card with no internal clip, and the primary
     action is painted in-view and hit-testable, never overlapped. */
  const pageScrolls = await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight + 1);
  expect(pageScrolls).toBe(false);
  const msg = await page.evaluate(() => { const m = document.getElementById("restMsg").getBoundingClientRect(); const l = document.getElementById("restLive").getBoundingClientRect(); return { msgTop: m.top, msgBottom: m.bottom, liveTop: l.top, liveBottom: l.bottom, msgClipped: document.getElementById("restMsg").scrollHeight > document.getElementById("restMsg").clientHeight + 1 }; });
  expect(msg.msgTop).toBeGreaterThanOrEqual(0);
  expect(msg.msgBottom).toBeLessThanOrEqual(390 + 1);
  expect(msg.liveTop).toBeGreaterThanOrEqual(0);
  expect(msg.liveBottom).toBeLessThanOrEqual(390 + 1);
  expect(msg.msgClipped).toBe(false);

  await expect(page.locator("#skipRest")).toBeVisible();
  const skip = await page.locator("#skipRest").boundingBox();
  expect(skip).not.toBeNull();
  expect(skip.height).toBeGreaterThanOrEqual(44);
  expect(skip.y).toBeGreaterThanOrEqual(0);
  expect(skip.y + skip.height).toBeLessThanOrEqual(390 + 1);
  const hit = await page.evaluate(() => { const s = document.getElementById("skipRest"); const b = s.getBoundingClientRect(); return document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2) === s; });
  expect(hit, "the primary rest action must not be overlapped at 844x390").toBe(true);
});

/* U151–U156 — the menu sheet's drag-to-dismiss (phone widths ≤ 560 px).
   The grabber used to be a decorative ::before: a bar that read as a
   handle but did nothing. It is a real 44 px strip now (plus the head
   row, minus its buttons); dragging it moves the card 1:1, releasing
   past ~35 % of the card — or flicking — slides the sheet out, and a
   short slow drag snaps back. Desktop (centred dialog) never drags.  */
const { test, expect } = require("@playwright/test");
const path = require("path");
const { watchConsole } = require("./helpers");

const url = "file://" + path.resolve(__dirname, "..", "index.html");

async function openMenu(page) {
  await page.locator("#menuBtn").click();
  await expect(page.locator("#modal")).toBeVisible();
  /* the entrance slide takes ~500 ms — wait for the card at rest before
     grabbing, the same way a finger would arrive after it settles */
  await expect(page.locator(".modal-card")).toHaveCSS("transform", "none", { timeout: 1500 });
}

/* pointer path from an element's centre: down, then moves to +dy — one
   pointermove per step, so release velocity is real. `stepDelayMs` spaces the
   moves so a deliberately "slow" drag stays slow under parallel load (rapid
   CDP delivery reads as a flick to the velocity estimator). */
async function dragDown(page, locator, dy, steps, stepDelayMs) {
  const box = await locator.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    if (stepDelayMs) await page.waitForTimeout(stepDelayMs);
    await page.mouse.move(x, y + (dy * i) / steps);
  }
  await page.mouse.up();
}

/* A flick must land inside the app's velocity window; real CDP input can
   take longer than that when the suite runs in parallel. Drive the gesture
   on a paused clock and step time explicitly so the velocity is exact. */
async function flickDown(page, locator, dy, steps = 2) {
  const box = await locator.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.clock.runFor(10);
    await page.mouse.move(x, y + (dy * i) / steps);
  }
  await page.clock.runFor(10);
  await page.mouse.up();
}

test("a drag past the threshold dismisses the menu sheet (U151)", async ({ page }) => {
  const errors = watchConsole(page);
  await page.setViewportSize({ width: 390, height: 667 });
  await page.goto(url);
  await openMenu(page);

  await dragDown(page, page.locator(".grabber"), 320, 8); // well past 35 % of the card

  const card = page.locator(".modal-card");
  await expect(page.locator("#modal")).toBeHidden({ timeout: 1500 });
  expect(await card.evaluate((c) => c.style.transform), "inline styles are cleaned up").toBe("");
  expect(await card.evaluate((c) => c.className)).not.toMatch(/sheet-|dragging/);
  expect(errors, "no console errors").toEqual([]);
});

test("a fast flick dismisses even over a short distance (U152)", async ({ page }) => {
  const errors = watchConsole(page);
  await page.setViewportSize({ width: 390, height: 667 });
  await page.goto(url);
  await openMenu(page);
  await page.clock.install({ time: new Date("2026-11-06T10:00:00") });
  await page.clock.pauseAt(new Date("2026-11-06T10:00:05"));

  await flickDown(page, page.locator(".grabber"), 90); // ~14 % of the card, but fast

  await page.clock.resume();
  await expect(page.locator("#modal")).toBeHidden();
  expect(errors, "no console errors").toEqual([]);
});

test("a short slow drag snaps back and keeps the menu open (U153)", async ({ page }) => {
  const errors = watchConsole(page);
  await page.setViewportSize({ width: 390, height: 667 });
  await page.goto(url);
  await openMenu(page);

  await dragDown(page, page.locator(".grabber"), 40, 6, 60); // under both thresholds, slowly

  await expect(page.locator("#modal")).toBeVisible();
  const card = page.locator(".modal-card");
  await expect(card).toHaveCSS("transform", "none", { timeout: 1500 });
  expect(await card.evaluate((c) => c.className)).not.toMatch(/sheet-|dragging/);
  // the sheet still works normally afterwards
  await page.locator("#modalClose").click();
  await expect(page.locator("#modal")).toBeHidden();
  expect(errors, "no console errors").toEqual([]);
});

test("the grabber is a 44px hit strip on phone and inert on desktop (U154)", async ({ page }) => {
  const errors = watchConsole(page);
  await page.setViewportSize({ width: 390, height: 667 });
  await page.goto(url);
  await openMenu(page);

  const g = await page.locator(".grabber").evaluate((el) => {
    const r = el.getBoundingClientRect();
    const card = el.closest(".modal-card").getBoundingClientRect();
    return { h: r.height, offset: r.top - card.top, touchAction: getComputedStyle(el).touchAction };
  });
  expect(g.h, "hit strip ≥ 44px").toBeGreaterThanOrEqual(44);
  expect(g.touchAction, "the browser's scroll must not take the gesture").toBe("none");
  expect(g.offset, "the strip starts at the card's top edge").toBeLessThanOrEqual(1);

  // a plain tap on the visible bar (the strip's top zone, above the head row)
  // never closes — pointerdown arms a drag, no movement, so the sheet snaps back
  const bb = await page.locator(".grabber").boundingBox();
  await page.mouse.click(bb.x + bb.width / 2, bb.y + 14); // the bar sits at y12–16 of the strip
  await expect(page.locator("#modal")).toBeVisible();

  // desktop: the centred dialog has no handle and never drags (head row neither)
  await page.setViewportSize({ width: 1280, height: 900 });
  expect(await page.locator(".grabber").evaluate((el) => getComputedStyle(el).display)).toBe("none");
  await dragDown(page, page.locator("#modal .modal-head"), 320, 8);
  await expect(page.locator("#modal")).toBeVisible();
  await page.locator("#modalClose").click();
  await expect(page.locator("#modal")).toBeHidden();
  expect(errors, "no console errors").toEqual([]);
});

/* The two race tests below dispatch synthetic PointerEvents instead of using
   page.mouse: the release curve (cubic-bezier(.32,.72,0,1)) covers ~100px in
   its first 50ms, so a real-pointer "pick the sheet up mid-flight" is a
   moving target in CI. Synthetic events drive the exact same handler code
   (pointerdown/move/up on .modal) with deterministic timing. */

test("grabbing the sheet mid-close freezes it where it was — no teleport (U155)", async ({ page }) => {
  const errors = watchConsole(page);
  await page.setViewportSize({ width: 390, height: 667 });
  await page.goto(url);
  await openMenu(page);

  await dragDown(page, page.locator(".grabber"), 320, 8); // dismiss → close slide starts (500ms)
  // while it slides out, grab it: the card must freeze at the grabbed spot.
  // The inline transform still holds the settle TARGET (off-screen) — the
  // pointerdown handler has to write the computed position back before
  // dropping the transition class, or the card snaps ~300px in one frame.
  const r = await page.evaluate(() => {
    const c = document.querySelector(".modal-card");
    const before = new DOMMatrix(getComputedStyle(c).transform).m42;
    c.querySelector(".grabber").dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, pointerId: 7, clientY: 300, isPrimary: true, pointerType: "touch" }));
    const after = new DOMMatrix(getComputedStyle(c).transform).m42;
    return { before, after };
  });
  expect(r.before, "the close was still in flight when grabbed").toBeGreaterThan(50);
  expect(Math.abs(r.after - r.before), "pickup freezes the sheet — no teleport to the settle target").toBeLessThanOrEqual(2);

  // releasing without a drag cancels the close (the grab keeps the menu open)
  await page.evaluate(() => document.querySelector(".modal-card")
    .dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 7, clientY: 300, isPrimary: true, pointerType: "touch" })));
  await expect(page.locator("#modal")).toBeVisible();
  await expect(page.locator(".modal-card")).toHaveCSS("transform", "none", { timeout: 1500 });
  // and the sheet still closes normally afterwards
  await page.locator("#modalClose").click();
  await expect(page.locator("#modal")).toBeHidden();
  expect(errors, "no console errors").toEqual([]);
});

test("Escape during an active drag closes, and the gesture system is not wedged after (U156)", async ({ page }) => {
  const errors = watchConsole(page);
  await page.setViewportSize({ width: 390, height: 667 });
  await page.goto(url);
  await openMenu(page);

  // finger down and tracking: six 5px moves with real 30ms page-timer gaps, so
  // release velocity reads ~170px/s — the lift can only take the snap-back
  // branch, never a flick (tight-loop dispatches would read as 6000px/s)
  await page.evaluate(async () => {
    const g = document.querySelector(".grabber");
    const card = document.querySelector(".modal-card");
    g.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 7, clientY: 300, isPrimary: true, pointerType: "touch" }));
    for (let i = 1; i <= 6; i++) {
      await new Promise((r) => setTimeout(r, 30));
      card.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 7, clientY: 300 + 5 * i, isPrimary: true, pointerType: "touch" }));
    }
  });
  // …Escape (keyboard works while the pointer is down) must close, and the
  // finger lifting DURING the close slide must not cancel it — the lift used
  // to run the snap-back path and stale the close, leaving the menu open
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelector(".modal-card")
    .dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 7, clientY: 330, isPrimary: true, pointerType: "touch" })));
  await expect(page.locator("#modal")).toBeHidden({ timeout: 1500 });

  // overlay click still closes (the wedged-drag regression)
  await openMenu(page);
  await page.mouse.click(195, 8); // the overlay's top padding, clear of the card
  await expect(page.locator("#modal")).toBeHidden({ timeout: 1500 });

  // a fresh drag still dismisses (the `|| drag` guard cleared)
  await openMenu(page);
  await dragDown(page, page.locator(".grabber"), 320, 8);
  await expect(page.locator("#modal")).toBeHidden({ timeout: 1500 });
  expect(errors, "no console errors").toEqual([]);
});
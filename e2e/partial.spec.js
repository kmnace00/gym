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

/* v386: a partial session is performed work (it banks, above) but must not
   drive progression — feeding suggestLoad/stallLoad/2-for-2 misreads a
   truncated session as a completed one. Pin the two failure shapes: a
   partial between two qualifying sessions must not break the 2-for-2 chain,
   and a partial newest entry must not become the suggestion's "last". */
test("a partial session does not break the 2-for-2 chain (v386)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.clock.install({ time: new Date("2026-11-10T10:00:00") });
  await page.goto(url);
  await page.evaluate(() => localStorage.setItem("gym-tool-v2", JSON.stringify({
    v: 5, cur: "fri", idx: 0, state: {},
    liftHistory: {
      "fri:0": [
        { date: "2026-10-20", load: 60, reps: 8, rir: 2, hitTop: true, setsDone: 3 },
        { date: "2026-10-27", load: 45, reps: 8, rir: 2, hitTop: true, setsDone: 1, partial: true },
        { date: "2026-11-03", load: 60, reps: 8, rir: 2, hitTop: true, setsDone: 3 }
      ]
    }
  })));
  await page.reload();
  await page.locator(".liftrow").first().click();
  await expect(page.locator("#suggestText")).toContainText("(hit top twice) → try 62.5");
  await expect(page.locator("#suggestText")).not.toContainText("45");
  expect(errors, "no console errors").toEqual([]);
});

test("the roll path banks a stale session's sets into history (v386)", async ({ page }) => {
  /* Closing the app without Finish left the sets only in the sessionLog
     snapshot — Progress/CSV/PRs (liftHistory readers) under-counted them,
     the same gap v383 fixed for the finish path. Reopening a day later must
     bank them. */
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.clock.install({ time: new Date("2026-12-05T10:00:00") }); // Saturday
  await page.goto(url);
  await page.evaluate(() => localStorage.setItem("gym-tool-v2", JSON.stringify({
    v: 5, cur: "fri", idx: 0, split: "3",
    state: { "fri:0": { done: 1, load: 60, reps: 6, rir: 2, exId: "fri-smith-squat", sets: [{ load: 60, reps: 6, rir: 2 }] } },
    liftHistory: {},
    active: { id: "ses_old", date: "2026-12-04", day: "fri", startedAt: Date.parse("2026-12-04T10:00:00"), endedAt: null, accSec: 600, runningSince: null, status: "active" },
    sessionLog: []
  })));
  await page.reload();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")));
  const entry = saved.liftHistory["fri:0"] && saved.liftHistory["fri:0"][0];
  expect(entry, "the stale session's set is banked").toBeTruthy();
  expect(entry.setsDone).toBe(1);
  expect(entry.partial).toBe(true);
  expect(entry.date).toBe("2026-12-04");
  expect(errors, "no console errors").toEqual([]);
});

/* v387: Prev names the session actually done last. A newest partial entry
   fell through to the older completed session (suggestion's fallback), so
   the line he loads the bar from showed sets he didn't do last — the same
   lie v185 fixed for deload. The suggestion still falls back (v386). */
test("Prev names the partial session actually done last (v387)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.clock.install({ time: new Date("2026-11-13T10:00:00") }); // Friday
  await page.goto(url);
  await page.evaluate(() => localStorage.setItem("gym-tool-v2", JSON.stringify({
    v: 5, cur: "fri", idx: 0, state: {},
    liftHistory: {
      "fri:0": [
        { date: "2026-10-30", load: 50, reps: 6, rir: 2, hitTop: false, setsDone: 3, sets: [{ load: 50, reps: 6, rir: 2 }, { load: 50, reps: 6, rir: 2 }, { load: 50, reps: 6, rir: 2 }] },
        { date: "2026-11-06", load: 45, reps: 6, rir: 2, hitTop: false, setsDone: 1, partial: true, sets: [{ load: 45, reps: 6, rir: 2 }] }
      ]
    }
  })));
  await page.reload();
  await page.locator(".liftrow").first().click();
  await expect(page.locator("#prevLine")).toContainText("Prev (partial): 45×6");
  await expect(page.locator("#prevLine")).not.toContainText("50×6");
  /* the suggestion still reads the last COMPLETED session (v386) */
  await expect(page.locator("#suggestText")).toContainText("keep 50");
  expect(errors, "no console errors").toEqual([]);
});

/* v388: banking every lift partially is performed work, but the week strip
   must not call the day done. One completed lift among seven partials is
   still a partial day; Progress counts no completed week day. */
/* v389: a stale second tab must not overwrite the fresher tab's logged set.
   Page B opens first (clean); page A logs a set; B's next commit is refused
   with the honest stale message and A's set survives in storage. Pre-fix B
   silently overwrote A. */
test("a stale second tab cannot overwrite a fresher tab's set (v389)", async ({ browser }) => {
  const ctx = await browser.newContext();
  const errors = [];
  const mk = async () => {
    const p = await ctx.newPage();
    p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    p.on("pageerror", (e) => errors.push(String(e)));
    await p.clock.install({ time: new Date("2026-11-06T10:00:00") }); // Friday
    return p;
  };
  const stale = await mk();
  await stale.goto(url);
  await stale.evaluate(() => localStorage.clear());
  await stale.reload(); // B boots empty; its stamp is the empty payload's

  const fresh = await mk();
  await fresh.goto(url);
  await fresh.reload();
  /* A logs one set on the first lift and flushes it */
  await fresh.locator(".liftrow").first().click();
  await fresh.locator("#doneBtn").click();
  await fresh.waitForTimeout(50);
  await fresh.evaluate(() => window.dispatchEvent(new Event("pagehide")));

  /* B was clean at A's storage event: it adopted A's data in place... */
  await stale.waitForTimeout(300);
  /* ...so B logging now writes legitimately on top of A's payload — A's set
     is in B's adopted state and survives either way. */
  await stale.locator(".liftrow").nth(1).click();
  await stale.locator("#doneBtn").click();
  await stale.waitForTimeout(300);
  const afterAdopt = await fresh.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")));
  expect(afterAdopt.state["fri:0"] && afterAdopt.state["fri:0"].done, "A's set survives through adoption").toBe(1);

  /* A BUSY stale tab: C opens before D writes, starts a rest (not clean),
     so the storage event does nothing; C's next commit must refuse with the
     honest stale message instead of clobbering D. */
  const busy = await mk();
  await busy.goto(url);
  await busy.reload();
  await busy.locator(".liftrow").first().click();
  await busy.locator("#doneBtn").click(); // rest starts — page is busy
  await busy.waitForTimeout(50);
  const writer = await mk();
  await writer.goto(url);
  await writer.reload();
  await writer.locator(".liftrow").nth(2).click();
  await writer.locator("#doneBtn").click();
  await writer.waitForTimeout(50);
  await writer.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  /* Each page installs its own frozen clock, so wall-clock stamps do not
     order across pages in the harness (they do on a real device). Force the
     ordering the guard reads: D's stored write is newer than C's. */
  await busy.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem("gym-tool-v2"));
    raw.savedAt = Date.now() + 60000;
    localStorage.setItem("gym-tool-v2", JSON.stringify(raw));
  });
  await busy.waitForTimeout(300);
  /* C ends its rest and taps the load stepper — a definite commit through
     the guarded persist path (rest-advance alone does not re-persist). */
  await busy.locator("#skipRest").click();
  await busy.waitForTimeout(200);
  await busy.locator("#loadUp").click();
  await busy.waitForTimeout(400);

  const saved = await fresh.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")));
  expect(saved.state["fri:2"] && saved.state["fri:2"].done, "D's set survives C's stale commit").toBe(1);
  await expect(busy.locator("#saveBar")).toBeVisible();
  await expect(busy.locator("#saveBarText")).toContainText("Another tab saved newer data");
  await ctx.close();
  expect(errors, "no console errors").toEqual([]);
});

/* v392: the in-place reload rebuilt the day cluster and lift list, so any
   focused control was destroyed and focus fell to <body> (v213/v215/v216
   family). A clean tab adopting another tab's write must land focus on a
   visible control — the rebuilt day tab for the reloaded day. */
test("an auto-reload keeps keyboard focus on a visible control (v392)", async ({ browser }) => {
  const ctx = await browser.newContext();
  const errors = [];
  const mk = async () => {
    const p = await ctx.newPage();
    p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    p.on("pageerror", (e) => errors.push(String(e)));
    await p.clock.install({ time: new Date("2026-11-06T10:00:00") }); // Friday
    return p;
  };
  const stale = await mk();
  await stale.goto(url);
  await stale.evaluate(() => localStorage.clear());
  await stale.reload(); // B boots empty
  await stale.locator('.daytab[data-day="fri"]').focus();
  expect(await stale.evaluate(() => document.activeElement && document.activeElement.getAttribute("data-day")),
    "setup: B focus starts on its day tab").toBe("fri");

  const fresh = await mk();
  await fresh.goto(url);
  await fresh.reload();
  await fresh.locator(".liftrow").first().click();
  await fresh.locator("#doneBtn").click();
  await fresh.waitForTimeout(50);
  await fresh.evaluate(() => window.dispatchEvent(new Event("pagehide")));

  /* B was clean: it adopts A's write in place. Focus must land on a visible
     control (the rebuilt day tab), not <body>. */
  await stale.waitForTimeout(300);
  expect(await stale.evaluate(() => document.activeElement && document.activeElement.tagName),
    "auto-reload leaves focus on a real element").not.toBe("BODY");
  expect(await stale.evaluate(() => document.activeElement && document.activeElement.getAttribute("data-day")),
    "focus lands on the rebuilt day tab").toBe("fri");
  await expect(stale.locator('.daytab[data-day="fri"]')).toBeFocused();
  await ctx.close();
  expect(errors, "no console errors").toEqual([]);
});

/* v392: the Reload button path is the same choke point — tapping Reload
   hides the just-activated button, so focus must land the same way. */
test("the Reload button keeps keyboard focus off <body> (v392)", async ({ browser }) => {
  const ctx = await browser.newContext();
  const errors = [];
  const mk = async () => {
    const p = await ctx.newPage();
    p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    p.on("pageerror", (e) => errors.push(String(e)));
    await p.clock.install({ time: new Date("2026-11-06T10:00:00") }); // Friday
    return p;
  };
  const busy = await mk();
  await busy.goto(url);
  await busy.reload();
  await busy.locator(".liftrow").first().click();
  await busy.locator("#doneBtn").click(); // rest starts — page is busy
  await busy.waitForTimeout(50);
  /* Force storage newer than C's stamp (harness clocks are per-page). */
  await busy.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem("gym-tool-v2"));
    raw.savedAt = Date.now() + 60000;
    localStorage.setItem("gym-tool-v2", JSON.stringify(raw));
  });
  await busy.waitForTimeout(300);
  await busy.locator("#skipRest").click();
  await busy.waitForTimeout(200);
  await busy.locator("#loadUp").click(); // refused — honest stale bar
  await busy.waitForTimeout(400);
  await expect(busy.locator("#saveBar")).toBeVisible();
  await expect(busy.locator("#saveBarText")).toContainText("Another tab saved newer data");
  await busy.locator("#saveBarAction").focus();
  await busy.keyboard.press("Enter");
  await busy.waitForTimeout(300);
  expect(await busy.evaluate(() => document.activeElement && document.activeElement.tagName),
    "Reload leaves focus on a real element").not.toBe("BODY");
  expect(await busy.evaluate(() => document.activeElement && document.activeElement.getAttribute("data-day")),
    "focus lands on the rebuilt day tab").toBe("fri");
  await ctx.close();
  expect(errors, "no console errors").toEqual([]);
});

/* v397: the v389 clean-check did not cover a direct `.vin` edit — typing in
   a load/reps input sets no saveDirty and no editSet, so a clean-looking tab
   auto-reloaded mid-type, orphaning the input (its apply closes over the
   pre-reload record). The clean-check now requires !editingValue: B does not
   reload, and its typed value gets the honest stale refusal at commit. */
test("a tab typing a direct edit does not auto-reload (v397)", async ({ browser }) => {
  const ctx = await browser.newContext();
  const errors = [];
  const mk = async () => {
    const p = await ctx.newPage();
    p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    p.on("pageerror", (e) => errors.push(String(e)));
    await p.clock.install({ time: new Date("2026-11-06T10:00:00") }); // Friday
    return p;
  };
  const editor = await mk();
  await editor.goto(url);
  await editor.evaluate(() => localStorage.clear());
  await editor.reload(); // B boots empty
  await editor.locator(".liftrow").first().click();
  /* open the load direct-edit and type — NOT committed */
  await editor.locator("#loadVal").locator("..").focus();
  await editor.keyboard.press("Enter");
  await expect(editor.locator(".vin")).toBeVisible();
  await editor.locator(".vin").fill("123");
  const stampBefore = await editor.evaluate(() =>
    JSON.parse(localStorage.getItem("gym-tool-v2") || "{}").savedAt || 0);

  const writer = await mk();
  await writer.goto(url);
  await writer.reload();
  await writer.locator(".liftrow").nth(1).click();
  await writer.locator("#doneBtn").click();
  await writer.waitForTimeout(50);
  await writer.evaluate(() => window.dispatchEvent(new Event("pagehide"))); // flush A's newer write
  /* Harness clocks are per-page (v389 tests): force A's stamp newer than B's. */
  await editor.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem("gym-tool-v2"));
    raw.savedAt = Date.now() + 60000;
    localStorage.setItem("gym-tool-v2", JSON.stringify(raw));
  });
  await editor.waitForTimeout(400);

  /* B must NOT have reloaded: the input survives visible with the typed value,
     still focused, still in the lift view — and B's load did not change. */
  await expect(editor.locator(".vin")).toBeVisible();
  await expect(editor.locator(".vin")).toHaveValue("123");
  await expect(editor.locator(".vin")).toBeFocused();
  expect(await editor.evaluate(() => document.querySelector("#loadVal").textContent),
    "B's payload untouched: still the program load, not A's write").toBe("60");
  const stampAfter = await editor.evaluate(() =>
    JSON.parse(localStorage.getItem("gym-tool-v2") || "{}").savedAt || 0);
  expect(stampAfter, "the newer write is in storage, unadopted").toBeGreaterThan(stampBefore);

  /* committing the typed value meets the honest stale refusal (v389), and
     A's set survives in storage. */
  await editor.keyboard.press("Enter");
  await editor.waitForTimeout(400);
  await expect(editor.locator("#saveBar")).toBeVisible();
  await expect(editor.locator("#saveBarText")).toContainText("Another tab saved newer data");
  const saved = await editor.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")));
  expect(saved.state["fri:1"] && saved.state["fri:1"].done, "A's set survives B's stale commit").toBe(1);
  await ctx.close();
  expect(errors, "no console errors").toEqual([]);
});

test("an all-partial Friday reads partly logged, not done (v388)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.clock.install({ time: new Date("2026-11-06T10:00:00") }); // Friday
  await page.goto(url);
  await page.evaluate(() => {
    const liftHistory = {};
    for (let i = 0; i < 8; i++) {
      liftHistory["fri:" + i] = [{
        date: "2026-11-06", load: 50, reps: 6, rir: 2,
        hitTop: false, setsDone: 1, partial: true,
        sets: [{ load: 50, reps: 6, rir: 2 }]
      }];
    }
    liftHistory["fri:0"] = [{
      date: "2026-11-06", load: 50, reps: 6, rir: 2,
      hitTop: false, setsDone: 3,
      sets: [
        { load: 50, reps: 6, rir: 2 },
        { load: 50, reps: 6, rir: 2 },
        { load: 50, reps: 6, rir: 2 }
      ]
    }];
    localStorage.setItem("gym-tool-v2", JSON.stringify({
      v: 5, cur: "fri", idx: 0, split: "3", state: {}, liftHistory, sessionLog: []
    }));
  });
  await page.reload();
  await expect(page.locator(".daytab[data-day='fri']")).toHaveClass(/partial/);
  await expect(page.locator(".daytab[data-day='fri']")).not.toHaveClass(/done/);
  await expect(page.locator(".daytab[data-day='fri']")).toHaveAttribute("aria-label", /partly logged/);
  await expect(page.locator("#dayWeekSummary")).toContainText("Fri partly logged");
  await page.locator("#progressBtn").click();
  await expect(page.locator("#pDays")).toHaveText("0/3");
  expect(errors, "no console errors").toEqual([]);
});

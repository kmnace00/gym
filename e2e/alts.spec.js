/* N14: Swap opens a chooser of the lift's alternates; each alternate keeps
   its own load (today's memory, then its last banked session). */
const { test, expect } = require("@playwright/test");
const path = require("path");

const url = "file://" + path.resolve(__dirname, "..", "index.html");

/* N14 is Friday-anchored (alternate loads are seeded against today's day);
   pin a Friday clock so the spec is deterministic on any run day. */
test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-06T10:00:00") });
});

async function openFirstLift(page) {
  await page.goto(url);
  await page.locator(".liftrow").first().click();
  await expect(page.locator("#exName")).toHaveText("Smith squat");
}

test("the chooser lists the alternates; each keeps its own load", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await openFirstLift(page);

  // Swap opens the chooser instead of swapping outright
  await page.locator("#swapBtn").click();
  await expect(page.locator("#swapChoices")).toBeVisible();
  await expect(page.locator(".swapchoice")).toHaveCount(4); // 3 alternates + Cancel
  await expect(page.locator("#exName")).toHaveText("Smith squat"); // not swapped yet

  // Cancel backs out cleanly
  await page.locator(".swapchoice.cancel").click();
  await expect(page.locator("#swapChoices")).toBeHidden();

  // choose the barbell, step its load up to 10
  await page.locator("#swapBtn").click();
  await page.locator(".swapchoice", { hasText: "Barbell back squat" }).click();
  await expect(page.locator("#exName")).toHaveText("Barbell back squat");
  await expect(page.locator("#swapChoices")).toBeHidden();
  for (let i = 0; i < 4; i++) await page.locator("#loadUp").click();
  await expect(page.locator("#loadVal")).toHaveText("10");

  // a different alternate starts fresh — the barbell's 10 does not carry over
  await page.locator("#swapBtn").click(); // undo
  await page.locator("#swapBtn").click(); // chooser again
  await page.locator(".swapchoice", { hasText: "Leg press" }).click();
  await expect(page.locator("#exName")).toHaveText("Leg press");
  await expect(page.locator("#loadVal")).toHaveText("light");

  // the stepper fast path (updateLiftReadouts) shows the same word at 0
  await page.locator("#loadUp").click();
  await expect(page.locator("#loadVal")).toHaveText("2.5");
  await page.locator("#loadDown").click();
  await expect(page.locator("#loadVal")).toHaveText("light");

  // back to the barbell: its own 10 is remembered
  await page.locator("#swapBtn").click(); // undo
  await page.locator("#swapBtn").click(); // chooser again
  await page.locator(".swapchoice", { hasText: "Barbell back squat" }).click();
  await expect(page.locator("#loadVal")).toHaveText("10");

  expect(errors).toEqual([]);
});

test("navigating away mid-edit on a swapped lift never writes the alternate load into the original lift", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url);
  await page.evaluate(() => localStorage.setItem("gym-tool-v2", JSON.stringify({
    v: 5, cur: "fri", idx: 0, bodyweight: 165, bodyweightSet: false,
    state: { "fri:0": { done: 2, load: 60, reps: 6, rir: 2, swapAlt: "Barbell back squat", swapLoad: 10,
      sets: [{ load: 10, reps: 6, rir: 2 }, { load: 10, reps: 6, rir: 2 }] } },
    liftHistory: {}, sessionLog: []
  })));
  await page.reload();
  await page.locator(".liftrow").first().click();
  await expect(page.locator("#exName")).toHaveText("Barbell back squat");
  await expect(page.locator("#loadVal")).toHaveText("10");

  /* enter the inline edit on the first done set: startEdit snapshots the
     working load (swapLoad 10), then navigating back runs resetEdit() which
     must restore it into swapLoad, not the original lift's `load` field. */
  await page.locator("[data-set='0']").click();
  await page.locator("#backBtn").click();

  const st = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")).state["fri:0"]);
  expect(st.load, "the original lift's load is untouched by the edit").toBe(60);
  expect(st.swapLoad, "the alternate's load survives the restore").toBe(10);

  expect(errors).toEqual([]);
});

test("the day overview shows a swapped lift's working load, not the original's", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url);
  await page.evaluate(() => localStorage.setItem("gym-tool-v2", JSON.stringify({
    v: 5, cur: "fri", idx: 0, bodyweight: 165, bodyweightSet: false,
    state: { "fri:0": { done: 2, load: 60, reps: 6, rir: 2, swapAlt: "Barbell back squat", swapLoad: 10,
      sets: [{ load: 10, reps: 6, rir: 2 }, { load: 10, reps: 6, rir: 2 }] } },
    liftHistory: {}, sessionLog: []
  })));
  await page.reload();
  // lift 0's day-overview row must report the ALTERNATE's 10, not "Load 60 lb".
  const meta = page.locator(".liftrow").first().locator(".liftmeta");
  await expect(meta).toContainText("Load 10 lb");
  await expect(meta).not.toContainText("Load 60 lb");
  expect(errors).toEqual([]);
});

test("the set log shows the alternate's working load on a swapped lift", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url);
  await page.evaluate(() => localStorage.setItem("gym-tool-v2", JSON.stringify({
    v: 5, cur: "fri", idx: 0, bodyweight: 165, bodyweightSet: false,
    state: { "fri:0": { done: 0, load: 60, reps: 6, rir: 2, swapAlt: "Leg press", swapLoad: 180, sets: [] } },
    liftHistory: {}, sessionLog: []
  })));
  await page.reload();
  await page.locator(".liftrow").first().click();

  // the big readout and the set row must agree: both name the alternate's 180,
  // never the original Smith squat's dormant 60.
  await expect(page.locator("#loadVal")).toHaveText("180");
  await expect(page.locator("#setLog .setrow.now .sr")).toHaveText("180 × 6");
  await expect(page.locator("#setLog .setrow.now .sr")).not.toContainText("60");
  expect(errors).toEqual([]);
});

test("the rest screen names a swapped next lift by its alternate (v164)", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url);
  await page.evaluate(() => {
    const day = Gym.todayDay();
    const state = {};
    /* lift 0 (Smith squat) nearly done; lift 1 (Smith incline press) swapped to
       the Barbell incline press alternate at 120 lb. */
    state[day + ":0"] = { done: 2, load: 60, reps: 6, rir: 2, sets: [] };
    state[day + ":1"] = { done: 0, load: 50, reps: 6, rir: 2, swapAlt: "Barbell incline press", swapLoad: 120,
      sets: [] };
    localStorage.setItem("gym-tool-v2", JSON.stringify({
      v: 5, cur: day, idx: 0, bodyweight: 165, bodyweightSet: false, state,
      sessionLog: [], liftHistory: {},
      active: { id: "ses_swapnext", date: "", day: day, startedAt: Date.now() - 600000, endedAt: null, accSec: 600, runningSince: null, status: "active" }
    }));
  });
  await page.reload();

  // finish lift 0's last set -> inter-lift rest
  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click();
  await expect(page.locator("#timerBar")).toHaveClass(/active/);

  // rest screen must name the ALTERNATE and its plain load, not the original lift
  await expect(page.locator("#restNext")).toContainText("Up next — Barbell incline press");
  await expect(page.locator("#restNext")).toContainText("Load 120");
  await expect(page.locator("#restNext")).not.toContainText("Smith incline press");
  await expect(page.locator("#restPrepName")).toHaveText("Next — Barbell incline press, Set 1 of 3");
  await expect(page.locator("#restPrepLoad")).toHaveText("120 lb");

  expect(errors).toEqual([]);
});

test("the lift view's Next line shows start light for a swapped 0-load next lift (v170)", async ({ page }) => {
  /* When lift idx+1 is swapped with no working load yet (workingLoad 0), the
     lift-view "Next:" preview must say "start light" — matching the rest screen
     ("· start light") and the rest-prep card ("light"), not silently omit it. */
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url);
  await page.evaluate(() => {
    const day = Gym.todayDay();
    const state = {};
    state[day + ":0"] = { done: 2, load: 60, reps: 6, rir: 2, sets: [] }; // one set left
    state[day + ":1"] = { done: 0, load: 50, reps: 6, rir: 2, swapAlt: "Barbell incline press", swapLoad: 0, sets: [] };
    localStorage.setItem("gym-tool-v2", JSON.stringify({
      v: 5, cur: day, idx: 0, bodyweight: 165, bodyweightSet: false, state,
      sessionLog: [], liftHistory: {}
    }));
  });
  await page.reload();
  await page.locator(".liftrow").first().click();
  await expect(page.locator("#exName")).not.toHaveText("");
  await expect(page.locator("#nextLine")).toContainText("Next: Barbell incline press");
  await expect(page.locator("#nextLine")).toContainText("start light");
  expect(errors).toEqual([]);
});

test("a swapped-in machine on an assisted lift is valued at its real weight", async ({ page }) => {
  /* Friday lift 7 is the Assisted dip (assist:true). Swapped to the plain
     "Close-grip bench press" alternate at 135 lb, its 3 done sets must sum as
     plain external weight (135×6×3 = 2430 → "2.4k lb"), NOT bodyweight-minus-help
     ((165−135)×6×3 = 540 → "540 lb") the ORIGINAL's assist rule would apply. */
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url);
  await page.evaluate(() => {
    const day = Gym.todayDay();
    const state = {};
    state[day + ":7"] = { done: 3, load: 45, reps: 6, rir: 2,
      swapAlt: "Close-grip bench press", swapLoad: 135,
      sets: [{ load: 135, reps: 6, rir: 2 }, { load: 135, reps: 6, rir: 2 }, { load: 135, reps: 6, rir: 2 }] };
    localStorage.setItem("gym-tool-v2", JSON.stringify({
      v: 5, cur: day, idx: 0, bodyweight: 165, bodyweightSet: false, state,
      sessionLog: [], liftHistory: {},
      active: { id: "ses_swapval", date: "", day: day, startedAt: Date.now() - 600000, endedAt: null, accSec: 600, runningSince: null, status: "active" }
    }));
  });
  await page.reload();
  await page.locator("#finishBtn").click();
  await expect(page.locator("#summary")).toBeVisible();
  await expect(page.locator("#sumVol")).toHaveText("2.4k lb"); // 135×6×3, plain load
  expect(errors).toEqual([]);
});

test("the New PR hint values a swapped-in machine at its real load, not the original's assist rule", async ({ page }) => {
  /* Same slice as v148 but on the LIVE doneBtn PR path, which v148 missed:
     the hint's est. 1RM for a swapped assisted lift must value the alternate's
     135 lb as PLAIN load (135×1.2 = 162), not as bodyweight-minus-help
     ((165−135)×1.2 = 36). Friday dip's prior assisted session was 45 lb help
     → (165−45)×1.2 = 144, so 162 is a real gain that fires "New PR"; the assist
     mis-value 36 is BELOW 144 and would never fire. */
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 390, height: 667 });
  await page.clock.install({ time: new Date("2026-11-06T10:00:00") }); // a Friday
  await page.goto(url);
  await page.evaluate(() => {
    const state = {};
    state["fri:7"] = { done: 0, load: 45, reps: 6, rir: 2, swapAlt: "Close-grip bench press", swapLoad: 135 };
    localStorage.setItem("gym-tool-v2", JSON.stringify({
      v: 5, cur: "fri", idx: 0, bodyweight: 165, bodyweightSet: false, state,
      sessionLog: [],
      liftHistory: { "fri:7": [{ date: "2026-10-30", load: 45, reps: 6, rir: 2, setsDone: 3, assist: true }] },
      active: { id: "ses_prswap", date: "2026-11-06", day: "fri", startedAt: Date.now() - 600000, endedAt: null, accSec: 600, runningSince: null, status: "active" }
    }));
  });
  await page.reload();
  await page.locator(".liftrow").nth(7).click(); // open fri:7 (the assisted dip)
  await page.locator("#doneBtn").click();
  await page.locator("#skipRest").click(); // end rest, back to the lift
  const hint = await page.locator("#hint").textContent();
  expect(hint).toContain("New PR");
  expect(hint).toContain("135 × 6"); // plain load label, not "help 135"
  expect(hint).toContain("est. 1RM 162"); // 135×1.2, NOT (165−135)×1.2=36
  expect(errors).toEqual([]);
});

test("a completed SWAPPED session is not counted as 'this session' for the original's reads", async ({ page }) => {
  /* priorEntries() drops the newest history entry when the current lift is
     complete — but only when that entry IS today's session. A swap doesn't feed
     progression, so today's swapped entry is filtered out BEFORE the skip, and
     the old code still dropped the newest real prior session, making the read
     use a session TWO back. Seed two consecutive qualifying sessions (50×8@2)
     then a today swap-complete; the swap-aware Prev must still read today's
     swap entry, and the swapped lift must NOT offer the original lift's nudge
     (v153 regression read two sessions back; B6-07 hides the nudge while swapped). */
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install({ time: new Date("2026-11-06T10:00:00") }); // a Friday
  await page.goto(url);
  await page.evaluate(() => {
    const priors = (date) => ({
      date, load: 50, reps: 8, rir: 2, hitTop: true, setsDone: 3,
      sets: [{ load: 50, reps: 8, rir: 2 }, { load: 50, reps: 8, rir: 2 }, { load: 50, reps: 8, rir: 2 }]
    });
    localStorage.setItem("gym-tool-v2", JSON.stringify({
      v: 5, cur: "fri", idx: 0, bodyweight: 165, bodyweightSet: false,
      state: { "fri:0": { done: 3, load: 60, reps: 6, rir: 2,
        swapAlt: "Barbell back squat", swapLoad: 50,
        sets: [{ load: 50, reps: 6, rir: 2 }, { load: 50, reps: 6, rir: 2 }, { load: 50, reps: 6, rir: 2 }] } },
      liftHistory: {
        "fri:0": [
          priors("2026-10-23"),
          priors("2026-10-30"),
          { date: "2026-11-06", swap: "Barbell back squat", load: 50, reps: 6, rir: 2, setsDone: 3,
            sets: [{ load: 50, reps: 6, rir: 2 }, { load: 50, reps: 6, rir: 2 }, { load: 50, reps: 6, rir: 2 }] }
        ]
      },
      sessionLog: [],
      active: { id: "ses_perswap", date: "2026-11-06", day: "fri", startedAt: Date.now() - 600000, endedAt: null, accSec: 600, runningSince: null, status: "active" }
    }));
  });
  await page.reload();
  await page.locator(".liftrow").first().click(); // open fri:0, the swapped Smith squat
  await expect(page.locator("#exName")).toHaveText("Barbell back squat"); // swapped
  await expect(page.locator("#loadVal")).toHaveText("50");
  // Prev reads the newest RAW entry (today's swap) — the swap-aware read (B6-07).
  await expect(page.locator("#prevLine")).toHaveText("Prev (swap): Barbell back squat 50×6");
  // ...while the original lift's next-load nudge is hidden (the alternate's load
  // lives in swapLoad, and Apply would write a dormant field).
  await expect(page.locator("#suggestLine")).toBeHidden();
  await expect(page.locator("#applyLoad")).toBeHidden();
  expect(errors).toEqual([]);
});

test("a swapped descending session banks the HEAVIER set as the representative top", async ({ page }) => {
  /* bankLift picks the representative top set with the ORIGINAL lift's metric,
     but a swapped assisted lift's sets carry the ALTERNATE's plain load, so an
     assist metric (bodyweight−help) inverts the pick and crowns the LIGHTER of
     a descending run. Under the shared liftValuation rule (plain load while
     swapped), 135 must win over 125. Friday lift 7 is the Assisted dip. */
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install({ time: new Date("2026-11-06T10:00:00") }); // a Friday
  await page.goto(url);
  await page.evaluate(() => {
    const s2 = (ld) => ({ load: ld, reps: 6, rir: 2 });
    localStorage.setItem("gym-tool-v2", JSON.stringify({
      v: 5, cur: "fri", idx: 0, bodyweight: 165, bodyweightSet: false,
      state: { "fri:7": { done: 2, load: 45, reps: 6, rir: 2,
        swapAlt: "Close-grip bench press", swapLoad: 125,
        sets: [s2(135), s2(135)] } },
      liftHistory: {}, sessionLog: [],
      active: { id: "ses_topswap", date: "2026-11-06", day: "fri", startedAt: Date.now() - 600000, endedAt: null, accSec: 600, runningSince: null, status: "active" }
    }));
  });
  await page.reload();
  await page.locator(".liftrow").nth(7).click(); // open fri:7, the swapped dip
  await page.locator("#doneBtn").click(); // 3rd set at the working 125 → bank [135,135,125]
  await page.locator("#skipRest").click(); // end rest, back to the lift
  const entry = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2"))
    .liftHistory["fri:7"].slice(-1)[0]);
  expect(entry.load, "the heavier swapped set banks as the representative top").toBe(135);
  expect(entry.reps).toBe(6);
  expect(errors).toEqual([]);
});

test("a swapped lift points to an alternate, so the original's suggestion line is hidden", async ({ page }) => {
  /* B6-07: the suggestion is the ORIGINAL lift's next load. While swapped the
     alternate's load lives in swapLoad/swapLoads, so the original's nudge and
     its Apply button are noise — hide both. Seed fri:0 swapped AND with a prior
     history that WOULD draw a suggestion; pre-fix the line shows (fails), post-fix
     it is hidden (discriminating). */
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url);
  await page.evaluate(() => localStorage.setItem("gym-tool-v2", JSON.stringify({
    v: 5, cur: "fri", idx: 0, bodyweight: 165, bodyweightSet: false,
    state: { "fri:0": { done: 1, load: 60, reps: 6, rir: 2,
      swapAlt: "Leg press", swapLoad: 50,
      sets: [{ load: 50, reps: 6, rir: 2 }] } },
    liftHistory: { "fri:0": [{ date: "2026-10-30", load: 50, reps: 6, rir: 2, hitTop: false, setsDone: 3 }] },
    sessionLog: []
  })));
  await page.reload();
  await page.locator(".liftrow").first().click(); // open fri:0, swapped
  await expect(page.locator("#exName")).toHaveText("Leg press");
  await expect(page.locator("#suggestLine")).toBeHidden();
  await expect(page.locator("#applyLoad")).toBeHidden();
  expect(errors).toEqual([]);
});

test("a non-swapped lift with history keeps its suggestion line and Apply button", async ({ page }) => {
  /* Sanity guard for B6-07: the hide must ONLY fire while swapped. A plain,
     unswapped lift whose last two sessions qualified still shows the "hit top
     twice → try 52.5" nudge with an ENABLED Apply (so applyBtn is visible). */
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url);
  await page.evaluate(() => {
    const priors = (date) => ({ date, load: 50, reps: 8, rir: 2, hitTop: true, setsDone: 3 });
    localStorage.setItem("gym-tool-v2", JSON.stringify({
      v: 5, cur: "fri", idx: 0, bodyweight: 165, bodyweightSet: false,
      state: { "fri:0": { done: 1, load: 60, reps: 6, rir: 2, sets: [{ load: 60, reps: 6, rir: 2 }] } },
      liftHistory: { "fri:0": [priors("2026-10-23"), priors("2026-10-30")] },
      sessionLog: []
    }));
  });
  await page.reload();
  await page.locator(".liftrow").first().click(); // open fri:0, NOT swapped
  await expect(page.locator("#exName")).toHaveText("Smith squat");
  await expect(page.locator("#suggestLine")).toBeVisible();
  await expect(page.locator("#applyLoad")).toBeVisible();
  expect(errors).toEqual([]);
});

test("an alternate with a banked session starts from that session's load", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url);
  await page.evaluate(() => localStorage.setItem("gym-tool-v2", JSON.stringify({
    v: 5, cur: "fri", idx: 0, state: {},
    liftHistory: {
      "fri:0": [{
        date: "2026-11-06", load: 180, reps: 6, rir: 2, hitTop: false, setsDone: 3,
        swap: "Leg press",
        sets: [{ load: 180, reps: 6, rir: 2 }, { load: 180, reps: 6, rir: 2 }, { load: 180, reps: 5, rir: 1 }]
      }]
    }
  })));
  await page.reload();
  await openFirstLift(page);

  await page.locator("#swapBtn").click();
  await page.locator(".swapchoice", { hasText: "Leg press" }).click();
  await expect(page.locator("#exName")).toHaveText("Leg press");
  await expect(page.locator("#loadVal")).toHaveText("180");
});

test("Plan today skips a swapped lift — no dormant load, no phantom count (v412)", async ({ page }) => {
  /* The Plan handler pre-filled s.load for a swapped lift from the ORIGINAL
     lift's history: dormant while swapAlt is set (day row + lift view show
     swapLoad), yet counted in planMsg ("Planned +2" for ONE visible change)
     and resurfaced on un-swap. Post-fix the swapped lift is neither planned
     nor counted — mirroring renderSuggest's B6-07 hide (app.js:519). Both
     lifts carry two qualifying sessions (50x8 @2, top 6+2) so planFor says
     "up" (52.5) for each; fri:0 is swapped at its default 60 with swapLoad 10. */
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url);
  await page.evaluate(() => {
    const prior = (date) => ({ date, load: 50, reps: 8, rir: 2, hitTop: true, setsDone: 3,
      sets: [{ load: 50, reps: 8, rir: 2 }, { load: 50, reps: 8, rir: 2 }, { load: 50, reps: 8, rir: 2 }] });
    localStorage.setItem("gym-tool-v2", JSON.stringify({
      v: 5, cur: "fri", idx: 0, bodyweight: 165, bodyweightSet: false,
      state: {
        "fri:0": { done: 0, load: 60, reps: 6, rir: 2, swapAlt: "Barbell back squat", swapLoad: 10, sets: [] },
        "fri:1": { done: 0, load: 50, reps: 6, rir: 2, sets: [] }
      },
      liftHistory: {
        "fri:0": [prior("2026-10-23"), prior("2026-10-30")],
        "fri:1": [prior("2026-10-23"), prior("2026-10-30")]
      },
      sessionLog: []
    }));
  });
  await page.reload();
  await expect(page.locator(".liftrow").first().locator(".liftmeta")).toContainText("Load 10 lb");

  await page.locator("#planBtn").click();
  // (a) only the unswapped lift counts: +1, not +2
  await expect(page.locator("#daySummary")).toContainText("Planned +1");
  await expect(page.locator("#daySummary")).not.toContainText("Planned +2");
  // (b) the swapped lift is untouched (load still default, swapLoad still 10);
  //     the unswapped lift took its planned 52.5
  let st = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")).state);
  expect(st["fri:0"].load, "swapped lift's dormant load stays at the default").toBe(60);
  expect(st["fri:0"].swapLoad, "the alternate's load is untouched").toBe(10);
  expect(st["fri:0"].swapAlt).toBe("Barbell back squat");
  expect(st["fri:1"].load, "the unswapped lift takes its planned load").toBe(52.5);

  // (c) un-swap exposes the default (no planned value resurfaces), and a
  //     fresh Plan then applies to it (fri:1 is manual now — its 52.5 wins).
  await page.locator(".liftrow").first().click();
  await expect(page.locator("#exName")).toHaveText("Barbell back squat");
  await page.locator("#swapBtn").click(); // undo the swap
  await expect(page.locator("#exName")).toHaveText("Smith squat");
  await expect(page.locator("#loadVal")).toHaveText("60");
  await page.locator("#backBtn").click();
  await page.locator("#planBtn").click();
  st = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")).state);
  expect(st["fri:0"].load, "un-swapped then re-Planned: the plan now applies").toBe(52.5);
  expect(errors).toEqual([]);
});

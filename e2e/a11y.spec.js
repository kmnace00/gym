/* Accessibility gate: 44px touch targets where the one-screen layout can
   absorb them, keyboard order on the rest screen, and hidden controls stay
   unreachable. The no-scroll invariant is asserted in the same pass.       */
const { test, expect } = require("@playwright/test");
const path = require("path");

const url = "file://" + path.resolve(__dirname, "..", "index.html");
const sizes = [{ width: 390, height: 667 }, { width: 390, height: 844 }];

async function seed(page, obj) {
  await page.goto(url);
  await page.evaluate((o) => localStorage.setItem("gym-tool-v2", JSON.stringify(o)), obj);
  await page.reload();
}

async function noOverflow(page) {
  const ok = await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1);
  expect(ok, "page must not scroll").toBe(true);
}

async function boxAtLeast(locator, minW, minH) {
  const box = await locator.boundingBox();
  expect(box, "control must be visible").not.toBeNull();
  expect(box.width >= minW, `control width ${Math.round(box.width)} must be >= ${minW}`).toBe(true);
  expect(box.height >= minH, `control height ${Math.round(box.height)} must be >= ${minH}`).toBe(true);
}

for (const size of sizes) {
  test.describe(`accessibility viewport 390x${size.height}`, () => {
    test.use({ viewport: size });

    test("lift arrows, set actions, apply, backup dismiss, steppers, and set rows meet 44px", async ({ page }) => {
      const errors = [];
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      page.on("pageerror", (e) => errors.push(String(e)));

      await seed(page, {
        v: 2,
        cur: "fri",
        idx: 0,
        state: {
          "fri:0": { done: 0, load: 55, reps: 6, rir: 2, topHits: 0, lastRir: null, sets: [] }
        },
        liftHistory: {
          "fri:0": [
            { date: "2026-10-01", load: 50, reps: 8, rir: 2, hitTop: true, setsDone: 3 },
            { date: "2026-10-08", load: 52.5, reps: 8, rir: 2, hitTop: true, setsDone: 3 }
          ]
        }
      });

      await expect(page.locator("#backupBar")).toBeVisible();
      await noOverflow(page);
      await boxAtLeast(page.locator(".bbdismiss"), 44, 44);

      await page.locator(".liftrow").first().click();
      await expect(page.locator("#exName")).toBeVisible();
      await noOverflow(page);

      await boxAtLeast(page.locator("#prevLift"), 44, 44);
      await boxAtLeast(page.locator("#nextLift"), 44, 44);

      await expect(page.locator("#trendToggle")).toBeVisible();
      await boxAtLeast(page.locator("#trendToggle"), 44, 44);
      await boxAtLeast(page.locator("#undoSetBtn"), 44, 44);
      await boxAtLeast(page.locator("#resetLiftBtn"), 44, 44);

      await expect(page.locator("#setLog .setrow").first()).toBeVisible();
      await boxAtLeast(page.locator("#setLog .setrow").first(), 44, 44);

      await expect(page.locator("#suggestLine")).toBeVisible();
      await expect(page.locator("#applyLoad")).toBeVisible();
      await boxAtLeast(page.locator("#applyLoad"), 44, 44);

      await boxAtLeast(page.locator("#loadDown"), 44, 44);
      await boxAtLeast(page.locator("#repUp"), 44, 44);

      await page.locator("#doneBtn").click();
      await expect(page.locator("#timerBar")).toHaveClass(/active/);
      await noOverflow(page);

      await page.locator("#detailsBtn").click();
      await noOverflow(page);
      // N11: a running rest peek is quiet — the rest card is the working
      // surface and the editor waits for GO (or for a set edit). The set log
      // stays as the reference, and the rest controls keep their 44px targets.
      await expect(page.locator("#setLog")).toBeVisible();
      await expect(page.locator("#exName")).toBeHidden();
      await expect(page.locator("#doneBtn")).toBeHidden();

      await boxAtLeast(page.locator("#plus15"), 44, 44);
      await boxAtLeast(page.locator("#pauseRest"), 44, 44);
      await boxAtLeast(page.locator("#skipRest"), 44, 44);
      await boxAtLeast(page.locator(".detailsbtn"), 44, 44);

      // ending the rest restores the editor (GO and idle both do)
      await page.locator("#skipRest").click();
      await noOverflow(page);
      await expect(page.locator("#exName")).toBeVisible();
      await expect(page.locator("#doneBtn")).toBeVisible();

      expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e))).toEqual([]);
    });

    test("backup and save-bar action buttons meet 44px (B5-13)", async ({ page }) => {
      const errors = [];
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      page.on("pageerror", (e) => errors.push(String(e)));

      // the backup banner's "Backup" button
      await seed(page, {
        v: 2, cur: "fri", idx: 0, state: {},
        liftHistory: { "fri:0": [{ date: "2026-11-01", load: 50, reps: 6, rir: 2, hitTop: true, setsDone: 3 }] }
      });
      await expect(page.locator("#backupBarSave")).toBeVisible();
      await boxAtLeast(page.locator("#backupBarSave"), 44, 44);
      await noOverflow(page);

      // the salvaged save bar: "Keep recovered log" + "Download copy"
      await page.goto(url);
      await page.evaluate(() => {
        const day = Gym.todayDay(), date = Gym.dateKey();
        const good = { date, load: 77, reps: 6, rir: 2, hitTop: true, setsDone: 3,
          sets: [{ load: 77, reps: 6, rir: 2 }, { load: 77, reps: 6, rir: 2 }, { load: 77, reps: 6, rir: 2 }] };
        localStorage.setItem("gym-tool-v2", '{"v":4,"cur":"' + day + '","idx":0,"state":{},"sessionLog":[],"bodyweight":165,' +
          '"liftHistory":{"' + day + ':0":[' + JSON.stringify(good) + ',{"date":"2026-11-08","load":80');
      });
      await page.reload();
      await expect(page.locator("#saveBar")).toBeVisible();
      await boxAtLeast(page.locator("#saveBarAction"), 44, 44);
      await boxAtLeast(page.locator("#saveBarDownload"), 44, 44);
      await noOverflow(page);

      expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e))).toEqual([]);
    });
  });
}

test("keyboard rest order is +15 / Pause / End rest / Show workout / Undo / prep steppers", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 667 });
  await page.goto(url);
  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click();
  await expect(page.locator("#timerBar")).toHaveClass(/active/);

  await page.locator("#plus15").focus();
  const order = [];
  for (let i = 0; i < 7; i++) {
    await page.keyboard.press("Tab");
    const id = await page.evaluate(() => document.activeElement && document.activeElement.id);
    if (id) order.push(id);
  }

  expect(order).toEqual([
    "pauseRest",
    "skipRest",
    "detailsBtn",
    "undoBtn",
    "restLoadDown",
    "restLoadUp",
    "restRepDown"
  ]);

});

test("Import backup is reachable and activatable by keyboard", async ({ page }) => {
  await page.goto(url);
  await page.evaluate(() => {
    window.__importClicked = false;
    document.getElementById("importFile").addEventListener("click", () => { window.__importClicked = true; });
  });
  await page.locator("#menuBtn").click();
  await page.locator("#modalClose").focus();

  let found = false;
  for (let i = 0; i < 8 && !found; i++) {
    await page.keyboard.press("Tab");
    found = await page.evaluate(() => document.activeElement && document.activeElement.id === "importBtn");
  }
  expect(found, "Tab reaches Import backup").toBe(true);

  await page.keyboard.press("Enter");
  expect(await page.evaluate(() => window.__importClicked), "Enter opens the file picker").toBe(true);
});

/* Programmatic focus landings carry the author ring (v394). The v213/v217
   landings — #restTime (after Set Done), #exName (openLift/navigateLift/
   rest-end), #progTitle (showProgress) — are tabindex="-1" divs/h1, outside
   the style.css:53 rule (button/[role="button"]/input only), so keyboard
   users lost the visible ring until the next Tab. Probe (real Chrome,
   Dec 12): after keyboard activation :focus-visible MATCHES these
   landings (focus-visible = true), so the fix extends the existing rule
   with [tabindex="-1"]:focus-visible — plain :focus would also paint
   after a mouse-click landing, where focus-visible is deliberately
   quiet, so :focus-visible is the honest selector. Pin the
   COMPUTED outline (2px solid var(--accent), offset 2px), not selector
   presence: pre-fix each reads the UA default (1px auto rgb(0,95,204) /
   none). */
test("programmatic landings show the author ring: #restTime, #exName, #progTitle (v394)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  const outlineOf = (sel) => page.evaluate((s) => {
    const el = document.querySelector(s);
    const cs = getComputedStyle(el);
    /* computed --accent read through a throwaway probe div: the raw token
       string ("#1b1d21") never equals the serialized outline color. */
    const probe = document.createElement("div");
    probe.style.color = "var(--accent)";
    document.body.appendChild(probe);
    const accent = getComputedStyle(probe).color;
    probe.remove();
    return {
      id: document.activeElement && document.activeElement.id,
      style: cs.outlineStyle, width: cs.outlineWidth,
      color: cs.outlineColor, offset: cs.outlineOffset, accent
    };
  }, sel);
  const expectRing = async (sel, where) => {
    const r = await outlineOf(sel);
    expect(r.id, `${where}: focus landed on ${sel}`).toBe(sel.slice(1));
    expect(r.style, `${where}: ${sel} outline-style`).toBe("solid"); // pre-fix: auto (UA) / none
    expect(r.width, `${where}: ${sel} outline-width`).toBe("2px"); // pre-fix: 1px (UA) / 3px none
    expect(r.accent, `${where}: --accent token`).toBeTruthy();
    expect(r.color, `${where}: ${sel} outline-color is --accent`).toBe(r.accent);
    expect(r.offset, `${where}: ${sel} outline-offset`).toBe("2px");
  };

  await page.goto(url);
  /* #restTime: log a set with the keyboard (Enter on Set Done) */
  await page.locator(".liftrow").first().focus();
  await page.keyboard.press("Enter");
  await expectRing("#exName", "openLift by Enter");

  await page.locator("#doneBtn").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#timerBar")).toHaveClass(/active/);
  await expectRing("#restTime", "Set Done by Enter");

  /* #progTitle: open Progress by keyboard from day view — first end rest /
     back out of the lift */
  await page.locator("#skipRest").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#timerBar")).not.toHaveClass(/active/);
  await page.locator("#backBtn").focus();
  await page.keyboard.press("Enter");
  await page.locator("#progressBtn").focus();
  await page.keyboard.press("Enter");
  await expectRing("#progTitle", "showProgress by Enter");

  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e)), "no console errors").toEqual([]);
});

test("the day title names the day; the day chevrons are labelled (N12)", async ({ page }) => {
  await page.goto(url);
  await expect(page.locator(".day")).toHaveCount(0);
  const label = await page.evaluate(() => Gym.DAYS[Gym.todayDay()].label);
  await expect(page.locator("#dayTitle")).toContainText(label.split(" — ")[0]);
  await expect(page.locator("#dayPrev")).toHaveAttribute("aria-label", "Previous day");
  await expect(page.locator("#dayNext")).toHaveAttribute("aria-label", "Next day");
  // one chevron step moves the title to the neighbouring training day
  const nextName = await page.evaluate(() => {
    const keys = ["fri", "sat", "sun"];
    return Gym.DAYS[keys[(keys.indexOf(Gym.todayDay()) + 1) % 3]].label.split(" — ")[0];
  });
  await page.locator("#dayNext").click();
  await expect(page.locator("#dayTitle")).toContainText(nextName);
});

test("keyboard focus is visible on role=button rows and on buttons", async ({ page }) => {
  await page.goto(url);
  // Chrome only paints :focus-visible when the focus came from the keyboard,
  // so reach every control by Tab rather than by el.focus().
  const focusedOutline = () => page.evaluate(() => {
    const st = getComputedStyle(document.activeElement);
    return st.outlineStyle !== "none" && parseFloat(st.outlineWidth) > 0;
  });
  const tabTo = async (cls) => {
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press("Tab");
      const hit = await page.evaluate((c) => {
        const el = document.activeElement;
        return !!el && (el.className || "").includes(c);
      }, cls);
      if (hit) return true;
    }
    return false;
  };
  expect(await tabTo("liftrow")).toBe(true);
  expect(await focusedOutline()).toBe(true);
  await page.locator(".liftrow").first().click();
  // only logged set rows are role="button" tabindex="0": log one, skip the rest
  await page.locator("#doneBtn").click();
  await page.waitForTimeout(200);
  await page.locator("#skipRest").click();
  expect(await tabTo("setrow")).toBe(true);
  expect(await focusedOutline()).toBe(true);
  expect(await tabTo("donebtn")).toBe(true);
  expect(await focusedOutline()).toBe(true);
  expect(await tabTo("stepbtn")).toBe(true);
  expect(await focusedOutline()).toBe(true);
});

test("Escape closes the menu, and the menu close control is 44px", async ({ page }) => {
  await page.goto(url);
  await page.locator("#menuBtn").click();
  await expect(page.locator("#modal")).toBeVisible();
  await boxAtLeast(page.locator("#modalClose"), 44, 44);
  await page.keyboard.press("Escape");
  await expect(page.locator("#modal")).toBeHidden();
});

test("the session pill announces Start, then Resume", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.clock.install({ time: new Date("2026-11-06T10:00:00") });
  await page.goto(url);
  const pill = page.locator("#sessBtn");
  expect(await pill.getAttribute("aria-label"), "idle pill label").toBe("Start workout timer");

  // renderSessionPill() runs after the interval is armed, so the label flips
  // on the same click that starts the clock — no reload needed.
  await pill.click();
  expect(await pill.getAttribute("aria-label"), "running pill label").toBe("Pause workout timer");
  await page.clock.runFor(60000); // a minute of the session is on the clock
  await pill.click();
  expect(await pill.getAttribute("aria-label"), "paused pill label").toBe("Resume workout timer");
  expect(await pill.textContent(), "a paused clock reads Resume, not Start").toContain("Resume");
  expect(errors, "no console errors").toEqual([]);
});

test("the armed pill announces its confirm state, and expiry restores the clock span (v367)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto(url);
  const { day, date } = await page.evaluate(() => ({ day: Gym.todayDay(), date: Gym.dateKey() }));
  await page.evaluate(({ day, date }) => {
    const state = {};
    Gym.DAYS[day].ex.forEach((e, i) => {
      state[day + ":" + i] = { done: e.s, load: e.load || 0, reps: e.r, rir: e.rir, sets: [0, 1, 2].map(() => ({ load: 100, reps: 6, rir: 2 })) };
    });
    localStorage.setItem("gym-tool-v2", JSON.stringify({
      v: 5, cur: day, idx: 0, bodyweight: 165, state, sessionLog: [], liftHistory: {},
      active: { id: "ses_v367", date, day, startedAt: Date.now() - 600000, endedAt: null, accSec: 600, runningSince: null, status: "active" }
    }));
  }, { day, date });
  await page.reload();
  await page.locator("#finishBtn").click();
  await page.locator("#sumDone").click();
  const pill = page.locator("#sessBtn");
  await expect(pill).toHaveAttribute("aria-label", "Start workout timer");

  await pill.click(); // stray tap arms the two-tap confirm (U158's shape)
  await expect(pill).toHaveText("▶ Tap again?");
  await expect(pill).toHaveAccessibleName("▶ Tap again?"); // pre-fix: the static label hid the armed state
  await page.waitForTimeout(2700); // the 2.6 s window expires
  await expect(pill).toHaveAttribute("aria-label", "Start workout timer"); // restored
  await expect(pill.locator("#elapsed")).toHaveCount(1); // pre-fix: the span was destroyed
  await expect(pill.locator(".startlbl")).toHaveCount(1); // …and the Start label with it
  await expect(pill.locator("#elapsed")).toBeHidden(); // the rest-state hide works again
  expect(await pill.innerText(), "the flattened glued string must not paint").not.toContain("0:00");
  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e))).toEqual([]);
});

test("armed menu buttons announce the confirm text; expiry restores the exact label (v367)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto(url);
  const resetDay = page.locator("#resetDay");
  const clearAll = page.locator("#clearAll");
  await page.locator("#menuBtn").click();
  await resetDay.click();
  await expect(resetDay).toHaveAccessibleName("Tap again to reset day"); // pre-fix: armed state was silent
  // The 2.6 s arm timer can fire late on a loaded host, so poll for the restore instead of racing a fixed sleep.
  await expect(resetDay, "expiry restores the exact label").toHaveText("Reset day", { timeout: 10000 });
  await expect(resetDay, "no aria-label invented").not.toHaveAttribute("aria-label");

  await clearAll.click();
  await resetDay.click(); // arming the second restores the first (B5-10)
  await expect(clearAll).toHaveText("Clear all data");
  await expect(clearAll, "no aria-label invented").not.toHaveAttribute("aria-label");
  await expect(resetDay).toHaveText("Tap again to reset day");
  await expect(resetDay, "expiry restores the exact label").toHaveText("Reset day", { timeout: 10000 });
  await expect(resetDay, "no aria-label invented").not.toHaveAttribute("aria-label");
  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e))).toEqual([]);
});

test("the RIR picker exposes which value is selected", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto(url);
  await page.locator(".liftrow").first().click();
  await page.locator('.rir[data-rir="2"]').click();

  const pressed = await page.evaluate(() =>
    Array.from(document.querySelectorAll(".rir")).map((b) => [b.getAttribute("data-rir"), b.getAttribute("aria-pressed")])
  );
  expect(pressed, "only RIR 2 is pressed").toEqual([
    ["0", "false"], ["1", "false"], ["2", "true"], ["3", "false"], ["4", "false"]
  ]);
  expect(errors, "no console errors").toEqual([]);
});

test("view changes place keyboard focus where the user is looking", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto(url);

  // open a lift with the keyboard: focus the row, press Enter
  await page.locator('.liftrow[data-i="2"]').focus();
  await page.keyboard.press("Enter");
  const inLift = await page.evaluate(() => {
    const el = document.activeElement;
    return {
      id: el ? el.id : "",
      inLiftView: !!(el && document.getElementById("liftView").contains(el))
    };
  });
  expect(inLift.inLiftView, "focus lands inside the lift view").toBe(true);
  expect(inLift.id, "the landing spot is the lift heading").toBe("exName");

  // Back returns focus to the row that was left
  await page.locator("#backBtn").focus();
  await page.keyboard.press("Enter");
  const back = await page.evaluate(() => {
    const el = document.activeElement;
    return { cls: el ? el.className : "", dataI: el ? el.getAttribute("data-i") : "" };
  });
  expect(back.cls, "Back returns focus to the lift row").toContain("liftrow");
  expect(back.dataI, "it is the row the user was on").toBe("2");

  // Progress gets a landing spot too
  await page.locator("#progressBtn").focus();
  await page.keyboard.press("Enter");
  expect(await page.evaluate(() => document.activeElement.id), "progress focus lands on its title").toBe("progTitle");

  expect(errors, "no console errors").toEqual([]);
});

test("End rest's spoken name follows its visible label (U6)", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-09T10:00:00") });
  await page.goto(url);
  const { day, date } = await page.evaluate(() => ({ day: Gym.todayDay(), date: Gym.dateKey() }));
  await page.evaluate(({ day, date }) => {
    const ex = Gym.DAYS[day].ex, state = {};
    ex.forEach((e, i) => {
      state[day + ":" + i] = { done: i === ex.length - 1 ? e.s - 1 : e.s, load: e.load || 0, reps: e.r, rir: e.rir, sets: [] };
    });
    localStorage.setItem("gym-tool-v2", JSON.stringify({
      v: 4, cur: day, idx: ex.length - 1, bodyweight: 75, state, liftHistory: {}, sessionLog: [],
      active: { id: "ses_last", date, day, startedAt: Date.now() - 1800000, endedAt: null, accSec: 1800, runningSince: null, status: "active" }
    }));
  }, { day, date });
  await page.reload();
  await page.locator(".liftrow").nth(7).click();
  await page.locator("#doneBtn").click();
  await expect(page.locator("#timerBar")).toHaveClass(/active/);
  await expect(page.locator("#skipRest")).toHaveAccessibleName("End rest");

  await page.locator("#skipRest").click(); // arms the two-tap finish
  await expect(page.locator("#skipRest")).toHaveText("Tap again to finish");
  await expect(page.locator("#skipRest")).toHaveAccessibleName("Tap again to finish");
});

test("day tabs keep keyboard focus after a switch (U7)", async ({ page }) => {
  await page.goto(url);
  const tab = page.locator('.daytab[data-day="sat"]');
  await tab.focus();
  await page.keyboard.press("Enter");
  expect(await page.evaluate(() => document.activeElement && document.activeElement.getAttribute("data-day")),
    "focus follows the newly selected day tab").toBe("sat");
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement && document.activeElement.getAttribute("data-day")),
    "Tab continues to the next day tab, not the top of the document").toBe("sun");
});

test("swap chooser returns focus to the Swap button when closed (U8)", async ({ page }) => {
  await seed(page, {
    v: 5, cur: "fri", idx: 0, bodyweight: 165, bodyweightSet: false,
    state: { "fri:0": { done: 0, load: 60, reps: 6, rir: 2 } },
    liftHistory: {}, sessionLog: []
  });
  await page.locator(".liftrow").first().click();

  await page.locator("#swapBtn").click();
  await page.locator(".swapchoice.cancel").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#swapChoices")).toBeHidden();
  expect(await page.evaluate(() => document.activeElement.id), "Cancel returns focus to Swap").toBe("swapBtn");

  await page.locator("#swapBtn").click();
  await page.locator(".swapchoice").first().focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#swapChoices")).toBeHidden();
  expect(await page.evaluate(() => document.activeElement.id), "choosing an alternate returns focus to Swap").toBe("swapBtn");
});

test("ending a rest returns focus to the lift heading (U9)", async ({ page }) => {
  const base = { v: 5, cur: "fri", idx: 0, bodyweight: 165, bodyweightSet: false, liftHistory: {}, sessionLog: [] };

  // End rest mid-lift: back to the same lift, focus returns to its heading.
  await seed(page, { ...base, state: { "fri:0": { done: 0, load: 60, reps: 6, rir: 2 } } });
  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click();
  await page.locator("#skipRest").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#timerBar")).not.toHaveClass(/active/);
  expect(await page.evaluate(() => document.activeElement.id), "focus returns to the heading after End rest").toBe("exName");

  // End rest after the final set: the next lift opens with focus on its heading.
  await seed(page, { ...base, state: { "fri:0": { done: 3, load: 60, reps: 6, rir: 2 } } });
  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click();
  await page.locator("#skipRest").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#timerBar")).not.toHaveClass(/active/);
  expect(await page.evaluate(() => document.activeElement.id), "focus follows the next lift's heading").toBe("exName");
});

test("Set Done moves keyboard focus into the rest screen (U5)", async ({ page }) => {
  await page.goto(url);
  const lift = page.locator('.liftrow[data-i="0"]');
  await lift.focus();
  await page.keyboard.press("Enter");
  await page.locator("#doneBtn").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#timerBar")).toBeVisible();
  expect(await page.evaluate(() => document.activeElement.id), "focus lands on the rest clock, not <body>").toBe("restTime");
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement.id), "Tab then reaches the first rest control").toBe("plus15");
});

test("status messages are announced to screen readers", async ({ page }) => {
  await page.goto(url);
  const live = await page.evaluate(() => {
    const out = {};
    for (const id of ["saveBar", "backupBar", "modalMsg"]) {
      const el = document.getElementById(id);
      out[id] = el ? { role: el.getAttribute("role"), live: el.getAttribute("aria-live") } : null;
    }
    out.hint = document.getElementById("hint") ? document.getElementById("hint").getAttribute("aria-live") : null;
    return out;
  });
  for (const id of ["saveBar", "backupBar", "modalMsg"]) {
    expect(live[id], `#${id} must exist`).not.toBeNull();
    expect(live[id].role, `#${id} role must be status`).toBe("status");
    expect(live[id].live, `#${id} aria-live must be polite`).toBe("polite");
  }
  expect(live.hint, "#hint aria-live must be polite").toBe("polite");
});

test("day pills and rest steppers meet the 44px target and Plan today is distinct", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.setViewportSize({ width: 390, height: 667 });
  await seed(page, {
    v: 3,
    cur: "fri",
    idx: 0,
    state: { "fri:0": { done: 1, load: 50, reps: 6, rir: 2, sets: [{ load: 50, reps: 6, rir: 2 }] } },
    liftHistory: { "fri:0": [{ date: "2026-10-01", load: 50, reps: 6, rir: 2, setsDone: 3 }] },
    sessionLog: [],
    bodyweight: 75
  });

  await expect(page.locator("#continueBtn")).toBeVisible();
  await expect(page.locator("#planBtn")).toBeVisible();
  await noOverflow(page);
  await boxAtLeast(page.locator("#continueBtn"), 44, 44);
  await boxAtLeast(page.locator("#planBtn"), 44, 44);

  const bgOf = (sel) => page.evaluate((s) => getComputedStyle(document.querySelector(s)).backgroundColor, sel);
  const contBg = await bgOf("#continueBtn");
  const planBg = await bgOf("#planBtn");
  expect(planBg, "Plan today must read as secondary, not accent").not.toBe(contBg);

  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click();
  await expect(page.locator("#timerBar")).toHaveClass(/active/);
  await boxAtLeast(page.locator("#restLoadUp"), 44, 44);
  await boxAtLeast(page.locator("#restLoadDown"), 44, 44);

  await noOverflow(page);
  expect(errors, "no console errors").toEqual([]);
});

test("the summary traps focus and returns it on close", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto(url);
  const { day, date } = await page.evaluate(() => ({ day: Gym.todayDay(), date: Gym.dateKey() }));
  await page.evaluate(({ day, date }) => {
    const state = {};
    Gym.DAYS[day].ex.forEach((e, i) => {
      state[day + ":" + i] = { done: e.s, load: e.load || 0, reps: e.r, rir: e.rir, sets: [] };
    });
    localStorage.setItem("gym-tool-v2", JSON.stringify({
      v: 3, cur: day, idx: 0, bodyweight: 75, state, liftHistory: {}, sessionLog: [],
      active: { id: "ses_a11y", date: date, day: day, startedAt: Date.now() - 1800000, endedAt: null, accSec: 1800, runningSince: null, status: "active" }
    }));
  }, { day, date });
  await page.reload();

  await page.locator("#finishBtn").click();
  await expect(page.locator("#summary")).toBeVisible();
  expect(await page.evaluate(() => document.activeElement && document.activeElement.id)).toBe("sumDone");

  // Tab wraps inside the dialog instead of escaping to the page behind it.
  // Order: sumDone → sumClose → wraps back to sumDone (sumHealth removed v137).
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement && document.activeElement.id)).toBe("sumClose");
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement && document.activeElement.id)).toBe("sumDone");
  await page.keyboard.press("Shift+Tab");
  expect(await page.evaluate(() => document.activeElement && document.activeElement.id)).toBe("sumClose");
  await page.keyboard.press("Shift+Tab");
  expect(await page.evaluate(() => document.activeElement && document.activeElement.id)).toBe("sumDone");

  // Escape closes and focus lands somewhere usable (the opener is hidden now)
  await page.keyboard.press("Escape");
  await expect(page.locator("#summary")).toBeHidden();
  expect(await page.evaluate(() => document.activeElement && document.activeElement.id)).toBe("menuBtn");
  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e)), "no console errors").toEqual([]);
});

test("the menu is reachable on a short phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 667 });
  await page.goto(url);
  await page.locator("#menuBtn").click();
  await expect(page.locator(".modal-card")).toHaveCSS("transform", "none", { timeout: 1500 }); // let the sheet entrance settle

  const card = await page.evaluate(() => {
    const c = document.querySelector(".modal-card");
    const r = c.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, inner: window.innerHeight, scrollH: c.scrollHeight, clientH: c.clientHeight };
  });
  expect(card.top >= 0 && card.bottom <= card.inner, "the menu card must not overflow the viewport").toBe(true);

  await page.evaluate(() => { const c = document.querySelector(".modal-card"); c.scrollTop = c.scrollHeight; });
  const clear = await page.evaluate(() => {
    const e = document.getElementById("clearAll").getBoundingClientRect();
    return { top: e.top, bottom: e.bottom, h: e.bottom - e.top, inner: window.innerHeight };
  });
  expect(clear.top >= 0 && clear.bottom <= clear.inner, "Clear all is reachable after scrolling").toBe(true);
  expect(clear.h).toBeGreaterThanOrEqual(44);
});

/* N25 — Home-Screen mode makes the overlay the *physical* screen (852px tall)
   while only 793px is usable: 59px of status bar on top and 59px of system
   chrome reserved at the bottom (--app-b). The card used to take its height
   from --app-h and centre itself on the physical screen, so its head sat 43px
   under the status bar and its foot 43px under the home indicator — and since
   the content fit, there was nothing to scroll back to; the head was simply
   unreachable. The card now sizes from the overlay's padded box and that box
   reserves the chrome. */
test("the menu opens as a bottom sheet on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url);
  await page.locator("#menuBtn").click();
  await expect(page.locator("#modal")).toBeVisible();
  await page.waitForTimeout(350); // let the sheet entrance settle
  await expect(page.locator(".modal-card")).toHaveCSS("transform", "none", { timeout: 1500 });
  const card = await page.evaluate(() => {
    const r = document.querySelector(".modal-card").getBoundingClientRect();
    const padBottom = parseFloat(getComputedStyle(document.querySelector(".modal")).paddingBottom);
    return { bottom: r.bottom, inner: window.innerHeight, top: r.top, padBottom };
  });
  expect(Math.abs(card.bottom - (card.inner - card.padBottom)), "sheet sits on the bottom of the usable area (chrome reservation kept)").toBeLessThanOrEqual(2);
  expect(card.top, "sheet does not fill the whole screen").toBeGreaterThan(0);
});

test("the menu card keeps its head clear of the system chrome in standalone (N25)", async ({ page }) => {
  const cases = [
    // standalone reports the physical screen as the layout viewport
    { width: 393, height: 852, appH: 852, appB: 59 },
    // and if the engine reports only the usable viewport, the card still must
    // not size itself from the taller pinned screen
    { width: 393, height: 793, appH: 852, appB: 59 }
  ];
  for (const c of cases) {
    await page.setViewportSize({ width: c.width, height: c.height });
    await page.goto(url);
    await page.addStyleTag({ content: `:root{--app-h:${c.appH}px!important;--app-b:${c.appB}px!important}` });
    await page.locator("#menuBtn").click();
    await expect(page.locator(".modal-card")).toHaveCSS("transform", "none", { timeout: 1500 }); // let the sheet entrance settle

    const m = await page.evaluate(() => {
      const overlay = document.querySelector(".modal");
      const card = document.querySelector(".modal-card");
      const cr = card.getBoundingClientRect();
      const cs = getComputedStyle(overlay);
      const head = document.querySelector(".modal-head").getBoundingClientRect();
      return {
        cardTop: cr.top, cardBottom: cr.bottom, headTop: head.top,
        padTop: parseFloat(cs.paddingTop), padBottom: parseFloat(cs.paddingBottom),
        inner: window.innerHeight
      };
    });

    const at = `${c.width}x${c.height}, --app-h ${c.appH}, --app-b ${c.appB}`;
    // the real system chrome is reserved, not just the safe-area inset
    expect(m.padBottom, "bottom chrome reserved at " + at).toBeGreaterThanOrEqual(20 + c.appB - 0.5);
    // the card lives inside the padded box: nothing hangs under the chrome
    expect(m.cardTop, "card top inside the usable area at " + at).toBeGreaterThanOrEqual(m.padTop - 0.5);
    expect(m.cardBottom, "card bottom inside the usable area at " + at).toBeLessThanOrEqual(m.inner - m.padBottom + 0.5);
    // at scrollTop 0 the head is visible — the regression was it hanging above
    expect(m.headTop, "menu head reachable at " + at).toBeGreaterThanOrEqual(m.cardTop - 0.5);
  }
});

/* B3-24 — adherence is drawn with symbols and colour, so a screen reader needs
   the states in words. N12 removed the week strip and with it B3-24's per-day
   naming (Friday, done / Saturday, missed) — Khang retired that row outright —
   and P9's week visibility now lives in Progress. What remains here is the
   heat card's accessible count: the grid is decorative and the hidden summary
   states "N of 24 training days". Per-day state naming in Progress is carried
   as an open a11y item in BACKLOG; this test pins today's contract only. */
test("the heat card states the count for the last 8 weeks (B3-24)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  /* The heatmap projects the last 8 Fri–Sun blocks (stats.js progressSnapshot),
     so the clock is pinned to the Wednesday the journey tests use — which puts
     30–31 Oct in a finished week. */
  await page.clock.install({ time: new Date("2026-11-04T10:00:00") }); // Wednesday
  const fri = "2026-10-30", sat = "2026-10-31";
  const history = {};
  for (let i = 0; i < 8; i++) history["fri:" + i] = [{ date: fri, load: 50, reps: 6, rir: 2, hitTop: false, setsDone: 8 }];
  for (let i = 0; i < 3; i++) history["sat:" + i] = [{ date: sat, load: 40, reps: 6, rir: 2, hitTop: false, setsDone: 3 }];

  await page.goto(url);
  await page.evaluate((h) => localStorage.setItem("gym-tool-v2", JSON.stringify({ v: 2, cur: "fri", idx: 0, state: {}, liftHistory: h })), history);
  await page.reload();

  await page.locator("#progressBtn").click();

  // 8 weeks × Fri/Sat/Sun, each cell named for a screen reader by the summary
  expect(await page.locator("#heatmap .hweek").count()).toBe(8);
  expect(await page.locator("#heatmap .hday").count()).toBe(24);
  const box = await page.locator("#heatSummary").boundingBox();
  expect(box && box.width <= 1 && box.height <= 1, "the summary is for screen readers only").toBe(true);
  const count = (await page.locator("#pHeatCount").textContent()).split("/")[0];
  expect(count, "two training days were seeded into the finished week").toBe("2");
  expect(await page.locator("#heatmap .hday.on").count(), "the painted cells agree with the count").toBe(2);
  expect((await page.locator("#heatSummary").textContent()) || "", "heat card names the count")
    .toContain(count + " of 24 training days in the last 8 weeks");
  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e)), "no console errors").toEqual([]);
});

test("destructive buttons meet 4.5:1 contrast in both themes (B5-18)", async ({ page }) => {
  await page.goto(url);
  const dangerRatio = () => page.evaluate(() => {
    const nums = (s) => (s.match(/\d+/g) || []).map(Number);
    const lum = (c) => {
      const ch = c.slice(0, 3).map((v) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
    };
    const btn = document.getElementById("clearAll");
    const fg = lum(nums(getComputedStyle(btn).color));
    const bg = lum(nums(getComputedStyle(btn).backgroundColor));
    return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
  });
  const dark = await dangerRatio();
  expect(dark, `dark-theme danger text contrast ${dark.toFixed(2)} must be >= 4.5`).toBeGreaterThanOrEqual(4.5);
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));
  const light = await dangerRatio();
  expect(light, `light-theme danger text contrast ${light.toFixed(2)} must be >= 4.5`).toBeGreaterThanOrEqual(4.5);
});

test("accent text clears 4.5:1 on every themed surface (U4)", async ({ page }) => {
  await page.goto(url);
  const ratios = () => page.evaluate(() => {
    const nums = (s) => (s.match(/[\d.]+/g) || []).map(Number);
    const rgb = (v) => {
      v = v.trim();
      if (v[0] !== "#") return nums(v);
      const n = parseInt(v.slice(1), 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    };
    const lum = (c) => {
      const ch = c.slice(0, 3).map((v) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
    };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const css = getComputedStyle(document.documentElement);
    const token = (name) => rgb(css.getPropertyValue(name));
    const accent = token("--accent"), soft = token("--accent-soft");
    const over = (base) => soft.slice(0, 3).map((v, i) => v * soft[3] + base[i] * (1 - soft[3]));
    return {
      onSoftOverBg: ratio(accent, over(token("--bg"))),
      onSoftOverSurface: ratio(accent, over(token("--surface"))),
      onSurface2: ratio(accent, token("--surface-2")),
      inkOnAccent: ratio(token("--accent-ink"), accent)
    };
  });
  for (const theme of ["dark", "light"]) {
    await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
    const r = await ratios();
    for (const [surface, value] of Object.entries(r)) {
      expect(value, `${theme}-theme accent on ${surface} is ${value.toFixed(2)}, below 4.5`).toBeGreaterThanOrEqual(4.5);
    }
  }
});

/* The done rows dim their whole card with row-level opacity (.62/.78), so the
   text dims with it — below the app's own 4.5:1 gate (B5-18's bar). axe-core
   never caught it: it does not composite ancestor opacity. This test mirrors
   the U4 live-token pattern but composites what actually ships: everything
   painted inside the row (face, any ::before wash, the .sn chip) lands on the
   body background at the row's effective opacity, and the text pixel washes
   toward the page the same way. A row-level dim therefore fails here; a dim
   scoped to non-text layers passes. */
test("done-row text clears 4.5:1 under the row's real opacity, both themes (U157)", async ({ page }) => {
  /* Friday lift 0 (Smith squat, 3 sets) fully logged with idx parked on lift 1:
     the day view renders lift 0 as a plain done row (no `now` override — the
     worst case, muted text on the dimmed card), and opening it renders the
     done set rows that tap-to-edit reopens every session. */
  const payload = {
    v: 5,
    cur: "fri",
    idx: 1,
    state: {
      "fri:0": {
        done: 3, load: 60, reps: 6, rir: 2, topHits: 0, lastRir: null,
        sets: [
          { load: 60, reps: 6, rir: 2 },
          { load: 60, reps: 6, rir: 2 },
          { load: 60, reps: 6, rir: 2 }
        ]
      },
      "fri:1": {
        done: 1, load: 50, reps: 6, rir: 2, topHits: 0, lastRir: null,
        sets: [{ load: 50, reps: 6, rir: 2 }]
      }
    },
    liftHistory: {}
  };

  /* measurement harness: entrance/transition motion is ephemeral, and a
     .view still running viewIn (or a body/row mid transition) flattens or
     tints every computed read — the probe would be racing it. Kill motion
     for the measurement; the settled paint this test judges is identical. */
  const STILL = ".view{animation:none!important}body,.liftrow,.setrow{transition:none!important}";

  /* canary waits before reading paint: the displayed .view (views toggle
     via style.display, never [hidden]) sits at full opacity and body has
     settled on the current theme's --bg token (read from a throwaway
     probe div, which never transitions) */
  const settle = () =>
    page.waitForFunction(() => {
      const vis = Array.from(document.querySelectorAll(".view"))
        .find((v) => getComputedStyle(v).display !== "none");
      if (!vis || getComputedStyle(vis).opacity !== "1") return false;
      const p = document.createElement("div");
      p.style.cssText = "display:none;background:var(--bg)";
      document.body.appendChild(p);
      const want = getComputedStyle(p).backgroundColor;
      p.remove();
      return getComputedStyle(document.body).backgroundColor === want;
    });

  /* one probe, parameterized by the row + part selectors valid in the
     CURRENT view: the day view has the done lift row, the lift view the
     done set rows. */
  const ratios = (rowSel, parts) => page.evaluate(([rowSel, parts]) => {
    const nums = (s) => (s.match(/[\d.]+/g) || []).map(Number);
    const lum = (c) => {
      const ch = c.slice(0, 3).map((v) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
    };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const rowOpacity = (row) => {
      let a = 1;
      for (let n = row; n && n.nodeType === 1; n = n.parentElement) a *= parseFloat(getComputedStyle(n).opacity);
      return a;
    };
    /* the row paints into its own opacity group, premultiplied bottom-up:
       its background (own alpha — e.g. a translucent wash or accent tint),
       then any ::before layer, then the part's own chip (e.g. .sn). The
       group then lands on the body background at the row's opacity chain. */
    const spot = (row, sel) => {
      const layer = (s) => {
        const n = nums(s);
        return { c: n.slice(0, 3), a: n.length > 3 ? n[3] : 1 };
      };
      let buf = { c: [0, 0, 0], a: 0 };
      const bg = layer(getComputedStyle(row).backgroundColor);
      buf = { c: bg.c.map((v) => v * bg.a), a: bg.a };
      const wb = getComputedStyle(row, "::before");
      const w = layer(wb.backgroundColor);
      if (w.a > 0) buf = { c: w.c.map((v, i) => v * w.a + (1 - w.a) * buf.c[i]), a: w.a + (1 - w.a) * buf.a };
      const el = row.querySelector(sel);
      const own = layer(getComputedStyle(el).backgroundColor);
      if (own.a > 0) buf = { c: own.c.map((v, i) => v * own.a + (1 - own.a) * buf.c[i]), a: own.a + (1 - own.a) * buf.a };
      const page = layer(getComputedStyle(document.body).backgroundColor);
      const a = rowOpacity(row);
      const backdrop = buf.c.map((v, i) => v * a + (1 - buf.a * a) * page.c[i]);
      /* text is opaque inside the group, so after the group's opacity it
         washes toward the page and nothing else; the backdrop under it
         never shows through */
      const text = nums(getComputedStyle(el).color).slice(0, 3);
      return ratio(text.map((v, i) => v * a + (1 - a) * page.c[i]), backdrop);
    };
    const row = document.querySelector(rowSel);
    const out = {};
    for (const part of parts) out[part] = spot(row, "." + part);
    return out;
  }, [rowSel, parts]);

  for (const theme of ["dark", "light"]) {
    /* re-seed per theme: opening the lift parks idx on it (openLift(0)), so
       a second theme measuring after click+back would read a done+`now` row
       (different tokens — muted-strong on accent-soft), not the row under
       test. Every theme measures the same plain done row. */
    await seed(page, payload);
    await page.addStyleTag({ content: STILL });
    await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
    await settle();
    const day = await ratios(".liftrow.done", ["liftmeta", "liftstatus"]);
    for (const part of ["liftmeta", "liftstatus"]) {
      expect(day[part], `${theme}-theme done lift row ${part} is ${day[part].toFixed(2)}, below 4.5`)
        .toBeGreaterThanOrEqual(4.5);
    }
    await page.locator(".liftrow.done").first().click();
    await settle();
    const set = await ratios(".setrow.done", ["sn", "smark", "srir"]);
    for (const part of ["sn", "smark", "srir"]) {
      expect(set[part], `${theme}-theme done set row ${part} is ${set[part].toFixed(2)}, below 4.5`)
        .toBeGreaterThanOrEqual(4.5);
    }
  }
});

test("swap button aria-expanded only for disclosure state (U116)", async ({ page }) => {
  await page.goto(url);
  /* fresh load opens on today's tab, and Sat/Sun lift 0 offers no
     "Barbell back squat" alternate — seed cur:"fri" so the squat row leads.
     Don't just click Friday's tab instead: the v159 guard keys the active
     session to its day, so doneBtn would refuse to log a fresh Saturday
     session's set after switching cur to fri. */
  await page.evaluate(() => localStorage.setItem("gym-tool-v2", JSON.stringify({
    v: 5, cur: "fri", idx: 0, bodyweight: 165, bodyweightSet: false,
    state: {}, liftHistory: {}, sessionLog: []
  })));
  await page.reload();
  await page.locator(".liftrow").first().click();
  const swap = page.locator("#swapBtn");
  // disclosure: unswapped, no sets
  await expect(swap).toHaveAttribute("aria-expanded", "false");
  await swap.click();
  await expect(swap).toHaveAttribute("aria-expanded", "true");
  await page.locator(".swapchoice", { hasText: "Barbell back squat" }).click();
  // undo action, not a disclosure
  await expect(swap).not.toHaveAttribute("aria-expanded");
  // lock case: log a set
  await page.locator("#doneBtn").click();
  await expect(swap).toBeDisabled();
  await expect(swap).not.toHaveAttribute("aria-expanded");
});

test("modal focus trap skips hidden controls (U117)", async ({ page }) => {
  await page.goto(url);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.locator("#menuBtn").click();
  await expect(page.locator("#modal")).toBeVisible();
  await expect(page.locator("#restoreSnapshot")).toBeHidden();
  await expect(page.locator("#deloadEnd")).toBeHidden();
  const seen = [];
  for (let i = 0; i < 24; i++) {
    await page.keyboard.press("Tab");
    seen.push(await page.evaluate(() => document.activeElement && document.activeElement.id));
  }
  expect(seen).not.toContain("restoreSnapshot");
  expect(seen).not.toContain("deloadEnd");
});

for (const size of sizes) {
  test.describe(`swap mode viewport 390x${size.height}`, () => {
    test.use({ viewport: size });

    test("swapped lift: swap button is a 44px target and the view does not scroll", async ({ page }) => {
      const errors = [];
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      page.on("pageerror", (e) => errors.push(String(e)));

      await seed(page, {
        v: 5, cur: "fri", idx: 0, bodyweight: 165, bodyweightSet: false,
        state: { "fri:0": { done: 0, load: 60, reps: 6, rir: 2 } },
        liftHistory: {}, sessionLog: []
      });
      await page.locator(".liftrow").first().click();
      await page.locator("#swapBtn").click();

      // N14: Swap opens the alternatives chooser — every pill is a 44px target
      await expect(page.locator("#swapChoices")).toBeVisible();
      await boxAtLeast(page.locator(".swapchoice").first(), 44, 44);
      await page.locator(".swapchoice", { hasText: "Barbell back squat" }).click();

      await expect(page.locator("#exName")).toHaveText("Barbell back squat");
      await expect(page.locator("#swapSub")).toBeVisible();
      await expect(page.locator("#swapBtn")).toBeVisible();
      await boxAtLeast(page.locator("#swapBtn"), 44, 44);
      await noOverflow(page);

      expect(errors, "no console/page errors").toEqual([]);
    });
  });
}

test("one-shot hint live region is not rewritten on unrelated renders (U143)", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-06T10:00:00") });
  await page.goto(url);
  await page.evaluate(() => {
    const sets = Array.from({ length: 12 }, () => ({ load: 60, reps: 6, rir: 2 }));
    localStorage.setItem("gym-tool-v2", JSON.stringify({
      v: 5, cur: "fri", idx: 0, bodyweight: 165, bodyweightSet: true,
      state: { "fri:0": { done: 12, load: 60, reps: 6, rir: 2, sets } },
      liftHistory: {}, sessionLog: [],
      active: { id: "s", date: "2026-11-06", day: "fri", startedAt: Date.now() - 600000, accSec: 600, runningSince: null, status: "active" }
    }));
  });
  await page.reload();
  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click(); // set-limit guard → persistent hint, no rest
  await expect(page.locator("#hint")).toContainText("Set limit reached");
  await page.evaluate(() => {
    window.__hintMut = 0;
    new MutationObserver(() => { window.__hintMut++; }).observe(
      document.getElementById("hint"), { childList: true, characterData: true, subtree: true });
  });
  await page.locator('.rir[data-rir="1"]').click(); // unrelated render, hintText unchanged
  expect(await page.evaluate(() => window.__hintMut), "unchanged hint text must not mutate").toBe(0);
});

test("update bar is a polite status with 44px actions (N3 v414)", async ({ page }) => {
  await page.goto(url);
  const a = await page.evaluate(() => {
    const el = document.getElementById("updateBar");
    return el ? { role: el.getAttribute("role"), live: el.getAttribute("aria-live") } : null;
  });
  expect(a, "#updateBar must exist").not.toBeNull();
  expect(a.role, "#updateBar role must be status").toBe("status");
  expect(a.live, "#updateBar aria-live must be polite").toBe("polite");
  await page.evaluate(() => { document.getElementById("updateBar").hidden = false; });
  await expect(page.locator("#updateBarText")).toHaveText("App updated — reload to use the new version.");
  await boxAtLeast(page.locator("#updateBarReload"), 44, 44);
  await boxAtLeast(page.locator("#updateBarLater"), 44, 44);
});

test("print sheet hides the update bar (N3 v414)", async ({ page }) => {
  await page.goto(url);
  await page.evaluate(() => { document.getElementById("updateBar").hidden = false; });
  await expect(page.locator("#updateBar")).toBeVisible(); // update bar is live on screen
  await page.emulateMedia({ media: "print" });
  const r = await page.evaluate(() => ({
    bar: getComputedStyle(document.getElementById("updateBar")).display,
    title: getComputedStyle(document.getElementById("dayTitle")).display
  }));
  expect(r.bar).toBe("none"); // pre-fix: the bar printed on paper
  expect(r.title).not.toBe("none"); // day title must still print
});

test("print sheet hides the save/failure bar (U149)", async ({ page }) => {
  await page.goto(url);
  await page.evaluate(() => localStorage.setItem("gym-tool-v2", "not json"));
  await page.reload();
  await expect(page.locator("#saveBar")).toBeVisible(); // failure bar is live on screen
  await page.emulateMedia({ media: "print" });
  const r = await page.evaluate(() => ({
    bar: getComputedStyle(document.getElementById("saveBar")).display,
    boxes: document.getElementById("saveBarAction").getClientRects().length,
    title: getComputedStyle(document.getElementById("dayTitle")).display
  }));
  expect(r.bar).toBe("none"); // pre-fix: flex — failure bar printed on paper
  expect(r.boxes).toBe(0); // its button is hidden with the parent
  expect(r.title).not.toBe("none"); // day title must still print
});

test("print sheet hides an open overlay (the menu)", async ({ page }) => {
  await page.goto(url);
  await page.locator("#menuBtn").click();
  await expect(page.locator("#modal")).toBeVisible();
  await page.emulateMedia({ media: "print" });
  const r = await page.evaluate(() => ({
    overlay: getComputedStyle(document.getElementById("modal")).display,
    card: document.querySelector(".modal-card").getClientRects().length,
    title: getComputedStyle(document.getElementById("dayTitle")).display
  }));
  expect(r.overlay).toBe("none"); // pre-fix: flex — the menu printed over the day sheet
  expect(r.card).toBe(0); // its card is hidden with the parent
  expect(r.title).not.toBe("none"); // day title must still print
});

test("print sheet hides the deload banner (U148)", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-25T10:00:00") });
  await page.goto(url);
  await page.evaluate(() => localStorage.setItem("gym-tool-v2", JSON.stringify({
    v: 5, cur: "fri", idx: 0, bodyweight: 165, bodyweightSet: false, deloadSince: "2026-11-25",
    state: {}, liftHistory: {}, sessionLog: []
  })));
  await page.reload();
  await expect(page.locator("#deloadBar")).toBeVisible(); // banner is live on screen
  await page.emulateMedia({ media: "print" });
  const r = await page.evaluate(() => ({
    bar: getComputedStyle(document.getElementById("deloadBar")).display,
    title: getComputedStyle(document.getElementById("dayTitle")).display
  }));
  expect(r.bar).toBe("none"); // pre-fix: flex — banner printed on paper
  expect(r.title).not.toBe("none"); // day title must still print
});

test("print sheet hides the backup reminder (U146)", async ({ page }) => {
  await page.goto(url);
  await page.evaluate(() => localStorage.setItem("gym-tool-v2", JSON.stringify({
    v: 5, cur: "fri", idx: 0, bodyweight: 165,
    state: { "fri:0": { done: 1, load: 60, reps: 6, rir: 2, sets: [{ load: 60, reps: 6, rir: 2 }] } },
    liftHistory: {}, sessionLog: []
  })));
  await page.reload();
  await page.emulateMedia({ media: "print" });
  const r = await page.evaluate(() => ({
    bar: getComputedStyle(document.getElementById("backupBar")).display,
    title: getComputedStyle(document.getElementById("dayTitle")).display
  }));
  expect(r.bar).toBe("none"); // pre-fix: flex — reminder printed on paper
  expect(r.title).not.toBe("none"); // day title must still print
});

test("print rows stay compact on a tall canvas (U140)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 }); // >= the 880px screen tier
  await page.goto(url);
  await page.emulateMedia({ media: "print" });
  const minH = await page.evaluate(() => getComputedStyle(document.querySelector(".liftrow")).minHeight);
  expect(minH).toBe("44px"); // pre-fix: 58px from the screen-only tall tier
});

/* Print freshness (v403, survey r7 T1-3): render() paints only the current
   view, so #dayView's DOM is whatever the last day paint left — boot rows…
   While a lift is open, logging a set updates only the lift/truth (loaded,
   persisted, rest running), never #dayView, which the print sheet resurrects
   unconditionally (style.css @media print). #doneBtn reads "Set Done" with
   a live rest until the set is tapped into edit, and the load stepper
   persists on click — so the sharpest staleness signal is the load itself:
   boot paints the default 60 lb for a lift whose history says 70, the
   stepper raises the working load to 75 before any set is logged, and the
   sheet must then read 75 lb. beforeprint fires synchronously before the
   sheet renders, so the fix refreshes the day there; Playwright's
   emulateMedia does NOT fire it, hence the manual dispatch, which exercises
   an addEventListener handler faithfully. */
test("print sheet shows the current working load, not the boot rows (U162)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  await seed(page, {
    v: 2, cur: "fri", idx: 0,
    state: { "fri:0": { done: 0, load: 60, reps: 6, rir: 2, topHits: 0, lastRir: null, sets: [] } },
    liftHistory: {
      "fri:0": [
        { date: "2026-10-01", load: 70, reps: 8, rir: 2, hitTop: true, setsDone: 3 },
        { date: "2026-10-08", load: 70, reps: 8, rir: 2, hitTop: true, setsDone: 3 }
      ]
    }
  });
  // boot painted load 60 — the suggestion (72.5) exists only in the lift view
  expect(await page.locator('.liftrow[data-i="0"] .liftmeta').innerText(),
    "boot day rows show the pre-suggestion load").toContain("Load 60");

  await page.locator('.liftrow[data-i="0"]').click();
  await expect(page.locator("#exName")).toBeVisible();
  await expect(page.locator("#applyLoad")).toBeVisible(); // open the suggestion (72.5)
  await page.locator("#applyLoad").click();
  await page.locator("#loadUp").click(); // 72.5 -> 75 before any set
  await expect(page.locator("#loadVal")).toHaveText("75");

  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });
  const r = await page.evaluate(() => {
    const row = document.querySelector('.liftrow[data-i="0"]');
    return {
      meta: row ? row.querySelector(".liftmeta").textContent : "",
      check: row ? row.querySelector(".liftstatus").textContent : ""
    };
  });
  expect(r.meta, "printed sheet reflects the stepped working load").toContain("Load 75"); // pre-fix: Load 60 (boot rows)
  expect(r.check, "no set was logged — no ✓ mark appears either way").toBe("");
  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e)), "no console errors").toEqual([]);
});

/* The load leg above needs the lift view; the done/✓ leg is leg-only — a
   partial set shows in the day summary ("min left") but never a ✓ (that
   needs a whole lift done). So: complete the whole lift behind the lift
   view, then print. Each Set Done starts a rest, so the rest-peek dance
   (details → set row → tap) is needed to log the next set on the same lift;
   the last set's goNextBtn then navigates away. */
test("print sheet shows a completed lift's ✓ after finishing it in the lift view (U163)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  await seed(page, {
    v: 2, cur: "fri", idx: 0,
    state: { "fri:0": { done: 0, load: 60, reps: 6, rir: 2, topHits: 0, lastRir: null, sets: [] } },
    liftHistory: {}
  });
  expect(await page.locator('.liftrow[data-i="0"] .liftstatus').innerText(),
    "boot rows carry no ✓").toBe("");

  await page.locator('.liftrow[data-i="0"]').click();
  await expect(page.locator("#exName")).toBeVisible();
  /* log the sets in the lift view — never returning to day view. Each Set
     Done starts a rest; between sets peek open → tap the set row into edit
     (lifts rest-quiet) → skip the rest. Keyboard Enter on #detailsBtn
     toggles the peek; a mouse click alone races the rest tick (which
     blurs timerBar focus on phase changes) and the button's own label
     swap. Re-focus + re-press until the peek lands — each press is a
     plain toggle, so a retry is safe. The /active/ wait comes after the
     peek: the rest only arms on the first tick (~200 ms), so waiting for
     the class before the peek races its own blur. */
  for (let s = 0; s < 2; s++) {
    await page.locator("#doneBtn").click();
    for (let tries = 0; tries < 5; tries++) {
      await page.locator("#detailsBtn").focus();
      await page.keyboard.press("Enter");
      try { await expect(page.locator("#app")).toHaveClass(/show-details/); break; }
      catch (e) { if (tries === 4) throw e; }
    }
    await expect(page.locator("#timerBar")).toHaveClass(/active/);
    await page.locator('.setrow[data-set="' + s + '"]').click(); // tap into edit (lifts rest-quiet)
    await expect(page.locator("#doneBtn")).toBeVisible();
    await page.locator("#skipRest").click(); // end the rest so the next Set Done logs
    await expect(page.locator("#timerBar")).not.toHaveClass(/active/);
  }
  /* hide the peek — finishes the open edit so the next Set Done logs a fresh
     set rather than committing the edit */
  await page.locator("#detailsBtn").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#doneBtn")).not.toHaveText(/Done editing/);
  await page.locator("#doneBtn").click(); // third set — the lift completes; #goNextBtn appears below
  await expect(page.locator("#goNextBtn")).not.toHaveAttribute("hidden"); // lift complete — navigated away
  expect(await page.evaluate(() => getComputedStyle(document.getElementById("dayView")).display),
    "we never returned to the day view").toBe("none");

  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });
  const r = await page.evaluate(() => {
    const row = document.querySelector('.liftrow[data-i="0"]');
    return {
      meta: row ? row.querySelector(".liftmeta").textContent : "",
      check: row ? row.querySelector(".liftstatus").textContent : "",
      done: row ? row.classList.contains("done") : false
    };
  });
  expect(r.check, "printed sheet shows the ✓ of the lift finished in lift view").toBe("✓"); // pre-fix: "" (boot rows)
  expect(r.done, "printed row carries the done class").toBe(true);
  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e)), "no console errors").toEqual([]);
});

/* Non-print regression for the refresh: dispatching beforeprint in normal
   flow must not break the current view, and renderDay must not disturb the
   focused lift-view element (it rebuilds only #dayView internals — a
   focused day row can exist only in day view, where the rebuild is a
   refresh). Here #doneBtn is focused mid-flow: after beforeprint it must
   still be focused and still log the set. */
test("beforeprint in normal flow keeps the lift view and its focus (U164)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  await seed(page, {
    v: 2, cur: "fri", idx: 0,
    state: { "fri:0": { done: 0, load: 60, reps: 6, rir: 2, topHits: 0, lastRir: null, sets: [] } },
    liftHistory: {}
  });
  await page.locator('.liftrow[data-i="0"]').click();
  await expect(page.locator("#exName")).toBeVisible();
  await page.locator("#doneBtn").focus();

  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(page.locator("#exName")).toBeVisible(); // still in the lift view
  expect(await page.evaluate(() => document.activeElement && document.activeElement.id),
    "renderDay rebuilt only day internals; the lift view's focus is untouched").toBe("doneBtn");
  await expect(page.locator("#doneBtn")).toBeVisible();
  await page.locator("#doneBtn").click(); // the focused button still logs its set
  await expect(page.locator("#timerBar")).toHaveClass(/active/);
  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e)), "no console errors").toEqual([]);
});

test("print sheet hides day-switcher chrome (U138)", async ({ page }) => {
  await page.goto(url);
  await page.emulateMedia({ media: "print" });
  const d = await page.evaluate(() => {
    const s = (sel) => getComputedStyle(document.querySelector(sel)).display;
    return {
      cluster: s("#dayCluster"), prev: s("#dayPrev"), next: s("#dayNext"), title: s("#dayTitle"),
      tabBoxes: document.querySelector(".daytab").getClientRects().length
    };
  });
  expect(d.cluster).toBe("none"); // pre-fix: flex
  expect(d.prev).toBe("none"); // pre-fix: grid
  expect(d.next).toBe("none"); // pre-fix: grid
  expect(d.tabBoxes).toBe(0); // day tabs inherit the hidden cluster; pre-fix: visible
  expect(d.title).not.toBe("none"); // the day title must still print
});

test("rest live region is not rewritten on every tick (U136)", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-06T10:00:00") });
  await page.goto(url);
  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click(); // starts a rest with a fixed label/msg
  await page.evaluate(() => {
    window.__liveMut = 0;
    new MutationObserver(() => { window.__liveMut++; }).observe(
      document.getElementById("restLive"), { childList: true, characterData: true, subtree: true });
  });
  const text = await page.locator("#restLive").innerText();
  await page.clock.runFor(1000); // ~5 ticks; pre-fix rewrote the unchanged text each time
  expect(await page.locator("#restLive").innerText()).toBe(text);
  expect(await page.evaluate(() => window.__liveMut), "unchanged live text must not mutate on ticks").toBe(0);
});

test("forced colors keep day selection and status dots distinct (U135)", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-08T10:00:00") }); // Sunday
  const lh = {};
  for (let i = 0; i < 8; i++) lh["fri:" + i] = [{ date: "2026-11-06", load: 60, reps: 6, rir: 2, setsDone: 3 }];
  lh["sat:0"] = [{ date: "2026-11-07", load: 60, reps: 6, rir: 2, setsDone: 3 }]; // partial Saturday
  await seed(page, { v: 5, cur: "sun", idx: 0, bodyweight: 165, state: {}, liftHistory: lh, sessionLog: [] });
  await page.emulateMedia({ forcedColors: "active" });
  const r = await page.evaluate(() => {
    const dot = (s) => {
      const e = document.querySelector(".daytab." + s + " .dwdot"), c = getComputedStyle(e);
      return { bg: c.backgroundColor, bs: c.borderStyle };
    };
    return {
      onOutline: getComputedStyle(document.querySelector(".daytab.on")).outlineStyle,
      done: dot("done"), partial: dot("partial"), today: dot("today")
    };
  });
  expect(r.onOutline).toBe("solid"); // pre-fix: none — selected day indistinguishable
  expect(r.partial.bs).toBe("dashed"); // pre-fix: solid
  expect(r.done.bg).not.toBe(r.today.bg); // pre-fix: both white
});

/* Label in Name (WCAG 2.5.3, v393): a voice-control user saying the visible
   words must match the control, so each dynamic button's accessible name
   leads with / verbatim-contains its visible text (the house pattern from
   v214/v242/v281/v353). Playwright's toHaveAccessibleName uses an exact
   match, so these assertions read the computed name and check containment
   directly — that keeps the descriptive suffixes legal. */
test("dynamic button names contain their visible text (Label in Name, v393)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  const nameOf = (sel) => page.evaluate((s) => {
    const el = document.querySelector(s);
    return el && el.getAttribute("aria-label");
  }, sel);

  /* fri:0 complete (3/3 sets), fri:1 still open — doneBtn reads the complete
     state and goNextBtn names the next open lift. */
  await seed(page, {
    v: 5, cur: "fri", idx: 0, bodyweight: 165, bodyweightSet: false,
    state: {
      "fri:0": { done: 3, load: 60, reps: 6, rir: 2, sets: [{ load: 60, reps: 6, rir: 2 }, { load: 60, reps: 6, rir: 2 }, { load: 60, reps: 6, rir: 2 }] },
      "fri:1": { done: 0, load: 50, reps: 6, rir: 2, sets: [] }
    },
    liftHistory: {}, sessionLog: []
  });
  await page.locator(".liftrow").first().click();

  await expect(page.locator("#doneBtn")).toHaveText("✓ Add extra set");
  expect(await nameOf("#doneBtn"), "complete Set Done name leads with its visible text")
    .toContain("Add extra set"); // pre-fix: "All sets done. Tap to add an extra set."

  const goText = await page.locator("#goNextBtn").innerText();
  expect(goText, "goNextBtn is showing the next-lift state").toMatch(/^Next: .+ →$/);
  expect(await nameOf("#goNextBtn"), "next-lift button name contains its visible text")
    .toContain(goText.replace(/\s*→\s*$/, "")); // pre-fix: "Go to the next unfinished lift: <name>"

  /* rest screen: #plus15 is visible with a "+15" label */
  await page.locator("#doneBtn").click(); // extra set -> rest starts
  await expect(page.locator("#timerBar")).toHaveClass(/active/);
  await expect(page.locator("#plus15")).toHaveText("+15");
  expect(await nameOf("#plus15"), "+15 name contains its visible text")
    .toContain("+15"); // pre-fix: "Add 15 seconds to rest"

  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e)), "no console errors").toEqual([]);
});

/* Rest-peek focus landings (v395): while a rest runs and the workout is
   peeked open, rest-quiet hides #exName (style.css:356), yet openLift() /
   navigateLift() called .focus() on it unguarded. The row path rebuilds the
   day list under the focused row, so focus fell to <body>; the chevron path
   left focus stranded on the chevron (engine-dependent). Both now fall back
   to the visible #detailsBtn ("Hide workout"). Non-rest landings on #exName
   are pinned by "view changes place keyboard focus..." above. */
test("rest peek: chevron and row navigation land focus on #detailsBtn, not <body> (v395)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.setViewportSize({ width: 390, height: 667 });
  await page.goto(url);

  /* log a set by keyboard so the rest starts, then open the peek */
  await page.locator(".liftrow").first().focus();
  await page.keyboard.press("Enter");
  await page.locator("#doneBtn").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#timerBar")).toHaveClass(/active/);
  await page.locator("#detailsBtn").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#app")).toHaveClass(/show-details/);
  await expect(page.locator("#app")).toHaveClass(/rest-quiet/);
  await expect(page.locator("#exName")).toBeHidden();

  /* chevron chain: keyboard-activate the next-lift chevron in the peek */
  await page.locator("#nextLift").focus();
  await page.keyboard.press("Enter");
  expect(await page.evaluate(() => document.activeElement && document.activeElement.id),
    "chevron nav in a rest peek falls back to the visible #detailsBtn").toBe("detailsBtn"); // pre-fix: "nextLift"

  /* row chain: Back to the peeked day view, then open a row by keyboard */
  await page.locator("#backBtn").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#dayView")).toBeVisible();
  await page.locator(".liftrow").nth(2).focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200); // let Chrome settle focus off the now-hidden row
  expect(await page.evaluate(() => document.activeElement && document.activeElement.tagName),
    "row open in a rest peek must not drop focus to <body>").not.toBe("BODY"); // pre-fix: BODY
  expect(await page.evaluate(() => document.activeElement && document.activeElement.id),
    "row open in a rest peek falls back to the visible #detailsBtn").toBe("detailsBtn");

  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e)), "no console errors").toEqual([]);
});

/* Direct-edit inputs carry field-specific names (survey round 4 T1-2, v396):
   editValue() labelled both tap-to-type inputs "Enter value", so a rotor /
   elements list showed two indistinguishable "Enter value" entries and the
   mid's visible field word ("Load (lb)" / "Reps") was lost on activation.
   Each input's accessible name now contains its field word. */
test("direct-edit inputs have field-specific names (v396)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.setViewportSize({ width: 390, height: 667 });
  await page.goto(url);
  await page.locator(".liftrow").first().focus();
  await page.keyboard.press("Enter");

  /* load mid: keyboard-activate -> the .vin input is named for Load */
  await page.locator("#loadVal").locator("..").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".vin")).toBeVisible();
  await expect(page.locator(".vin")).toHaveAccessibleName("Enter load (lb)"); // pre-fix: "Enter value"
  await page.keyboard.press("Escape");

  /* reps mid: keyboard-activate -> the .vin input is named for Reps */
  await page.locator("#repVal").locator("..").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".vin")).toBeVisible();
  await expect(page.locator(".vin")).toHaveAccessibleName("Enter reps"); // pre-fix: "Enter value"
  await page.keyboard.press("Escape");

  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e)), "no console errors").toEqual([]);
});

/* ND-2 (v408): assisted loads read as bare negatives ("-45") to screen
   readers. The visual negative convention (N26) is deliberate and unchanged;
   the accessible layer expands it — role=button surfaces carry aria-labels
   with the help wording, static lines carry sr-only suffixes. Pre-fix every
   assertion below fails (names read "minus 45 …" / no .sr-only anywhere). */
async function seedAssist(page, over) {
  await seed(page, {
    v: 5, cur: "sun", idx: 1, bodyweight: 165, sessionLog: [],
    state: { "sun:1": { done: over.done, load: over.load, reps: over.reps, rir: over.rir, sets: over.sets } },
    liftHistory: over.history || {}
  });
  await page.locator('.liftrow[data-i="1"]').click();
}

test("assisted set-log rows and load mid announce help, not bare negatives (ND-2)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.setViewportSize({ width: 390, height: 667 });
  await seedAssist(page, {
    done: 1, load: 45, reps: 6, rir: 2,
    sets: [{ load: 45, reps: 6, rir: 2 }],
    /* one banked entry so renderPrev's normal path paints "Prev: -45×6" */
    history: { "sun:1": [
      { date: "2026-11-01", load: 45, reps: 6, rir: 2, hitTop: true, setsDone: 3, assist: true, exId: "sun-pullups" }
    ] }
  });

  /* Group A.1: the done set row (role=button) names the help */
  const row = page.locator('.setrow[data-set="0"]');
  await expect(row).toHaveAccessibleName(/help 45 lb/);
  expect(await row.getAttribute("aria-label")).toContain("-45");

  /* Group A.2: the load mid's name contains its visible "-45" + the help */
  const mid = page.locator("#loadVal").locator("..");
  await expect(mid).toHaveAccessibleName(/help 45 lb/);
  expect(await mid.getAttribute("aria-label")).toContain("Load (lb) -45");

  /* stepper clicks move the assist value — the mid's name must follow */
  await page.locator("#loadUp").click();
  await expect(page.locator("#loadVal")).toHaveText("-42.5");
  await expect(mid).toHaveAccessibleName(/help 42\.5 lb/);

  /* Group A.3: the direct-edit input names the help amount */
  await mid.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".vin")).toHaveValue("-42.5");
  await expect(page.locator(".vin")).toHaveAccessibleName(/amount of help/);
  await page.keyboard.press("Escape");

  /* live patch on edit (A.1 second path): a stepper click while editing
     set 1 must refresh the row's name, not just its visible text. The hold
     repeater (400 ms + 70 ms ticks) makes the exact landing count fluid, so
     assert the CONTRACT: the row name tracks whatever loadVal shows. */
  await row.click();
  await expect(page.locator("#doneBtn")).toHaveText("Done editing");
  await page.locator("#loadDown").click();
  await expect(row).toHaveAccessibleName(/help [\d.]+ lb/);
  const shown = (await page.locator("#loadVal").textContent()).replace(/^[-–]/, "");
  expect(shown, "load mid shows a value").toMatch(/^[\d.]+$/);
  await expect(row).toHaveAccessibleName(new RegExp("help " + shown.replace(".", "\\.") + " lb")); // patched name follows the step

  /* Group B.4: the prev line carries the sr-only suffix on the banked set.
     The seeded entry has no sets[] so it paints "Prev: -45×6 × 3 sets";
     -45 + sr-only " lb help" sits between "Prev: " and "×6" — textContent
     reads "Prev: -45 lb help×6 × 3 sets"; minus the clipped span it reads
     exactly "Prev: -45×6 × 3 sets". */
  await expect(page.locator("#prevLine .sr-only")).toHaveCount(1);
  expect(await page.locator("#prevLine .sr-only").textContent()).toBe(" lb help");
  await expect(page.locator("#prevLine")).toHaveText("Prev: -45 lb help×6 × 3 sets");
  const prevVisible = await page.evaluate(() => {
    const el = document.getElementById("prevLine");
    const walk = (n) => n.nodeType === 3 ? n.textContent
      : (n.classList && n.classList.contains("sr-only")) ? "" : Array.from(n.childNodes).map(walk).join("");
    return Array.from(el.childNodes).map(walk).join("");
  });
  expect(prevVisible, "visible glyphs unchanged").toBe("Prev: -45×6 × 3 sets");

  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e)), "no console errors").toEqual([]);
});

test("assisted suggest line carries sr-only help suffixes (ND-2)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.setViewportSize({ width: 390, height: 667 });
  /* sunday.spec.js:136's proven shape: two hitTop entries at reps 8 (the
     top of the assisted pull-up's 6–6 range… its r is 6, top 6 — 8 hits the
     bar) so suggestLoad qualifies twice and the "try" branch paints */
  await seedAssist(page, {
    done: 0, load: 0, reps: 8, rir: 2, sets: [],
    history: { "sun:1": [
      { date: "2026-10-25", load: 45, reps: 8, rir: 2, hitTop: true, setsDone: 3, assist: true, exId: "sun-pullups" },
      { date: "2026-11-01", load: 45, reps: 8, rir: 2, hitTop: true, setsDone: 3, assist: true, exId: "sun-pullups" }
    ] }
  });

  /* qualified=2 branch: base ("Last …: -45 …") + try number both suffixed */
  await expect(page.locator("#suggestText")).toContainText("hit top twice");
  expect(await page.locator("#suggestText .sr-only").count(), "base + try suffixes").toBe(2);
  /* visible glyphs: strip every sr-only span (clipped text still counts in
     innerText) — the rendered line must read exactly as pre-fix painted it */
  const visible = await page.evaluate(() => {
    const el = document.getElementById("suggestText");
    const walk = (n) => n.nodeType === 3 ? n.textContent
      : (n.classList && n.classList.contains("sr-only")) ? "" : Array.from(n.childNodes).map(walk).join("");
    return Array.from(el.childNodes).map(walk).join("");
  });
  expect(visible, "visible glyphs byte-identical").toBe("Last Nov 1: -45 × 8 @2 RIR (hit top twice) → try -42.5");

  /* visible glyphs byte-identical; textContent gains the two sr-only
     suffixes verbatim ("-45"→"-45 lb help", "-42.5"→"-42.5 lb help") */
  await expect(page.locator("#suggestText")).toHaveText("Last Nov 1: -45 lb help × 8 @2 RIR (hit top twice) → try -42.5 lb help");

  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e)), "no console errors").toEqual([]);
});

test("assisted rest-prep load carries sr-only help suffix; non-assist surfaces stay bare (ND-2)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.setViewportSize({ width: 390, height: 667 });
  await page.clock.install({ time: new Date("2026-11-08T10:00:00") });
  await page.goto(url);
  await page.evaluate(() => {
    localStorage.clear();
    const state = {};
    state["sun:0"] = { done: 2, load: 180, reps: 10, rir: 2, sets: [] };
    state["sun:1"] = { done: 0, load: 45, reps: 8, rir: 2, sets: [] };
    localStorage.setItem("gym-tool-v2", JSON.stringify({
      v: 5, cur: "sun", idx: 0, bodyweight: 75, state, liftHistory: {}, sessionLog: [],
      active: { id: "ses_nd2", date: "", day: "sun", startedAt: Date.now() - 600000, endedAt: null, accSec: 600, runningSince: null, status: "active" }
    }));
  });
  await page.reload();
  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click();
  await expect(page.locator("#timerBar")).toHaveClass(/active/);

  /* Group B.6: sr-only " lb help" after the visible "-45" */
  await expect(page.locator("#restPrepLoad .sr-only")).toHaveCount(1);
  expect(await page.locator("#restPrepLoad .sr-only").textContent()).toBe(" lb help");
  /* textContent carries the sr-only suffix ("-45 lb help"); the visible
     glyphs (text minus the clipped span) still read exactly "-45" */
  await expect(page.locator("#restPrepLoad")).toHaveText("-45 lb help");
  const restVisible = await page.evaluate(() => {
    const el = document.getElementById("restPrepLoad");
    const sr = el.querySelector(".sr-only");
    return Array.from(el.childNodes).filter((n) => n !== sr).map((n) => n.textContent).join("");
  });
  expect(restVisible, "visible glyphs unchanged: bare -45").toBe("-45");

  /* Group A.2 non-assist inverse: the load mid of a plain lift keeps NO
     aria-label and its name stays its visible text (v353 pattern). skipRest
     lands on sun:1 (the pull-up just prepped) — back out, open sun:0 */
  await page.locator("#skipRest").click();
  await page.locator("#backBtn").click();
  await page.locator(".liftrow").first().click();
  await expect(page.locator("#loadVal")).toHaveText("180");
  expect(await page.locator("#loadVal").locator("..").getAttribute("aria-label"), "non-assist mid: no label invented").toBeNull();
  await expect(page.locator("#loadVal").locator("..")).toHaveAccessibleName(/180/);

  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e)), "no console errors").toEqual([]);
});


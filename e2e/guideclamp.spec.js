/* Dec 8 — the guide's clamp hid the tempo line on the Sunday superset lifts.
   The clamp is now 4 (a max, not a height) and the tempo wraps, including
   under wider-than-SF fonts. These checks assert GEOMETRY, not pixels: the
   tempo line must end inside the guide block and the cue's lines must fit
   the clamp, on every Sunday superset lift, at both phone sizes. The control
   (Calf press, short cue) pins the case that always fit.                   */
const { test, expect } = require("@playwright/test");
const path = require("path");

const url = "file://" + path.resolve(__dirname, "..", "index.html");

/* Sunday is the subject; pin a Sunday clock so the seeded day and the header
   agree on any run day. */
test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-08T10:00:00") });
});

async function seedSunday(page) {
  await page.goto(url);
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("gym-tool-v2", JSON.stringify({
      v: 4, cur: "sun", idx: 0, bodyweight: 75, state: {}, liftHistory: {}, sessionLog: []
    }));
  });
  await page.reload();
}

/* row 5 (Pec deck fly ↔ Reverse pec deck) is the remaining superset — the
   longest cue in the program. Row 3 (Incline DB fly, plain since Dec 13) and
   row 7 (Calf press) are short-cue controls.                                */
const SUPERSET_ROWS = [5];
const CONTROL_ROW = 7;

async function guideGeometry(page) {
  return page.evaluate(() => {
    const guide = document.querySelector(".guide");
    const tempo = document.getElementById("tempoLine");
    const cue = document.getElementById("exCue");
    return {
      name: document.getElementById("exName").textContent,
      guideBottom: guide.getBoundingClientRect().bottom,
      tempoBottom: tempo.getBoundingClientRect().bottom,
      cueLines: cue.getClientRects().length,
      cueLineHeight: parseFloat(getComputedStyle(cue).lineHeight),
      guideClientH: guide.clientHeight,
      scrollH: document.documentElement.scrollHeight,
      innerH: window.innerHeight
    };
  });
}

function expectGuideFits(m, label) {
  expect(m.tempoBottom, label + ": the tempo line must end inside the guide block (the clamp hid it)")
    .toBeLessThanOrEqual(m.guideBottom + 0.5);
  expect(m.cueLines * m.cueLineHeight, label + ": the cue's " + m.cueLines + " lines must fit the guide clamp")
    .toBeLessThanOrEqual(m.guideClientH);
}

/* Verdana stands in for wider Linux/Android font substitution. Injected per
   test, never persisted. */
const WIDE_STYLE = "*{font-family:Verdana!important}";

async function injectWideFont(page) {
  await page.addStyleTag({ content: WIDE_STYLE });
  await page.waitForTimeout(200);
}

for (const size of [{ width: 390, height: 667 }, { width: 390, height: 844 }]) {
  test.describe(`guide clamp 390x${size.height}`, () => {
    test.use({ viewport: size });

    test("the tempo line paints inside the guide on the Sunday superset lift", async ({ page }) => {
      await seedSunday(page);
      for (const row of SUPERSET_ROWS) {
        await page.locator(".liftrow").nth(row).click();
        await expect(page.locator("#exName")).toBeVisible();
        await expect(page.locator("#tempoLine")).toBeAttached();

        const m = await guideGeometry(page);
        expectGuideFits(m, m.name);
        expect(m.scrollH, m.name + ": one screen, no scroll").toBeLessThanOrEqual(m.innerH + 1);

        await page.locator("#backBtn").click();
      }
    });

    test("the short-cue control still fits and shows the tempo", async ({ page }) => {
      await seedSunday(page);
      await page.locator(".liftrow").nth(CONTROL_ROW).click();
      await expect(page.locator("#exName")).toBeVisible();

      const m = await guideGeometry(page);
      expect(m.name, "the control is Calf press").toBe("Calf press");
      expectGuideFits(m, m.name);
      expect(m.scrollH, m.name + ": one screen, no scroll").toBeLessThanOrEqual(m.innerH + 1);
    });
  });
}

/* Wide-font reproductions at the tall gate viewport. The one-screen check is
   intentionally omitted here: a wider guide may scroll rather than hide the
   tempo; the SF one-screen pins above still stand. */
test.describe("guide clamp under a wide font (Verdana) 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the tempo line paints inside the guide on the Sunday superset lift", async ({ page }) => {
    await seedSunday(page);
    await injectWideFont(page);
    for (const row of SUPERSET_ROWS) {
      await page.locator(".liftrow").nth(row).click();
      await expect(page.locator("#exName")).toBeVisible();
      await expect(page.locator("#tempoLine")).toBeAttached();

      const m = await guideGeometry(page);
      expect(m.tempoBottom, m.name + ": the tempo line must end inside the guide block under Verdana")
        .toBeLessThanOrEqual(m.guideBottom + 0.5);

      await page.locator("#backBtn").click();
    }
  });

  test("the short-cue control still fits and shows the tempo under Verdana", async ({ page }) => {
    await seedSunday(page);
    await injectWideFont(page);
    await page.locator(".liftrow").nth(CONTROL_ROW).click();
    await expect(page.locator("#exName")).toBeVisible();

    const m = await guideGeometry(page);
    expect(m.name, "the control is Calf press").toBe("Calf press");
    expect(m.tempoBottom, m.name + ": the tempo line must end inside the guide block under Verdana")
      .toBeLessThanOrEqual(m.guideBottom + 0.5);
  });
});
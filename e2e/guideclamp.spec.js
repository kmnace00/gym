/* Dec 8 — the guide's 2-line clamp silently hid the tempo line on the two
   Sunday superset lifts: their long cues filled the clamp, so the tempo
   (B3-26: it follows the lifter into every lift) laid out below the clip —
   invisible. The clamp is now 3. These checks assert GEOMETRY, not pixels:
   the tempo line must end inside the guide block and the cue's lines must
   fit the clamp, on every Sunday superset lift, at both phone sizes. The
   control (Calf press, short cue) pins the case that always fit.          */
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

/* rows 3 and 5 are the superset lifts (Incline DB fly ↔ DB lateral raise,
   Pec deck fly ↔ Reverse pec deck) — the two longest cues in the program.
   Row 7 (Calf press) is the short-cue control.                            */
const SUPERSET_ROWS = [3, 5];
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

for (const size of [{ width: 390, height: 667 }, { width: 390, height: 844 }]) {
  test.describe(`guide clamp 390x${size.height}`, () => {
    test.use({ viewport: size });

    test("the tempo line paints inside the guide on every Sunday superset lift", async ({ page }) => {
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
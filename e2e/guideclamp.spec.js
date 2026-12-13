/* Dec 8 — the guide's 2-line clamp silently hid the tempo line on the two
   Sunday superset lifts: their long cues filled the clamp, so the tempo
   (B3-26: it follows the lifter into every lift) laid out below the clip —
   invisible. The clamp is now 3. These checks assert GEOMETRY, not pixels:
   the tempo line must end inside the guide block and the cue's lines must
   fit the clamp, on every Sunday superset lift, at both phone sizes. The
   control (Calf press, short cue) pins the case that always fit.
   Dec 13 (round-10 item 4): under wider-than-SF fonts the tempo chunk still
   clipped — the nowrap chunk couldn't fit after the 105-char cue's line 3,
   wrapped whole to line 4 and the 3-line clamp cut it (Linux CI measured
   tempoBottom 324.03 vs guideBottom 304.03; SF leaves ~293px free for the
   225.5px tempo, so macOS never saw it). The clamp is now 4 (a max, not a
   height — byte-identical under SF) and the tempo wraps. The wide-font
   tests below inject Verdana (~20% wider: cue measures 872.3px vs SF's
   724.6px — probe Dec 13) and assert the same geometry; they fail pre-fix. */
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

/* Widest common face on the test runner (probe Dec 13: Verdana 872.3px vs
   SF 724.6px for the superset cue — +20.4%). Injected per test, never
   persisted: it stands in for Linux/Android-like substitution, the other
   runs' clip. */
const WIDE_STYLE = "*{font-family:Verdana!important}";

async function injectWideFont(page) {
  await page.addStyleTag({ content: WIDE_STYLE });
  await page.waitForTimeout(200);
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

/* Dec 13 — wide-font (Verdana) reproductions at the tall gate viewport,
   390x844. Pre-fix the superset rows clip (row 3: tempoBottom 325.03 vs
   guideBottom 304.03 — the nowrap chunk wrapped whole to line 4 past the
   3-line clamp) and the control loses it too (row 5's cue alone needs 3
   wide lines, tempo a 4th). Post-fix (clamp 4, tempo wraps) the tempo ends
   inside the guide; the one-screen check is dropped here — under wide
   fonts the guide legitimately grows a line and the lift view scrolls
   (scroll beats an invisible tempo; the SF one-screen pins above stand). */
test.describe("guide clamp under a wide font (Verdana) 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the tempo line paints inside the guide on every Sunday superset lift", async ({ page }) => {
    await seedSunday(page);
    await injectWideFont(page);
    for (const row of SUPERSET_ROWS) {
      await page.locator(".liftrow").nth(row).click();
      await expect(page.locator("#exName")).toBeVisible();
      await expect(page.locator("#tempoLine")).toBeAttached();

      const m = await guideGeometry(page);
      expect(m.tempoBottom, m.name + ": the tempo line must end inside the guide block under Verdana (the 3-line clamp + nowrap hid it)")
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
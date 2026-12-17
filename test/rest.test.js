const test = require("node:test");
const assert = require("node:assert");
const R = require("../rest.js");

test("canAdvance only when the completed lift is still the visible one", () => {
  assert.equal(R.canAdvance(true, "fri", "fri", 0, 0, true), true);
  assert.equal(R.canAdvance(false, "fri", "fri", 0, 0, true), false); // manual nav cleared pending
  assert.equal(R.canAdvance(true, "fri", "sat", 0, 0, true), false);  // switched day
  assert.equal(R.canAdvance(true, "fri", "fri", 1, 0, true), false);  // switched lift
  assert.equal(R.canAdvance(true, "fri", "fri", 0, 0, false), false); // lift not complete
});

test("nextLift goes forward, wraps to the earliest open lift, and -1 only when the day is done", () => {
  assert.equal(R.nextLift(0, 8, 3, 3), 3);     // an open lift ahead wins
  assert.equal(R.nextLift(1, 8, 2, 0), 2);     // ...even when an earlier lift is also open
  assert.equal(R.nextLift(6, 8, 7, 7), 7);
  assert.equal(R.nextLift(0, 8, -1, 5), 5);    // nothing open after 0 → wrap
  assert.equal(R.nextLift(7, 8, -1, 2), 2);    // last lift done, lift 3 still open
  assert.equal(R.nextLift(3, 8, -1, 3), 3);    // only the current lift is open → stay on it
  assert.equal(R.nextLift(7, 8, -1, -1), -1);  // whole day done → two-tap Finish
  assert.equal(R.nextLift(0, 8, -1), -1,      // no wrap info means "nothing open", not "index 1"
    "the old idx+1 fallback is gone");
});

test("finish guard arms a window and expires", () => {
  const until = R.armFinish(1000);
  assert.equal(until, 3600);
  assert.equal(R.finishArmed(1000, until), true);
  assert.equal(R.finishArmed(until, until), true);
  assert.equal(R.finishArmed(until + 1, until), false);
  assert.equal(R.finishArmed(1000, 0), false); // never armed
  assert.equal(R.armFinish(1000, 1000), 2000);
});

test("finish tap window has no dead gap before its reset", () => {
  const t0 = 1000;
  const until = R.armFinish(t0);
  assert.equal(until - t0, 2600, "the arm matches the 2600 ms reset timer");
  assert.equal(R.finishArmed(t0 + 2550, until), true, "a confirm tap in the old 100 ms gap is still valid");
  assert.equal(R.finishArmed(t0 + 2601, until), false);
});

test("advanceLabel matches the three GO states", () => {
  assert.equal(R.advanceLabel(false, false), "Start next set");
  assert.equal(R.advanceLabel(true, false), "Next lift");
  assert.equal(R.advanceLabel(true, true), "Finish");
});

test("restMsg picks the partials or stretch cue, prefixing only when lengthened", () => {
  const partials = "Add bottom-half partials to failure — then rest.";
  const stretch = "Stretch — set up the next set.";
  const prefix = "+30s for 0–1 RIR · ";
  assert.equal(R.restMsg("partials", 120, 120), partials);
  assert.equal(R.restMsg("partials", 150, 120), prefix + partials);
  assert.equal(R.restMsg("", 120, 120), stretch);
  assert.equal(R.restMsg(undefined, 90, 120), stretch);       // shorter than base
  assert.equal(R.restMsg("", 150, 120), prefix + stretch);    // only when sec > base
  assert.equal(R.restMsg("partials", 121, 120), prefix + partials);
  assert.equal(R.restMsg("", 120, 120, "New PR — 60 lb × 6"), "New PR — 60 lb × 6");
  assert.equal(R.restMsg("", 150, 120, "New PR — 60 lb × 6"), prefix + "New PR — 60 lb × 6");
  /* ND-1 (v407): the partials cue leads but no longer swallows a PR hint —
     the longest hint app.js builds ("New PR — 1,000 lb × 12 (est. 1RM 1500)")
     fits beside it; an empty hint keeps partials byte-identical. */
  assert.equal(R.restMsg("partials", 120, 120, "New PR — 60 × 6"), partials + " New PR — 60 × 6");
  assert.equal(R.restMsg("partials", 150, 120, "New PR — 60 × 6"), prefix + partials + " New PR — 60 × 6");
  assert.equal(R.restMsg("partials", 120, 120, "New PR"), partials + " New PR");
  assert.equal(R.restMsg("partials", 120, 120, ""), partials);
});

test("goLabel matches the three GO-screen states", () => {
  assert.equal(R.goLabel(false, false), "Next set — go.");
  assert.equal(R.goLabel(false, true), "Next set — go.");
  assert.equal(R.goLabel(true, false), "Lift done — next up.");
  assert.equal(R.goLabel(true, true), "Workout complete — nice work.");
});

test("prepTarget picks this lift, then the next one, and hides otherwise", () => {
  assert.equal(R.prepTarget("active", -1, 0, 3, 0, 1), 0);   // sets still open
  assert.equal(R.prepTarget("paused", -1, 2, 3, 0, 1), 0);
  assert.equal(R.prepTarget("idle", -1, 0, 3, 0, 1), -1);
  assert.equal(R.prepTarget("go", -1, 0, 3, 0, 1), -1);
  assert.equal(R.prepTarget("active", 0, 0, 3, 0, 1), -1);   // editing a logged set
  assert.equal(R.prepTarget("active", 2, 1, 3, 0, 1), -1);
  assert.equal(R.prepTarget("active", -1, 3, 3, 0, 1), 1);   // lift done -> next lift
  assert.equal(R.prepTarget("active", -1, 4, 3, 2, 0), 0);   // extra sets, wrap to earliest open
  assert.equal(R.prepTarget("active", -1, 3, 3, 0, -1), -1); // whole day done
});

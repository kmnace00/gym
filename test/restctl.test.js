/* Rest controller: orchestration between the pure clock (machine.js) and the
   shell. Frozen clock, injected deps, no DOM and no real timers.             */
const test = require("node:test");
const assert = require("node:assert");
const M = require("../machine.js");
const R = require("../rest.js");
const C = require("../restctl.js");

function mk(over) {
  const clock = { t: 0 };
  const data = Object.assign({
    cur: "fri", idx: 0, len: 3, done: 0, sets: 3, exRest: 90, editSet: -1, firstOpen: -1,
    prep: (tIdx) => tIdx === 0
      ? { name: "Set 1 of 3", load: "60 lb", reps: "8" }
      : { name: "Next — Squat, Set 1 of 3", load: "100 lb", reps: "6" }
  }, over || {});
  const deps = {
    Machine: M, Rest: R,
    now: () => clock.t,
    cur: () => data.cur,
    idx: () => data.idx,
    dayLen: () => data.len,
    done: () => data.done,
    sets: () => data.sets,
    exRest: () => data.exRest,
    editSet: () => data.editSet,
    firstOpen: (from) => (typeof data.firstOpen === "function" ? data.firstOpen(from) : data.firstOpen),
    prep: (tIdx) => data.prep(tIdx)
  };
  if (data.elapsed !== undefined) deps.elapsed = () => data.elapsed;
  return { ctl: C.createRestController(deps), clock, data };
}

test("the GO screen promises only what skip() will do when the lift is incomplete (v196)", () => {
  /* done/sets can change mid-rest (the peek's menu actions): with 2 of 3
     sets done the label must offer the next set, not the next lift.        */
  const s = mk({ done: 2, sets: 3 });
  toGo(s);
  const v = s.ctl.view();
  assert.equal(v.msg, "Next set — go.");
  assert.equal(v.skipLabel, "Start next set");
});

test("the GO screen still promises the next lift when the lift is complete (v196)", () => {
  const s = mk({ done: 3, sets: 3, firstOpen: (from) => from > 0 ? 1 : 0 });
  toGo(s);
  const v = s.ctl.view();
  assert.equal(v.msg, "Lift done — next up.");
  assert.equal(v.skipLabel, "Next lift");
});

/** start a 90 s rest and run the frozen clock to GO */
function toGo(s, lastSet) {
  s.ctl.start(90, "Fri — set 1 done", lastSet !== false, "", "Up next — Set 2 of 3");
  s.clock.t = 90000;
  return s.ctl.tick(s.clock.t);
}

test("start opens an active rest with the shell's labels and three effects", () => {
  const s = mk();
  const out = s.ctl.start(90, "Fri — set 1 done", false, "", "Up next — Set 2 of 3");
  assert.deepEqual(out.state, { phase: "active", pending: false });
  assert.equal(out.view.phase, "active");
  assert.equal(out.view.secs, 90);
  assert.equal(out.view.progress, 0);
  assert.equal(out.view.label, "Fri — set 1 done");
  assert.equal(out.view.msg, "Stretch — set up the next set.");
  assert.equal(out.view.nextText, "Up next — Set 2 of 3");
  assert.equal(out.view.skipLabel, "End rest");
  assert.deepEqual(out.effects, [{ type: "closeDetails" }, { type: "blurIfOutside" }, { type: "pushSchedule", goAt: 90000, prepAt: 80000 }]);
});

test("start captures the lift for a pending advance, and prep shows while resting", () => {
  const s = mk();
  const out = s.ctl.start(90, "Fri — set 1 done", true, "", "");
  assert.equal(out.state.pending, true);
  assert.equal(out.view.showPrep, true);
  assert.equal(out.view.prepName, "Set 1 of 3");
  assert.equal(out.view.prepLoad, "60 lb");
  assert.equal(out.view.prepReps, "8");
});

test("the rest message carries a PR hint and a new rest clears it", () => {
  const s = mk();
  const out = s.ctl.start(90, "Fri — set 1 done", false, "", "", "New PR — 60 lb × 6");
  assert.equal(out.view.msg, "New PR — 60 lb × 6");
  const next = s.ctl.start(90, "Fri — set 2 done", false, "", "");
  assert.equal(next.view.msg, "Stretch — set up the next set.");
});

test("tick re-derives the remaining time from the timestamp", () => {
  const s = mk();
  s.ctl.start(90, "Fri — set 1 done", false, "", "");
  s.clock.t = 60000;
  const out = s.ctl.tick(s.clock.t);
  assert.equal(out.view.phase, "active");
  assert.equal(out.view.secs, 30);  // 90 − 60, not 90 − 300 ticks of 200 ms
  assert.deepEqual(out.effects, []);
});

test("tick flips to GO with vibrate → beep → notify", () => {
  const s = mk();
  const out = toGo(s, false);
  assert.equal(out.state.phase, "go");
  assert.equal(out.view.label, "GO");
  assert.equal(out.view.msg, "Next set — go.");
  assert.equal(out.view.skipLabel, "Start next set");
  assert.equal(out.view.progress, 1);
  assert.deepEqual(out.effects, [{ type: "vibrate", ms: 200 }, { type: "beep" }, { type: "notify" }, { type: "pushCancel" }]);
});

test("tick fires one silent heads-up at 10 s left; GO still notifies 10 s later", () => {
  const s = mk();
  s.ctl.start(90, "Fri — set 1 done", false, "", "Up next — Set 2 of 3");
  s.clock.t = 79999; // 1 ms short of the full 10 s lead — still quiet
  assert.deepEqual(s.ctl.tick(s.clock.t).effects, []);
  s.clock.t = 80000; // exactly 10 s before GO (90 s) — heads-up lands here
  const prep = s.ctl.tick(s.clock.t);
  assert.equal(prep.state.phase, "active");
  assert.deepEqual(prep.effects, [{ type: "notifyPrep" }]);
  s.clock.t = 80500;
  assert.deepEqual(s.ctl.tick(s.clock.t).effects, []); // 200 ms ticks must not repeat it
  s.clock.t = 89999; // 1 ms before GO — still only the heads-up so far
  assert.deepEqual(s.ctl.tick(s.clock.t).effects, []);
  s.clock.t = 90000; // exactly 10 s after the heads-up
  const go = s.ctl.tick(s.clock.t);
  assert.equal(go.state.phase, "go");
  assert.deepEqual(go.effects, [{ type: "vibrate", ms: 200 }, { type: "beep" }, { type: "notify" }, { type: "pushCancel" }]);
});

test("an extended rest keeps its heads-up used; +15 at GO starts a fresh one", () => {
  const s = mk();
  s.ctl.start(90, "Fri — set 1 done", false, "", "");
  s.clock.t = 80000;
  assert.deepEqual(s.ctl.tick(s.clock.t).effects, [{ type: "notifyPrep" }]);
  s.clock.t = 85000;
  assert.deepEqual(s.ctl.extend15().effects, [{ type: "pushSchedule", goAt: 105000, prepAt: 95000 }]);
  s.clock.t = 100000; // +15 pushed GO out to 105 s; no second heads-up on the way
  const late = s.ctl.tick(s.clock.t);
  assert.equal(late.state.phase, "active");
  assert.deepEqual(late.effects, []);
  s.clock.t = 105000;
  assert.equal(s.ctl.tick(s.clock.t).state.phase, "go");
  s.ctl.extend15(); // a 15 s rest from GO resets the flag
  s.clock.t = 110000; // 10 s left of the fresh 15 s rest
  assert.deepEqual(s.ctl.tick(s.clock.t).effects, [{ type: "notifyPrep" }]);
});

test("GO rewrites nextText and the timer-surface guard ignores a tap within 400 ms", () => {
  const s = mk();
  const go = toGo(s, false);
  assert.equal(go.view.nextText, "Up now — Set 2 of 3");
  s.clock.t = 90399;
  const early = s.ctl.skip(true);
  assert.deepEqual(early.effects, []);
  assert.equal(early.state.phase, "go");
  s.clock.t = 90400;
  const late = s.ctl.skip(true);
  assert.equal(late.state.phase, "idle");
});

test("skip(false) on a completed lift advances with advanceTo → commit → render", () => {
  const s = mk({ done: 3, firstOpen: 2 });
  toGo(s);
  const out = s.ctl.skip(false);
  assert.deepEqual(out.effects, [{ type: "pushCancel" }, { type: "advanceTo", idx: 2 }, { type: "commit" }, { type: "render" }]);
  assert.equal(out.state.pending, false);
  assert.equal(out.view.phase, "idle");
  assert.equal(out.view.msg, "Next lift — go.");
});

test("skip without a pending advance just idles with the set-skip copy", () => {
  const s = mk();
  const active = s.ctl.start(90, "Fri — set 1 done", false, "", "");
  assert.equal(active.state.pending, false);
  const skipped = s.ctl.skip(false);
  assert.equal(skipped.view.msg, "Skipped — next set, go.");
  const s2 = mk();
  toGo(s2);
  assert.equal(s2.ctl.skip(false).view.msg, "Next set — go.");
});

test("last lift needs two taps: arm, then finish inside the window", () => {
  const s = mk({ idx: 2, done: 3 });
  toGo(s);
  const armed = s.ctl.skip(false);
  assert.deepEqual(armed.effects, [{ type: "scheduleFinishReset", ms: 2600 }]);
  assert.equal(armed.view.skipLabel, "Tap again to finish");
  assert.equal(armed.state.phase, "go");
  const done = s.ctl.skip(false);
  assert.deepEqual(done.effects, [{ type: "pushCancel" }, { type: "finishWorkout" }]);
  assert.equal(done.view.msg, "Workout complete — nice work.");
});

test("the finish arm window and its reset timer stay the same length", () => {
  assert.equal(R.armFinish(0), 2600, "arm window");
  const s = mk({ idx: 2, done: 3 });
  toGo(s);
  assert.deepEqual(s.ctl.skip(false).effects, [{ type: "scheduleFinishReset", ms: 2600 }], "reset timer");
});

test("an expired two-tap window re-arms instead of finishing", () => {
  const s = mk({ idx: 2, done: 3 });
  toGo(s);
  s.ctl.skip(false);
  s.clock.t = 90000 + 2601;
  assert.equal(s.ctl.skip(false).view.skipLabel, "Tap again to finish"); // freshly re-armed
  const reset = s.ctl.finishReset();
  assert.equal(reset.view.skipLabel, "Finish"); // arm window lapsed: back to Finish
  assert.equal(reset.effects.length, 0);
});

test("cancelPendingAdvance clears the auto-advance and never emits effects", () => {
  const s = mk({ done: 3 });
  toGo(s);
  const out = s.ctl.cancelPendingAdvance();
  assert.deepEqual(out.effects, []); // navigation must not cancel the rest's push
  assert.equal(out.state.pending, false);
  assert.equal(s.ctl.view().phase, "go"); // no re-render, the view is unchanged
  assert.deepEqual(s.ctl.skip(false).effects, [{ type: "pushCancel" }]);
});

test("pause and resume round-trip the message and the remaining time", () => {
  const s = mk();
  s.ctl.start(90, "Fri — set 1 done", false, "", "");
  s.clock.t = 30000;
  const paused = s.ctl.pause();
  assert.equal(paused.view.phase, "paused");
  assert.equal(paused.view.secs, 60);
  assert.equal(paused.view.msg, "Paused — tap Resume to continue.");
  s.clock.t = 150000;
  const resumed = s.ctl.resume();
  assert.equal(resumed.view.phase, "active");
  assert.equal(resumed.view.secs, 60);
  assert.equal(resumed.view.msg, "Stretch — set up the next set.");
  assert.equal(s.ctl.pause().view.msg, "Paused — tap Resume to continue.");
});

test("extend15 adds time while resting and restarts a 15 s rest at GO", () => {
  const s = mk();
  s.ctl.start(90, "Fri — set 1 done", false, "", "Up next — Set 2 of 3");
  s.clock.t = 10000;
  assert.equal(s.ctl.extend15().view.secs, 95);
  const g = mk();
  toGo(g);
  const out = g.ctl.extend15();
  assert.equal(out.view.phase, "active");
  assert.equal(out.view.secs, 15);
  assert.equal(out.view.label, "Fri — set 1 done"); // +15 at GO keeps the lift label
  assert.deepEqual(out.effects, [{ type: "closeDetails" }, { type: "blurIfOutside" }, { type: "pushSchedule", goAt: 105000, prepAt: 95000 }]); /* a 15 s rest keeps a full 10 s heads-up */
  const idle = mk();
  assert.deepEqual(idle.ctl.extend15().effects, []);
  assert.equal(idle.ctl.view().phase, "idle");
});

test("idle clears the pending advance and the prep row", () => {
  const s = mk({ done: 1 });
  s.ctl.start(90, "Fri — set 1 done", true, "", "");
  assert.equal(s.ctl.view().showPrep, true);
  const out = s.ctl.idle("", "Set removed — back to set 1.");
  assert.equal(out.state.phase, "idle");
  assert.equal(out.state.pending, false);
  assert.equal(out.view.label, "");
  assert.equal(out.view.msg, "Set removed — back to set 1.");
  assert.equal(out.view.skipLabel, "End rest");
  assert.equal(out.view.showPrep, false);
  assert.equal(out.view.prepName, "");
  assert.equal(out.view.nextText, "");
});

test("prep is hidden at GO and while editing a logged set", () => {
  const s = mk();
  assert.equal(toGo(s).view.showPrep, false);
  const e = mk({ editSet: 1 });
  e.ctl.start(90, "Fri — set 1 done", false, "", "");
  assert.equal(e.ctl.view().showPrep, false);
});

test("prep targets the next lift once the current lift is done (B5-02)", () => {
  const s = mk({ done: 3, sets: 3, firstOpen: 1 });
  s.ctl.start(120, "Fri — set 3 done", true, "", "Up next — Squat");
  const v = s.ctl.view();
  assert.equal(v.showPrep, true);
  assert.equal(v.prepIdx, 1);
  assert.equal(v.prepName, "Next — Squat, Set 1 of 3");
  assert.equal(v.prepLoad, "100 lb");
  assert.equal(v.prepReps, "6");
});

test("prep wraps to the earliest open lift, and hides when the day is done", () => {
  const w = mk({ idx: 2, len: 3, done: 3, sets: 3, firstOpen: (from) => (from === 0 ? 0 : -1) });
  w.ctl.start(120, "Fri — last lift done", true, "", "");
  assert.equal(w.ctl.view().prepIdx, 0);
  const d = mk({ idx: 2, len: 3, done: 3, sets: 3, firstOpen: () => -1 });
  d.ctl.start(120, "Fri — last lift done", true, "", "");
  assert.equal(d.ctl.view().showPrep, false);
  assert.equal(d.ctl.view().prepIdx, -1);
});

test("End rest on the last lift arms the finish; the expired window thaws the clock", () => {
  const s = mk({ idx: 2, len: 3, done: 3, sets: 3 });
  const a = s.ctl.start(120, "Bench — set 3 done", true, "", "Up next — nothing");
  assert.equal(a.view.phase, "active");
  assert.equal(a.view.ticking, true);

  s.clock.t = 10000;
  const b = s.ctl.skip(false);
  assert.equal(b.view.phase, "active");
  assert.equal(b.view.ticking, false);
  assert.equal(b.view.skipLabel, "Tap again to finish"); // armed mid-rest
  assert.deepEqual(b.effects, [{ type: "scheduleFinishReset", ms: 2600 }]);

  s.clock.t = 10000 + 2600; // the arm window expires
  const c = s.ctl.finishReset();
  assert.equal(c.view.phase, "active");
  assert.equal(c.view.ticking, true);        // the clock is live again
  assert.equal(c.view.skipLabel, "End rest"); // the arm is gone, not re-armed
  assert.deepEqual(c.effects, []);

  // a later tick keeps counting down (nothing is frozen on screen)
  s.clock.t = 10000 + 5000;
  assert.equal(s.ctl.tick(s.clock.t).view.ticking, true);

  const d = s.ctl.start(120, "Bench — set 3 done", true, "", "Up next — nothing");
  assert.equal(d.view.ticking, true);
  assert.equal(s.ctl.pause().view.ticking, false);
  assert.equal(s.ctl.resume().view.ticking, true);
});

test("+15 and pause cancel an armed finish so the next tap can't finish by surprise (v373)", () => {
  /* an armed "Tap again to finish" means the user asked to end the rest; +15
     means they actually wanted more rest, so the arm must die with it.     */
  const s = mk({ idx: 2, len: 3, done: 3, sets: 3 });
  s.ctl.start(120, "Bench — set 3 done", true, "", "");
  s.clock.t = 10000;
  assert.equal(s.ctl.skip(false).view.skipLabel, "Tap again to finish");
  assert.equal(s.ctl.extend15().view.skipLabel, "End rest");
  assert.ok(!s.ctl.skip(false).effects.some((e) => e.type === "finishWorkout"),
    "a tap after +15 re-arms, it never finishes");

  const p = mk({ idx: 2, len: 3, done: 3, sets: 3 });
  p.ctl.start(120, "Bench — set 3 done", true, "", "");
  p.clock.t = 10000;
  p.ctl.skip(false);
  p.ctl.pause();
  assert.equal(p.ctl.view().skipLabel, "End rest");
  assert.ok(!p.ctl.skip(false).effects.some((e) => e.type === "finishWorkout"),
    "a tap after pause re-arms, it never finishes");
});

test("view carries session elapsed seconds when the host provides them (B3-16)", () => {
  const s = mk({ elapsed: 2530 });
  const out = s.ctl.start(90, "Fri — set 1 done", false, "", "Up next — Set 2 of 3");
  assert.equal(out.view.elapsedSec, 2530);

  s.clock.t = 90000;
  const go = s.ctl.tick(s.clock.t);
  assert.equal(go.view.phase, "go");
  assert.equal(go.view.elapsedSec, 2530);

  // no getter supplied: the field is null, never undefined or NaN
  assert.equal(mk().ctl.view().elapsedSec, null);
});

/* ── P2: away-push effects (the Worker schedule rides these) ───────────── */

test("pushSchedule carries the machine's own endMs and mirrors the 10 s heads-up", () => {
  const s = mk();
  const out = s.ctl.start(90, "Fri — set 1 done", false, "", "");
  const e = out.effects[out.effects.length - 1];
  assert.deepEqual(e, { type: "pushSchedule", goAt: 90000, prepAt: 80000 });
  assert.equal(e.goAt - e.prepAt, 10000, "the early push is a full 10 s before GO");
});

test("a rest too short for a heads-up omits prepAt from the push schedule", () => {
  const s = mk();
  const out = s.ctl.start(8, "Fri — set 1 done", false, "", "");
  const e = out.effects[out.effects.length - 1];
  assert.deepEqual(e, { type: "pushSchedule", goAt: 8000, prepAt: 0 });
  /* exactly 10 s is not strictly more than the heads-up: no prep push */
  const s2 = mk();
  const out2 = s2.ctl.start(10, "Fri — set 1 done", false, "", "");
  assert.equal(out2.effects[out2.effects.length - 1].prepAt, 0);
  /* 11 s gets one, a full 10 s in */
  const s3 = mk();
  const out3 = s3.ctl.start(11, "Fri — set 1 done", false, "", "");
  assert.deepEqual(out3.effects[out3.effects.length - 1], { type: "pushSchedule", goAt: 11000, prepAt: 1000 });
});

test("pause cancels the away push; resume re-arms it from the resume moment", () => {
  const s = mk();
  s.ctl.start(90, "Fri — set 1 done", false, "", "");
  s.clock.t = 30000;
  const paused = s.ctl.pause();
  assert.deepEqual(paused.effects, [{ type: "pushCancel" }]);
  s.clock.t = 150000; // a long pause — the resumed GO must move with it
  const resumed = s.ctl.resume();
  assert.deepEqual(resumed.effects, [{ type: "pushSchedule", goAt: 210000, prepAt: 200000 }]);
});

test("extending a paused rest emits no push schedule — there is no GO moment", () => {
  const s = mk();
  s.ctl.start(90, "Fri — set 1 done", false, "", "");
  s.clock.t = 30000;
  s.ctl.pause();
  const out = s.ctl.extend15();
  assert.equal(out.view.phase, "paused");
  assert.deepEqual(out.effects, []);
  /* and resuming the extended pause schedules with the extra time */
  s.clock.t = 150000;
  assert.deepEqual(s.ctl.resume().effects, [{ type: "pushSchedule", goAt: 225000, prepAt: 215000 }]);
});

test("GO cancels the away push so a live page never sees a push banner", () => {
  const s = mk();
  s.ctl.start(90, "Fri — set 1 done", false, "", "");
  s.clock.t = 90000;
  const out = s.ctl.tick(s.clock.t);
  assert.equal(out.state.phase, "go");
  assert.equal(out.effects[out.effects.length - 1].type, "pushCancel");
});

test("ending the rest cancels the push, but navigation keeps it running", () => {
  /* cancelPendingAdvance fires on manual day/lift navigation while a rest
     runs — the rest itself continues, so its push must not die (the
     finish-arm freeze and setNextText likewise emit nothing).           */
  const s = mk({ done: 3 });
  s.ctl.start(90, "Fri — set 1 done", true, "", "");
  assert.deepEqual(s.ctl.cancelPendingAdvance().effects, []);
  assert.deepEqual(s.ctl.setNextText("Up next — Squat") || [], []);
  const ended = s.ctl.idle("", "Back to set 1.");
  assert.deepEqual(ended.effects, [{ type: "pushCancel" }]);
});

test("the finish-arm two-tap window freezes the clock without touching the push", () => {
  const s = mk({ idx: 2, done: 3 });
  s.ctl.start(120, "Bench — set 3 done", true, "", "");
  s.clock.t = 10000;
  const armed = s.ctl.skip(false);
  assert.deepEqual(armed.effects, [{ type: "scheduleFinishReset", ms: 2600 }]);
  /* the second tap finishes the workout: the push dies with the rest */
  const done = s.ctl.skip(false);
  assert.deepEqual(done.effects, [{ type: "pushCancel" }, { type: "finishWorkout" }]);
});

test("ticking at GO never repeats the alarm (v383)", () => {
  const s = mk({ done: 3, sets: 3, firstOpen: () => 1 });
  const goOut = toGo(s);
  assert.equal(goOut.view.phase, "go");
  assert.ok(goOut.effects.some((e) => e.type === "vibrate"));
  /* every 200 ms tick at GO must be silent: no second vibrate/beep/notify */
  assert.deepEqual(s.ctl.tick(s.clock.t + 200).effects, []);
  assert.deepEqual(s.ctl.tick(s.clock.t + 400).effects, []);
});

test("resume while not paused emits nothing (v383)", () => {
  const s = mk();
  s.ctl.start(90, "L", false, "", "");
  assert.deepEqual(s.ctl.resume().effects, []); // active: no push re-arm
  s.ctl.idle("", "");
  assert.deepEqual(s.ctl.resume().effects, []); // idle
});

test("elapsed is clamped at zero (v383)", () => {
  const s = mk({ elapsed: -5 });
  const out = s.ctl.start(90, "L", false, "", "");
  assert.equal(out.view.elapsedSec, 0);
});

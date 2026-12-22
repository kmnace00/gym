const test = require("node:test");
const assert = require("node:assert");
const P = require("../program.js");

test("program data integrity", () => {
  assert.deepEqual(Object.keys(P.DAYS).sort(), ["fri", "sat", "sun"]);
  let total = 0;
  for (const d of ["fri", "sat", "sun"]) { assert.equal(P.DAYS[d].ex.length, 8); total += P.DAYS[d].ex.length; }
  assert.equal(total, 24);
});

test("fmt", () => {
  assert.equal(P.fmt(0), "0:00");
  assert.equal(P.fmt(65), "1:05");
  assert.equal(P.fmt(600), "10:00");
  assert.equal(P.fmt(-5), "0:00");
});

test("dayMins matches the published per-day totals", () => {
  // N6 honest clock: base sets/rests + 5:00 stretch + 15s setup per set +
  // ramp time; N21 adds ~40s per warm-up load lift; N22 adds the 10:00
  // finisher that closes every day; N21-follow-up adds the assisted dip's
  // warm-up to Friday (+1 min). Fri 104 -> 105, Sat 98, Sun 100.
  assert.equal(P.dayMins("fri"), 105);
  assert.equal(P.dayMins("sat"), 98);
  assert.equal(P.dayMins("sun"), 100);
});

test("dayMins: zeroing the stretch and setup leaves base + ramps + finisher only", () => {
  // 93 before N21-follow-up; the assisted dip now earns a warm-up too (+40s).
  assert.equal(P.dayMins("fri", { stretch: 0, setup: 0 }), 94); // base + ramps (incl. assisted dip warm-up) + 10:00 finisher
  assert.ok(P.dayMins("fri", { stretch: 0 }) < P.dayMins("fri"));
  assert.ok(P.dayMins("fri", { setup: 0 }) < P.dayMins("fri"));
});

test("dayMins: a deload week estimates with the reduced set count (B6-09)", () => {
  // During a deload each lift is cut to deloadSets(e) (2 for s=3), so the whole
  // day's "~min" must drop — mirroring effSets in the rendering. Non-deload
  // (flag absent or false) stays exactly on the published totals.
  assert.equal(P.dayMins("fri"), 105);
  assert.ok(P.dayMins("fri", { deload: true }) < P.dayMins("fri"));
  assert.equal(P.dayMins("fri", { deload: false }), P.dayMins("fri"));
  // Every Friday lift is s:3 (deloadSets → 2, one set saved per lift), so the
  // drop is the exact sum of one saved set+rest across all 8 lifts — no ramps
  // change (a ramp is per-lift, not per-set). Setup is 0 below, matching the cal.
  const saved = P.DAYS.fri.ex.reduce((sum, e) => sum + (P.SET_SECS + e.rest), 0);
  assert.equal(P.dayMins("fri", { deload: true, stretch: 0, setup: 0 }),
    Math.max(0, P.dayMins("fri", { stretch: 0, setup: 0 }) - Math.round(saved / 60)));
});

test("dayMinsLeft: a deload week counts remaining against the reduced target (B6-09)", () => {
  // Full fri:0 is s:3; on a deload it needs only 2. 1 done → 1 left under deload,
  // but 2 left on a normal day — so the deload estimate is strictly smaller.
  const st = { "fri:0": { done: 1, load: 60, reps: 6, rir: 2, sets: [{ load: 60, reps: 6, rir: 2 }] } };
  assert.ok(P.dayMinsLeft("fri", st, { deload: true }) < P.dayMinsLeft("fri", st));
  assert.equal(P.dayMinsLeft("fri", st, { deload: false }), P.dayMinsLeft("fri", st));
});

test("dayMinsLeft: the stretch block drops once any set is logged", () => {
  const st = { "fri:0": { done: 1, load: 60, reps: 6, rir: 2, sets: [{ load: 60, reps: 6, rir: 2 }] } };
  // one set done removes its own ~4 min AND the 5 min stretch block
  assert.ok(P.dayMinsLeft("fri", st) <= P.dayMins("fri") - 8);
});

test("rampFor: full ramp for the first lift, snapped to the step", () => {
  const squat = P.DAYS.fri.ex[0];
  assert.deepEqual(P.rampFor(squat, 60, true), {
    kind: "full", secs: 270,
    steps: [{ load: 30, reps: 5 }, { load: 42.5, reps: 3 }, { load: 50, reps: 1 }]
  });
});

test("rampFor: one feeler for later heavy lifts; N21 warm-up for the rest", () => {
  assert.deepEqual(P.rampFor(P.DAYS.fri.ex[2], 25, false), { kind: "feeler", secs: 75, steps: [{ load: 15, reps: 4 }] }); // Bulgarian, rest 150
  // N21: every other load-bearing lift gets one warm-up set (50% × half reps).
  assert.deepEqual(P.rampFor(P.DAYS.fri.ex[4], 100, false), { kind: "warm", secs: 40, steps: [{ load: 50, reps: 4 }] }); // pec deck, rest 90
  assert.deepEqual(P.rampFor(P.DAYS.fri.ex[1], 50, false), { kind: "warm", secs: 40, steps: [{ load: 25, reps: 3 }] });  // Smith incline, rest 120
});

test("rampFor: never for bodyweight, unloaded, guessed, or zero-load lifts", () => {
  assert.equal(P.rampFor(P.DAYS.fri.ex[7], 0, true), null);    // an explicit zero load earns no ramp
  assert.equal(P.rampFor(P.DAYS.sun.ex[6], null, false), null); // overhead cable extension, load null
  assert.equal(P.rampFor(null, 100, true), null);
});

test("rampFor: assisted lifts still warm up — heavier help at lower reps (N21-follow-up)", () => {
  // The assisted dip's logged number is help, so a heavier (larger) help
  // number is EASIER: one set at 1.5× the help, at max(3, round(r/2)) reps.
  // 45 help × 1.5 = 67.5 (snaps clean on step 2.5), r 6 → 3 reps.
  assert.deepEqual(P.rampFor(P.DAYS.fri.ex[7], 45, true), { kind: "warm", secs: 40, steps: [{ load: 67.5, reps: 3 }] });
  assert.deepEqual(P.rampFor(P.DAYS.fri.ex[7], 45, false), { kind: "warm", secs: 40, steps: [{ load: 67.5, reps: 3 }] });
});

test("guessLoad: only the Sunday incline DB fly has an anchor", () => {
  const fly = P.DAYS.sun.ex.find((e) => e.id === "sun-incline-db-fly");
  assert.equal(P.guessLoad(fly, 52.5), 27.5); // half the incline DB press per hand, snapped to 2.5
  assert.equal(P.guessLoad(fly, 0), null);
  assert.equal(P.guessLoad(fly, null), null);
  const ohExt = P.DAYS.sun.ex.find((e) => e.id === "sun-oh-ext");
  assert.equal(P.guessLoad(ohExt, 100), null); // load:null but no anchor -> stays blank by design
});

/* N8: the guess anchor map is API, not an implementation detail — app.js reads
   `Gym.LOAD_GUESS_FROM[e.id]` on every null-load lift, and a missing export
   threw inside renderLift (blank prescription) while the whole unit suite
   stayed green. Pin the map, its single entry, and both ids being real.     */
test("LOAD_GUESS_FROM: the incline DB fly is anchored to Friday's incline DB press", () => {
  assert.equal(typeof P.LOAD_GUESS_FROM, "object");
  assert.deepEqual(Object.keys(P.LOAD_GUESS_FROM), ["sun-incline-db-fly"]);
  assert.equal(P.LOAD_GUESS_FROM["sun-incline-db-fly"], "fri-incline-db");
  const ids = new Set();
  Object.keys(P.DAYS).forEach((d) => P.DAYS[d].ex.forEach((e) => ids.add(e.id)));
  assert.ok(ids.has("sun-incline-db-fly"), "the guess target must be a program lift id");
  assert.ok(ids.has(P.LOAD_GUESS_FROM["sun-incline-db-fly"]), "the anchor must be a program lift id");
});

/* Nov 15 (Khang's three Sunday corrections). These are programme data, so the
   pins live here: the row names the leg press and the hack squat is its own
   alternate (different machines, different numbers, 0 load on the hack squat),
   pull-ups are assisted (the number may be 0 = bodyweight, less help = harder),
   and the cable fly is retired for an incline DB fly with a new id. */
test("Sunday: leg press and hack squat are not interchangeable", () => {
  const row = P.DAYS.sun.ex.find((e) => e.id === "sun-leg-press");
  assert.equal(row.n, "Leg press");
  assert.equal(row.load, 180); // his leg press, nothing to do with the hack squat
  assert.ok(row.alts.includes("Hack squat"), "the hack squat is an alternate with its own load");
  assert.ok(!/hack squat/i.test(row.n), "the row must not claim both machines");
});

test("Sunday: pull-ups are assisted and cap out at bodyweight", () => {
  const pull = P.DAYS.sun.ex.find((e) => e.id === "sun-pullups");
  assert.equal(pull.assist, true);
  assert.equal(pull.bw, true);      // zero help still values at bodyweight
  assert.equal(pull.load, 0);       // bodyweight until he sets his help
  // less help is the PR; the help can reach 0 but never goes below it
  assert.equal(P.progressMetric(0, 6, { assist: true, bodyweight: 165 }), 198);
  assert.ok(P.progressMetric(20, 6, { assist: true, bodyweight: 165 }) < 198);
  assert.equal(P.suggestLoad(pull, { load: 20, reps: 8, rir: 2, hitTop: true }, { load: 20, reps: 8, rir: 2, hitTop: true }).suggest, 17.5);
  assert.equal(P.suggestLoad(pull, { load: 0, reps: 8, rir: 2, hitTop: true }, { load: 0, reps: 8, rir: 2, hitTop: true }).suggest, 0);
  // bodyweight stays bodyweight: no ramp-up line to show, even with help set
  // (the `bw` guard fires before the assisted branch — pinning it stops a
  // future "fix" from silently adding a warm-up and moving dayMins("sun"))
  assert.equal(P.rampFor(pull, 0, false), null);
  assert.equal(P.rampFor(pull, 45, false), null);
});

test("Sunday: the cable fly is retired for an incline DB fly", () => {
  const ids = P.DAYS.sun.ex.map((e) => e.id);
  assert.ok(!ids.includes("sun-cable-fly"), "the cable stack is gone from Sunday");
  const fly = P.DAYS.sun.ex.find((e) => e.id === "sun-incline-db-fly");
  assert.equal(fly.n, "Incline DB fly"); // Dec 13: plain fly — DB lateral superset dropped (below)
  assert.equal(fly.alts[0], "Flat DB fly");
  assert.equal(fly.load, null); // dumbbell load is per hand and starts light/guessed
});

/* Dec 6 (Khang): the lateral ↔ reverse-pec superset is not possible — the
   pec deck is one interchangeable machine, so the only superset it supports
   is its own two movements. New id, because the logged number changes
   meaning (lateral lb → fly lb); the fly seeds from Friday's pec deck. */
test("Sunday: the lateral↔reverse-pec superset retires for a fly-deck superset", () => {
  const ids = P.DAYS.sun.ex.map((e) => e.id);
  assert.ok(!ids.includes("sun-lat-pec"), "the lateral superset is gone from Sunday");
  const sup = P.DAYS.sun.ex.find((e) => e.id === "sun-pec-reverse");
  assert.ok(sup, "the fly-deck superset exists");
  assert.equal(sup.n, "Pec deck fly ↔ Reverse pec deck");
  assert.equal(sup.load, 100); // Friday's pec deck number — same machine, same movement
  assert.equal(sup.rest, 120); // one rest after the pair, not per movement
  assert.ok(sup.alts.every((a) => !/lateral/i.test(a)), "no alternate revives the impossible pairing");
});

/* Dec 6 (Khang's flag): retiring the impossible superset left Sunday without
   direct side-delt work (machine OHP only, and press ≈ lateral raise for
   medial-delt EMG but isn't the dedicated tool). The fly row now carries the
   laterals as a superset — pec adduction ↔ delt abduction is a true
   antagonist pair at the same bench/rack, and Larsen 2025 (within-subject,
   8 wk, ultrasound) found DB and cable laterals grow the lateral delt the
   same. The id does NOT retire: the logged number is still the fly's, so
   banked history and the Friday guess-anchor keep their meaning. */
/* Dec 11 (Khang): the lateral-raise machine is back at his gym. Friday's
   lateral slot goes machine-primary: new id fri-machine-lat seeded at his
   old sun-lat-pec stack pin (70 lb), bilateral (no per:"side"), cable/DB
   as alternates with their own remembered loads. The cable id retires —
   its history re-homes to old:fri-cable-lat, never onto the machine
   number (different machines, different numbers; Dec 6 / Nov 15 rule). */
test("Friday: machine lateral raise is the primary lateral (Dec 11)", () => {
  const all = ["fri", "sat", "sun"].flatMap((d) => P.DAYS[d].ex);
  assert.ok(!all.some((e) => e.id === "fri-cable-lat"), "the cable id no longer schedules");
  const lat = P.DAYS.fri.ex.find((e) => e.id === "fri-machine-lat");
  assert.ok(lat, "the machine lateral exists on Friday");
  assert.equal(lat.n, "Machine lateral raise");
  assert.equal(lat.load, 70); // his old sun-lat-pec stack pin
  assert.equal(lat.step, 5);
  assert.ok(!lat.per, "a machine raise is bilateral — no per-side line");
  assert.equal(lat.s, 3); assert.equal(lat.rest, 90); // inherited from the cable row
  assert.deepEqual(lat.alts, ["Cable lateral raise", "DB lateral raise"]);
  assert.ok(P.DAYS4.fri.ex.some((e) => e.id === "fri-machine-lat"), "Upper A carries it too");
  assert.ok(!P.DAYS4.fri.ex.some((e) => e.id === "fri-cable-lat"), "no cable id in the 4-day either");
});

/* Dec 13 (Khang): the fly ↔ DB lateral superset is dropped — he doesn't like
   the DB lateral raise. The row is a plain fly again (id, load and guess
   anchor unchanged); Friday's machine lateral raise is now the only direct
   lateral work in either mode. */
test("Sunday: the fly is a plain fly — the DB lateral superset is dropped", () => {
  const fly = P.DAYS.sun.ex.find((e) => e.id === "sun-incline-db-fly");
  assert.equal(fly.id, "sun-incline-db-fly", "no retire — the fly's number never changed meaning");
  assert.equal(fly.n, "Incline DB fly");
  assert.ok(!/lateral/i.test(fly.n + " " + fly.cue), "no lateral work rides this row");
  assert.equal(fly.s, 3); assert.equal(fly.rest, 90); // fly's own clock, as before
  // direct side-delt work is Friday's machine raise only, both modes
  for (const DAYS of [P.DAYS, P.DAYS4]) {
    const days = Object.keys(DAYS).filter((d) => DAYS[d].ex.some((e) => /lateral raise/i.test(e.n)));
    assert.deepEqual(days, ["fri"], "direct laterals live on Friday only");
  }
});

test("dayMinsLeft: nothing done equals the full day", () => {
  for (const d of ["fri", "sat", "sun"]) assert.equal(P.dayMinsLeft(d, {}), P.dayMins(d));
});

test("dayMinsLeft: everything done is zero", () => {
  const st = {};
  P.DAYS.fri.ex.forEach((e, i) => { st["fri:" + i] = { done: e.s }; });
  assert.equal(P.dayMinsLeft("fri", st), 0);
});

test("dayMinsLeft: all done except 2 remaining sets of lift 0", () => {
  const st = {};
  P.DAYS.fri.ex.forEach((e, i) => { st["fri:" + i] = { done: e.s }; });
  st["fri:0"] = { done: 1 }; // 2 sets left, rest 180
  // 2*50 + 2*180 = 460s, single lift left => no transition; + the 10:00 finisher
  // still ahead (N22) => round((460+600)/60) = 18
  assert.equal(P.dayMinsLeft("fri", st), 18);
});

test("getLift injects defaults", () => {
  const st = {}, e = P.DAYS.fri.ex[0];
  const s = P.getLift(st, "fri", 0, e);
  assert.equal(s.done, 0);
  assert.equal(s.load, e.load);
  assert.equal(s.reps, e.r);
  assert.equal(s.rir, e.rir);
  assert.equal(s.topHits, 0);
  assert.equal(s.lastRir, null);
});

test("getLift keeps a sets array and backfills legacy done counts", () => {
  const st = { "fri:0": { done: 2, load: 60, reps: 6, rir: 2 } }, e = P.DAYS.fri.ex[0];
  const s = P.getLift(st, "fri", 0, e);
  assert.ok(Array.isArray(s.sets));
  assert.equal(s.sets.length, 2);
  assert.equal(s.sets[0].load, 60);
});

test("getLift repairs a partial record", () => {
  const st = { "fri:0": { done: 2 } }, e = P.DAYS.fri.ex[0];
  const s = P.getLift(st, "fri", 0, e);
  assert.equal(s.done, 2);
  assert.equal(s.load, e.load);
  assert.equal(typeof s.reps, "number");
  assert.equal(typeof s.rir, "number");
});

test("suggestLoad: first time → no suggestion", () => {
  const r = P.suggestLoad({ step: 2.5, top: 6, rir: 2 }, null);
  assert.deepEqual(r, { suggest: null, last: null, hitTop: false, qualified: 0 });
});

test("suggestLoad: two qualifying sessions → add one step", () => {
  const e = { step: 2.5, top: 6, rir: 2 };
  const r = P.suggestLoad(e,
    { load: 50, reps: 8, rir: 2, hitTop: true },
    { load: 50, reps: 8, rir: 2, hitTop: true });
  assert.equal(r.suggest, 52.5);
  assert.equal(r.hitTop, true);
  assert.equal(r.qualified, 2);
});

test("suggestLoad: only the latest qualifies → keep the load", () => {
  const e = { step: 2.5, top: 6, rir: 2 };
  const r = P.suggestLoad(e, { load: 50, reps: 8, rir: 2 }, { load: 50, reps: 6, rir: 2 });
  assert.equal(r.suggest, 50);
  assert.equal(r.qualified, 1);
});

test("suggestLoad: only the older qualifies → keep the load", () => {
  const e = { step: 2.5, top: 6, rir: 2 };
  const r = P.suggestLoad(e, { load: 50, reps: 6, rir: 2 }, { load: 50, reps: 8, rir: 2 });
  assert.equal(r.suggest, 50);
  assert.equal(r.qualified, 1);
  assert.equal(P.qualifies(e, { load: 50, reps: 6, rir: 2 }), false);
});

test("suggestLoad: one session can never raise the load", () => {
  const e = { step: 2.5, top: 6, rir: 2 };
  const r = P.suggestLoad(e, { load: 50, reps: 8, rir: 2, hitTop: true });
  assert.equal(r.suggest, 50);
  assert.equal(r.qualified, 1);
});

test("suggestLoad: missed top → keep load", () => {
  const r = P.suggestLoad({ step: 5, top: 6, rir: 2 },
    { load: 90, reps: 4, rir: 1, hitTop: false },
    { load: 90, reps: 4, rir: 1, hitTop: false });
  assert.equal(r.suggest, 90);
  assert.equal(r.qualified, 0);
});

test("suggestLoad: step precision (2.5 / 1 / 5)", () => {
  const q = (load) => ({ load, reps: 8, rir: 2 });
  const e = (step) => ({ step, top: 6, rir: 2 });
  assert.equal(P.suggestLoad(e(2.5), q(52.5), q(52.5)).suggest, 55);
  assert.equal(P.suggestLoad(e(1), q(13), q(13)).suggest, 14);
  assert.equal(P.suggestLoad(e(5), q(130), q(130)).suggest, 135);
});

test("assisted lifts: progress runs downhill — less help is the PR (N15)", () => {
  const dip = P.DAYS.fri.ex.find((x) => x.id === "fri-weighted-dip");
  assert.equal(dip.assist, true);
  assert.equal(dip.load, 45); // Khang's current machine setting, Nov 13
  // the metric values effective load: 165 bodyweight − 45 help = 120
  assert.equal(P.progressMetric(45, 6, { assist: true, bodyweight: 165 }), 144);
  assert.ok(P.progressMetric(40, 6, { assist: true, bodyweight: 165 }) > 144, "less help scores higher");
  // 2-for-2 suggests one step LESS help; a stall or deload adds help instead
  const q = (load) => ({ load, reps: 10, rir: 2 });
  assert.equal(P.suggestLoad(dip, q(45), q(45)).suggest, 42.5);
  assert.equal(P.suggestLoad(dip, q(2.5), q(2.5)).suggest, 0, "never below zero help");
  const miss = (load) => ({ load, reps: 5, rir: 1, hitTop: false });
  assert.equal(P.stallLoad(dip, [miss(45), miss(45), miss(45)]).load, 50);
  assert.equal(P.deloadLoad(dip, 45), 50);
  assert.equal(P.deloadLoad(dip, 0), 2.5);
});

test("qualifies: last banked set decides; legacy fields are the fallback", () => {
  const e = { top: 6, rir: 2 };
  const hit = { reps: 8, rir: 2 };
  const miss = { reps: 6, rir: 2 };
  assert.equal(P.qualifies(e, { sets: [hit, hit, hit] }), true);
  assert.equal(P.qualifies(e, { sets: [hit, hit, miss] }), false, "an earlier hit does not count");
  assert.equal(P.qualifies(e, { sets: [], reps: 8, rir: 2 }), true, "empty sets → legacy fields");
  assert.equal(P.qualifies(e, { reps: 8, rir: 2 }), true, "no sets key → legacy fields");
  assert.equal(P.qualifies(e, { sets: [{ reps: 8, rir: 1 }] }), false, "RIR under target");
  assert.equal(P.qualifies(e, { sets: [{ reps: 7, rir: 2 }] }), false, "top + 1 is not enough");
  assert.equal(P.qualifies(e, null), false);
});

test("fri-bulgarian rests 150 s (B6-08, the approved number)", () => {
  const e = P.DAYS.fri.ex.find((x) => x.id === "fri-bulgarian");
  assert.equal(e.rest, 150);
});

test("epley1rm and progressMetric", () => {
  assert.equal(P.epley1rm(100, 10), 100 * (1 + 10 / 30));
  assert.equal(P.progressMetric(0, 12), 12);             // bodyweight → reps
  assert.equal(P.progressMetric(100, 10), Math.round(100 * (1 + 10 / 30) * 10) / 10);
});

test("esc escapes HTML metacharacters", () => {
  assert.equal(P.esc('a <b> & "c"'), 'a &lt;b&gt; &amp; "c"');
  assert.equal(P.esc(12), "12");
  assert.equal(P.esc(null), "null");
});

test("round2 rounds to two decimals", () => {
  assert.equal(P.round2(62.546), 62.55);
  assert.equal(P.round2(7), 7);
  assert.equal(P.round2(1 / 3), 0.33);
});

test("firstOpenLift finds the first lift with sets left", () => {
  const state = { "fri:0": { done: 3 }, "fri:1": { done: 1 } };
  assert.equal(P.firstOpenLift("fri", state, 0), 1);
  assert.equal(P.firstOpenLift("fri", state, 2), 2);
  assert.equal(P.firstOpenLift("fri", {}, 0), 0);
  const all = {};
  for (let i = 0; i < P.DAYS.fri.ex.length; i++) all["fri:" + i] = { done: P.DAYS.fri.ex[i].s };
  assert.equal(P.firstOpenLift("fri", all, 0), -1);
});

test("getLift bounds the legacy backfill to the scheduled sets", () => {
  const ex = P.DAYS.fri.ex[0];
  const s = P.getLift({ "fri:0": { done: 1e9, load: 50, reps: 6, rir: 2 } }, "fri", 0, ex);
  assert.equal(s.sets.length, ex.s);
  assert.equal(s.done, 1e9);   /* the count is preserved, only the rows are bounded */
  assert.equal(P.getLift({}, "fri", 0, ex).sets.length, 0);
});

test("every lift has a unique exId", () => {
  const ids = new Set();
  for (const d of ["fri", "sat", "sun"]) {
    for (const ex of P.DAYS[d].ex) {
      assert.ok(typeof ex.id === "string" && ex.id.length > 0, `${d} lift ${ex.name} has no id`);
      ids.add(ex.id);
    }
  }
  /* reconcile() resolves state keys through exId: a duplicate would silently
     merge two lifts into one record, so uniqueness is worth asserting. */
  assert.equal(ids.size, 24, "duplicate exId in program.js");
});

test("every lift carries approved alternates (B6-06; the list is N14)", () => {
  let count = 0;
  for (const d of ["fri", "sat", "sun"]) {
    for (const ex of P.DAYS[d].ex) {
      count++;
      assert.ok(Array.isArray(ex.alts) && ex.alts.length >= 2, `${ex.n} needs at least 2 alternates`);
      assert.equal(new Set(ex.alts).size, ex.alts.length, `${ex.n} has a duplicate alternate`);
      for (const a of ex.alts) {
        assert.ok(typeof a === "string" && a.trim().length > 0, `${ex.n} has a blank alternate`);
        assert.ok(a.length <= 120, `${ex.n} alternate exceeds the 120-char swapAlt bound`);
      }
    }
  }
  assert.equal(count, 24, "the program schedules 24 lifts");
});

/* N19 — exercise swaps (rename in place, same ids, history carries) */
test("N19 renames: Smith machine RDL, MTS row, Calf press (both days)", () => {
  const by = (id) => ["fri", "sat", "sun"].flatMap((d) => P.DAYS[d].ex).find((e) => e.id === id);
  const rdl = by("sat-cable-rdl");
  assert.equal(rdl.n, "Smith machine RDL");
  assert.ok(rdl.alts.includes("Cable RDL"));
  assert.ok(rdl.cue.includes("Hips back"), "the RDL keeps its hinge cue");
  const row = by("sat-tbar-row");
  assert.equal(row.n, "MTS row");
  assert.deepEqual(row.alts, ["One-arm DB row", "Chest-supported machine row", "Barbell bent-over row", "T-bar row"]);
  assert.equal(row.cue, "Chest tall, pull to ribs.");
  assert.ok(!/25\+25\+25/.test(row.cue), "the MTS row drops the T-bar plate-math cue");
  assert.equal(by("sat-calf-raise").n, "Calf press");
  assert.equal(by("sun-calf-raise").n, "Calf press");
  assert.equal(by("sat-calf-raise").alts[0], "Standing calf raise");
  assert.equal(by("sun-calf-raise").alts[0], "Standing calf raise");
  assert.ok(by("sat-calf-raise").cue.includes("Pause"), "the calf pause cue is kept");
});

/* N20 — the Bayesian curl retired when the hammer curl (neutral) took the slot. */
test("N20: the Bayesian curl id no longer schedules", () => {
  const all = ["fri", "sat", "sun"].flatMap((d) => P.DAYS[d].ex);
  assert.ok(!all.some((e) => e.id === "sat-bayesian-curl"), "the Bayesian id no longer schedules");
  assert.ok(!all.some((e) => e.n === "Bayesian curl"), "no lift is named Bayesian curl");
});

/* v135 — the Saturday curl slot is a supinated curl (best grip for biceps
   hypertrophy). It replaces the neutral hammer curl in the same slot, before
   preacher curl, keeping Saturday's 6 direct biceps sets (3 + 3 preacher). */
test("v135: the Saturday curl slot is a supinated cable curl (replaces the hammer)", () => {
  const all = ["fri", "sat", "sun"].flatMap((d) => P.DAYS[d].ex);
  assert.ok(!all.some((e) => e.id === "sat-rope-hammer-curl"), "the neutral hammer id no longer schedules");
  assert.ok(!all.some((e) => e.n === "Rope hammer curl"), "no lift is still named Rope hammer curl");
  const curl = all.find((e) => e.id === "sat-supinated-curl");
  assert.ok(curl, "the supinated curl exists in the same slot");
  assert.equal((["fri", "sat", "sun"]).findIndex((d) => P.DAYS[d].ex.some((x) => x.id === "sat-supinated-curl")), 1, "slot is Saturday");
  assert.equal(P.DAYS.sat.ex[4].id, "sat-supinated-curl", "sits before preacher curl");
  assert.equal(P.DAYS.sat.ex[5].id, "sat-preacher-curl");
  assert.equal(curl.n, "Cable curl (supinated)");
  assert.equal(curl.cue.includes("underhand"), true, "the grip is supinated");
  assert.deepEqual(curl.alts, ["Bayesian cable curl", "Incline DB curl", "EZ-bar curl"]);
  assert.equal(curl.s, 3); assert.equal(curl.r, 10); assert.equal(curl.top, 12);
  assert.equal(curl.rest, 90); assert.equal(curl.rir, 1); assert.equal(curl.partial, 1);
  assert.equal(curl.load, null, "start light");
});

/* N22 — the finisher is part of every day's scheduled total */
test("N22: the Zone 2 finisher adds 10 minutes to each day's estimate", () => {
  // The zero-cal total (no stretch, no setup) is lift time + ramp/warm-up
  // + the 10:00 finisher; it must be at least 10 minutes more than the raw
  // lift work. (Raw lift seconds = sets*(set+0) + sets*rest, no ramps.)
  for (const d of ["fri", "sat", "sun"]) {
    const list = P.DAYS[d].ex;
    const liftSec = list.reduce((t, e) => t + e.s * P.SET_SECS + e.s * e.rest, 0);
    const total = P.dayMins(d, { stretch: 0, setup: 0 }) * 60;
    assert.ok(
      total - liftSec - list.filter((e) => P.rampFor(e, e.load, e === list[0])).reduce((t, e) => t + P.rampFor(e, e.load, e === list[0]).secs, 0) >= 600,
      `finisher ≥600s counted on ${d}`
    );
  }
});

/* B6-09 — deload-week helpers (no programme numbers change) */
test("deloadSets: 60% of the prescribed sets, at least 1", () => {
  assert.equal(P.deloadSets({ s: 3 }), 2);
  assert.equal(P.deloadSets({ s: 4 }), 2);
  assert.equal(P.deloadSets({ s: 2 }), 1);
  assert.equal(P.deloadSets({ s: 1 }), 1);
  for (const d of ["fri", "sat", "sun"]) for (const e of P.DAYS[d].ex) assert.equal(P.deloadSets(e), 2);
});

test("deloadLoad: 10% lighter snapped to the step, never at or above input", () => {
  assert.equal(P.deloadLoad({ step: 5 }, 100), 90);
  assert.equal(P.deloadLoad({ step: 5 }, 130), 115);   // 117 → 115
  assert.equal(P.deloadLoad({ step: 5 }, 90), 80);     // 81 → 80
  assert.equal(P.deloadLoad({ step: 5 }, 75), 70);     // 67.5 → 70
  assert.equal(P.deloadLoad({ step: 5 }, 70), 65);     // 63 → 65
  assert.equal(P.deloadLoad({ step: 5 }, 180), 160);   // 162 → 160
  assert.equal(P.deloadLoad({ step: 2.5 }, 60), 55);   // 54 → 55
  assert.equal(P.deloadLoad({ step: 2.5 }, 50), 45);
  assert.equal(P.deloadLoad({ step: 2.5 }, 25), 22.5);
  assert.equal(P.deloadLoad({ step: 1 }, 13), 12);     // 11.7 → 12
  assert.equal(P.deloadLoad({ step: 1 }, 10), 9);
  /* bodyweight / start-light lifts pass through untouched */
  assert.equal(P.deloadLoad({ step: 2.5 }, 0), 0);
  assert.equal(P.deloadLoad({ step: 2.5 }, null), null);
  /* a load smaller than one step falls back to the raw 90% (never negative) */
  assert.equal(P.deloadLoad({ step: 5 }, 2), 1.8);
  for (const d of ["fri", "sat", "sun"]) {
    for (const e of P.DAYS[d].ex) {
      if (typeof e.load === "number" && e.load > 0) {
        const dl = P.deloadLoad(e, e.load);
        /* N15: an assisted lift deloads the other way — more help */
        if (e.assist) assert.ok(dl > e.load, `${e.n}: assisted deload must add help`);
        else assert.ok(dl < e.load, `${e.n}: deload load must be lighter`);
      }
    }
  }
});

test("firstOpenLift is unchanged without a target callback", () => {
  const state = { "fri:0": { done: 2 } };
  /* the programme's lift 0 prescribes 3 sets: 2 done leaves it open */
  assert.equal(P.firstOpenLift("fri", state, 0), 0);
  const complete = { "fri:0": { done: 3 } };
  assert.equal(P.firstOpenLift("fri", complete, 0), 1);
  /* an explicit target callback is what a deload week passes in */
  assert.equal(P.firstOpenLift("fri", state, 0, (e) => P.deloadSets(e)), 1);
});

/* Mutation pass (v383): contract edges the existing cases masked. */
test("contract edges: stall needs a real load and no top hit; plan stays keep; deload is strictly lighter", () => {
  const miss = (load) => ({ load, reps: 5, rir: 1, hitTop: false });
  assert.equal(P.stallLoad({ step: 5 }, [miss(100), miss(100), miss(100)]).load, 90);
  assert.equal(P.stallLoad({ step: 5 }, [miss(100), { load: 100, reps: 8, rir: 2, hitTop: true }, miss(100)]), null);
  assert.equal(P.stallLoad({ step: 5 }, [miss(0), miss(0), miss(0)]), null);
  const e = { top: 6, rir: 2, step: 5 };
  assert.deepEqual(P.planFor(e, [{ load: 100, reps: 6, rir: 2 }, { load: 100, reps: 6, rir: 2 }]), { load: 100, action: "keep" });
  /* snapped 90% can land exactly on the input (10 → 9 → 10): the guard must step below */
  assert.equal(P.deloadLoad({ step: 5 }, 10), 5);
  /* a short-rep assisted lift still warms at 3 reps, never 2 */
  assert.deepEqual(P.rampFor({ assist: true, r: 4, step: 2.5 }, 45, false), { kind: "warm", secs: 40, steps: [{ load: 67.5, reps: 3 }] });
});

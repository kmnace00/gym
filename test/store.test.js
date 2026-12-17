const test = require("node:test");
const assert = require("node:assert");

function mockLS() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    clear: () => m.clear(),
    _map: m
  };
}

global.localStorage = mockLS();
const S = require("../store.js");
const P = require("../program.js");
const St = require("../stats.js");

test.beforeEach(() => { global.localStorage.clear(); });

test("emptyPayload opens on today's training day", () => {
  const d = new Date().getDay();
  const expected = d === 6 ? "sat" : (d === 0 ? "sun" : "fri");
  assert.equal(S.emptyPayload().cur, expected);
});

test("migrate v1 → v3 carries data forward", () => {
  const raw = JSON.stringify({ v: 1, cur: "sat", idx: 2, state: { "sat:0": { done: 1 } } });
  const p = S.migrate(raw);
  assert.equal(p.v, 5);
  assert.equal(p.cur, "sat");
  assert.equal(p.idx, 2);
  assert.deepEqual(p.state, { "sat:0": { done: 1 } });
  assert.deepEqual(p.liftHistory, {});
  assert.ok(p.active && p.active.date);
});

test("migrate v2 round-trips data and adds the v3 session fields", () => {
  /* v411: a datum-less v2 shell is no longer a backup — carry one real
     record so the round-trip below still exercises migrateV2. */
  const o = { v: 2, cur: "fri", idx: 0, state: { "fri:0": { done: 1 } }, liftHistory: {} };
  const out = S.migrate(JSON.stringify(o));
  assert.equal(out.v, 5);
  assert.equal(out.cur, "fri");
  assert.equal(out.idx, 0);
  assert.deepEqual(out.state, { "fri:0": { done: 1 } });
  assert.deepEqual(out.liftHistory, {});
  assert.equal(out.lastBackup, null);
  assert.equal(out.bodyweight, 165.3);
  assert.deepEqual(out.sessionLog, []);
  assert.equal(out.active.status, "active");
});

test("migrate v2 attaches a done session to its history date", () => {
  const raw = JSON.stringify({
    v: 2, cur: "fri", idx: 0, state: { "fri:0": { done: 3 } },
    liftHistory: { "fri:0": [{ date: "2026-11-06", load: 60, reps: 6, rir: 2, setsDone: 3 }] }
  });
  const p = S.migrate(raw);
  assert.equal(p.active.date, "2026-11-06");
  assert.equal(p.active.day, "fri");
});

test("migrate flags a future version instead of dropping it", () => {
  const p = S.migrate(JSON.stringify({ v: 99, a: 1 }));
  assert.ok(p.__future);
  assert.equal(p.__future.v, 99);
  assert.equal(p.__future.a, 1);
});

test("migrate rejects malformed input", () => {
  assert.equal(S.migrate("nope"), null);
  assert.equal(S.migrate("null"), null);
});

test("pushHistory caps at HISTORY_MAX", () => {
  const p = S.emptyPayload();
  for (let i = 0; i < S.HISTORY_MAX + 3; i++) S.pushHistory(p, "fri", 0, { load: i });
  assert.equal(p.liftHistory["fri:0"].length, S.HISTORY_MAX);
  assert.equal(p.liftHistory["fri:0"][S.HISTORY_MAX - 1].load, S.HISTORY_MAX + 2); // newest kept
});

test("lastEntry / series / popHistory", () => {
  const p = S.emptyPayload();
  assert.equal(S.lastEntry(p, "fri", 0), null);
  S.pushHistory(p, "fri", 0, { load: 50 });
  S.pushHistory(p, "fri", 0, { load: 52.5 });
  assert.equal(S.lastEntry(p, "fri", 0).load, 52.5);
  assert.equal(S.series(p, "fri", 0).length, 2);
  assert.equal(S.series(p, "fri", 0, 1)[0].load, 52.5);
  S.popHistory(p, "fri", 0);
  assert.equal(S.lastEntry(p, "fri", 0).load, 50);
});

test("resetLift clears sets but keeps load/reps/rir", () => {
  const p = S.emptyPayload();
  p.state["fri:0"] = { done: 3, load: 62.5, reps: 7, rir: 1, topHits: 2, lastRir: 1, sets: [{ load: 62.5, reps: 7, rir: 1 }] };
  S.resetLift(p, "fri", 0);
  const r = p.state["fri:0"];
  assert.equal(r.done, 0);
  assert.equal(r.topHits, 0);
  assert.equal(r.lastRir, null);
  assert.equal(r.load, 62.5);
  assert.equal(r.reps, 7);
  assert.equal(r.rir, 1);
  assert.deepEqual(r.sets, []);
});

test("resetLift drops a same-day history snapshot", () => {
  const p = S.emptyPayload();
  p.state["fri:0"] = { done: 3, load: 50, reps: 6, rir: 2, topHits: 1, lastRir: 2 };
  S.pushHistory(p, "fri", 0, { date: S.dateKey(), load: 50, reps: 6, rir: 2, hitTop: true, setsDone: 3 });
  S.resetLift(p, "fri", 0);
  assert.equal(S.lastEntry(p, "fri", 0), null);
});

test("resetDay clears the day's sets, keeps loads and other days", () => {
  const p = S.emptyPayload();
  p.state["fri:0"] = { done: 3, load: 60, reps: 6, rir: 2, topHits: 0, lastRir: 2 };
  p.state["fri:1"] = { done: 2, load: 50, reps: 6, rir: 2, topHits: 0, lastRir: 2 };
  p.state["sat:0"] = { done: 1, load: 90, reps: 7, rir: 2, topHits: 0, lastRir: 2 };
  S.pushHistory(p, "fri", 0, { date: S.dateKey(), load: 60, reps: 6, rir: 2, hitTop: true, setsDone: 3 });
  S.resetDay(p, "fri");
  assert.equal(p.state["fri:0"].done, 0);
  assert.equal(p.state["fri:1"].done, 0);
  assert.equal(p.state["sat:0"].done, 1);
  assert.equal(p.state["fri:0"].load, 60);
  assert.equal(S.lastEntry(p, "fri", 0), null);
});

test("export → import round-trips", () => {
  const p = S.emptyPayload();
  p.state["fri:0"] = { done: 2, load: 62.5, reps: 6, rir: 1, topHits: 1, lastRir: 1 };
  S.pushHistory(p, "fri", 0, { load: 62.5, reps: 6, rir: 1, hitTop: true, setsDone: 3 });
  const json = S.exportPayload(p);
  global.localStorage.clear(); // simulate a wipe between export and import
  const restored = S.importRaw(json);
  assert.deepEqual(restored.state, p.state);
  assert.deepEqual(restored.liftHistory, p.liftHistory);
  assert.deepEqual(S.load().stats || S.load().state, p.state);
});

test("load migrates a legacy v1 key into v5", () => {
  global.localStorage.setItem(S.LEGACY, JSON.stringify({ v: 1, cur: "sun", idx: 1, state: { "sun:0": { done: 3 } } }));
  const p = S.load();
  assert.equal(p.v, 5);
  assert.equal(p.cur, "sun");
  assert.equal(p.idx, 1);
  assert.deepEqual(p.state, { "sun:0": { done: 3 } });
});

test("load keeps a copy of an unknown future payload, never overwrites it", () => {
  const raw = JSON.stringify({ v: 99, future: true });
  global.localStorage.setItem(S.STORE, raw);
  const p = S.load();
  assert.equal(p.v, 5); // fresh empty
  assert.equal(global.localStorage.getItem(S.STORE + "-future"), raw);
  assert.equal(S.lastLoadError().kind, "future");
  assert.equal(S.futureRaw(), raw);
  assert.equal(global.localStorage.getItem(S.STORE), raw); // boot copy untouched
});

test("load quarantines a corrupt payload and never overwrites it", () => {
  const raw = "{not json";
  global.localStorage.setItem(S.STORE, raw);
  const p = S.load();
  assert.equal(p.v, 5);
  assert.equal(S.lastLoadError().kind, "corrupt");
  assert.equal(S.quarantineRaw(), raw);
  assert.equal(global.localStorage.getItem(S.STORE), raw); // boot copy untouched
});

test("backupDue: false with no data, true when data exists and never exported", () => {
  const p = S.emptyPayload();
  assert.equal(S.backupDue(p), false);
  S.pushHistory(p, "fri", 0, { date: "2026-11-01", load: 50, reps: 6, rir: 2, hitTop: true, setsDone: 3 });
  assert.equal(S.backupDue(p), true);
  S.markBackup(p);
  assert.equal(S.backupDue(p), false);
});

test("backupAgeDays counts whole days and is null when never backed up", () => {
  const p = S.emptyPayload();
  assert.equal(S.backupAgeDays(p, "2026-11-08"), null);
  p.lastBackup = "2026-11-01";
  assert.equal(S.backupAgeDays(p, "2026-11-08"), 7);
  assert.equal(S.backupAgeDays(p, "2026-11-03"), 2);
});

test("impossible calendar dates never roll over into neighbouring days (v371)", () => {
  const p = S.emptyPayload();
  p.lastBackup = "2026-02-30"; // Date arithmetic rolls this to Mar 2
  assert.equal(S.backupAgeDays(p, "2026-03-01"), null, "an impossible backup date reads as never backed up, not Mar 2");
  p.lastBackup = "2026-02-28";
  assert.equal(S.backupAgeDays(p, "2026-03-01"), 1, "a real date still counts");
  assert.equal(S.deloadActive({ deloadSince: "2026-02-24" }, "2026-02-30"), false,
    "an impossible 'today' is not day 6 of the deload week via rollover");
  /* v411: carry a dated entry so the shell is a real backup — the
     normalize-field behavior pinned here is unchanged. */
  assert.equal(S.migrate(JSON.stringify({ v: 5, state: {}, lastBackup: "2026-02-30",
    liftHistory: { "fri:0": [{ date: "2026-11-01", load: 50 }] } })).lastBackup, null,
    "normalize drops an impossible lastBackup like every other date field");
  assert.equal(S.migrate(JSON.stringify({ v: 5, state: {}, lastBackup: "2026-11-01",
    liftHistory: { "fri:0": [{ date: "2026-11-01", load: 50 }] } })).lastBackup, "2026-11-01",
    "a valid lastBackup survives untouched");
});

test("mergePayload unions history by date and keeps the fuller state record", () => {
  const base = S.emptyPayload();
  base.state["fri:0"] = { done: 1, load: 50, reps: 6, rir: 2 };
  S.pushHistory(base, "fri", 0, { date: "2026-11-01", load: 50, reps: 6, rir: 2, hitTop: false, setsDone: 3 });
  const inc = S.emptyPayload();
  inc.state["fri:0"] = { done: 3, load: 55, reps: 6, rir: 2 };
  S.pushHistory(inc, "fri", 0, { date: "2026-11-01", load: 50, reps: 6, rir: 2, hitTop: false, setsDone: 3 });
  S.pushHistory(inc, "fri", 0, { date: "2026-11-08", load: 55, reps: 6, rir: 2, hitTop: true, setsDone: 3 });
  const m = S.mergePayload(base, inc);
  assert.equal(m.state["fri:0"].done, 3);          // fuller record wins
  assert.equal(m.state["fri:0"].load, 55);
  assert.equal(m.liftHistory["fri:0"].length, 2);  // 11-01 deduped, 11-08 added
  assert.equal(m.liftHistory["fri:0"][1].date, "2026-11-08");
});

test("reconcile keeps the fuller same-date entry when two keys route together (v194)", () => {
  const DAYS = { fri: { ex: [{ id: "squat" }, { id: "bench" }] } };
  const p = S.emptyPayload();
  /* the completed session sits under the lift's current key; a partial copy
     of the same session (same exId, same date) routes in from the old key —
     last-wins dedupe used to keep the partial one.                        */
  p.liftHistory["fri:0"] = [{ exId: "squat", date: "2026-11-06", load: 100, reps: 6, rir: 2, setsDone: 3, sets: [{ load: 100, reps: 6, rir: 2 }, { load: 100, reps: 6, rir: 2 }, { load: 100, reps: 6, rir: 2 }] }];
  p.liftHistory["fri:1"] = [{ exId: "squat", date: "2026-11-06", load: 95, reps: 6, rir: 2, setsDone: 1, sets: [{ load: 95, reps: 6, rir: 2 }] }];
  const out = S.reconcile(p, DAYS);
  assert.equal(out.liftHistory["fri:0"].length, 1);
  assert.equal(out.liftHistory["fri:0"][0].load, 100);
  assert.equal(out.liftHistory["fri:0"][0].setsDone, 3);
});

test("reconcile scores a state collision like mergePayload — logged sets beat an equal-done tie (v194)", () => {
  const DAYS = { fri: { ex: [{ id: "squat" }, { id: "bench" }] } };
  const p = S.emptyPayload();
  /* legacy record (no exId) already at the slot vs the exId-stamped record
     routing in: same done, but only the routed one carries real sets.     */
  p.state["fri:0"] = { done: 2, load: 50, reps: 6, rir: 2, sets: [] };
  p.state["fri:1"] = { exId: "squat", done: 2, load: 55, reps: 6, rir: 2, sets: [{ load: 55, reps: 6, rir: 2 }, { load: 55, reps: 6, rir: 2 }, { load: 55, reps: 5, rir: 2 }] };
  const out = S.reconcile(p, DAYS);
  assert.equal(out.state["fri:0"].sets.length, 3);
  assert.equal(out.state["fri:0"].load, 55);
});

test("mergePayload's zero-progress tie no longer clobbers a local swap choice (v195)", () => {
  const base = S.emptyPayload();
  base.state["fri:0"] = { done: 0, load: 55, reps: 6, rir: 2, sets: [], swapAlt: "Leg press", swapLoad: 180 };
  const inc = S.emptyPayload();
  inc.state["fri:0"] = { done: 0, load: 55, reps: 6, rir: 2, sets: [] };
  const m = S.mergePayload(base, inc);
  assert.equal(m.state["fri:0"].swapAlt, "Leg press");
  assert.equal(m.state["fri:0"].swapLoad, 180);
});

test("mergePayload's zero-progress tie still adopts the incoming record when the local one is a bare default (v195)", () => {
  const base = S.emptyPayload();
  base.state["fri:0"] = { done: 0, load: 55, reps: 6, rir: 2, sets: [] };
  const inc = S.emptyPayload();
  inc.state["fri:0"] = { done: 0, load: 70, reps: 6, rir: 2, sets: [] };
  const m = S.mergePayload(base, inc);
  assert.equal(m.state["fri:0"].load, 70);
});

test("mergePayload keeps the device cursor instead of adopting the incoming one", () => {
  const base = S.emptyPayload();
  base.cur = "fri";
  base.idx = 2;
  const inc = S.emptyPayload();
  inc.cur = "sun";
  inc.idx = 5;
  const m = S.mergePayload(base, inc);
  assert.equal(m.cur, "fri");
  assert.equal(m.idx, 2);
});

test("importMerge never discards current data", () => {
  global.localStorage.clear();
  const base = S.emptyPayload();
  base.state["fri:0"] = { done: 3, load: 60, reps: 6, rir: 2 };
  S.pushHistory(base, "fri", 0, { date: "2026-11-01", load: 60, reps: 6, rir: 2, hitTop: true, setsDone: 3 });
  S.save(base);
  const incoming = JSON.stringify({
    v: 2, cur: "sat", idx: 0, state: {},
    liftHistory: { "sat:1": [{ date: "2026-11-02", load: 90, reps: 8, rir: 2, setsDone: 3 }] }
  });
  const merged = S.importMerge(S.load(), incoming);
  assert.equal(merged.state["fri:0"].done, 3);
  assert.ok(merged.liftHistory["sat:1"]);
  assert.equal(merged.liftHistory["fri:0"].length, 1);
});

test("upsertHistory replaces today's entry instead of appending", () => {
  const p = S.emptyPayload();
  S.upsertHistory(p, "fri", 0, { date: S.dateKey(), setsDone: 3, load: 60 });
  S.upsertHistory(p, "fri", 0, { date: S.dateKey(), setsDone: 5, load: 60 });
  assert.equal(p.liftHistory["fri:0"].length, 1);
  assert.equal(p.liftHistory["fri:0"][0].setsDone, 5);
});

/* ── two same-day sessions (v365): a banked entry carries its owning
   session's sid, so the second session appends its own entry and its
   undo/restart can only ever touch its own — never session A's bank. ── */

test("a second same-day session banks its own entry, not a replacement", () => {
  const p = S.emptyPayload();
  S.upsertHistory(p, "fri", 0, { date: S.dateKey(), sid: "ses_a", setsDone: 5, load: 60 });
  S.upsertHistory(p, "fri", 0, { date: S.dateKey(), sid: "ses_b", setsDone: 3, load: 60 });
  assert.equal(p.liftHistory["fri:0"].length, 2);
  assert.equal(p.liftHistory["fri:0"][0].sid, "ses_a");
  assert.equal(p.liftHistory["fri:0"][0].setsDone, 5);
});

test("legacy unsigned trailing entries still replace on a same-date upsert", () => {
  const p = S.emptyPayload();
  S.upsertHistory(p, "fri", 0, { date: S.dateKey(), setsDone: 3, load: 60 });
  S.upsertHistory(p, "fri", 0, { date: S.dateKey(), sid: "ses_b", setsDone: 5, load: 60 });
  assert.equal(p.liftHistory["fri:0"].length, 1, "unsigned history stays replaceable");
  assert.equal(p.liftHistory["fri:0"][0].setsDone, 5);
});

test("undo/restart keeps another session's trailing same-day entry", () => {
  const p = S.emptyPayload(); // p.active is a fresh uid, i.e. NOT ses_a's session
  p.liftHistory["fri:0"] = [{ date: S.dateKey(), sid: "ses_a", setsDone: 5, load: 60,
    sets: [0, 1, 2, 3, 4].map(() => ({ load: 60, reps: 6, rir: 2 })) }];
  p.state["fri:0"] = { done: 1, load: 60, reps: 6, rir: 2, sets: [{ load: 60, reps: 6, rir: 2 }] };
  assert.equal(S.bankedSnapshot(p.liftHistory["fri:0"], p.state["fri:0"], p), false);
  S.resetLift(p, "fri", 0);
  assert.equal(p.liftHistory["fri:0"].length, 1, "session A's banked entry survives");
  assert.equal(p.liftHistory["fri:0"][0].setsDone, 5);
});

test("mergePayload keeps both same-day sessions' entries", () => {
  const base = S.emptyPayload();
  base.liftHistory["fri:0"] = [{ date: "2026-11-01", load: 60, reps: 6, rir: 2, setsDone: 3, sid: "ses_a" }];
  const m = S.mergePayload(base, { v: 5, liftHistory: { "fri:0": [{ date: "2026-11-01", load: 62.5, reps: 6, rir: 2, setsDone: 3, sid: "ses_b" }] } });
  assert.equal(m.liftHistory["fri:0"].length, 2);
  assert.ok(m.liftHistory["fri:0"].some((e) => e.sid === "ses_a"));
  assert.ok(m.liftHistory["fri:0"].some((e) => e.sid === "ses_b"));
});

test("reconcile keeps both same-day sessions' entries", () => {
  const p = S.emptyPayload();
  p.liftHistory["fri:0"] = [
    { date: "2026-11-01", load: 60, reps: 6, rir: 2, setsDone: 3, sid: "ses_a", exId: "fri-smith-squat" },
    { date: "2026-11-01", load: 62.5, reps: 6, rir: 2, setsDone: 3, sid: "ses_b", exId: "fri-smith-squat" }
  ];
  const out = S.reconcile(p, P.DAYS);
  assert.equal(out.liftHistory["fri:0"].length, 2);
});

/* ── v413: the v383 window (Dec 9–12) was banked before bankEntry stamped
   partials at bank time (v386), so a below-target entry from those days
   still reads as a completed session everywhere progression reads history
   (suggestion/Plan/sparkline/PRs/movers/week-done) — a 1-set partial can
   hold a PR indefinitely. reconcile backfills the stamp, narrowly: window
   dates only, live keys, exId-matched, no partial key yet, non-deload.
   The programme's set counts (s) were stable across the window
   (git-verified: the only s-bearing change Dec 9→now is v385's new lift
   at s:3, replacing s:3), so below-target ⟺ partial there. ── */

test("reconcile stamps Dec 9–12 below-target entries as partial (v413)", () => {
  const p = S.emptyPayload();
  const one = { load: 60, reps: 6, rir: 2 };
  p.liftHistory["fri:0"] = [
    { date: "2026-12-08", load: 60, reps: 6, rir: 2, hitTop: false, setsDone: 1, exId: "fri-smith-squat", sid: "ses_d08", sets: [one] },
    { date: "2026-12-09", load: 60, reps: 6, rir: 2, hitTop: false, setsDone: 1, exId: "fri-smith-squat", sid: "ses_d09", sets: [one] },
    { date: "2026-12-10", load: 60, reps: 6, rir: 2, hitTop: false, setsDone: 2, exId: "fri-smith-squat", sid: "ses_d10a", sets: [one, one] },
    { date: "2026-12-10", load: 65, reps: 6, rir: 2, hitTop: false, setsDone: 3, exId: "fri-smith-squat", sid: "ses_d10b", sets: [one, one, one] },
    { date: "2026-12-12", load: 60, reps: 6, rir: 2, hitTop: false, setsDone: 1, exId: "fri-smith-squat", sid: "ses_d12", sets: [one] },
    { date: "2026-12-13", load: 60, reps: 6, rir: 2, hitTop: false, setsDone: 1, exId: "fri-smith-squat", sid: "ses_d13", sets: [one] }
  ];
  const out = S.reconcile(p, P.DAYS);
  const get = (sid) => out.liftHistory["fri:0"].find((e) => e.sid === sid);
  assert.equal(get("ses_d08").partial, undefined, "before the window: untouched");
  assert.equal(get("ses_d09").partial, true, "window start, 1 of 3 sets");
  assert.equal(get("ses_d10a").partial, true, "2 of 3 sets in-window");
  assert.equal(get("ses_d10b").partial, undefined, "complete (3 of 3): untouched");
  assert.equal(get("ses_d12").partial, true, "window end, 1 of 3 sets");
  assert.equal(get("ses_d13").partial, undefined, "after the window: untouched");
});

test("reconcile window backfill spares deload / stamped / old: / edge entries (v413)", () => {
  const p = S.emptyPayload();
  const one = { load: 60, reps: 6, rir: 2 };
  p.liftHistory["fri:0"] = [
    { date: "2026-12-10", load: 60, reps: 6, rir: 2, hitTop: false, setsDone: 2, deload: true, exId: "fri-smith-squat", sid: "ses_dl", sets: [one, one] },
    { date: "2026-12-10", load: 60, reps: 6, rir: 2, hitTop: false, setsDone: 1, partial: false, exId: "fri-smith-squat", sid: "ses_expl", sets: [one] },
    { date: "2026-12-10", load: 60, reps: 6, rir: 2, hitTop: false, setsDone: 1, partial: true, exId: "fri-smith-squat", sid: "ses_stamped", sets: [one] },
    { date: "2026-12-10", load: 60, reps: 6, rir: 2, hitTop: false, setsDone: 1, exId: "fri-smith-squat", sid: "ses_ok", sets: [one] },
    { date: "2026-12-09!", load: 60, reps: 6, rir: 2, hitTop: false, setsDone: 1, exId: "fri-smith-squat", sid: "ses_bad", sets: [one] },
    { load: 60, reps: 6, rir: 2, hitTop: false, setsDone: 1, exId: "fri-smith-squat", sid: "ses_dateless", sets: [one] }
  ];
  p.liftHistory["old:fri-cable-lat"] = [
    { date: "2026-12-10", load: 10, reps: 10, rir: 1, hitTop: false, setsDone: 1, exId: "fri-cable-lat", sid: "ses_old", sets: [{ load: 10, reps: 10, rir: 1 }] }
  ];
  p.liftHistory["fri:1"] = [
    { date: "2026-12-10", load: 50, reps: 6, rir: 2, hitTop: false, setsDone: 1, sid: "ses_noex", sets: [{ load: 50, reps: 6, rir: 2 }] }
  ];
  const out = S.reconcile(p, P.DAYS);
  const get = (k, sid) => out.liftHistory[k].find((e) => e.sid === sid);
  assert.equal(get("fri:0", "ses_dl").partial, undefined, "deload entries are skipped entirely (their reduced target is not s)");
  assert.equal(get("fri:0", "ses_expl").partial, false, "explicit partial:false keeps its own key");
  assert.equal(get("fri:0", "ses_stamped").partial, true, "already stamped stays stamped");
  assert.equal(get("fri:0", "ses_ok").partial, true, "control: unstamped in-window partial is stamped");
  assert.equal(get("fri:0", "ses_bad").partial, undefined, "invalid date never string-matches into the window");
  assert.equal(get("fri:0", "ses_dateless").partial, undefined, "dateless entries are never stamped");
  assert.equal(get("old:fri-cable-lat", "ses_old").partial, undefined, "old: keys are progression-inert and untouched");
  assert.equal(get("fri:1", "ses_noex").partial, undefined, "no exId: cannot match the routed lift");
});

test("reconcile window backfill counts like entrySets and reads the lift's own s (v413)", () => {
  const s60 = { load: 60, reps: 6, rir: 2 };
  const p = S.emptyPayload();
  /* sets-array path: the array length decides, even when setsDone disagrees */
  p.liftHistory["fri:0"] = [
    { date: "2026-12-10", load: 60, reps: 6, rir: 2, hitTop: false, setsDone: 3, exId: "fri-smith-squat", sid: "ses_arr2", sets: [s60, s60] },
    { date: "2026-12-11", load: 60, reps: 6, rir: 2, hitTop: false, setsDone: 1, exId: "fri-smith-squat", sid: "ses_arr3", sets: [s60, s60, s60] }
  ];
  /* setsDone fallback (absent or empty sets), mirroring entrySets */
  p.liftHistory["fri:1"] = [
    { date: "2026-12-10", load: 50, reps: 6, rir: 2, hitTop: false, setsDone: 1, exId: "fri-smith-incline", sid: "ses_fb1" },
    { date: "2026-12-11", load: 50, reps: 6, rir: 2, hitTop: false, setsDone: 1, exId: "fri-smith-incline", sid: "ses_fb2", sets: [] },
    { date: "2026-12-12", load: 50, reps: 6, rir: 2, hitTop: false, setsDone: 3, exId: "fri-smith-incline", sid: "ses_fb3", sets: [] }
  ];
  const out = S.reconcile(p, P.DAYS);
  const get = (k, sid) => out.liftHistory[k].find((e) => e.sid === sid);
  assert.equal(get("fri:0", "ses_arr2").partial, true, "array length 2 < s 3 wins over setsDone 3 (entrySets rule)");
  assert.equal(get("fri:0", "ses_arr3").partial, undefined, "array length 3 == s: complete");
  assert.equal(get("fri:1", "ses_fb1").partial, true, "no sets: rounded setsDone 1 < 3");
  assert.equal(get("fri:1", "ses_fb2").partial, true, "empty sets falls back like entrySets");
  assert.equal(get("fri:1", "ses_fb3").partial, undefined, "empty sets + setsDone 3: complete");
  /* hip abduction carries s:2 (4-day Monday) — its own target decides */
  const p4 = S.emptyPayload();
  const s205 = { load: 205, reps: 12, rir: 1 };
  p4.liftHistory["mon:3"] = [
    { date: "2026-12-10", load: 205, reps: 12, rir: 1, hitTop: false, setsDone: 1, exId: "mon-hip-abduction", sid: "ses_hip1", sets: [s205] },
    { date: "2026-12-11", load: 205, reps: 12, rir: 1, hitTop: false, setsDone: 2, exId: "mon-hip-abduction", sid: "ses_hip2", sets: [s205, s205] }
  ];
  const out4 = S.reconcile(p4, P.DAYS4);
  const get4 = (sid) => out4.liftHistory["mon:3"].find((e) => e.sid === sid);
  assert.equal(get4("ses_hip1").partial, true, "1 < s 2");
  assert.equal(get4("ses_hip2").partial, undefined, "2 == s 2: complete");
});

test("reconcile window backfill is idempotent and the stamp persists (v413)", () => {
  const one = { load: 60, reps: 6, rir: 2 };
  const mk = () => {
    const p = S.emptyPayload();
    p.liftHistory["fri:0"] = [
      { date: "2026-12-10", load: 60, reps: 6, rir: 2, hitTop: false, setsDone: 1, exId: "fri-smith-squat", sid: "ses_p1", sets: [one] },
      { date: "2026-12-10", load: 60, reps: 6, rir: 2, hitTop: false, setsDone: 3, exId: "fri-smith-squat", sid: "ses_c1", sets: [one, one, one] }
    ];
    return p;
  };
  const once = S.reconcile(mk(), P.DAYS);
  const twice = S.reconcile(JSON.parse(JSON.stringify(once)), P.DAYS);
  assert.deepEqual(twice.liftHistory, once.liftHistory, "second reconcile is a no-op");
  /* the stamp is a stored field now: it survives the save/load boundary
     (sanitizeEntry keeps literal true) instead of re-deriving each boot */
  S.save(once);
  const reloaded = S.load();
  assert.equal(reloaded.liftHistory["fri:0"].find((e) => e.sid === "ses_p1").partial, true);
  assert.equal(reloaded.liftHistory["fri:0"].find((e) => e.sid === "ses_c1").partial, undefined);
});

test("an imported unstamped window partial is stamped on adoption (v413)", () => {
  const one = { load: 60, reps: 6, rir: 2 };
  const raw = JSON.stringify({
    v: 5, cur: "fri", idx: 0, split: "3", state: {}, sessionLog: [], bodyweight: 165,
    active: { id: "ses_imp", date: "2026-12-13", day: "sat", startedAt: null, endedAt: null, accSec: 0, runningSince: null, status: "active" },
    liftHistory: {
      "fri:0": [
        { date: "2026-12-10", load: 60, reps: 6, rir: 2, hitTop: false, setsDone: 1, exId: "fri-smith-squat", sid: "ses_win", sets: [one] },
        { date: "2026-12-11", load: 60, reps: 6, rir: 2, hitTop: false, setsDone: 1, partial: false, exId: "fri-smith-squat", sid: "ses_keep", sets: [one] }
      ]
    }
  });
  const p = S.reconcile(S.migrate(raw), P.DAYS);
  const get = (sid) => p.liftHistory["fri:0"].find((e) => e.sid === sid);
  assert.equal(get("ses_win").partial, true, "imported pre-v386 bank is stamped at adoption");
  assert.equal(get("ses_keep").partial, false, "explicit false survives migrate + reconcile");
});

/* ── v366, Tier 2 critic follow-ups: a signed entry from another session can
   never be "banked by this session" — not even when its sets mirror the live
   record exactly (a mid-day deload toggle changed effSets between two
   same-day sessions). The exact-sets heuristic is legacy-unsigned only. ── */

test("a foreign signed entry mirroring the live sets is not banked here", () => {
  const p = S.emptyPayload(); // p.active is a fresh session, i.e. NOT ses_a's
  const set = { load: 45, reps: 6, rir: 2 };
  p.liftHistory["fri:0"] = [{ date: S.dateKey(), sid: "ses_a", setsDone: 2, load: 45, reps: 6, rir: 2,
    sets: [set, set] }];
  p.state["fri:0"] = { done: 2, load: 45, reps: 6, rir: 2, sets: [set, set] };
  assert.equal(S.bankedSnapshot(p.liftHistory["fri:0"], p.state["fri:0"], p), false);
  S.resetLift(p, "fri", 0);
  assert.equal(p.liftHistory["fri:0"].length, 1, "session A's banked entry survives");
  assert.equal(p.liftHistory["fri:0"][0].sid, "ses_a");
});

test("an imported session id is trimmed, so one session banks one entry", () => {
  const raw = JSON.stringify({
    v: 5, cur: "fri", idx: 0, state: {}, sessionLog: [], liftHistory: {},
    active: { id: " ses_a ", date: S.dateKey(), day: "fri", startedAt: null, endedAt: null, accSec: 0, runningSince: null, status: "active" }
  });
  const p = S.importRaw(raw); // the real import path: migrate → normalize → sanitizeSession
  const bank = (pl) => S.upsertHistory(pl, "fri", 0, { date: S.dateKey(), sid: pl.active.id, setsDone: 3, load: 60 }); // bankLift's stamp
  bank(p);
  S.save(p);
  const q = S.load(); // load trims the stored entry's sid — the untrimmed id would then miss it
  bank(q);
  assert.equal(q.liftHistory["fri:0"].length, 1); // pre-fix: 2 — one session, two stamps
  assert.equal(q.active.id, "ses_a");
  assert.equal(q.liftHistory["fri:0"][0].sid, "ses_a");
});

test("a session id is capped at 64 and minted when empty or unsafe", () => {
  const mk = (id) => S.migrate(JSON.stringify({
    v: 5, cur: "fri", idx: 0, state: {}, sessionLog: [], liftHistory: {},
    active: { id: id, date: "2026-11-01", day: "fri", startedAt: null, endedAt: null, accSec: 0, runningSince: null, status: "active" }
  })).active.id;
  assert.equal(mk("x".repeat(65)).length, 64);
  assert.ok(mk("  ").startsWith("ses"));
  assert.ok(mk("constructor").startsWith("ses"));
});

test("bankedSnapshot tolerates a missing payload argument", () => {
  const p = S.emptyPayload();
  S.upsertHistory(p, "fri", 0, { date: S.dateKey(), sid: "ses_x", setsDone: 2, load: 45, reps: 6, rir: 2,
    sets: [{ load: 45, reps: 6, rir: 2 }, { load: 45, reps: 6, rir: 2 }] });
  const rec = { done: 2, load: 45, reps: 6, rir: 2, sets: [{ load: 45, reps: 6, rir: 2 }, { load: 45, reps: 6, rir: 2 }] };
  assert.equal(typeof S.bankedSnapshot(p.liftHistory["fri:0"], rec), "boolean");
});

test("an unsigned legacy payload round-trips unchanged", () => {
  const entry = { date: "2026-11-01", load: 60, reps: 6, rir: 2, hitTop: true, setsDone: 3 };
  const raw = JSON.stringify({
    v: 5, cur: "fri", idx: 0, bodyweight: 165, state: {}, sessionLog: [],
    liftHistory: { "fri:0": [entry] },
    active: { id: "s", date: "2026-11-01", day: "fri", startedAt: null, endedAt: null, accSec: 0, runningSince: null, status: "active" }
  });
  const p = S.migrate(raw);
  assert.deepEqual(p.liftHistory["fri:0"], [entry]);
});

test("an entry's sid survives only as a short trimmed string", () => {
  const p = S.migrate(JSON.stringify({
    v: 5, cur: "fri", idx: 0, state: {}, sessionLog: [],
    liftHistory: { "fri:0": [
      { date: "2026-11-01", load: 60, reps: 6, rir: 2, setsDone: 3, sid: " ses_a " },
      { date: "2026-11-02", load: 60, reps: 6, rir: 2, setsDone: 3, sid: "x".repeat(65) },
      { date: "2026-11-03", load: 60, reps: 6, rir: 2, setsDone: 3, sid: 42 },
      { date: "2026-11-04", load: 60, reps: 6, rir: 2, setsDone: 3, sid: "" }
    ]},
    active: { id: "s", date: "2026-11-01", day: "fri", startedAt: null, endedAt: null, accSec: 0, runningSince: null, status: "active" }
  }));
  const h = p.liftHistory["fri:0"];
  assert.equal(h[0].sid, "ses_a");
  assert.equal(Object.prototype.hasOwnProperty.call(h[1], "sid"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(h[2], "sid"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(h[3], "sid"), false);
});

test("an empty started session logs nothing, but an existing entry still updates", () => {
  // starting the clock without logging a set must not bank a phantom workout
  const p = S.emptyPayload();
  S.startSessionClock(p, 1000);
  assert.equal(S.finalizeSession(p, 5000), null);
  assert.equal(p.sessionLog.length, 0);
  assert.equal(p.active.status, "complete");

  // the next-day roll path is the reachable one: start the clock, do nothing
  const q = S.emptyPayload();
  q.active.date = "2026-11-06";
  q.active.day = "fri";
  const fri = new Date(2026, 10, 6, 10).getTime();
  const sun = new Date(2026, 10, 8, 10).getTime();
  S.startSessionClock(q, fri);
  S.rollSession(q, "sun", sun);
  assert.equal(q.sessionLog.length, 0);
  assert.equal(q.active.date, "2026-11-08");

  // a session that already has a log entry still takes the update path
  const r = S.emptyPayload();
  r.sessionLog = [{ id: r.active.id, date: r.active.date, day: r.active.day, lifts: {}, status: "complete" }];
  const e = S.finalizeSession(r, 7000);
  assert.ok(e);
  assert.equal(r.sessionLog.length, 1);
  assert.equal(r.sessionLog[0].status, "complete");
});

test("session clock pauses, resumes, and finalizes with duration", () => {
  const p = S.emptyPayload();
  S.startSessionClock(p, 1000);
  assert.equal(S.sessionElapsedSec(p, 61000), 60);
  S.pauseSessionClock(p, 61000);
  assert.equal(S.sessionElapsedSec(p, 121000), 60); // frozen while paused
  S.startSessionClock(p, 121000);
  assert.equal(S.sessionElapsedSec(p, 151000), 90);
  p.state["fri:0"] = { done: 3, sets: [{ load: 60, reps: 6, rir: 2 }] };
  const e = S.finalizeSession(p, 151000);
  assert.ok(e);
  assert.equal(e.durationSec, 90);
  assert.equal(p.sessionLog.length, 1);
  assert.equal(p.active.status, "complete");
});

test("rollSession banks yesterday and clears today's sets", () => {
  const p = S.emptyPayload();
  const fri = new Date(2026, 10, 6, 10).getTime();
  const sun = new Date(2026, 10, 8, 10).getTime();
  S.startSessionClock(p, fri);
  p.active.date = "2026-11-06";
  p.active.day = "fri";
  p.state["fri:0"] = { done: 3, load: 60, sets: [{ load: 60, reps: 6, rir: 2 }] };
  S.rollSession(p, "sun", sun);
  assert.equal(p.active.day, "sun");
  assert.equal(p.active.date, "2026-11-08");
  assert.equal(p.sessionLog.length, 1);
  assert.equal(p.state["fri:0"].done, 0);
  assert.equal(p.state["fri:0"].load, 60); // working load carried forward
});

test("snapshot round-trips the current payload", () => {
  const p = S.emptyPayload();
  p.bodyweight = 82.5;
  S.snapshot(p, "test");
  const snap = S.readSnapshot();
  assert.equal(snap.label, "test");
  assert.equal(snap.payload.bodyweight, 82.5);
  assert.ok(snap.at);
});

/* a parsed-but-hostile snapshot must not crash the boot footer: its `at`
   feeds new Date(at).toISOString(), which throws RangeError on an invalid
   time value — and readSnapshot is the boundary every other field passes. */
test("readSnapshot validates its metadata at the boundary", () => {
  const KEY = "gym-tool-v2-snapshot";
  global.localStorage.setItem(KEY, JSON.stringify({ at: "garbage", label: "pre-clear", payload: { v: 5 } }));
  let snap = S.readSnapshot();
  assert.ok(snap, "a snapshot with a junk date is still usable");
  assert.equal(snap.at, 0, "a non-numeric at is zeroed, not passed through");
  assert.doesNotThrow(() => new Date(snap.at).toISOString());

  global.localStorage.setItem(KEY, JSON.stringify({ at: 1e16, label: "pre-clear", payload: { v: 5 } }));
  snap = S.readSnapshot();
  assert.equal(snap.at, 0, "an out-of-Date-range at is zeroed");

  global.localStorage.setItem(KEY, JSON.stringify({ at: 1762000000000, label: 7, payload: "oops" }));
  assert.equal(S.readSnapshot(), null, "a non-object payload drops the snapshot");

  global.localStorage.setItem(KEY, JSON.stringify(["not", "an", "object"]));
  assert.equal(S.readSnapshot(), null, "a non-object snapshot is dropped");
});

/* N2 v417: the stack {v:1,undo≤3,redo≤1} (newest first). v418: redo is a
   stack too (≤3) with `nextDir` ("undo"|"redo") persisted alongside naming
   the NEXT offer, recomputed from the post-move stacks on every writer, so
   a multi-step walk continues in one direction until that stack exhausts.
   Legacy single-slot values read as a depth-1 undo stack; an old build
   reading the wrapper finds no `.payload` and hides the button. */
const SNAP_KEY = "gym-tool-v2-snapshot";
function snapPayload(bw) { const p = S.emptyPayload(); p.bodyweight = bw; return p; }

test("snapshot stacks newest-first and reports depth (N2)", () => {
  assert.equal(S.snapshot(snapPayload(70), "first"), true);
  assert.equal(S.snapshot(snapPayload(71), "second"), true);
  const st = S.readSnapshotStack();
  assert.equal(st.undo.length, 2, "two pushes, depth 2");
  assert.equal(st.undo[0].label, "second", "newest first");
  assert.equal(st.undo[1].label, "first");
  assert.equal(st.undo[0].payload.bodyweight, 71);
  assert.equal(st.redo.length, 0);
  assert.equal(S.readSnapshot().label, "second", "readSnapshot stays the undo-top accessor");
  const raw = JSON.parse(global.localStorage.getItem(SNAP_KEY));
  assert.equal(raw.v, 1);
  assert.equal(raw.payload, undefined, "downgrade: an old build's isObj(s.payload) check reads null, button hidden, no crash");
});

test("the fourth snapshot drops the oldest (N2)", () => {
  ["a", "b", "c", "d"].forEach((l) => S.snapshot(snapPayload(70), l));
  const st = S.readSnapshotStack();
  assert.equal(st.undo.length, 3, "depth stays 3");
  assert.deepEqual(st.undo.map((e) => e.label), ["d", "c", "b"], "oldest (a) dropped, newest-first");
});

test("a fresh snapshot clears the redo stack (N2)", () => {
  S.snapshot(snapPayload(70), "a");
  S.snapshot(snapPayload(71), "b");
  /* simulate the restore handler's undo-pop through the exported surface */
  const st = S.readSnapshotStack();
  st.undo.shift();
  st.redo.unshift({ at: Date.now(), label: "pre-snapshot-restore", payload: snapPayload(72) });
  assert.equal(S.writeSnapshotStack(st), true);
  let now = S.readSnapshotStack();
  assert.equal(now.redo.length, 1);
  assert.equal(now.undo.length, 1);
  S.snapshot(snapPayload(73), "c");
  now = S.readSnapshotStack();
  assert.equal(now.redo.length, 0, "pushing a new snapshot clears redo");
  assert.equal(now.undo[0].label, "c");
});

test("oversize stacks collapse to the newest entry alone (N2)", () => {
  const big = (tag) => ({ v: 5, tag, pad: "x".repeat(2000000) });
  S.snapshot(big("one"), "big-one");
  S.snapshot(big("two"), "big-two");
  let st = S.readSnapshotStack();
  assert.equal(st.undo.length, 1, "two ~2M-char payloads exceed the 3M-char stack budget");
  assert.equal(st.undo[0].label, "big-two", "the newest entry is always retained");
  assert.equal(S.snapshot({ v: 5, tag: "three", pad: "x".repeat(3500000) }, "big-three"), true,
    "a lone oversize entry still writes, honestly reported");
  st = S.readSnapshotStack();
  assert.equal(st.undo.length, 1);
  assert.equal(st.undo[0].label, "big-three");
});

test("a refused stack write leaves the prior stack intact (N2)", () => {
  assert.equal(S.snapshot(snapPayload(70), "kept"), true);
  const orig = global.localStorage.setItem;
  global.localStorage.setItem = (k, v) => {
    if (String(k).indexOf("-snapshot") >= 0) throw new Error("QuotaExceededError");
    return orig(k, v);
  };
  const ok = S.snapshot(snapPayload(71), "lost");
  global.localStorage.setItem = orig;
  assert.equal(ok, false, "the write failure is reported, like today's saveResult bool");
  const st = S.readSnapshotStack();
  assert.equal(st.undo.length, 1, "first stack intact");
  assert.equal(st.undo[0].label, "kept");
});

test("a legacy single-slot snapshot reads as depth 1 (N2)", () => {
  global.localStorage.setItem(SNAP_KEY, JSON.stringify({ at: 1762000000000, label: "pre-clear", payload: { v: 5, bodyweight: 66 } }));
  const st = S.readSnapshotStack();
  assert.equal(st.undo.length, 1);
  assert.equal(st.undo[0].label, "pre-clear");
  assert.equal(st.redo.length, 0);
  assert.equal(S.readSnapshot().payload.bodyweight, 66);
});

test("a v417 stack with one redo reads losslessly and derives nextDir (N2 v418)", () => {
  /* v417 wrote {v:1,undo,redo:[one]} with no nextDir — the adoption of that
     stack (and of a legacy single slot) must not change its meaning. */
  global.localStorage.setItem(SNAP_KEY, JSON.stringify({
    v: 1,
    undo: [{ at: 1762000000000, label: "pre-reset-day", payload: snapPayload(90) }],
    redo: [{ at: 1762000001000, label: "pre-snapshot-restore", payload: snapPayload(91) }]
  }));
  let st = S.readSnapshotStack();
  assert.equal(st.undo.length, 1, "a v417 undo stack reads as-is");
  assert.equal(st.redo.length, 1, "a v417 one-entry redo reads losslessly");
  assert.equal(st.redo[0].payload.bodyweight, 91);
  assert.equal(st.nextDir, "undo", "absent nextDir derives from a non-empty undo stack");

  global.localStorage.setItem(SNAP_KEY, JSON.stringify({
    v: 1,
    undo: [],
    redo: [{ at: 1762000001000, label: "pre-snapshot-restore", payload: snapPayload(91) }]
  }));
  st = S.readSnapshotStack();
  assert.equal(st.nextDir, "redo", "absent nextDir derives to redo at an empty-undo bottom");

  global.localStorage.setItem(SNAP_KEY, JSON.stringify({ at: 1762000000000, label: "pre-clear", payload: snapPayload(66) }));
  st = S.readSnapshotStack();
  assert.equal(st.undo.length, 1, "the pre-v417 single slot still reads as depth-1 undo");
  assert.equal(st.nextDir, "undo", "a legacy read derives the undo direction");
  assert.deepEqual(
    { undo: st.undo.length, redo: st.redo.length },
    { undo: 1, redo: 0 },
    "a legacy read carries no redo entries"
  );
});

test("redo keeps the newest three through read, write, and trim (N2 v418)", () => {
  const ent = (bw) => ({ at: 1762000000000, label: "pre-snapshot-restore", payload: snapPayload(bw) });
  /* writers pass `lastMoved` (the handler's move); the store derives and
     persists `nextDir` from the resulting stacks. */
  assert.equal(S.writeSnapshotStack({ v: 1, undo: [], redo: [ent(94), ent(93), ent(92), ent(91)], lastMoved: "undo" }), true);
  let st = S.readSnapshotStack();
  assert.deepEqual(st.redo.map((e) => e.payload.bodyweight), [94, 93, 92],
    "four redo entries trim to the newest three, oldest dropped");
  assert.equal(st.nextDir, "redo", "an undo that empties the undo stack leaves redo as the next offer");

  global.localStorage.setItem(SNAP_KEY, JSON.stringify({
    v: 1, undo: [], redo: [ent(95), ent(94), ent(93), ent(92), ent(91)], nextDir: "redo"
  }));
  st = S.readSnapshotStack();
  assert.deepEqual(st.redo.map((e) => e.payload.bodyweight), [95, 94, 93],
    "a stored redo stack longer than three reads sliced to the newest three");
  assert.equal(st.nextDir, "redo", "a stored nextDir is honored as written");
});

test("oversize redo entries are trimmed into the shared byte budget (N2 v418)", () => {
  const bigRedo = (tag) => ({ at: 1762000000000, label: "pre-snapshot-restore", payload: { v: 5, tag, pad: "x".repeat(2000000) } });
  assert.equal(S.writeSnapshotStack({ v: 1, undo: [], redo: [bigRedo("new"), bigRedo("old")], lastMoved: "undo" }), true);
  const st = S.readSnapshotStack();
  assert.equal(st.redo.length, 1, "two ~2M-char redo payloads exceed the 3M-char stack budget");
  assert.equal(st.redo[0].payload.tag, "new", "the newest redo entry is retained, the older is dropped");
  assert.equal(st.nextDir, "redo");
});

test("a fresh snapshot resets direction to undo and clears redo (N2 v418)", () => {
  assert.equal(S.writeSnapshotStack({
    v: 1, undo: [], redo: [{ at: 1762000000000, label: "pre-snapshot-restore", payload: snapPayload(92) }], lastMoved: "undo"
  }), true);
  let st = S.readSnapshotStack();
  assert.equal(st.redo.length, 1);
  assert.equal(st.nextDir, "redo", "the prior walk's next offer is redo");

  assert.equal(S.snapshot(snapPayload(93), "fresh-destructive"), true);
  st = S.readSnapshotStack();
  assert.equal(st.redo.length, 0, "pushing a new snapshot clears the redo stack");
  assert.equal(st.nextDir, "undo", "a fresh snapshot starts a new timeline offering undo");
  assert.equal(st.undo[0].label, "fresh-destructive");
  const raw = JSON.parse(global.localStorage.getItem(SNAP_KEY));
  assert.equal(raw.nextDir, "undo", "the written stack carries the reset direction");
});

test("nextDirOf continues a walk, then reverses at exhaustion (N2 v418)", () => {
  /* the store derivation the button and handler both read: after a move in
     one direction the NEXT offer is that direction while it lasts. */
  const e = () => ({ at: 1, label: "x", payload: snapPayload(70) });
  assert.equal(S.nextDirOf({ undo: [e()], redo: [e(), e()], lastMoved: "undo" }), "undo",
    "undo remains while undo survives");
  assert.equal(S.nextDirOf({ undo: [], redo: [e(), e()], lastMoved: "undo" }), "redo",
    "an undo to the bottom reverses to redo");
  assert.equal(S.nextDirOf({ undo: [e()], redo: [e()], lastMoved: "redo" }), "redo",
    "redo×1 keeps offering redo while redo survives (undo non-empty does not matter)");
  assert.equal(S.nextDirOf({ undo: [e()], redo: [], lastMoved: "redo" }), "undo",
    "an exhausted redo reverses to undo");
  assert.equal(S.nextDirOf({ undo: [e()], redo: [], lastMoved: "undo" }), "undo");
  assert.equal(S.nextDirOf({ undo: [], redo: [], lastMoved: "undo" }), "redo",
    "the toggle case: both stacks empty after deep walks still names a direction");
  assert.equal(S.nextDirOf({ undo: [e()], redo: [e()], lastMoved: undefined }), "undo",
    "no recorded move (push/write without one) offers undo when available");
  assert.equal(S.nextDirOf({ undo: [], redo: [e()], lastMoved: undefined }), "redo");
});

test("junk stack entries are dropped or zeroed without throwing (N2)", () => {
  global.localStorage.setItem(SNAP_KEY, JSON.stringify({
    v: 1,
    undo: [
      { at: "x", label: "a", payload: { v: 5 } },
      { at: 1, label: "b", payload: "no" },
      null
    ],
    redo: [{ at: 1e16, label: "c", payload: { v: 5 } }]
  }));
  const st = S.readSnapshotStack();
  assert.equal(st.undo.length, 1, "non-object-payload entries drop");
  assert.equal(st.undo[0].at, 0, "a junk at is zeroed");
  assert.doesNotThrow(() => new Date(st.undo[0].at).toISOString());
  assert.equal(st.redo.length, 1);
  assert.equal(st.redo[0].at, 0);
  global.localStorage.setItem(SNAP_KEY, "{not json");
  const ec = S.readSnapshotStack();
  assert.deepEqual(
    { undo: ec.undo.length, redo: ec.redo.length, nextDir: ec.nextDir },
    { undo: 0, redo: 0, nextDir: "undo" },
    "corrupt bytes read as an empty stack in the undo direction"
  );
});

test("a desynced stored nextDir is re-derived from the stacks (N2 v420)", () => {
  /* v418 critic SHOULD-FIX: a stored "undo"/"redo" that names an empty stack
     crashed updateFoot (boot dereferences the named stack's top). The reader
     now validates the stored direction against non-emptiness — the same
     fail-safe the restore handler always had — so a hand-edited wrapper
     derives the direction that actually has an entry. */
  const ent = (bw) => ({ at: 1762000000000, label: "x", payload: snapPayload(bw) });
  const set = (w) => { global.localStorage.setItem(SNAP_KEY, JSON.stringify(w)); return S.readSnapshotStack(); };
  /* desynced: stored direction names the empty stack → re-derive */
  assert.equal(set({ v: 1, undo: [], redo: [ent(91)], nextDir: "undo" }).nextDir, "redo",
    "stored undo with empty undo and a redo entry derives redo");
  assert.equal(set({ v: 1, undo: [ent(90)], redo: [], nextDir: "redo" }).nextDir, "undo",
    "stored redo with empty redo and an undo entry derives undo");
  /* agreeing values pass through verbatim, both stacks live */
  assert.equal(set({ v: 1, undo: [ent(90)], redo: [ent(91)], nextDir: "undo" }).nextDir, "undo");
  assert.equal(set({ v: 1, undo: [ent(90)], redo: [ent(91)], nextDir: "redo" }).nextDir, "redo");
  assert.equal(set({ v: 1, undo: [ent(90)], redo: [], nextDir: "undo" }).nextDir, "undo");
  assert.equal(set({ v: 1, undo: [], redo: [ent(91)], nextDir: "redo" }).nextDir, "redo");
  /* neither stack: the stored value passes verbatim (button hidden either way) */
  assert.equal(set({ v: 1, undo: [], redo: [], nextDir: "undo" }).nextDir, "undo");
  assert.equal(set({ v: 1, undo: [], redo: [], nextDir: "redo" }).nextDir, "redo");
  /* invalid values derive exactly as before: undo non-empty → undo, else redo */
  for (const bad of ["sideways", 42, null]) {
    assert.equal(set({ v: 1, undo: [ent(90)], redo: [ent(91)], nextDir: bad }).nextDir, "undo",
      "invalid nextDir " + JSON.stringify(bad) + " derives undo from a non-empty undo stack");
    assert.equal(set({ v: 1, undo: [], redo: [ent(91)], nextDir: bad }).nextDir, "redo",
      "invalid nextDir " + JSON.stringify(bad) + " derives redo at an empty-undo bottom");
    assert.equal(set({ v: 1, undo: [], redo: [], nextDir: bad }).nextDir, "redo",
      "invalid nextDir " + JSON.stringify(bad) + " derives redo when both stacks are empty");
  }
});

const HOSTILE_RAW = '{"v":3,"state":{"__proto__":{"done":5,"evil":1},"constructor":{"done":4},"fri:0":{"done":3,"sets":"oops"}},"liftHistory":{"__proto__":[{"date":"2026-11-09","load":1,"reps":1,"rir":1}],"constructor":[{"date":"2026-11-10","load":"1e999","reps":2,"rir":2}],"fri:0":[{"date":"2026-11-08","load":"1e999","reps":"six","rir":"high","sets":"oops"}]},"sessionLog":[{"id":"__proto__","date":"2026-11-08","status":"complete","durationSec":1e999,"lifts":{"__proto__":{"bad":1},"fri:0":{"done":3,"sets":"oops"}}},{"id":"constructor","date":"2026-11-09","status":"complete","durationSec":99999999999999999999999999999999999,"lifts":null}]}';

test("hostile prototype keys are dropped without polluting Object.prototype", () => {
  const p = S.importRaw(HOSTILE_RAW);

  assert.equal(Object.prototype.evil, undefined);
  assert.equal(Object.prototype.bad, undefined);
  assert.equal(Object.prototype.done, undefined);
  assert.ok(!Object.hasOwn(Object.prototype, "evil"));
  assert.ok(!Object.hasOwn(Object.prototype, "bad"));
  assert.ok(!Object.hasOwn(p.state, "__proto__"));
  assert.ok(!Object.hasOwn(p.state, "constructor"));
  assert.ok(!Object.hasOwn(p.liftHistory, "__proto__"));
  assert.ok(!Object.hasOwn(p.liftHistory, "constructor"));

  assert.equal(p.state["fri:0"].done, 3);
  assert.deepEqual(p.state["fri:0"].sets, []);
  assert.equal(p.liftHistory["fri:0"].length, 1);
  assert.equal(p.liftHistory["fri:0"][0].load, 0);
  assert.equal(p.sessionLog.length, 2);
  assert.ok(!p.sessionLog.some((s) => s.id === "__proto__" || s.id === "constructor"));
  assert.equal(p.sessionLog[0].durationSec, 0);
  assert.deepEqual(p.sessionLog[0].lifts["fri:0"].sets, []);
  assert.ok(!Object.hasOwn(p.sessionLog[0].lifts, "__proto__"));
});

test("mergePayload survives hostile prototype keys and keeps Object.prototype clean", () => {
  const base = S.emptyPayload();
  base.state["fri:0"] = { done: 1, load: 50, reps: 6, rir: 2 };
  const merged = S.importMerge(base, HOSTILE_RAW);

  assert.equal(Object.prototype.evil, undefined);
  assert.equal(Object.prototype.bad, undefined);
  assert.ok(!Object.hasOwn(merged.state, "__proto__"));
  assert.ok(!Object.hasOwn(merged.state, "constructor"));
  assert.ok(!Object.hasOwn(merged.liftHistory, "__proto__"));
  assert.ok(!Object.hasOwn(merged.liftHistory, "constructor"));
  assert.equal(merged.state["fri:0"].done, 3);
  assert.deepEqual(merged.state["fri:0"].sets, []);
  assert.equal(merged.liftHistory["fri:0"].length, 1);
  assert.equal(merged.sessionLog.length, 2);
  assert.ok(!merged.sessionLog.some((s) => s.id === "__proto__" || s.id === "constructor"));
});

test("oversized imported history and session log are capped", () => {
  const base = S.emptyPayload();
  const incoming = S.emptyPayload();

  incoming.liftHistory["fri:0"] = Array.from({ length: S.HISTORY_MAX + 10 }, (_, i) => ({
    date: new Date(2025, 0, i + 1).toISOString().slice(0, 10),
    load: 50 + i,
    reps: 6,
    rir: 2,
    setsDone: 3
  }));
  incoming.sessionLog = Array.from({ length: S.SESSION_MAX + 10 }, (_, i) => ({
    id: "s" + i,
    date: "2025-01-01",
    day: "fri",
    status: "complete",
    durationSec: i + 1
  }));

  const merged = S.mergePayload(base, incoming);
  assert.ok(merged.liftHistory["fri:0"].length <= S.HISTORY_MAX);
  assert.ok(merged.sessionLog.length <= S.SESSION_MAX);
});

/* ── B1: null / non-object records ───────────────────────────────────────────
   A corrupt backup can carry `null` where a record should be. Nothing that
   dereferences a record may crash, and a dropped record must fall back to the
   normal getLift() defaults rather than a made-up one.                       */
const NULL_STATE_RAW = '{"v":3,"cur":"fri","idx":0,"state":{"fri:0":null,"fri:1":[],"fri:2":"nope"},"liftHistory":{"fri:0":[null,{"date":"2026-11-08","load":50,"reps":6,"rir":2,"setsDone":3}]},"sessionLog":[null],"active":null}';

test("importRaw drops null / non-object state records instead of keeping them", () => {
  const p = S.importRaw(NULL_STATE_RAW);
  assert.ok(!Object.hasOwn(p.state, "fri:0"));
  assert.ok(!Object.hasOwn(p.state, "fri:1"));
  assert.ok(!Object.hasOwn(p.state, "fri:2"));
  assert.equal(p.liftHistory["fri:0"].length, 1);
  assert.equal(p.liftHistory["fri:0"][0].load, 50);
  assert.equal(p.sessionLog.length, 0);
  assert.ok(p.active && p.active.status === "active");
  assert.equal(Object.prototype.evil, undefined);
});

test("a dropped state record reads back through getLift defaults, not a crash", () => {
  const p = S.importRaw(NULL_STATE_RAW);
  const e = P.DAYS.fri.ex[0];
  const rec = P.getLift(p.state, "fri", 0, e);
  assert.equal(rec.done, 0);
  assert.equal(rec.load, e.load);
  assert.equal(rec.reps, e.r);
  assert.equal(rec.rir, e.rir);
  assert.deepEqual(rec.sets, []);
  assert.equal(p.state["fri:0"], rec); // the same default record the fresh app would create
});

test("importMerge with a null incoming record keeps the base record", () => {
  const base = S.emptyPayload();
  base.state["fri:0"] = { done: 1, load: 50, reps: 6, rir: 2 };
  /* v411: the incoming file must carry a datum to be a backup at all —
     one dated entry beside the null record under test. */
  const merged = S.importMerge(base, '{"v":3,"cur":"fri","idx":0,"state":{"fri:0":null},"liftHistory":{"sat:0":[{"date":"2026-11-08","load":50,"reps":6,"rir":2,"setsDone":3}]},"sessionLog":[]}');
  assert.equal(merged.state["fri:0"].done, 1);
  assert.equal(merged.state["fri:0"].load, 50);
  assert.equal(Object.prototype.done, undefined);
});

test("migrate v2 with a null state record does not crash", () => {
  const p = S.migrate('{"v":2,"cur":"fri","idx":0,"state":{"fri:0":null,"sat:0":{"done":2}},"liftHistory":{}}');
  assert.equal(p.v, 5);
  assert.ok(!Object.hasOwn(p.state, "fri:0"));
  assert.equal(p.state["sat:0"].done, 2);
  assert.ok(p.active && p.active.status === "active");
});

test("resetDay with a null state record clears the rest without crashing", () => {
  const p = S.emptyPayload();
  p.state["fri:0"] = null;
  p.state["fri:1"] = { done: 2, load: 40, reps: 6, rir: 2, sets: [{ load: 40, reps: 6, rir: 2 }] };
  p.liftHistory["fri:0"] = null;
  S.resetDay(p, "fri");
  assert.ok(!p.state["fri:0"]);
  assert.equal(p.state["fri:1"].done, 0);
  assert.deepEqual(p.state["fri:1"].sets, []);
  assert.equal(p.state["fri:1"].load, 40);
});

test("mergePayload drops null history entries and null session log entries", () => {
  const base = S.emptyPayload();
  const incoming = JSON.parse('{"v":3,"cur":"fri","idx":0,"state":{},"liftHistory":{"fri:0":[null,{"date":"2026-11-08","load":50,"reps":6,"rir":2,"setsDone":3}]},"sessionLog":[null,{"id":"s1","date":"2026-11-08","day":"fri","status":"complete","durationSec":600,"lifts":{"fri:0":null}}]}');
  const merged = S.mergePayload(base, incoming);
  assert.equal(merged.liftHistory["fri:0"].length, 1);
  assert.equal(merged.liftHistory["fri:0"][0].load, 50);
  assert.equal(merged.sessionLog.length, 1);
  assert.ok(!Object.hasOwn(merged.sessionLog[0].lifts, "fri:0"));
});

test("null records never make backupDue or hasData crash", () => {
  /* v411: a bodyweight signal makes this a backup without adding data —
     the nulls under test survive normalize as before, and hasData stays
     false (backupDue reads data, not the signal). */
  const p = S.importRaw('{"v":3,"cur":"fri","idx":0,"bodyweight":75,"state":{"fri:0":null},"liftHistory":{"fri:0":[null]},"sessionLog":[null]}');
  assert.equal(S.backupDue(p), false);
  assert.equal(S.activeHasData(p), false);
});

/* A null WHERE A SET SHOULD BE is just as hostile as a null record. The
   importer used to leave it inside `sets`, and every stats reader walks sets
   without a guard — one bad item crashed Progress, CSV, Share and boot-time
   calibration. The boundary must normalize it to an empty set object. */
const NULL_SET_BODY = { date: "2026-11-08", load: 50, reps: 6, rir: 2, setsDone: 2,
  sets: [{ load: 50, reps: 6, rir: 2 }, null] };

test("a null set in an imported history entry cannot crash the stats readers", () => {
  const p = S.importRaw(JSON.stringify({ v: 5, cur: "fri", idx: 0, state: {},
    liftHistory: { "fri:0": [NULL_SET_BODY] }, sessionLog: [], active: null, bodyweight: 165 }));
  assert.deepEqual(p.liftHistory["fri:0"][0].sets,
    [{ load: 50, reps: 6, rir: 2 }, { load: 0, reps: 0, rir: 0 }], "the bad item becomes an empty set, not null");
  assert.equal(St.totalVolume(p), 300, "only the real set counts toward tonnage");
  assert.equal(St.sessionVolumes(p)[0].volume, 300);
  const csv = St.toCsv(p, P.DAYS);
  assert.equal(csv.trim().split("\n").length, 3, "one row per set, including the normalized one");
  assert.ok(csv.includes(",1,50,6,2"), "the real set keeps its numbers in the export");
});

test("a null set in an imported session cannot crash boot-time calibration", () => {
  const log = [];
  for (let d = 1; d <= 3; d++) {
    const day = "2026-11-0" + d;
    log.push({ id: "s" + d, date: day, day: "fri", status: "complete",
      startedAt: Date.parse(day + "T10:00:00Z"), durationSec: 600,
      lifts: { "fri:0": { done: 2, sets: [{ t: Date.parse(day + "T10:01:00Z"), load: 50, reps: 6, rir: 2 }, null] } } });
  }
  const p = S.importRaw(JSON.stringify({ v: 5, cur: "fri", idx: 0, state: {},
    liftHistory: {}, sessionLog: log, active: null, bodyweight: 165 }));
  assert.deepEqual(p.sessionLog[0].lifts["fri:0"].sets[1], { load: 0, reps: 0, rir: 0 }, "the bad item is normalized too");
  const learned = St.calibration(p, P.DAYS,
    { setSecs: 60, setupSeed: 60, restSecs: () => 120, rampSecs: () => 30 });
  assert.equal(learned.sessions, 3, "the timed sessions are still learned from");
});

/* ── B2: nested unsafe keys ──────────────────────────────────────────────────
   L5 stripped `__proto__` / `constructor` / `prototype` from the top-level
   maps; the keys inside a record, a history entry, a session or a set are
   stripped here. A record left with nothing but the unsafe keys still parses
   as a valid (empty) record — the lift is not dropped.                       */
const NESTED_PROTO_RAW = '{"v":3,"cur":"fri","idx":0,"state":{"fri:0":{"done":3,"__proto__":{"evil":1}},"fri:1":{"__proto__":{"evil2":1}}},"liftHistory":{"fri:0":[{"date":"2026-11-08","load":50,"reps":6,"rir":2,"setsDone":3,"prototype":{"evil3":1}}]},"sessionLog":[{"id":"s1","date":"2026-11-08","day":"fri","status":"complete","durationSec":600,"constructor":{"evil4":1},"lifts":{"fri:0":{"done":2,"__proto__":{"evil5":1},"sets":[{"load":50,"reps":6,"rir":2,"__proto__":{"evil6":1}}]}}}]}';

test("nested __proto__ inside a state record is stripped, the record survives", () => {
  const p = S.importRaw(NESTED_PROTO_RAW);
  const rec = p.state["fri:0"];
  assert.ok(rec && typeof rec === "object");
  assert.ok(!Object.hasOwn(rec, "__proto__"));
  assert.equal(rec.done, 3);
  assert.equal(Object.prototype.evil, undefined);
  assert.ok(!Object.hasOwn(Object.prototype, "evil"));

  const onlyUnsafe = p.state["fri:1"];
  assert.ok(onlyUnsafe && typeof onlyUnsafe === "object");
  assert.ok(!Object.hasOwn(onlyUnsafe, "__proto__"));
  const e = P.DAYS.fri.ex[1];
  const filled = P.getLift(p.state, "fri", 1, e);
  assert.equal(filled.done, 0);
  assert.equal(filled.load, e.load);
  assert.equal(Object.prototype.evil2, undefined);
});

test("nested unsafe keys are stripped from history entries, sessions, session lifts and sets", () => {
  const p = S.importRaw(NESTED_PROTO_RAW);
  const entry = p.liftHistory["fri:0"][0];
  assert.ok(!Object.hasOwn(entry, "prototype"));
  assert.equal(Object.prototype.evil3, undefined);

  const session = p.sessionLog[0];
  assert.ok(!Object.hasOwn(session, "constructor"));
  assert.equal(Object.prototype.evil4, undefined);
  assert.ok(!Object.hasOwn(session.lifts["fri:0"], "__proto__"));
  assert.equal(session.lifts["fri:0"].done, 2);
  assert.equal(Object.prototype.evil5, undefined);
  assert.ok(!Object.hasOwn(session.lifts["fri:0"].sets[0], "__proto__"));
  assert.equal(Object.prototype.evil6, undefined);
});

test("importMerge strips nested unsafe keys without changing the merge winner rule", () => {
  const base = S.emptyPayload();
  base.state["fri:0"] = { done: 1, load: 50, reps: 6, rir: 2 };
  const merged = S.importMerge(base, NESTED_PROTO_RAW);
  assert.equal(merged.state["fri:0"].done, 3);   // fuller incoming record still wins
  assert.ok(!Object.hasOwn(merged.state["fri:0"], "__proto__"));
  assert.equal(Object.prototype.evil, undefined);
  assert.equal(merged.liftHistory["fri:0"].length, 1);
  assert.ok(!Object.hasOwn(merged.liftHistory["fri:0"][0], "prototype"));
  assert.equal(merged.sessionLog.length, 1);
  assert.ok(!Object.hasOwn(merged.sessionLog[0], "constructor"));
});

test("an imported record with no progress wins over an unmodified default record", () => {
  const base = { v: 3, cur: "fri", idx: 0, liftHistory: {}, sessionLog: [],
    state: { "fri:0": { done: 0, load: 60, reps: 6, rir: 2, topHits: 0, sets: [] } } };
  const raw = '{"v":3,"cur":"fri","idx":0,"liftHistory":{},"sessionLog":[],"state":{"fri:0":{"done":0,"load":77,"reps":6,"rir":2,"topHits":0,"sets":[]}}}';
  const merged = S.importMerge(base, raw);
  assert.equal(merged.state["fri:0"].load, 77);
});

test("a local record with real progress is not clobbered by an equal-done import", () => {
  const base = { v: 3, cur: "fri", idx: 0, liftHistory: {}, sessionLog: [],
    state: { "fri:0": { done: 2, load: 70, reps: 6, rir: 2, topHits: 1,
      sets: [{ load: 70, reps: 6, rir: 2 }, { load: 70, reps: 6, rir: 1 }] } } };
  const raw = '{"v":3,"cur":"fri","idx":0,"liftHistory":{},"sessionLog":[],"state":{"fri:0":{"done":2,"load":77,"reps":6,"rir":2,"sets":[]}}}';
  const merged = S.importMerge(base, raw);
  assert.equal(merged.state["fri:0"].load, 70);
  assert.equal(merged.state["fri:0"].done, 2);
});

test("the richer record wins when both have the same done count", () => {
  const base = { v: 3, cur: "fri", idx: 0, liftHistory: {}, sessionLog: [],
    state: { "fri:0": { done: 2, load: 70, reps: 6, rir: 2, topHits: 0, sets: [{ load: 70, reps: 6, rir: 2 }] } } };
  const raw = '{"v":3,"cur":"fri","idx":0,"liftHistory":{},"sessionLog":[],"state":{"fri:0":{"done":2,"load":85,"reps":6,"rir":2,"topHits":0,"sets":[{"load":85,"reps":6,"rir":2},{"load":85,"reps":6,"rir":1}]}}}';
  const merged = S.importMerge(base, raw);
  assert.equal(merged.state["fri:0"].load, 85);
  assert.equal(merged.state["fri:0"].sets.length, 2);
});

test("merge stats count new sessions and same-date collisions (B3-19)", () => {
  const base = { v: 4, cur: "fri", idx: 0, state: {}, sessionLog: [],
    liftHistory: { "fri:0": [{ date: "2026-10-01", load: 50, reps: 6, rir: 2, hitTop: false, setsDone: 3 }] } };
  const inc = { v: 4, cur: "fri", idx: 0, state: {}, sessionLog: [],
    liftHistory: {
      "fri:0": [
        { date: "2026-11-01", load: 55, reps: 6, rir: 2, hitTop: true, setsDone: 3 },
        { date: "2026-10-01", load: 52, reps: 6, rir: 1, hitTop: false, setsDone: 4 }
      ]
    } };
  const stats = { added: 0, collisions: 0 };
  const merged = S.mergePayload(base, inc, stats);
  assert.equal(stats.added, 1);
  assert.equal(stats.collisions, 1);
  // the fuller collision winner is the one kept
  assert.equal(merged.liftHistory["fri:0"].length, 2);
  assert.equal(merged.liftHistory["fri:0"][0].setsDone, 4);
  // no stats passed: the old call shape still works
  const plain = S.mergePayload(base, inc);
  assert.equal(plain.liftHistory["fri:0"].length, 2);
});

test("importRaw and importMerge reject a backup larger than 5 MB before parsing (B3-17)", () => {
  const huge = "x".repeat(5000001);
  assert.throws(() => S.importRaw(huge), /too large/i);
  assert.throws(() => S.importMerge(S.load(), huge), /too large/i);
  // a non-string is rejected too, and the 5 MB boundary itself is allowed
  assert.throws(() => S.importRaw(12345), /too large/i);
  assert.throws(() => S.importRaw("x".repeat(5000000)), /too large|Not a valid/i);
});

test("validDay and validDate reject junk", () => {
  assert.equal(S.validDay("fri"), true);
  /* Nov 26, 2026: "mon" is a real day key in the 4-day split, and a session
     banked under it must stay valid after toggling back to 3-day.        */
  assert.equal(S.validDay("mon"), true);
  assert.equal(S.validDay("tue"), false);
  assert.equal(S.validDay(null), false);
  assert.equal(S.validDay(""), false);
  assert.equal(S.validDate("2026-11-09"), true);
  assert.equal(S.validDate("2026-11-9"), false);
  assert.equal(S.validDate(20261109), false);
  assert.equal(S.validDate(null), false);
});

test("actualDay names a training day only on Fri/Sat/Sun", () => {
  const g = new Date().getDay();
  const expected = g === 5 ? "fri" : g === 6 ? "sat" : g === 0 ? "sun" : null;
  assert.equal(S.actualDay(), expected);
  assert.equal(S.validDay(S.todayDay()), true);
});

test("emptySession is a clean, valid active session", () => {
  const s = S.emptySession("fri", "2026-11-09");
  assert.ok(s.id.startsWith("ses"));
  assert.equal(S.validDay(s.day), true);
  assert.equal(S.validDate(s.date), true);
  assert.equal(s.status, "active");
  assert.equal(s.startedAt, null);
  assert.equal(s.accSec, 0);
  assert.equal(s.runningSince, null);
});

test("startSession resets set progress but keeps the working load", () => {
  const payload = S.emptyPayload();
  payload.state["fri:0"] = { done: 3, load: 62.5, reps: 6, rir: 2, topHits: 1, lastRir: 1,
    sets: [{ load: 62.5, reps: 6, rir: 2 }] };
  const a = S.startSession(payload, "sat", 1000);
  assert.equal(a.day, "sat");
  assert.equal(payload.cur, "sat");
  assert.equal(payload.idx, 0);
  assert.equal(payload.state["fri:0"].done, 0);
  assert.equal(payload.state["fri:0"].load, 62.5);
  assert.equal(payload.state["fri:0"].topHits, 0);
  assert.equal(payload.state["fri:0"].lastRir, null);
  assert.equal(payload.state["fri:0"].sets.length, 0);
});

test("startSession and rollSession preserve a swap across days (N14 B6-06)", () => {
  /* The swap choice is deliberately per-lift persistent: swapAlt/swapLoad live
     in the state record and must survive both startSession (new workout) and
     rollSession (new calendar day), next to the carried working load. Only the
     set-progress fields reset. This pins the invariant so a future "clean" that
     drops the swap across days is caught. */
  const p = S.emptyPayload();
  const fri = new Date(2026, 10, 6, 10).getTime();
  const sat = new Date(2026, 10, 7, 10).getTime();
  S.startSessionClock(p, fri);
  p.active.date = "2026-11-06";
  p.active.day = "fri";
  p.state["fri:0"] = { done: 2, load: 50, reps: 6, rir: 2, topHits: 1,
    swapAlt: "Barbell back squat", swapLoad: 40,
    swapLoads: { "Barbell back squat": 40 },
    sets: [{ load: 40, reps: 6, rir: 2 }, { load: 40, reps: 6, rir: 2 }] };
  /* same-day startSession: set progress clears, the swap choice and load stay */
  S.startSession(p, "fri", fri);
  assert.equal(p.state["fri:0"].done, 0);
  assert.equal(p.state["fri:0"].sets.length, 0);
  assert.equal(p.state["fri:0"].swapAlt, "Barbell back squat");
  assert.equal(p.state["fri:0"].swapLoad, 40);
  assert.equal(p.state["fri:0"].swapLoads["Barbell back squat"], 40);
  /* rollSession across a day boundary banks Friday and keeps the swap */
  p.state["fri:0"].done = 3;
  S.rollSession(p, "sat", sat);
  assert.equal(p.active.day, "sat");
  assert.equal(p.state["fri:0"].done, 0);
  assert.equal(p.state["fri:0"].load, 50);
  assert.equal(p.state["fri:0"].swapAlt, "Barbell back squat");
  assert.equal(p.state["fri:0"].swapLoad, 40);
});

test("the session clock accrues only while running", () => {
  const p = S.emptyPayload();
  S.startSessionClock(p, 1000);
  assert.equal(S.sessionElapsedSec(p, 3000), 2);
  S.pauseSessionClock(p, 5000);
  assert.equal(S.sessionElapsedSec(p, 9000), 4);
  S.startSessionClock(p, 10000);
  assert.equal(p.active.runningSince, 10000);
  assert.equal(S.sessionElapsedSec(p, 12000), 6);
});

test("a corrupt runningSince that predates the session is dropped at sanitize (v198)", () => {
  const T = 1700000000000;
  const seed = (runningSince) => S.migrate(JSON.stringify({
    v: 5, cur: "fri", idx: 0, state: {}, liftHistory: {}, sessionLog: [],
    active: { id: "ses_x", date: "2026-11-06", day: "fri", startedAt: T, endedAt: null, accSec: 0, runningSince, status: "active" }
  }));
  assert.equal(seed(-5000).active.runningSince, null, "a negative stamp is not a stamp");
  assert.equal(seed(1000).active.runningSince, null, "a stamp from before the session started is corrupt");
  assert.equal(seed(T + 5000).active.runningSince, T + 5000, "a real running stamp is kept");
  assert.equal(seed(T).active.runningSince, T, "a stamp exactly at the session start is kept");
  const noStart = S.migrate(JSON.stringify({
    v: 5, cur: "fri", idx: 0, state: {}, liftHistory: {}, sessionLog: [],
    active: { id: "ses_y", date: "2026-11-06", day: "fri", startedAt: null, endedAt: null, accSec: 0, runningSince: T + 5000, status: "active" }
  }));
  assert.equal(noStart.active.runningSince, T + 5000, "with no startedAt, a positive stamp is kept");
});

test("finalizeSession logs the session and reopenSession re-arms the same id", () => {
  const p = S.emptyPayload();
  S.startSessionClock(p, 1000);
  p.state["fri:0"] = { done: 3, load: 50, reps: 6, rir: 2, topHits: 0, lastRir: 2,
    sets: [{ load: 50, reps: 6, rir: 2 }, { load: 50, reps: 6, rir: 1 }] };
  const entry = S.finalizeSession(p, 5000);
  assert.equal(entry.durationSec, 4);
  assert.equal(entry.status, "complete");
  assert.equal(entry.lifts["fri:0"].done, 3);
  assert.equal(entry.lifts["fri:0"].sets.length, 2);
  assert.equal(p.sessionLog.length, 1);
  assert.equal(p.active.status, "complete");
  assert.equal(S.finalizeSession(S.emptyPayload(), 5000), null);
  S.reopenSession(p);
  assert.equal(p.active.status, "active");
  assert.equal(p.active.endedAt, null);
  assert.equal(p.sessionLog.length, 0);
  S.startSessionClock(p, 6000);
  const again = S.finalizeSession(p, 8000);
  assert.equal(again.id, entry.id);
  assert.equal(p.sessionLog.length, 1);
  assert.equal(again.durationSec, 6);
});

test("hasTodayEntry and removeTodayEntry act only on a same-day entry", () => {
  const p = S.emptyPayload();
  const today = S.dateKey();
  p.liftHistory["fri:0"] = [
    { date: "2026-10-01", load: 50, reps: 6, setsDone: 3 },
    { date: today, load: 55, reps: 6, setsDone: 3 }
  ];
  assert.equal(S.hasTodayEntry(p, "fri", 0), true);
  S.removeTodayEntry(p, "fri", 0);
  assert.equal(p.liftHistory["fri:0"].length, 1);
  assert.equal(S.hasTodayEntry(p, "fri", 0), false);
  S.removeTodayEntry(p, "fri", 0);
  assert.equal(p.liftHistory["fri:0"].length, 1);
  assert.equal(S.hasTodayEntry(p, "sat", 0), false);
});

/* the count fields are clamped at the boundary, before any consumer can
   iterate them into a billion placeholder rows.                              */
test("hostile counts are clamped before anything iterates them", () => {
  const payload = S.migrate(JSON.stringify({
    v: 3,
    state: { "fri:0": { done: 1e9, topHits: 1e9, load: 50, reps: 6, rir: 2,
      sets: new Array(5000).fill({ load: 50, reps: 6, rir: 2 }) } },
    liftHistory: { "fri:0": [{ date: "2026-10-01", load: 50, reps: 6, rir: 2, setsDone: 1e9 }] },
    sessionLog: [{ id: "ses_x", date: "2026-11-01", day: "fri", status: "complete",
      accSec: 1e9, durationSec: 1e9, lifts: { "fri:0": { done: 1e9, sets: [] } } }],
    bodyweight: 1e9,
    active: null
  }));
  assert.equal(payload.state["fri:0"].done, S.DONE_MAX);
  assert.equal(payload.state["fri:0"].topHits, S.DONE_MAX);
  assert.equal(payload.state["fri:0"].sets.length, S.SETS_MAX);
  assert.equal(payload.liftHistory["fri:0"][0].setsDone, S.SETS_MAX);
  assert.equal(payload.sessionLog[0].accSec, S.ACC_SEC_MAX);
  assert.equal(payload.sessionLog[0].durationSec, S.ACC_SEC_MAX);
  assert.equal(payload.sessionLog[0].lifts["fri:0"].done, S.DONE_MAX);
  assert.equal(payload.bodyweight, 165);          /* out of range → default */
});

test("a zero or negative count stays zero", () => {
  const payload = S.migrate(JSON.stringify({
    v: 3,
    state: { "fri:0": { done: -5, sets: [{ load: 50, reps: 6, rir: 2 }] } },
    liftHistory: { "fri:0": [{ date: "2026-10-01", load: 50, reps: 6, setsDone: -3 }] }
  }));
  assert.equal(payload.state["fri:0"].done, 0);
  assert.equal(payload.liftHistory["fri:0"][0].setsDone, 0);
  assert.equal(payload.state["fri:0"].sets.length, 1);  /* a valid array is not truncated */
});

/* a session that runs past midnight banks into the day it started, so undo
   and reset can still reach the late lifts.                                   */
test("sessionDate anchors history to the live session across midnight", () => {
  assert.equal(S.sessionDate({ active: { date: "2001-01-02" } }), "2001-01-02");
  assert.equal(S.sessionDate({}), S.dateKey());
  assert.equal(S.sessionDate({ active: { date: "junk" } }), S.dateKey());

  const p = S.emptyPayload();
  p.active.date = "2001-01-02";
  p.liftHistory["fri:0"] = [
    { date: "2000-12-01", load: 50, reps: 6, rir: 2, setsDone: 3 },
    { date: "2001-01-02", load: 50, reps: 6, rir: 2, setsDone: 3 }
  ];
  assert.equal(S.hasTodayEntry(p, "fri", 0), true);
  S.removeTodayEntry(p, "fri", 0);
  assert.equal(p.liftHistory["fri:0"].length, 1);
  assert.equal(p.liftHistory["fri:0"][0].date, "2000-12-01");

  const q = S.emptyPayload();
  q.active.date = "2001-01-02";
  q.state["fri:0"] = { done: 3, sets: [{}] };
  q.liftHistory["fri:0"] = [
    { date: "2000-12-01", load: 50, reps: 6, rir: 2, setsDone: 3 },
    { date: "2001-01-02", load: 50, reps: 6, rir: 2, setsDone: 3 }
  ];
  S.resetDay(q, "fri");
  assert.equal(q.liftHistory["fri:0"].length, 1);
  assert.equal(q.liftHistory["fri:0"][0].date, "2000-12-01");
  assert.equal(q.state["fri:0"].done, 0);

  /* resetting one lift follows the same anchor */
  const r = S.emptyPayload();
  r.active.date = "2001-01-02";
  r.state["fri:0"] = { done: 3, sets: [{}] };
  r.liftHistory["fri:0"] = [
    { date: "2000-12-01", load: 50, reps: 6, rir: 2, setsDone: 3 },
    { date: "2001-01-02", load: 50, reps: 6, rir: 2, setsDone: 3 }
  ];
  S.resetLift(r, "fri", 0);
  assert.equal(r.liftHistory["fri:0"].length, 1);
  assert.equal(r.liftHistory["fri:0"][0].date, "2000-12-01");
  assert.equal(r.state["fri:0"].done, 0);
});

test("bwKg is bounded: a hostile value is dropped, a real one survives", () => {
  const p = S.migrate(JSON.stringify({
    v: 3,
    liftHistory: {
      "fri:7": [{ date: "2026-10-01", load: 0, reps: 6, setsDone: 3, bw: true, bwKg: 1e9 },
        { date: "2026-10-08", load: 0, reps: 6, setsDone: 3, bw: true, bwKg: 82.5 }]
    }
  }));
  assert.equal(p.liftHistory["fri:7"][0].bwKg, undefined);
  assert.equal(p.liftHistory["fri:7"][1].bwKg, 181.9);
});

test("v3 payloads convert bodyweight to pounds exactly once", () => {
  const p = S.migrate(JSON.stringify({
    v: 3, bodyweight: 75,
    liftHistory: { "fri:7": [{ date: "2026-10-01", load: 0, reps: 6, setsDone: 3, bw: true, bwKg: 75 }] }
  }));
  assert.equal(p.v, 5);
  assert.equal(p.bodyweight, 165.3);
  assert.equal(p.liftHistory["fri:7"][0].bwKg, 165.3);
  const again = S.migrate(JSON.stringify(p));   // idempotent: v4 is not re-converted
  assert.equal(again.bodyweight, 165.3);
  assert.equal(S.emptyPayload().bodyweight, 165);
});

test("merge adopts an imported bodyweight only while the local one is unset", () => {
  const inc = S.emptyPayload();
  inc.bodyweight = 200;
  inc.bodyweightSet = true;
  const adopted = S.mergePayload(S.emptyPayload(), inc);
  assert.equal(adopted.bodyweight, 200);
  assert.equal(adopted.bodyweightSet, true);
  const mine = S.emptyPayload();
  mine.bodyweight = 150; // the user set it — never overwritten by an import
  mine.bodyweightSet = true;
  assert.equal(S.mergePayload(mine, inc).bodyweight, 150);
});

test("history entries with a corrupt date are dropped at the boundary", () => {
  const p = S.migrate(JSON.stringify({
    v: 4,
    liftHistory: {
      "fri:0": [
        { date: "2026-11-01", load: 50, reps: 6, rir: 2, setsDone: 3 },
        { date: "__proto__", load: 50, reps: 6, rir: 2, setsDone: 3 },
        { date: 20261101, load: 50, reps: 6, rir: 2, setsDone: 3 },
        { load: 50, reps: 6, rir: 2, setsDone: 3 }
      ]
    }
  }));
  assert.equal(p.liftHistory["fri:0"].length, 2, "valid + dateless legacy survive");
  assert.equal(p.liftHistory["fri:0"][0].date, "2026-11-01");
  assert.equal(p.liftHistory["fri:0"][1].date, undefined);
  assert.equal({}.date, undefined, "no prototype pollution");
});

test("reconcile resolves two state keys that share an exId to the higher-done record", () => {
  const exId = P.DAYS.fri.ex[0].id;
  const p = {
    state: {
      "fri:0": { load: 60, done: 2, reps: 6, rir: 2 },
      "stale:key": { load: 55, done: 5, reps: 6, rir: 2, exId: exId }
    },
    liftHistory: {}
  };
  S.reconcile(p, P.DAYS);
  assert.equal(Object.keys(p.state).length, 1, "the collision collapses to one target");
  assert.equal(p.state["fri:0"].done, 5, "the higher-done record wins");
  assert.equal(p.state["fri:0"].load, 55);
  assert.ok(!("stale:key" in p.state), "the losing record is dropped");
});

test("reconcile keeps the higher-done record whichever order the two collide in", () => {
  const exId = P.DAYS.fri.ex[0].id;
  const p = {
    state: {
      "ghost:key": { load: 70, done: 9, exId: exId },
      "fri:0": { load: 60, done: 3, exId: exId }
    },
    liftHistory: {}
  };
  S.reconcile(p, P.DAYS);
  assert.equal(p.state["fri:0"].done, 9);
  assert.equal(Object.keys(p.state).length, 1);
});

test("reconcile merges history lists that share an exId into one target", () => {
  const exId = P.DAYS.fri.ex[0].id;
  const p = {
    state: {},
    liftHistory: {
      "fri:0": [{ date: "2026-11-01", load: 60, reps: 6, rir: 2, setsDone: 3 }],
      "orphan:9": [{ date: "2026-11-02", load: 65, reps: 5, rir: 1, setsDone: 4, exId: exId }]
    }
  };
  S.reconcile(p, P.DAYS);
  assert.equal(Object.keys(p.liftHistory).length, 1);
  assert.equal(p.liftHistory["fri:0"].length, 2);
  assert.equal(p.liftHistory["fri:0"][1].load, 65, "rows stay in date order");
});

test("rollSession re-finalizes a complete active session that still has data", () => {
  const p = S.emptyPayload();
  const fri = new Date(2026, 10, 6, 10).getTime();
  const sun = new Date(2026, 10, 8, 10).getTime();
  S.startSessionClock(p, fri);
  p.active.date = "2026-11-06";
  p.active.day = "fri";
  p.state["fri:0"] = { done: 2, load: 60, sets: [{ load: 60, reps: 6, rir: 2 }] };
  S.finalizeSession(p, fri + 1200000); // 20 minutes, banked once
  assert.equal(p.active.status, "complete");
  assert.equal(p.sessionLog.length, 1);
  const id = p.sessionLog[0].id;
  S.rollSession(p, "sun", sun);        // same session, already complete
  assert.equal(p.sessionLog.length, 1, "re-finalize updates the entry, never appends a second");
  assert.equal(p.sessionLog[0].id, id);
  assert.equal(p.sessionLog[0].endedAt, sun);
  assert.equal(p.sessionLog[0].durationSec, 1200);
  assert.equal(p.sessionLog[0].lifts["fri:0"].done, 2);
  assert.equal(p.active.day, "sun");
  assert.equal(p.active.date, "2026-11-08");
  assert.equal(p.active.status, "active");
});

test("rollSession banks nothing for a complete, empty active session", () => {
  const p = S.emptyPayload();
  const fri = new Date(2026, 10, 6, 10).getTime();
  const sun = new Date(2026, 10, 8, 10).getTime();
  S.startSessionClock(p, fri);
  p.active.date = "2026-11-06";
  p.active.day = "fri";
  S.finalizeSession(p, fri + 60000);
  assert.equal(p.sessionLog.length, 0, "nothing logged without progress");
  S.rollSession(p, "sun", sun);
  assert.equal(p.sessionLog.length, 0);
  assert.equal(p.active.day, "sun");
});

test("B6-03: bodyweightSet decides the merge, not the 165 heuristic", () => {
  // (a) never set locally → adopt the incoming value and its flag
  const a = S.mergePayload(S.emptyPayload(), { v: 4, bodyweight: 180 });
  assert.equal(a.bodyweight, 180);
  assert.equal(a.bodyweightSet, true);
  assert.equal(a.v, 5);

  // (b) genuinely 165 lb locally → keep it, whatever the import says
  const b = S.emptyPayload();
  b.bodyweightSet = true;
  const bm = S.mergePayload(b, { v: 4, bodyweight: 180 });
  assert.equal(bm.bodyweight, 165);
  assert.equal(bm.bodyweightSet, true);

  // (c) both sides set → the local value wins
  const c = S.emptyPayload();
  c.bodyweight = 180; c.bodyweightSet = true;
  const inc = S.emptyPayload();
  inc.bodyweight = 190; inc.bodyweightSet = true;
  const cm = S.mergePayload(c, inc);
  assert.equal(cm.bodyweight, 180);
  assert.equal(cm.bodyweightSet, true);

  // incoming still has to pass the validity checks
  for (const bad of [0, -5, 900, NaN, "172", null]) {
    assert.equal(S.mergePayload(S.emptyPayload(), { v: 4, bodyweight: bad }).bodyweight, 165, `${bad} is rejected`);
  }

  // (d) a v4 payload derives the flag from its value; 165 stays "unset"
  assert.equal(S.migrate('{"v":4,"state":{},"bodyweight":182}').bodyweightSet, true);
  assert.equal(S.migrate('{"v":4,"state":{},"bodyweight":165}').bodyweightSet, false);
});

/* ── B4-02: corrupt-payload salvage ──────────────────────────────────────── */

test("salvage recovers complete history entries from JSON truncated mid-array", () => {
  const raw = '{"v":4,"cur":"fri","idx":0,"state":{},"liftHistory":{"fri:0":[' +
    '{"date":"2026-11-01","load":50,"reps":6,"rir":2,"setsDone":3},' +
    '{"date":"2026-11-08","load":55';
  global.localStorage.setItem(S.STORE, raw);
  const p = S.load();
  assert.equal(S.lastLoadError().kind, "salvaged");
  assert.deepEqual(
    { recovered: S.lastLoadError().recovered, dropped: S.lastLoadError().dropped },
    { recovered: 1, dropped: 1 }
  );
  assert.equal(p.v, 5);
  assert.equal(p.liftHistory["fri:0"].length, 1);
  assert.deepEqual(p.liftHistory["fri:0"][0], { date: "2026-11-01", load: 50, reps: 6, rir: 2, setsDone: 3 });
  assert.equal(S.quarantineRaw(), raw, "quarantine bytes are the original string");
  assert.equal(global.localStorage.getItem(S.STORE), raw, "boot copy is never overwritten");
});

test("salvage finds liftHistory after a garbage prefix", () => {
  const raw = '\u0000\u0001not json at all {"v":4,"liftHistory":{"fri:0":[{"date":"2026-11-01","load":50,"reps":6}]}}';
  global.localStorage.setItem(S.STORE, raw);
  const p = S.load();
  assert.equal(S.lastLoadError().kind, "salvaged");
  assert.equal(S.lastLoadError().recovered, 1);
  assert.equal(S.lastLoadError().dropped, 0);
  assert.equal(p.liftHistory["fri:0"][0].load, 50);
  assert.equal(S.quarantineRaw(), raw);
});

test("salvage skips a string value that merely names liftHistory", () => {
  const raw = '{"v":4,"notes":"liftHistory","liftHistory":{"fri:0":[' +
    '{"date":"2026-11-01","load":50,"reps":6}]}'; // truncated → unparseable, real key present
  const s = S.salvage(raw);
  assert.equal(s.recovered, 1, "the real liftHistory key is found after the decoy string");
  assert.equal(s.liftHistory["fri:0"][0].date, "2026-11-01");
});

test("salvage drops one corrupt entry and keeps the good entries around it", () => {
  const raw = '{"v":4,"cur":"fri","idx":0,"state":{},"liftHistory":{"fri:0":[' +
    '{"date":"2026-11-05","load":50,"reps":6},' +
    '{"date":"2026-11-06","load":50,' +
    '{"date":"2026-11-07","load":60,"reps":6}]}}';
  global.localStorage.setItem(S.STORE, raw);
  const p = S.load();
  assert.equal(S.lastLoadError().kind, "salvaged");
  assert.deepEqual(
    { recovered: S.lastLoadError().recovered, dropped: S.lastLoadError().dropped },
    { recovered: 2, dropped: 1 }
  );
  assert.deepEqual(p.liftHistory["fri:0"].map((e) => e.date), ["2026-11-05", "2026-11-07"]);
});

test("salvage Case B: an unknown-version object keeps its usable history", () => {
  const raw = JSON.stringify({
    v: "x",
    liftHistory: {
      "fri:0": [
        { date: "2026-11-01", load: 50, reps: 6, rir: 2, setsDone: 3 },
        { date: "not-a-date", load: 60 }
      ]
    },
    sessionLog: [{ id: "ses_old", date: "2026-11-01", day: "fri", status: "complete" }]
  });
  global.localStorage.setItem(S.STORE, raw);
  const p = S.load();
  assert.equal(S.lastLoadError().kind, "salvaged");
  assert.deepEqual(
    { recovered: S.lastLoadError().recovered, dropped: S.lastLoadError().dropped },
    { recovered: 2, dropped: 1 }
  );
  assert.equal(p.liftHistory["fri:0"].length, 1);
  assert.equal(p.sessionLog.length, 1);
  assert.equal(p.sessionLog[0].id, "ses_old");
});

test("salvage strips hostile keys exactly like an import", () => {
  const raw = '{"v":"x","liftHistory":{"fri:0":[' +
    '{"date":"2026-11-01","load":50,"__proto__":{"polluted":true},"constructor":{"polluted":true}}]}}';
  global.localStorage.setItem(S.STORE, raw);
  const p = S.load();
  assert.equal(S.lastLoadError().kind, "salvaged");
  assert.equal(S.lastLoadError().recovered, 1);
  const entry = p.liftHistory["fri:0"][0];
  assert.equal(entry.load, 50);
  assert.equal(Object.prototype.hasOwnProperty.call(entry, "__proto__"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(entry, "constructor"), false);
  assert.equal({}.polluted, undefined);
  assert.equal(Object.prototype.polluted, undefined);
});

test("salvage with zero recovered entries keeps the plain corrupt behaviour", () => {
  const raw = '{"some":"other","thing":[1,2,3]}';
  global.localStorage.setItem(S.STORE, raw);
  const p = S.load();
  assert.equal(S.lastLoadError().kind, "corrupt");
  assert.deepEqual(p.liftHistory, {});
  assert.deepEqual(p.sessionLog, []);
  assert.equal(S.quarantineRaw(), raw);
});

test("a clean v4 payload takes the exact old path (no salvage)", () => {
  const obj = {
    v: 4, cur: "fri", idx: 0, state: { "fri:0": { done: 2, load: 50, reps: 6, rir: 2 } },
    liftHistory: { "fri:0": [{ date: "2026-11-01", load: 50, reps: 6, rir: 2, setsDone: 3 }] },
    sessionLog: [], bodyweight: 165, lastBackup: null
  };
  const raw = JSON.stringify(obj);
  global.localStorage.setItem(S.STORE, raw);
  const p = S.load();
  const m = S.migrate(raw);
  assert.equal(S.lastLoadError(), null);
  assert.ok(p.active.id && p.active.id !== m.active.id, "active session ids are freshly generated");
  p.active.id = m.active.id;
  assert.deepEqual(p, m);
  assert.equal(global.localStorage.getItem(S.STORE + "-corrupt"), null, "nothing quarantined on a clean load");
});

/* ── B5-06: import/restore salvage ─────────────────────────────────────────── */

test("importRaw salvages a truncated backup instead of rejecting it", () => {
  const raw = '{"v":4,"cur":"fri","idx":0,"state":{},"liftHistory":{"fri:0":[' +
    '{"date":"2026-11-01","load":50,"reps":6,"rir":2,"setsDone":3},' +
    '{"date":"2026-11-08","load":55';
  const p = S.importRaw(raw);
  assert.deepEqual(p.salvaged, { recovered: 1, dropped: 1 });
  assert.equal(p.liftHistory["fri:0"].length, 1);
  assert.deepEqual(p.liftHistory["fri:0"][0], { date: "2026-11-01", load: 50, reps: 6, rir: 2, setsDone: 3 });
  const stored = JSON.parse(global.localStorage.getItem(S.STORE));
  assert.equal(stored.liftHistory["fri:0"].length, 1, "the clean recovered payload is saved");
  assert.equal(Object.prototype.polluted, undefined, "Object.prototype stays clean");
});

test("importRaw still throws on bytes with nothing to recover", () => {
  assert.throws(() => S.importRaw("garbage"), /Not a valid Gym backup/);
  assert.throws(() => S.importRaw('{"some":"other","thing":[1,2,3]}'), /Not a valid Gym backup/);
});

/* ── Cell N: a bare {"v":N} is not a backup ────
   migrate() accepted any object with a matching version and normalize()
   filled every missing field with defaults, so a file with ZERO Gym data
   restore-succeeded over the real log (the pre-restore snapshot made it
   recoverable, not correct). The guard runs on the raw parse, before
   migrateV2 synthesizes the payload keys it would otherwise check. */
test("a bare {v:5} backup is rejected, never normalized into an empty log", () => {
  assert.equal(S.migrate('{"v":5}'), null, "no payload-bearing key, no payload");
  assert.throws(() => S.importRaw('{"v":5}'), /Not a valid Gym backup/);
  assert.throws(() => S.importMerge(S.emptyPayload(), '{"v":5}'), /Not a valid Gym backup/);
  assert.throws(() => S.importRaw('{"v":5,"cur":"fri","idx":0,"lastBackup":"2026-11-01"}'), /Not a valid Gym backup/,
    "metadata keys are not data the log can lose");
});

test("bare {v:1..4} shapes are rejected at the same boundary", () => {
  for (const v of [1, 2, 3, 4]) {
    assert.equal(S.migrate('{"v":' + v + '}'), null, "v" + v + " carries no data to migrate");
    assert.throws(() => S.importRaw('{"v":' + v + '}'), /Not a valid Gym backup/);
  }
});

test("a minimal real backup still imports, and v1 data under migrateV2's keys survives", () => {
  const p = S.importRaw('{"v":5,"liftHistory":{"fri:0":[{"date":"2026-11-01","load":50,"reps":6,"rir":2,"setsDone":3}]}}');
  assert.equal(p.liftHistory["fri:0"].length, 1, "one entry is a real backup");
  const v1 = S.migrate(JSON.stringify({ v: 1, cur: "sat", idx: 2, state: { "sat:0": { done: 1 } } }));
  assert.equal(v1.v, 5);
  assert.deepEqual(v1.state, { "sat:0": { done: 1 } }, "v1 state migrates forward intact");
});

test("a keyless v4 bodyweight-only shape is rejected; a keyed one derives the flag", () => {
  /* a lone scalar is not data the log can lose — the B6-03 (d) pin now
     carries a payload key; the future flag below is checked before the
     guard so v > CURRENT is flagged even with no payload keys. */
  assert.equal(S.migrate('{"v":4,"bodyweight":182}'), null);
  assert.equal(S.migrate('{"v":4,"state":{},"bodyweight":182}').bodyweightSet, true);
  const fut = S.migrate('{"v":99,"a":1}');
  assert.equal(fut.__future.v, 99, "v > CURRENT stays flagged, never dropped");
});

test("load quarantines a stored bare {v:5} instead of silently normalizing it (v376 shape)", () => {
  global.localStorage.setItem(S.STORE, '{"v":5}');
  const p = S.load();
  assert.equal(p.v, 5);
  assert.equal(S.lastLoadError().kind, "corrupt");
  assert.equal(S.quarantineRaw(), '{"v":5}', "the bytes are kept for recovery, never overwritten");
  assert.equal(global.localStorage.getItem(S.STORE), '{"v":5}', "boot copy untouched");
});

/* ── Cell Z (v411): N1 foreign-shape sniffing ────
   v400 rejected only zero-payload-key files. A parseable file that merely
   copies Gym key NAMES with foreign-shaped values (a liftHistory of junk
   scalars, a state record of foreign fields, a junk entry) still passed
   the own-key guard, normalize+sanitize emptied it, and restore reported
   success over the real log; merge adopted the foreign record likewise.
   The guard now runs on the RAW parse, after the future check: every
   present payload key must be the right container (state/liftHistory
   plain objects, sessionLog array) AND the parse must carry ≥1 datum
   (a dated/numeric history entry, a numeric state record field, a dated
   session) or ≥1 corroborating signal (active object, finite savedAt,
   finite bodyweight>0). Shape signals only — never entry counts, so a
   legitimately-empty fresh export (active + bodyweight, zero entries)
   still imports. The same datum predicate gates salvage recovered++
   (the round-10 fold-in): a junk {"foo":"bar"} entry no longer counts
   as recovered in either salvage path. */
const FOREIGN_SHAPES = [
  ['{"v":5,"liftHistory":{"foo":1}}', "foreign liftHistory scalar"],
  ['{"v":5,"state":{"fri:0":{"score":999}}}', "foreign state record fields"],
  ['{"v":5,"liftHistory":{"fri:0":[{"foo":"bar"}]}}', "foreign junk entry"],
  ['{"v":5,"state":[1]}', "wrong-container state array"],
  ['{"v":5,"sessionLog":{}}', "wrong-container sessionLog object"]
];

test("foreign-shaped files are rejected at the migrate boundary (v411)", () => {
  for (const [raw, label] of FOREIGN_SHAPES) {
    assert.equal(S.migrate(raw), null, label + ": migrate must refuse");
    assert.throws(() => S.importRaw(raw), /Not a valid Gym backup/, label + ": restore must refuse");
    assert.throws(() => S.importMerge(S.emptyPayload(), raw), /Not a valid Gym backup/, label + ": merge must refuse");
  }
});

test("a fresh install's legitimately-empty export still imports (v411)", () => {
  /* emptyPayload() IS the app's fresh export shape: active object +
     bodyweight 165 with zero entries — signals, not counts, admit it. */
  const p = S.emptyPayload();
  const restored = S.importRaw(S.exportPayload(p));
  assert.equal(restored.v, 5);
  assert.deepEqual(restored.liftHistory, {}, "zero entries, still a real backup");
  assert.equal(restored.bodyweight, 165);
});

test("salvage counts no datum-less entry as recovered (v411 fold-in)", () => {
  const junk = '{"liftHistory":{"fri:0":[{"foo":"bar"}]}}';
  const s = S.salvage(junk);
  assert.equal(s.recovered, 0, "a junk entry carries no datum — nothing recovered");
  assert.throws(() => S.importRaw(junk), /Not a valid Gym backup/, "junk never saves via importRaw");
  /* the text path (unparseable bytes) agrees: same junk, same verdict */
  const truncatedJunk = '{"v":4,"liftHistory":{"fri:0":[{"foo":"bar"},{"date":"2026-11-01","load":50';
  const t = S.salvage(truncatedJunk);
  assert.equal(t.recovered, 0, "text salvage also refuses a datum-less entry");
  /* real entries are unaffected: dated entries still recover */
  const real = S.salvage('{"liftHistory":{"fri:0":[{"date":"2026-11-01","load":50,"reps":6}]}}');
  assert.equal(real.recovered, 1, "a dated entry still counts");
});

test("importMerge salvages a truncated backup and merges the recovered entries", () => {
  const base = S.emptyPayload();
  base.liftHistory = { "sat:1": [{ date: "2026-11-07", load: 40, reps: 8, rir: 1, setsDone: 2 }] };
  const raw = '{"v":4,"liftHistory":{"fri:0":[' +
    '{"date":"2026-11-01","load":50,"reps":6,"rir":2},' +
    '{"date":"2026-11-08","load":55';
  const merged = S.importMerge(base, raw, { added: 0, collisions: 0 });
  assert.deepEqual(merged.salvaged, { recovered: 1, dropped: 1 });
  assert.equal(merged.liftHistory["fri:0"].length, 1, "recovered entries merge in");
  assert.equal(merged.liftHistory["sat:1"].length, 1, "base data is never discarded");
});

/* ── B5-07: newer-version backups are named as such ────────────────────────── */

test("importRaw on a newer-version backup throws the newer-version error", () => {
  const v99 = JSON.stringify({ v: 99, cur: "fri", idx: 0, state: {}, liftHistory: {}, sessionLog: [] });
  try {
    S.importRaw(v99);
    assert.fail("expected a throw");
  } catch (e) {
    assert.match(e.message, /newer version/);
    assert.ok(!/Not a valid Gym backup/.test(e.message), "distinct from the invalid-file error");
  }
});

test("importMerge on a newer-version backup throws the newer-version error", () => {
  const v99 = JSON.stringify({ v: 99, cur: "fri", idx: 0, state: {}, liftHistory: {}, sessionLog: [] });
  try {
    S.importMerge(S.emptyPayload(), v99, { added: 0, collisions: 0 });
    assert.fail("expected a throw");
  } catch (e) {
    assert.match(e.message, /newer version/);
  }
});

test("a genuinely invalid file still throws the plain invalid error", () => {
  assert.throws(() => S.importRaw("garbage"), /Not a valid Gym backup/);
});

/* B5-14 — validDate round-trips: regex alone lets impossible dates through */
test("validDate rejects impossible calendar dates and keeps real ones", () => {
  assert.equal(S.validDate("2024-02-29"), true);   // real leap day
  assert.equal(S.validDate("2025-02-29"), false);  // no leap year
  assert.equal(S.validDate("2026-04-31"), false);  // April has 30 days
  assert.equal(S.validDate("2026-13-01"), false);  // month 13
  assert.equal(S.validDate("2026-00-15"), false);  // month 0
  assert.equal(S.validDate("2026-01-00"), false);  // day 0
  assert.equal(S.validDate("2026-11-09"), true);
  assert.equal(S.validDate("2026-11-9"), false);   // still strict format
});

test("migrate drops liftHistory entries dated on impossible calendar dates", () => {
  const p = S.migrate(JSON.stringify({
    v: 4, cur: "fri", idx: 0, state: {},
    liftHistory: {
      "fri:0": [
        { date: "2025-02-29", load: 50, reps: 6, rir: 2 },
        { date: "2026-04-31", load: 55, reps: 5, rir: 1 },
        { date: "2026-13-01", load: 60, reps: 6, rir: 2 },
        { date: "2024-02-29", load: 45, reps: 6, rir: 3 }
      ]
    }
  }));
  assert.deepEqual(p.liftHistory["fri:0"], [{ date: "2024-02-29", load: 45, reps: 6, rir: 3 }]);
});

/* v406 — the boundary ROUNDS like every in-app writer does: load 2dp (stepper
   app.js:1319, typed Gym.round2 app.js:1395 → program.js:186; store.js has no
   round2 of its own, so a local unexported helper mirrors it), reps integer
   (typed app.js:1400 Math.round), rir integer (buttons 0–4, app.js:1253).
   Clamp-then-round: bounds are enforced first, rounding can only land inside
   them. Pre-fix every value below survived sanitize verbatim and rendered raw. */
test("migrate rounds fractional set load/reps/rir at the import boundary (v406)", () => {
  const p = S.migrate(JSON.stringify({
    v: 5, cur: "fri", idx: 0,
    state: { "fri:0": { done: 2, load: 72.50000000001, reps: 6.5, rir: 1.5, lastRir: 1.5, swapLoad: 45.678,
      sets: [{ load: 72.50000000001, reps: 6.5, rir: 1.5 }] } },
    liftHistory: { "fri:0": [{ date: "2026-11-01", load: 72.50000000001, reps: 6.5, rir: 1.5, setsDone: 3,
      sets: [{ load: 72.50000000001, reps: 6.5, rir: 1.5 }] }] }
  }));
  assert.deepEqual(p.state["fri:0"].sets[0], { load: 72.5, reps: 7, rir: 2 });
  assert.equal(p.state["fri:0"].load, 72.5, "record working load rounds to 2dp");
  assert.equal(p.state["fri:0"].reps, 7, "record reps round integer (6.5 → 7)");
  assert.equal(p.state["fri:0"].rir, 2, "record rir rounds integer (1.5 → 2)");
  assert.equal(p.state["fri:0"].swapLoad, 45.68, "swapLoad rounds to 2dp like load");
  assert.equal(p.state["fri:0"].lastRir, 2, "lastRir (a copied rir) rounds integer like rir");
  assert.equal(p.state["fri:0"].done, 2, "counts are untouched");
  const hist = p.liftHistory["fri:0"][0];
  assert.equal(hist.load, 72.5, "entry representative load rounds to 2dp");
  assert.equal(hist.reps, 7, "entry reps round integer");
  assert.equal(hist.rir, 2, "entry rir rounds integer");
  assert.deepEqual(hist.sets[0], { load: 72.5, reps: 7, rir: 2 });
});

test("migrate boundary rounding pins: clean 2dp halves, range edges, absent stays absent (v406)", () => {
  const p = S.migrate(JSON.stringify({
    v: 5, cur: "fri", idx: 0,
    state: { "fri:0": { done: 1, load: 72.567, reps: 6.4, rir: 0.4,
      sets: [{ load: 72.562, reps: 6.4, rir: 4.6 }, { load: 1e9, reps: 999.6, rir: 99 }] },
      "fri:1": { done: 0 } },
    liftHistory: { "fri:0": [{ date: "2026-11-01", load: 72.567, reps: 0.4, rir: 1.5, setsDone: 3 }] }
  }));
  assert.equal(p.state["fri:0"].load, 72.57, "72.567 → 72.57 (2dp)");
  assert.equal(p.state["fri:0"].sets[0].load, 72.56, "72.562 → 72.56 (2dp)");
  assert.equal(p.state["fri:0"].reps, 6, "6.4 reps → 6");
  assert.equal(p.state["fri:0"].sets[0].reps, 6, "6.4 set reps → 6");
  assert.equal(p.state["fri:0"].rir, 0, "0.4 rir → 0");
  assert.equal(p.state["fri:0"].sets[0].rir, 4, "4.6 rir clamps to RIR_MAX then rounds to 4");
  assert.deepEqual(p.state["fri:0"].sets[1], { load: 2000, reps: 999, rir: 4 },
    "range edges still clamp to the same ceilings after rounding");
  const synth = S.migrate(JSON.stringify({
    v: 5, cur: "fri", idx: 0, state: {},
    liftHistory: { "fri:0": [{ date: "2026-11-01", load: 72.567, reps: 0.4, rir: 1.5, setsDone: 1 }] }
  }));
  assert.equal(synth.liftHistory["fri:0"][0].load, 72.57, "sets-less entry load rounds (feeds entrySets synthesis)");
  assert.equal(synth.liftHistory["fri:0"][0].reps, 0, "0.4 entry reps → 0: a legal zero set (metric 0), never a crash");
  assert.equal(synth.liftHistory["fri:0"][0].rir, 2, "1.5 entry rir → 2");
  assert.ok(!("load" in p.state["fri:1"]) && !("reps" in p.state["fri:1"]) && !("rir" in p.state["fri:1"])
    && !("swapLoad" in p.state["fri:1"]), "absent fields stay absent — rounding never invents a value");
  assert.ok(!("swapLoad" in p.state["fri:0"]), "absent swapLoad stays absent");
});

test("migrate rounds bodyweight to one decimal and bwKg to two at the boundary (v406)", () => {
  const p = S.migrate(JSON.stringify({
    v: 5, cur: "fri", idx: 0, state: { "fri:0": { done: 1, sets: [] } },
    liftHistory: { "fri:0": [{ date: "2026-11-01", load: 60, reps: 6, rir: 2, setsDone: 3, bwKg: 165.567 }] },
    bodyweight: 165.56, bodyweightSet: true
  }));
  assert.equal(p.bodyweight, 165.6, "bodyweight rounds 1dp like saveBw (app.js:2394)");
  assert.equal(p.liftHistory["fri:0"][0].bwKg, 165.57, "bwKg rounds 2dp like a load");
});

test("load() rounds a stored fractional payload at the same boundary (v406)", () => {
  S.save({ v: 5, cur: "fri", idx: 0,
    state: { "fri:0": { done: 1, load: 72.567, reps: 6.5, rir: 1.5, sets: [{ load: 72.567, reps: 6.5, rir: 1.5 }] } },
    liftHistory: {}, sessionLog: [], bodyweight: 165.56, bodyweightSet: true, active: null });
  const p = S.load();
  assert.equal(p.state["fri:0"].sets[0].load, 72.57);
  assert.equal(p.state["fri:0"].sets[0].reps, 7);
  assert.equal(p.state["fri:0"].sets[0].rir, 2);
  assert.equal(p.bodyweight, 165.6);
});

/* v410 — v406 rounded loads/reps/RIR but deliberately skipped COUNT fields:
   done/topHits/setsDone went through clampCount unrounded, so an imported
   2.6 rendered "Set 2.6 of 3" / "2.6/24 sets" / a fractional summary count
   and "2.5 sets" in the Prev fallback. In-app writers always store integers
   (s.done = s.sets.length). Clamp-then-round, mirroring v406 exactly. */
test("migrate rounds fractional done/topHits/setsDone at the boundary (v410)", () => {
  const p = S.migrate(JSON.stringify({
    v: 5, cur: "fri", idx: 0,
    state: { "fri:0": { done: 2.6, topHits: 1.4 }, "fri:1": { load: 50 } },
    liftHistory: { "fri:0": [{ date: "2026-11-01", load: 60, reps: 6, rir: 2, setsDone: 2.4 },
      { date: "2026-11-02", load: 60, reps: 6, rir: 2 }] }
  }));
  assert.equal(p.state["fri:0"].done, 3, "done 2.6 → 3 (writers store s.sets.length)");
  assert.equal(p.state["fri:0"].topHits, 1, "topHits 1.4 → 1");
  assert.equal(p.liftHistory["fri:0"][0].setsDone, 2, "setsDone 2.4 → 2 (Prev fallback reads it raw)");
  assert.ok(!("done" in p.state["fri:1"]) && !("topHits" in p.state["fri:1"])
    && !("setsDone" in p.liftHistory["fri:0"][1]), "absent counts stay absent — rounding never invents a value");
});

test("migrate count rounding pins: halves, range edges, caps (v410)", () => {
  const p = S.migrate(JSON.stringify({
    v: 5, cur: "fri", idx: 0,
    state: { "fri:0": { done: 2.5, topHits: 1e9 }, "fri:1": { done: 1e9 }, "fri:2": { done: -0.4, topHits: 0.4 } },
    liftHistory: { "fri:0": [{ date: "2026-11-01", load: 60, reps: 6, rir: 2, setsDone: 2.5 },
      { date: "2026-11-02", load: 60, reps: 6, rir: 2, setsDone: 1e9 }] }
  }));
  assert.equal(p.state["fri:0"].done, 3, "done 2.5 → 3 (halves round up, like reps)");
  assert.equal(p.state["fri:0"].topHits, S.DONE_MAX, "topHits 1e9 caps at DONE_MAX");
  assert.equal(p.state["fri:1"].done, S.DONE_MAX, "done 1e9 caps at DONE_MAX");
  assert.equal(p.state["fri:2"].done, 0, "done -0.4 → 0 (negative clamps to the floor)");
  assert.equal(p.state["fri:2"].topHits, 0, "topHits 0.4 → 0: a legal zero, same as v406's reps discussion");
  assert.equal(p.liftHistory["fri:0"][0].setsDone, 3, "setsDone 2.5 → 3");
  assert.equal(p.liftHistory["fri:0"][1].setsDone, S.SETS_MAX, "setsDone 1e9 caps at SETS_MAX");
});

/* B5-15 — the store boundary clamps set values like the UI already does */
test("migrate clamps out-of-range set load/reps/rir from an imported payload", () => {
  const p = S.migrate(JSON.stringify({
    v: 4, cur: "fri", idx: 0,
    state: { "fri:0": { done: 1, sets: [{ load: -50, reps: 1000000000, rir: 99 }] } },
    liftHistory: { "fri:0": [{ date: "2026-11-01", load: 50, reps: 6, rir: 2,
      sets: [{ load: 2500, reps: 1000, rir: 5 }] }] }
  }));
  assert.deepEqual(p.state["fri:0"].sets, [{ load: 0, reps: 999, rir: 4 }]);
  const set = p.liftHistory["fri:0"][0].sets[0];
  assert.deepEqual(set, { load: 2000, reps: 999, rir: 4 });
  assert.ok(set.load * set.reps <= 2000 * 999, "entryVolume can never exceed the caps");
});

test("in-range set values pass through the clamps unchanged", () => {
  const p = S.migrate(JSON.stringify({
    v: 4, cur: "fri", idx: 0,
    state: { "fri:0": { done: 1, sets: [{ load: 122.5, reps: 6, rir: 2 }, { load: 0, reps: 1, rir: 0 }] } }
  }));
  assert.deepEqual(p.state["fri:0"].sets, [{ load: 122.5, reps: 6, rir: 2 }, { load: 0, reps: 1, rir: 0 }]);
});

/* B5-15 extension — the record's OWN load (working load, swapLoad, and the
   per-alternate swapLoads map) is bounded at the same ceiling the sets clamp
   to, so a foreign/hand-edited backup can't inject a huge load into the
   suggestion, PR baseline or tonnage reads. A fresh lift with an ABSENT load
   stays absent (must not turn into load:0, which would break start-light). */
test("migrate clamps an imported record's own load, swapLoad and swapLoads to SET_LOAD_MAX", () => {
  const p = S.migrate(JSON.stringify({
    v: 5, cur: "fri", idx: 0,
    state: { "fri:0": { done: 1, load: 1000000000, swapLoad: 500000000,
      swapLoads: { "Leg press": 3000, "Hack squat": 120 }, sets: [{ load: 122.5, reps: 6, rir: 2 }] } }
  }));
  assert.equal(p.state["fri:0"].load, 2000, "the working load is capped");
  assert.equal(p.state["fri:0"].swapLoad, 2000, "the swap working load is capped");
  assert.deepEqual(p.state["fri:0"].swapLoads, { "Leg press": 2000, "Hack squat": 120 },
    "the per-alternate map is capped, in-range entries kept");

  /* a fresh lift with an absent load must NOT gain a load:0 (start-light guess). */
  const fresh = S.migrate(JSON.stringify({ v: 5, cur: "fri", idx: 0, state: { "fri:0": { done: 0 } } }));
  assert.ok(!("load" in fresh.state["fri:0"]), "absent load stays absent after clamping");

  /* the history entry's representative load is capped too (feeds the suggestion). */
  const e = S.migrate(JSON.stringify({
    v: 5, cur: "fri", idx: 0, state: {},
    liftHistory: { "fri:0": [{ date: "2026-11-01", load: 987654321, reps: 6, rir: 2, setsDone: 3,
      sets: [{ load: 2500, reps: 6, rir: 2 }] }] }
  }));
  assert.equal(e.liftHistory["fri:0"][0].load, 2000, "the entry's representative load is capped");
  assert.equal(e.liftHistory["fri:0"][0].sets[0].load, 2000, "the entry's set load is capped");
});

/* same ceilings the set-level sanitizer applies (SET_REPS_MAX / RIR_MAX) bind
   the state record's own working reps and rir, so a hand-edited/foreign backup
   can't push a bogus reps:1e999 into the suggestion/readout math via the record
   that set-level clamping never sees. Absent reps/rir stay absent. */
test("migrate clamps a record's own reps and rir like its sets", () => {
  const p = S.migrate(JSON.stringify({
    v: 5, cur: "fri", idx: 0,
    state: { "fri:0": { done: 1, load: 100, reps: 5000, rir: 99,
      sets: [{ load: 122.5, reps: 6, rir: 2 }] } }
  }));
  assert.equal(p.state["fri:0"].reps, 999, "record reps capped at SET_REPS_MAX");
  assert.equal(p.state["fri:0"].rir, 4, "record rir capped at RIR_MAX");
  assert.deepEqual(p.state["fri:0"].sets[0], { load: 122.5, reps: 6, rir: 2 },
    "in-range logged set untouched");
  const fresh = S.migrate(JSON.stringify({ v: 5, cur: "fri", idx: 0, state: { "fri:0": { done: 0 } } }));
  assert.ok(!("reps" in fresh.state["fri:0"]), "absent reps stays absent");
  assert.ok(!("rir" in fresh.state["fri:0"]), "absent rir stays absent");
});

/* the same ceilings bind a history ENTRY's own flat reps/rir: a sets-less
   legacy entry's reps/rir are synthesized into sets by entrySets, so an
   unclamped reps:1000000 would mint absurd tonnage and a bogus PR/suggestion
   baseline. Entries carrying a sets array were already safe (sanitizeSets). */
test("migrate clamps a history entry's own reps and rir like its sets", () => {
  const p = S.migrate(JSON.stringify({
    v: 5, cur: "fri", idx: 0, state: {},
    liftHistory: { "fri:0": [
      { date: "2026-11-01", load: 100, reps: 1000000, rir: 99, setsDone: 3 },
      { date: "2026-11-08", load: 100, reps: 6, rir: 2, setsDone: 3 }
    ] }
  }));
  assert.equal(p.liftHistory["fri:0"][0].reps, 999, "entry reps capped at SET_REPS_MAX");
  assert.equal(p.liftHistory["fri:0"][0].rir, 4, "entry rir capped at RIR_MAX");
  assert.deepEqual(
    { reps: p.liftHistory["fri:0"][1].reps, rir: p.liftHistory["fri:0"][1].rir },
    { reps: 6, rir: 2 }, "in-range entry reps/rir untouched");
  const bare = S.migrate(JSON.stringify({
    v: 5, cur: "fri", idx: 0, state: {},
    liftHistory: { "fri:0": [{ date: "2026-11-01", load: 100, setsDone: 3 }] }
  }));
  assert.ok(!("reps" in bare.liftHistory["fri:0"][0]), "absent entry reps stays absent");
  assert.ok(!("rir" in bare.liftHistory["fri:0"][0]), "absent entry rir stays absent");
});

/* idx indexes the day's exercise list directly: a fractional, NaN or
   infinite idx passes every range guard in app.js yet indexes nothing, so
   the lift view dereferences undefined. normalize requires a whole number;
   a valid idx is untouched and the upper bound stays with app.js. */
test("migrate rejects a non-integer idx", () => {
  /* v411: each shell carries a bodyweight signal so it is a backup —
     the idx normalization pinned below is unchanged. */
  const frac = S.migrate(JSON.stringify({ v: 5, cur: "fri", idx: 1.5, state: {}, bodyweight: 165 }));
  assert.equal(frac.idx, 0, "a fractional idx falls back to the first lift");
  const inf = S.migrate(JSON.stringify({ v: 5, cur: "fri", idx: 1e999, state: {}, bodyweight: 165 }));
  assert.equal(inf.idx, 0, "an infinite idx (1e999 parses to Infinity) falls back too");
  const neg = S.migrate(JSON.stringify({ v: 5, cur: "fri", idx: -2, state: {}, bodyweight: 165 }));
  assert.equal(neg.idx, 0, "a negative idx still falls back");
  const ok = S.migrate(JSON.stringify({ v: 5, cur: "fri", idx: 2, state: {}, bodyweight: 165 }));
  assert.equal(ok.idx, 2, "a valid whole idx is untouched");
  const v2 = S.migrate(JSON.stringify({ v: 2, cur: "fri", idx: 0.5, state: { "fri:0": { done: 1 } }, liftHistory: {} }));
  assert.equal(v2.idx, 0, "the v1/v2 path funnels through the same check");
});

/* every writer caps a lift's history at HISTORY_MAX, shifting the oldest —
   the load/import path must too, or one foreign backup can freeze Progress
   renders and outgrow the storage quota so new workouts stop saving. */
test("migrate caps an imported lift history at HISTORY_MAX, keeping the newest", () => {
  const entries = [];
  for (let i = 0; i < 600; i++) {
    const d = new Date(Date.UTC(2016, 0, 1) + i * 7 * 86400000).toISOString().slice(0, 10);
    entries.push({ date: d, load: 50 + i, reps: 6, rir: 2, setsDone: 3 });
  }
  const p = S.migrate(JSON.stringify({ v: 5, cur: "fri", idx: 0, state: {}, liftHistory: { "fri:0": entries } }));
  assert.equal(p.liftHistory["fri:0"].length, 520, "history capped at HISTORY_MAX");
  assert.equal(p.liftHistory["fri:0"][0].load, 130, "the oldest 80 are dropped, none of the newest");
  assert.equal(p.liftHistory["fri:0"][519].load, 649, "the newest entry survives");
  const small = S.migrate(JSON.stringify({ v: 5, cur: "fri", idx: 0, state: {}, liftHistory: { "fri:0": entries.slice(0, 3) } }));
  assert.equal(small.liftHistory["fri:0"].length, 3, "a short history is untouched");
});

/* an entry's deload flag is boolean-coerced like hitTop/bw/assist beside it:
   banked only ever as true, so a foreign backup's string "false" must not
   survive as a truthy value that permanently excludes a real, non-deload
   session from progression and PR reads. */
test("migrate boolean-coerces a history entry's deload flag", () => {
  const p = S.migrate(JSON.stringify({
    v: 5, cur: "fri", idx: 0, state: {},
    liftHistory: { "fri:0": [
      { date: "2026-11-01", load: 100, reps: 6, rir: 2, setsDone: 3, deload: "false" },
      { date: "2026-11-08", load: 100, reps: 6, rir: 2, setsDone: 3, deload: true },
      { date: "2026-11-15", load: 100, reps: 6, rir: 2, setsDone: 3 }
    ] }
  }));
  assert.equal(p.liftHistory["fri:0"][0].deload, false, "the string \"false\" becomes boolean false");
  assert.equal(p.liftHistory["fri:0"][1].deload, true, "a real deload stays true");
  assert.ok(!("deload" in p.liftHistory["fri:0"][2]), "an absent deload stays absent");
});

/* B5-16 — a bad-dated sessionLog entry is dropped, not re-dated to today */
test("migrate drops sessionLog entries with malformed dates and keeps valid ones", () => {
  const p = S.migrate(JSON.stringify({
    v: 4, cur: "fri", idx: 0, state: {},
    sessionLog: [
      { id: "ses_bad", date: "11/09/2026", day: "fri", status: "complete", lifts: {} },
      { id: "ses_none", day: "fri", status: "complete", lifts: {} },
      { id: "ses_ok", date: "2026-11-07", day: "sat", status: "complete", lifts: {} }
    ]
  }));
  assert.equal(p.sessionLog.length, 1);
  assert.equal(p.sessionLog[0].id, "ses_ok");
  assert.equal(p.sessionLog[0].date, "2026-11-07");
});

test("salvage also drops sessionLog entries whose raw date is invalid", () => {
  const s = S.salvage(JSON.stringify({
    liftHistory: {},
    sessionLog: [
      { id: "a", date: "2026-13-01", status: "complete" },
      { id: "c", status: "complete" },
      { id: "b", date: "2026-11-05", status: "complete" }
    ]
  }));
  assert.equal(s.sessionLog.length, 1);
  assert.equal(s.sessionLog[0].id, "b");
  assert.equal(s.dropped, 2);
});

test("text salvage also drops dateless sessionLog entries instead of re-dating them (v372)", () => {
  const raw = '{"v":4,"sessionLog":[' +
    '{"id":"t_none","day":"fri","status":"complete","lifts":{}},' +
    '{"id":"t_ok","date":"2026-11-05","day":"fri","status":"complete","lifts":{}}],"x":{';
  const s = S.salvage(raw);
  assert.equal(s.sessionLog.length, 1);
  assert.equal(s.sessionLog[0].id, "t_ok");
  assert.equal(s.sessionLog[0].date, "2026-11-05");
});

test("the active session keeps the today-default when its date is invalid", () => {
  const p = S.migrate(JSON.stringify({
    v: 4, cur: "fri", idx: 0, state: {},
    active: { date: "2026-02-29", day: "fri", status: "active" }
  }));
  assert.ok(S.validDate(p.active.date), "active date is a real date");
});

/* B5-09 — the 8 h ceiling applies on the live clock path, not just at load */
test("sessionElapsedSec clamps an overnight-running session to ACC_SEC_MAX", () => {
  const p = S.emptyPayload();
  const t0 = 1000;
  S.startSessionClock(p, t0);
  assert.equal(S.sessionElapsedSec(p, t0 + 30 * 3600 * 1000), S.ACC_SEC_MAX);
  assert.equal(S.sessionElapsedSec(p, t0 + 60 * 1000), 60); // short sessions unaffected
});

test("finalizeSession banks a clamped durationSec for a session left running overnight", () => {
  const p = S.emptyPayload();
  const t0 = 1000;
  S.startSessionClock(p, t0);
  p.state["fri:0"] = { done: 3, load: 50, reps: 6, rir: 2, topHits: 0, lastRir: 2,
    sets: [{ load: 50, reps: 6, rir: 2 }, { load: 50, reps: 6, rir: 1 }, { load: 50, reps: 6, rir: 2 }] };
  const entry = S.finalizeSession(p, t0 + 30 * 3600 * 1000); // 30 h
  assert.equal(entry.durationSec, S.ACC_SEC_MAX);
  assert.ok(entry.durationSec <= S.ACC_SEC_MAX, "durationSec never exceeds the ceiling");
  assert.equal(S.sessionElapsedSec(p, t0 + 30 * 3600 * 1000), S.ACC_SEC_MAX);
  const short = S.finalizeSession((() => { const q = S.emptyPayload(); S.startSessionClock(q, t0);
    q.state["fri:0"] = { done: 1, sets: [{ load: 50, reps: 6, rir: 2 }] }; return q; })(), t0 + 900000);
  assert.equal(short.durationSec, 900); // 15 min stays 15 min
});

test("swapAlt survives sanitize when sane and is nulled when hostile (B6-06)", () => {
  const ok = S.migrate(JSON.stringify({ v: 5, state: { "fri:0": { done: 1, swapAlt: "DB reverse lunge" } } }));
  assert.equal(ok.state["fri:0"].swapAlt, "DB reverse lunge");
  const long = S.migrate(JSON.stringify({ v: 5, state: { "fri:0": { done: 1, swapAlt: "x".repeat(121) } } }));
  assert.equal(long.state["fri:0"].swapAlt, null);
  const notStr = S.migrate(JSON.stringify({ v: 5, state: { "fri:0": { done: 1, swapAlt: 42 } } }));
  assert.equal(notStr.state["fri:0"].swapAlt, null);
  const none = S.migrate(JSON.stringify({ v: 5, state: { "fri:0": { done: 1 } } }));
  assert.equal(Object.prototype.hasOwnProperty.call(none.state["fri:0"], "swapAlt"), false,
    "an absent key stays absent — no version bump");
  /* a banked entry's swap marker gets the same bounds */
  const entry = S.migrate(JSON.stringify({ v: 5, liftHistory: { "fri:0": [{ date: "2026-11-01", load: 60, reps: 8, rir: 2, swap: "DB reverse lunge" }] } }));
  assert.equal(entry.liftHistory["fri:0"][0].swap, "DB reverse lunge");
  const badEntry = S.migrate(JSON.stringify({ v: 5, liftHistory: { "fri:0": [{ date: "2026-11-01", load: 60, reps: 8, rir: 2, swap: 7 }] } }));
  assert.equal(badEntry.liftHistory["fri:0"][0].swap, null);
});

test("swapLoad coerces like load at the store boundary (B6-07)", () => {
  const ok = S.migrate(JSON.stringify({ v: 5, state: { "fri:0": { done: 1, swapAlt: "Lat pulldown", swapLoad: 70 } } }));
  assert.equal(ok.state["fri:0"].swapLoad, 70);
  const junk = S.migrate(JSON.stringify({ v: 5, state: { "fri:0": { done: 1, swapLoad: "abc" } } }));
  assert.equal(junk.state["fri:0"].swapLoad, 0);
  const numeric = S.migrate(JSON.stringify({ v: 5, state: { "fri:0": { done: 1, swapLoad: "52.5" } } }));
  assert.equal(numeric.state["fri:0"].swapLoad, 52.5);
});

test("swapLoads keeps sane per-alternate loads and drops junk (N14)", () => {
  const ok = S.migrate(JSON.stringify({ v: 5, state: { "fri:0": { done: 0, swapLoads: { "Leg press": 180, "Hack squat": "205.5" } } } }));
  assert.deepEqual(ok.state["fri:0"].swapLoads, { "Leg press": 180, "Hack squat": 205.5 });
  const junk = S.migrate(JSON.stringify({ v: 5, state: { "fri:0": { done: 0, swapLoads: { "Leg press": "abc", "Hack squat": -5 } } } }));
  assert.deepEqual(junk.state["fri:0"].swapLoads, {});
  const notObj = S.migrate(JSON.stringify({ v: 5, state: { "fri:0": { done: 0, swapLoads: 7 } } }));
  assert.deepEqual(notObj.state["fri:0"].swapLoads, {});
  /* hostile key names must not survive into the recovered per-alternate map:
     "constructor"/"prototype" would otherwise land as phantom own properties,
     and "__proto__" must never collide with the map's prototype. (They come
     from storage/import through the sanitizer — the same unsafeKey rule the
     record/entry sanitizers apply at their boundaries.) Pre-fix "constructor"
     shadowed as an own numeric property and survived; likewise any other
     Object.prototype member ("hasOwnProperty", "toString", "valueOf", …) that
     would shadow an inherited method and trip an Object.keys walk. */
  const hostile = S.migrate(JSON.stringify({ v: 5, state: { "fri:0": { done: 0, swapLoads: { "__proto__": 5, "constructor": 3, "prototype": 1, "hasOwnProperty": 4, "toString": 2, "valueOf": 9, "Leg press": 180 } } } }));
  assert.deepEqual(hostile.state["fri:0"].swapLoads, { "Leg press": 180 });
  assert.deepEqual(Object.keys(hostile.state["fri:0"].swapLoads), ["Leg press"],
    "no Object.prototype-member key survives the boundary");
  assert.equal(Object.getPrototypeOf(hostile.state["fri:0"].swapLoads), Object.prototype);
});

/* B6-09 — deload week: a 7-day mode carried additively on the v5 payload */
test("deloadActive: day 6 is active, day 7 is not", () => {
  const p = S.emptyPayload();
  p.deloadSince = "2026-11-01";
  assert.equal(S.deloadActive(p, "2026-11-01"), true, "day 0");
  assert.equal(S.deloadActive(p, "2026-11-06"), true, "day 5");
  assert.equal(S.deloadActive(p, "2026-11-07"), true, "day 6 is still active");
  assert.equal(S.deloadActive(p, "2026-11-08"), false, "day 7 ends the week");
  assert.equal(S.deloadActive(p, "2026-11-09"), false, "past the week");
  assert.equal(S.deloadActive({ deloadSince: null }, "2026-11-07"), false, "unset");
  assert.equal(S.deloadActive({ deloadSince: "2026-02-29" }, "2026-11-07"), false, "impossible date");
  assert.equal(S.deloadActive(p, "2026-10-31"), false, "a future start is not active");
});

test("rollSession clears an expired deload flag when it rolls", () => {
  const sun = new Date(2026, 10, 8, 10).getTime();
  const expired = S.emptyPayload();
  expired.deloadSince = "2026-10-31";        // 8 days before the roll
  expired.active.date = "2026-11-07";
  S.rollSession(expired, "sun", sun);
  assert.equal(expired.deloadSince, null);

  const active = S.emptyPayload();
  active.deloadSince = "2026-11-05";         // 3 days: still active
  active.active.date = "2026-11-07";
  S.rollSession(active, "sun", sun);
  assert.equal(active.deloadSince, "2026-11-05");
});

test("normalize keeps a valid deloadSince and rejects junk", () => {
  /* v411: each shell carries a bodyweight signal so it is a backup —
     the deloadSince normalization pinned below is unchanged. */
  const good = S.migrate(JSON.stringify({ v: 5, state: {}, deloadSince: "2026-11-03", bodyweight: 165 }));
  assert.equal(good.deloadSince, "2026-11-03");
  const impossible = S.migrate(JSON.stringify({ v: 5, state: {}, deloadSince: "2026-02-30", bodyweight: 165 }));
  assert.equal(impossible.deloadSince, null);
  const notString = S.migrate(JSON.stringify({ v: 5, state: {}, deloadSince: 42, bodyweight: 165 }));
  assert.equal(notString.deloadSince, null);
  const absent = S.migrate(JSON.stringify({ v: 5, state: {}, bodyweight: 165 }));
  assert.equal(absent.deloadSince, null, "additive field defaults to null");
});

test("an oversized sessionLog imports in linear time (v380)", () => {
  /* shift-capping the RAW array (before invalid entries are filtered) is
     quadratic: 300k entries measured seconds on desktop, minutes on a phone */
  /* v411: a bodyweight signal makes the oversized file a backup at all
     without enlarging it past the 5 MB ceiling — the linear-time
     capping under test is unchanged. */
  const raw = JSON.stringify({ v: 5, bodyweight: 165, sessionLog: Array.from({ length: 300000 }, () => ({})) });
  const t0 = Date.now();
  S.importRaw(raw);
  const ms = Date.now() - t0;
  assert.ok(ms < 2000, "import took " + ms + " ms; capping must be linear");
});

test("the salvaged marker is ephemeral: a clean re-import carries none (v377)", () => {
  const raw = '{"v":4,"cur":"fri","idx":0,"state":{},"liftHistory":{"fri:0":[{"date":"2026-11-01","load":50,"reps":6}]},"x":';
  const p = S.importRaw(raw);
  assert.ok(p.salvaged, "the import reports what it recovered");
  assert.equal(S.importRaw(S.exportPayload(p)).salvaged, undefined, "a clean export carries no marker");
});

test("corrupt and future bytes stay downloadable when the copy write fails (v376)", () => {
  /* quota-full is exactly when the user most needs the original bytes: the
     quarantine/future write failing must not make the download empty.     */
  const realSet = global.localStorage.setItem;
  global.localStorage.setItem = (k, v) => {
    if (k === "gym-tool-v2-corrupt" || k === "gym-tool-v2-future") throw new Error("QuotaExceededError");
    return realSet(k, v);
  };
  try {
    const corrupt = '{"v":5,"liftHistory":{"fri:0":[{"date":"2026-11-01",';
    global.localStorage.setItem("gym-tool-v2", corrupt);
    S.load();
    assert.equal(S.lastLoadError().kind, "corrupt");
    assert.equal(S.quarantineRaw(), corrupt, "the original bytes are still served from memory");

    const future = JSON.stringify({ v: 99, liftHistory: {} });
    global.localStorage.setItem("gym-tool-v2", future);
    S.load();
    assert.equal(S.lastLoadError().kind, "future");
    assert.equal(S.futureRaw(), future, "the newer-version bytes are still served from memory");
  } finally {
    global.localStorage.setItem = realSet;
  }
});
/* Mutation pass (v383): persistence contract edges the existing cases masked. */
test("contract edges: junk dates, session union, retired re-home, backup age", () => {
  /* a date with trailing junk is not a date */
  assert.equal(S.validDate("2026-01-01junk"), false);
  /* merging two copies of one session keeps the longer duration */
  const base = S.emptyPayload();
  base.sessionLog = [{ id: "ses_x", date: "2026-12-01", day: "fri", status: "complete", durationSec: 60 }];
  const incoming = S.emptyPayload();
  incoming.sessionLog = [{ id: "ses_x", date: "2026-12-01", day: "fri", status: "complete", durationSec: 120 }];
  assert.equal(S.mergePayload(base, incoming).sessionLog[0].durationSec, 120);
  /* a record for a retired lift moves to old:<id>, never onto the lift that replaced it */
  const p = S.emptyPayload();
  p.state = { "fri:0": { done: 1, exId: "retired-lift" } };
  const DAYS = { fri: { ex: [{ id: "new-lift" }] } };
  const rec = S.reconcile(p, DAYS).state;
  assert.equal(rec["fri:0"], undefined);
  assert.equal(rec["old:retired-lift"].done, 1);
  /* a lastBackup stamped in the future still reads as age 0, never negative */
  assert.equal(S.backupAgeDays({ lastBackup: "2999-01-01" }, "2026-12-09"), 0);
});

/* v386: the shared entry builder + session banker. One builder for finish
   and roll — a second builder would drift stamps and silently mis-value
   tonnage/PRs. Pins: partial iff sets < effective (deload-aware) target,
   complete (incl. extras) unstamped, swap/deload/bw/assist stamps,
   deload judged at the SESSION date, old:/exId guards, roll idempotency. */
const bankDeps = () => ({ progressMetric: P.progressMetric, topSet: St.topSet, deloadSets: P.deloadSets });
test("bankEntry stamps partial only below the effective target (v386)", () => {
  const p = S.emptyPayload();
  const e = P.DAYS.fri.ex[0]; // smith squat, 3 sets
  const one = S.bankEntry(p, e, { done: 1, sets: [{ load: 60, reps: 6, rir: 2 }] }, bankDeps());
  assert.equal(one.partial, true);
  assert.equal(one.setsDone, 1);
  const full = S.bankEntry(p, e, { done: 3, sets: [{ load: 60, reps: 6, rir: 2 }, { load: 60, reps: 6, rir: 2 }, { load: 60, reps: 6, rir: 2 }] }, bankDeps());
  assert.equal(Object.prototype.hasOwnProperty.call(full, "partial"), false, "complete entries carry no stamp");
  const extra = S.bankEntry(p, e, { done: 4, sets: [{ load: 60, reps: 6, rir: 2 }, { load: 60, reps: 6, rir: 2 }, { load: 60, reps: 6, rir: 2 }, { load: 60, reps: 6, rir: 2 }] }, bankDeps());
  assert.equal(Object.prototype.hasOwnProperty.call(extra, "partial"), false, "extra sets are complete work");
  assert.equal(S.bankEntry(p, e, { done: 0, sets: [] }, bankDeps()), null);
  assert.equal(S.bankEntry(p, e, { done: 1, sets: [{ load: 60, reps: 6, rir: 2 }] }, null), null, "deps are required — no silent degraded bank");
});

test("bankEntry: deload is judged at the session date, deload target is complete (v386)", () => {
  const p = S.emptyPayload();
  p.active.date = "2026-11-06";
  p.deloadSince = "2026-11-05"; // active on Nov 6, expired by Nov 13
  const e = P.DAYS.fri.ex[0]; // 3 sets → deload target 2
  const two = S.bankEntry(p, e, { done: 2, sets: [{ load: 60, reps: 6, rir: 2 }, { load: 60, reps: 6, rir: 2 }] }, bankDeps());
  assert.equal(two.deload, true);
  assert.equal(Object.prototype.hasOwnProperty.call(two, "partial"), false, "2 sets meet the deload target");
  const one = S.bankEntry(p, e, { done: 1, sets: [{ load: 60, reps: 6, rir: 2 }] }, bankDeps());
  assert.equal(one.partial, true);
  assert.equal(one.deload, true);
});

test("bankSessionLifts banks every lift with sets, skipping old:/exId mismatches (v386)", () => {
  const p = S.emptyPayload();
  p.active.date = "2026-11-06";
  p.state = {
    "fri:0": { done: 1, exId: P.DAYS.fri.ex[0].id, sets: [{ load: 60, reps: 6, rir: 2 }] },
    "fri:1": { done: 3, exId: "someone-else", sets: [{ load: 45, reps: 6, rir: 2 }] },
    "old:retired": { done: 2, exId: "retired", sets: [{ load: 10, reps: 6, rir: 2 }] }
  };
  const n = S.bankSessionLifts(p, P.DAYS, bankDeps());
  assert.equal(n, 1, "only the matching lift banks");
  assert.equal(p.liftHistory["fri:0"][0].partial, true);
  assert.equal(p.liftHistory["fri:1"], undefined, "exId mismatch never banks onto the slot");
  assert.equal(p.liftHistory["old:retired"], undefined);
});

/* v387 mutation pins (survey item 2): the uniform-set fixtures above let
   last-set mutants survive — these kill them. Representative = topSet pick;
   hitTop = ANY set cleared top at target RIR (stallLoad reads it). */
test("bankEntry representative is the top set, hitTop is any-set (v387)", () => {
  const p = S.emptyPayload();
  const e = { id: "test-lift", s: 3, top: 10, rir: 2, bw: false, assist: false };
  /* epley: 60×6=72.0 > 55×9=71.5 > 50×4=56.7 — top is set 1, last is set 3 */
  const a = S.bankEntry(p, e, { done: 3, sets: [{ load: 60, reps: 6, rir: 2 }, { load: 55, reps: 9, rir: 2 }, { load: 50, reps: 4, rir: 0 }] }, bankDeps());
  assert.equal(a.load, 60);
  assert.equal(a.reps, 6);
  /* set 2 clears top 10? no — 9 < 10; set 1 is 6 < 10. Use a hit in set 1 only. */
  const b = S.bankEntry(p, e, { done: 3, sets: [{ load: 60, reps: 11, rir: 2 }, { load: 55, reps: 6, rir: 2 }, { load: 50, reps: 4, rir: 0 }] }, bankDeps());
  assert.equal(b.hitTop, true, "a top hit in set 1 counts even when the last set misses");
  const c = S.bankEntry(p, e, { done: 3, sets: [{ load: 60, reps: 6, rir: 2 }, { load: 55, reps: 6, rir: 2 }, { load: 50, reps: 11, rir: 2 }] }, bankDeps());
  assert.equal(c.hitTop, true, "a top hit in the last set counts too");
  const d = S.bankEntry(p, e, { done: 3, sets: [{ load: 60, reps: 6, rir: 2 }, { load: 55, reps: 11, rir: 1 }, { load: 50, reps: 4, rir: 0 }] }, bankDeps());
  assert.equal(d.hitTop, false, "reaching top below target RIR does not count");
});

/* v387 (survey item 4): a corrupt null set row must not throw out of the
   builder — the throw propagated through bankSessionLifts (skipping later
   good lifts) and rollSession (boot crash). Unreachable via the sanitize
   boundary today; the pure function must still be total. */
test("bankEntry tolerates null/foreign set rows without throwing (v387)", () => {
  const p = S.emptyPayload();
  p.active.date = "2026-11-06";
  const e = P.DAYS.fri.ex[0];
  const a = S.bankEntry(p, e, { done: 1, sets: [null] }, bankDeps());
  assert.ok(a, "a null-only record still banks (placeholder row)");
  assert.equal(a.setsDone, 1);
  const b = S.bankEntry(p, e, { done: 2, sets: [null, { load: 60, reps: 6, rir: 2 }] }, bankDeps());
  assert.equal(b.load, 60, "the real set is the representative");
  assert.equal(b.setsDone, 2);
  /* and the session banker keeps going past the corrupt lift */
  p.state = {
    "fri:0": { done: 1, exId: e.id, sets: [null] },
    "fri:1": { done: 3, exId: P.DAYS.fri.ex[1].id, sets: [{ load: 45, reps: 6, rir: 2 }, { load: 45, reps: 6, rir: 2 }, { load: 45, reps: 6, rir: 2 }] }
  };
  const n = S.bankSessionLifts(p, P.DAYS, bankDeps());
  assert.equal(n, 2, "both lifts bank; the corrupt row does not abort the session");
});

/* v389: the two-tab freshness reader — pure, total, fail-open (null ⇒ the
   app proceeds exactly as before the guard existed). */
test("savedAtOf/storedSavedAt read write stamps, junk reads null (v389)", () => {
  assert.equal(S.savedAtOf(JSON.stringify({ savedAt: 424242 })), 424242);
  assert.equal(S.savedAtOf(JSON.stringify({ savedAt: 0 })), 0);
  assert.equal(S.savedAtOf(JSON.stringify({})), null);
  assert.equal(S.savedAtOf(JSON.stringify({ savedAt: "soon" })), null);
  assert.equal(S.savedAtOf(JSON.stringify({ savedAt: null })), null);
  assert.equal(S.savedAtOf("not json{"), null);
  assert.equal(S.savedAtOf(""), null);
  assert.equal(S.savedAtOf(null), null);
  assert.equal(S.savedAtOf(undefined), null);
  assert.equal(S.storedSavedAt(), null, "empty storage reads null (fail-open)");
  const p = S.emptyPayload();
  assert.equal(S.save(p), true);
  assert.equal(typeof p.savedAt, "number");
  assert.equal(S.storedSavedAt(), p.savedAt, "a saved payload's stamp is readable back");
});

test("rollSession with a bank bundle banks the stale session, idempotently (v386)", () => {
  const fri = new Date(2026, 10, 6, 10).getTime();
  const sun = new Date(2026, 10, 8, 10).getTime();
  const p = S.emptyPayload();
  p.active.date = "2026-11-06";
  p.active.day = "fri";
  p.active.id = "ses_roll";
  p.state = { "fri:0": { done: 1, load: 60, reps: 6, rir: 2, exId: P.DAYS.fri.ex[0].id, sets: [{ load: 60, reps: 6, rir: 2 }] } };
  S.rollSession(p, "sun", sun, { DAYS: P.DAYS, deps: bankDeps() });
  assert.equal(p.liftHistory["fri:0"].length, 1);
  assert.equal(p.liftHistory["fri:0"][0].partial, true);
  assert.equal(p.liftHistory["fri:0"][0].date, "2026-11-06");
  assert.equal(p.liftHistory["fri:0"][0].sid, "ses_roll");
  assert.equal(p.active.date, "2026-11-08", "today's session started after the bank");
  /* a finish-bank of the same session, then a roll: same sid upserts in
     place — never a duplicate */
  const q = S.emptyPayload();
  q.active.date = "2026-11-06";
  q.active.day = "fri";
  q.active.id = "ses_roll";
  q.state = { "fri:0": { done: 1, load: 60, reps: 6, rir: 2, exId: P.DAYS.fri.ex[0].id, sets: [{ load: 60, reps: 6, rir: 2 }] } };
  S.bankSessionLifts(q, P.DAYS, bankDeps()); // the finish bank
  S.rollSession(q, "sun", sun, { DAYS: P.DAYS, deps: bankDeps() }); // then the roll
  assert.equal(q.liftHistory["fri:0"].length, 1, "finish-then-roll replaces, never duplicates");
});

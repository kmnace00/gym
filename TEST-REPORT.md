# TEST-REPORT — Cell AF (gym UI/UX loop, round 10 item 2)

## test-only — ND-1 rest-message composition pinned at 844×390 landscape

- **Baseline (v421, HEAD 5bda007):** 408 unit / typecheck clean / 490 e2e; `node tools/check-sw-cache.js` OK, digest `a72c08e972ebf93a`; `version.js` reads `gym-v421`. This cell touches `e2e/shortheight.spec.js`, `BACKLOG.md`, `TEST-REPORT.md` only — no production code, no asset change, no version bump, no CACHE-HASH change.
- **Gap (survey round 10 angle-2):** no spec drove the ND-1 composition (partials cue + PR hint appended, `rest.js` `restMsg`) at 844×390 landscape. The v407 pin (`e2e/features.spec.js:85-109`) proves the composition at portrait; `e2e/shortheight.spec.js:34-50` drove only a plain first set at short height. The ≤560px tiers (`style.css:731-741` guide clamp-1 + compact timer; `:779-784` `#liftView`/`timer` internal scroll) are the regression surface.
- **Placement decision:** `shortheight.spec.js`, appended as `:60` — the file is already file-wide `test.use({ viewport: 844×390 })` (`:11`) with house geometry bounds (scrollHeight / boundingBox / `+1` tolerances), so the pin inherits the viewport + assertion idiom for free. `features.spec.js` was checked and has no viewport-parametric describes (`test.use`/`describe` absent file-wide) — adding one there would restructure its harness for no gain; instead the proven v407 seed shape is copied verbatim (Fri idx 4 Pec deck `partial:1`, done 2, earlier sets 100×6, final 100×8 @RIR 1 beating both today's metric 87.5 and the seeded 50×6 history).
- **Live probe before writing the pin (HEAD, 844×390, throwaway spec deleted after):**
  ```
  restMsgText: "+30s for 0–1 RIR · Add bottom-half partials to failure — then rest. New PR — 100 × 8 (est. 1RM 127)"
  restMsg span : top 157.48 bottom 195.27 h 37.78 scrollH 38 clientH 38  (no internal clip)
  restLive (.tlabel): top 127.84 bottom 195.27
  skipRest: top 229.52 bottom 279.52 h 50  (≥44; boundingBox x 486 y 229.52 108×50)
  hit-test: elementFromPoint(540, 254.52) === #skipRest  (no overlap)
  page: docScrollH 390 = innerH 390 ; timer clientH 367 / scrollH 457 overflow-y:auto (internal scroll by design)
  ```
  Screenshot confirms the message wraps fully visible inside the card with End rest painted in-view; the `.rprep` steppers below the fold are the designed internal-scroll content (covered by the existing `:34` pin's `scrollIntoViewIfNeeded` idiom). **Pin PASSES on HEAD — no defect found, no stop triggered.**
- **Assertions (new pin `e2e/shortheight.spec.js:60`):** (a) `#restMsg` contains both `partials` and `New PR` (and not `Stretch`, mirroring the v407 pin); (b) house shortheight bounds — page does not scroll (`scrollHeight ≤ innerHeight + 1`), `#restMsg` span and `.tlabel` bottoms within `[0, 390+1]`, span `scrollHeight ≤ clientHeight + 1` (no clip); (c) `#skipRest` visible, `boundingBox` height ≥ 44 and within `[0, 390+1]`, and `elementFromPoint` at its center returns itself (no overlap hiding the primary action).
- **Gate:**
  - `npm run check`: syntax + check-assets + check-ids + check-sw-cache OK; **408 unit pass / 0 fail** (unchanged).
  - `npm run typecheck`: clean (exit 0).
  - Targeted: `shortheight.spec.js` — **4 passed** (3 existing + 1 new); `features.spec.js` ND-1 region beside it — the new pin + `a New PR hint survives…` (`:57`) + `a PR on a partials finish…` (`:85`) = **3 passed**, no interference.
  - Full: `npm run e2e` — **491 passed / 0 failed** (490 baseline + 1 new; 42.1 s).
  - `node tools/check-sw-cache.js`: OK — 14 assets, digest `a72c08e972ebf93a` (unchanged). `gym-v421`.

commit: PENDING-LEAD

---

# TEST-REPORT — Cell AE-Fix2 (v419 sequencing note: v420 ships here; v419 reserved for the parallel superset-drop session)

## v420 — N2 critic SHOULD-FIX: hand-desynced nextDir crashed boot

- **Baseline (v418, HEAD 64917f8):** 407 unit / typecheck clean / 486 e2e; precache **337,868 B** in this worktree (ceiling 337,920 B → ~52 B headroom; `node tools/check-sw-cache.js` OK, digest `176cf47de6e9b0da`).
- **Sequencing:** shipped as **gym-v420** from an isolated worktree so the parallel program-superset-drop session keeps **gym-v419** (its in-tree version reads gym-v418 and must bump on commit — see BACKLOG concurrency entry). CACHE-HASH recomputed over this worktree's committed tree only; the lead re-hashes the combined tree when both land.
- **Defect (verified in code + live probe):** `updateFoot` (`app.js:2021-2024`) dereferenced `snap.at` where `snap = stk.undo[0]` under a stored `nextDir:"undo"` with empty undo — `undefined` → TypeError at boot (`updateFoot()` is called at boot, `app.js:2622`). `snapNextDir` (`store.js:678`) honored stored `"undo"`/`"redo"` verbatim. Unreachable via shipped writers (`nextDirOf` invariant); hand-edited/tampered storage only.
- **Single-home decision:** the reader derivation (`snapNextDir`) — a stored direction naming an empty stack (other stack non-empty) re-derives to the live direction; agreeing/both-empty verbatim; invalid values derive as before (`undo.length ? "undo" : "redo"`). Writer `nextDirOf` untouched. The restore handler's existing fallback (`app.js:2512`, empty-undo→redo) derives identically, so button and handler now agree by construction. **No `updateFoot` guard added** — traced no-hole proof in BACKLOG (post-fix `nextDir` names a non-empty stack whenever either is non-empty; both-empty takes the hidden branch before the dereference).
- **Failing-first evidence (pre-fix, HEAD 64917f8 + tests only):**
  ```
  ✖ a desynced stored nextDir is re-derived from the stacks (N2 v420)
      AssertionError: stored undo with empty undo and a redo entry derives redo
        actual: 'undo'  expected: 'redo'        (test/store.test.js:879)
  ```
  e2e probe (seeded desynced wrapper pre-boot): `pageerror: Uncaught TypeError: Cannot read properties of undefined (reading 'at')`; button stuck at default `Undo last reset / restore`, `hidden:false` — the throw aborted `updateFoot` mid-render. The new e2e pin fails pre-fix at `toContainText("Redo snapshot restore")` (Received: `Undo last reset / restore`).
- **Pins:** 1 new unit (`test/store.test.js` N2 block — both desync mirrors, agreeing/both-empty verbatim, `"sideways"`/`42`/`null` derive as today) + 1 new e2e (`e2e/enhancements.spec.js` beside the N2 walks — desynced wrapper boots clean, button offers `Redo snapshot restore`, click restores, zero pageerrors).
- **Precache funding:** fix + comment +296 B overran the ~52 B headroom — funded by condensing 3 historical `store.js` comments (flat-namespace registration, merge whole-date counting, B6-03 bodyweight note; rules unchanged where they live, reasoning in BACKLOG) plus this cell's own comment: **337,910 B, headroom 10 B** (ceiling untouched). `app.js`/`program.js` untouched.
- **Gate after fix:**
  - `npm run check`: syntax + check-assets + check-ids + check-sw-cache OK; **408 unit pass / 0 fail** (407 baseline + 1 new; exit 0).
  - `npm run typecheck`: clean (exit 0).
  - Targeted: N2 neighborhood (`enhancements.spec.js` undo walks + B5-12 + new desync pin) — **4 passed**.
  - Full: `npm run e2e` — **487 passed / 0 failed** (486 baseline + 1 new; 46.3 s). Note: the first full run hit one unrelated timing flake (`partial.spec.js` v389 two-tab stale-adoption, assert at `:170`) under parallel load; it passed in isolation and the full re-run was clean — recorded honestly, not suppressed.
  - `node tools/check-sw-cache.js`: OK — 14 assets, digest `aea84a6e5c7feaed`. `gym-v420`.

commit: PENDING-LEAD

# TEST-REPORT — Cell AC (gym UI/UX loop, round 10 item 3)

## v414 — N3: SW-update surfacing (passive update bar)

- **Baseline (v413, HEAD 46aff94):** 395 unit / typecheck clean / 465 e2e; precache **175 B headroom** (337,745 B under the 337,920 B ceiling; `node tools/check-sw-cache.js` OK, digest `2fde4cc394e7e3ce`).
- **Harness design (stated before the test list):** registration is gated on `location.protocol.indexOf("http") === 0` (`app.js:2590` pre-fix) — file:// can never register, so the fake must satisfy the gate, not fight it. `e2e/sw.spec.js` already serves HTTP for B3-23, so the N3 block reuses that server and replaces `navigator.serviceWorker` via `page.addInitScript` (running before any app script — the `e2e/notify.spec.js` precedent): a boot `controller` (object or null per test), a capturable `controllerchange` listener, `register()` resolving to a fake registration (`waiting` null/object, `update()` resolving, `showNotification`/`getNotifications` resolving empty so the notify/push call sites' unguarded `.ready.then(...)` chains stay quiet), and `ready` resolving to the same reg. Reload proof: the init script increments a `sessionStorage` boot counter (`gym-boot-n`) on every boot — `location.reload()` runs init scripts again, so +1 after a click proves navigation and an unchanged count proves deferral, with no timing races. The busy-edit pin seeds the LIVE day's first lift (`p.cur + ":0"`), not a hardcoded `fri:0` — the harness clock is Sunday, so fri:0 never mounts (verified by probe: first lift = sun:0 Leg press).
- **Registration / gate / predicate verification (code-checked, not assumed):**
  - SW lifecycle `sw.js:13-23` (install→addAll→skipWaiting; activate→delete old→clients.claim) — new build controls immediately, running page keeps old JS until reload.
  - Grep-verified: NO `controllerchange`/`updatefound` listener existed anywhere pre-fix; `registration.update()` throttled on visibility return only (`app.js:1244-1258`).
  - Clean predicate: the storage handler's inline shape (`app.js:2545` pre-fix: `!saveDirty && !saveTimer && !editingValue && rest phase idle && editSet < 0 && modal.hidden && summary.hidden`) extracted verbatim into `pageIsClean()` and shared by both paths — the brief's "mirror, don't invent" followed by extraction.
  - `apply()` (`app.js:962`) confirmed as the rest-effect choke point — BUT it never fires on edit-close: `finishEdit()` (`app.js:1308-1320`) commits + renders without touching restctl. The discharge pin failed on exactly this (bar stayed lurking, no reload after Done). One `dischargeReload()` helper (pendingReload intent only — `apply()` must never auto-reload a merely-pending update) wired at `apply()`, the visibility handler, AND `finishEdit()` end. The predicate itself excludes `editSet >= 0`, so no discharge can fire mid-edit.
  - `#updateBar` is a separate element; `syncSaveBar` (owns `#saveBar` alone) never writes it. Print hide list (`style.css:756`) gains `#updateBar` beside `.savebar`. Bar buttons reuse `.bbact` (44 px via negative margins) inside the flex:none `.savebar` slot.
- **Failing-first evidence (pre-fix, HEAD 46aff94 + tests only):**
  ```
  ✘ a11y.spec.js › update bar is a polite status with 44px actions (N3 v414)
      TypeError: Cannot set properties of null (setting 'hidden')   ← #updateBar absent
  ✘ a11y.spec.js › print sheet hides the update bar (N3 v414)
      TypeError: Cannot set properties of null (setting 'hidden')   ← #updateBar absent
  ✘ sw.spec.js › N3 (v414): a controller swap … surfaces the update bar
      Expected: visible / element(s) not found                ← pre-fix: nothing surfaces
  ✘ sw.spec.js › N3: first install stays silent …
      Expected: 1 / Received: 0  (toHaveCount(1))               ← #updateBar absent
  ```
  (the remaining 4 N3 tests were serial-skipped after the first failure in file order — `mode:"serial"`; each fails on the same absent element when run individually, verified for the first-install pin.)
- **Post-fix:** all 8 new pins pass; targeted `sw.spec.js` (B3-23 region) + `a11y.spec.js` + `layoutguards.spec.js` + `dayfit.spec.js` = **70 passed**.
- **Precache funding:** feature + comments overran the 175 B headroom by ~2,811 B (340,731 B). Funded by condensing historical comments in the touched files (app.js ×18 blocks, style.css ×7 blocks + my own new comments trimmed; rules unchanged where they live, reasoning in their BACKLOG entries). Net precache **337,506 B, headroom 414 B** (ceiling untouched). `program.js` untouched.
- **Gate after fix:**
  - `npm run check`: syntax + check-assets + check-ids + check-sw-cache OK (digest `6a492342af5bc0e3`); **395 unit pass / 0 fail**.
  - `npm run typecheck`: clean (exit 0).
  - Targeted: `npx playwright test e2e/sw.spec.js e2e/a11y.spec.js e2e/layoutguards.spec.js e2e/dayfit.spec.js` — **70 passed**.
  - Full: `npm run e2e` — **473 passed / 0 failed** (465 baseline + 8 new).
  - `node tools/check-sw-cache.js`: OK — 14 assets, digest `6a492342af5bc0e3`. `gym-v414`.

commit: PENDING-LEAD

# TEST-REPORT — Cell AB (gym UI/UX loop, round 10 item 6)

## v413 — v383-window unstamped partials backfilled at adoption

- **Baseline (v412, HEAD a089d1b):** 390 unit / typecheck clean / 465 e2e; precache **85 B headroom** (337,835 B under the 337,920 B ceiling; `node tools/check-sw-cache.js` OK, digest `88581f6ddc1e5843`).
- **Defect (lead-verified, re-verified in code):** v383 (Dec 9) banked partials with no stamp; v386 stamps at bank time and excludes `isPartialEntry` from progression. Window entries (2026-12-09…2026-12-12) below target therefore read complete everywhere: `app.js:106 progressionEntry` (suggestion/Plan/sparkline/PR-hint), `stats.js:417 personalRecords`, `:478 topMovers`, `:282 weekStatus` completed counts.
- **Safety verifications before building (each traced, no STOP triggered):**
  - *s-stability:* `git diff 8d4ef4f HEAD -- program.js` — exactly one `s`-bearing change: v385 retired `fri-cable-lat` (s:3) for `fri-machine-lat` (s:3). Every lift's `s` at HEAD = its value on Dec 9 (verified `git show 8d4ef4f:program.js` vs HEAD: all s:3 except `mon-hip-abduction` s:2, present since v346). v386/v389 program diffs are comment-only. So within the window, count < s ⟺ partial.
  - *Deload stamp:* v383's `bankLift` stamped `deload:true` (`git show 8d4ef4f:app.js` — `if (deloadActive(payload)) entry.deload = true`), and every adoption path sanitizes through `sanitizeEntry` (literal-true coercion, `store.js:216`) before reconcile. In-window deload banks therefore always carry `deload:true` → the pass skips them entirely; no `deloadSets` mirroring needed.
  - *Choke point:* `reconcile` has exactly six app callers — boot (`app.js:2570`), backup replace (`:2074`), merge (`:2105`), snapshot-restore (`:2484`), storage reload (`:2522`), split toggle (`:2448`) — plus `mergePayload`'s normalize hands it sanitized data. Per-entry exId routing (`store.js:1136-1144`) re-homes entries before the pass; the pass additionally requires `en.exId === lift.id`, so dateless/exId-less or foreign entries under a live key stay untouched (pinned).
  - *Persistence:* boot runs `commit()` after reconcile (`app.js:2594` → `persistNow` → `Gym.save`), and every other adoption path commits too (`:2085`, `:2109`, `:2491`, `:2455`); `sanitizeEntry` keeps literal `true` (`store.js:217`), so the stamp is stored data thereafter — proven by the save/load pin, not re-derived each boot.
  - *Count rule:* mirrors `entrySets` exactly (`stats.js:70-71`): a non-empty `sets[]` wins; an empty/absent array falls back to `Math.max(0, Math.round(setsDone || 0))`. (Refinement of the brief's literal formula: `Array.isArray && length`, so `sets:[]` + `setsDone:1` stamps — the same number every reader synthesizes.)
- **Failing-first evidence (pre-fix, HEAD a089d1b + tests only — `node --test test/store.test.js`):**
  ```
  ✖ reconcile stamps Dec 9–12 below-target entries as partial (v413)
      AssertionError: window start, 1 of 3 sets — actual: undefined, expected: true
  ✖ reconcile window backfill spares deload / stamped / old: / edge entries (v413)
      AssertionError: control: unstamped in-window partial is stamped — actual: undefined, expected: true
  ✖ reconcile window backfill counts like entrySets and reads the lift's own s (v413)
      AssertionError: array length 2 < s 3 wins over setsDone 3 (entrySets rule) — actual: undefined, expected: true
  ✖ reconcile window backfill is idempotent and the stamp persists (v413)
      AssertionError: undefined == true
  ✖ an imported unstamped window partial is stamped on adoption (v413)
      AssertionError: imported pre-v386 bank is stamped at adoption — actual: undefined, expected: true
  ```
  145 pass / 5 fail in `test/store.test.js` pre-fix (all five new; every existing pin green).
- **Fix (`store.js`, inside `reconcile` after routing + dedupe):** iterate live keys only (`DAYS[d].ex[i]` → `d:i`), skip `old:` keys inherently; per entry require `exId` match, `deload !== true`, no own `partial` key, `validDate` + window string-compare, and count < lift's `s` → `partial = true`. No signature/coupling change (`reconcile` already receives `DAYS`); no sanitize/normalize change; `program.js` untouched; out-of-window/`sessionLog`/B6-02 untouched.
- **Precache funding:** the pass + comment overran the 85 B headroom by ~984 B (338,819 B). Funded by condensing 21 historical `store.js` comments (~1,160 B): `todayDay`, `validDay`, sanitize banner, salvage banner/case-A/`jsonStringEnd`/`primitiveEnd`/`arrayObjects`, `importRaw` B5-06, `latestHistory`, `ownToday`, `upsertHistory`, v386 `bankEntry`, per-lift-history banner, `bankSessionLifts`, `hasTodayEntry`/`removeTodayEntry`/`lastEntry`/`series`/`popHistory` JSDocs, session-lifecycle banner, `startSessionClock`, `finalizeSession`, `startSession`, `rollSession` first line, `hasData`, `backupAgeDays`/`backupDue`, v376 note, B3-17 note, `pauseSessionClock`, `importMerge` banner, reconcile banner — rules unchanged where they live, reasoning retained in their BACKLOG entries; this pass's own comment trimmed to 5 lines. Net precache **337,745 B, headroom 175 B** (ceiling untouched).
- **Gate after fix:**
  - `npm run check`: syntax + check-assets + check-ids + check-sw-cache OK; **395 unit pass / 0 fail** (390 baseline + 5 new v413 pins; exit 0).
  - `npm run typecheck`: clean (exit 0). `program.js` untouched.
  - Targeted e2e: `partial.spec.js + deload.spec.js + deloadfollow.spec.js + progress.spec.js` — **54 passed**.
  - Full: `npm run e2e` — **465 passed / 0 failed** (32.3 s; baseline 465, none added — pins are unit-level).
  - `node tools/check-sw-cache.js`: OK — 14 assets, digest `2fde4cc394e7e3ce`. `gym-v413`.

commit: PENDING-LEAD

---

# TEST-REPORT — Cell Y (gym UI/UX loop, survey round 9 F3)

## Docs-only — three stale figures corrected (no version bump, no CACHE-HASH change)

- **Baseline (v410, HEAD 51db0a0):** 387 unit / typecheck clean / 463 e2e; precache digest `c5b0179ef28e3ea2` (`node tools/check-sw-cache.js` OK). Docs are not precached assets — this cell touches `GLOSSARY.md`, `RESEARCH.md`, `BACKLOG.md`, `TEST-REPORT.md` only; `version.js` stays `gym-v410`.
- **Correction 1 — GLOSSARY.md:19-21 (Per-side set):** deleted "cable lateral raise" from the examples. Verified: `grep 'per: "side"' program.js` → exactly two lifts (`fri-bulgarian`, `program.js:27`; `sat-preacher-curl`, `:50`). `fri-machine-lat` (`program.js:38`) carries no `per:"side"` — pinned bilateral at `test/program.test.js:193` (`assert.ok(!lat.per)`) — and "Cable lateral raise" survives only as an alternate name in its `alts`. Definition sentence and the "About *set counting*, not load units" clarification preserved; examples now read "(Bulgarian split squat, preacher curl)".
- **Correction 2 — GLOSSARY.md:30-34 (Bodyweight lift):** removed "weighted dips and pull-ups" as the plain-bw exemplars. Verified: both real bw lifts are `assist:true` — `fri-weighted-dip` (`program.js:39`, `assist: true`, no `bw`) and `sun-pullups` (`program.js:66`, `bw: true, assist: true`) — and the assist branch wins valuation in both engines: `stats.js:115` (`eff = Math.max(0, bw - load)`, comment "N15: assistance counts as bodyweight minus help") and `program.js:285` (`isAssist ? bw - load : isBw ? bw + load : load`). Plain-bw valuation (`bw + load`) still exists in code (`stats.js:116`, `program.js:275-276` comment) but no current lift takes it (`bw:true` grep → only `sun-pullups`, which is also assist). New wording: "a plain bodyweight lift with added load (a belt/vest; today's program carries none, both bw lifts being assisted — see below)". The "one place Load is not per side" clarification kept (still true for plain bw); the adjacent Assisted-lift entry (`:36-38`) needed no change and now reads consistently with no duplication.
- **Correction 3 — RESEARCH.md:419 (4-day minutes):** `80/80/90/77` → `90/80/81/77` (Fri–Mon order) and week total `~327` → `~328` min. Verified live: `3day 105/98/100 / 4day 90/80/81/77` (`node -e` on `dayMins`) and pinned at `test/split.test.js:62-65` (fri 90 / sat 80 / sun 81 / mon 77). Root cause (git history): the sequence was correct when written at v346 (`9fb7418`; split test then pinned fri 80 / sun 90). v361 (`a683f03`, Dec 6) moved `sat-rear-delt` Upper B → Upper A and re-pinned fri 90 / sun 81 in the test but never updated the Nov 26 prose. Corrected in place with an inline Dec 13 note ("the Dec 6 crossover move re-pinned these from the v346 figures in the test, not in this prose") — per the v385 in-place-correction house pattern; no dated conclusions rewritten beyond the numbers. **Sweep (every 80-instance dispositioned):** `grep -E '80 min|80/80|90/80|81 min|303|327|105/98'` on RESEARCH.md → only line 419 (fixed). Line 563 "Day minutes verified unchanged (105 / 98 / 100; 4-day 90)" — still true (90 = Friday 4-day), left. Line 147 "~73.5 / 69 / 72 min" — an older dated rest-pass estimate from before the honest clock, historical, left. BACKLOG.md:779 (Nov 15) "Pull-ups are assisted … day totals do not move (Fri 105 / Sat 98 / Sun 100)" — accurate as written, left. DESIGN.md — no matching figures (grep clean).
- **Not changed (verified, declined):** RESEARCH.md:147 and :563 (above); GLOSSARY.md Tonnage/Load/Assisted entries (no stale claims found); the Nov 26 "Layout" bullet's lift names (dated design record — the Dec 6 move is already annotated in-line there).
- **Gate after fix (full re-run for the record; docs cannot break e2e, but the loop's rule is evidence over assumption):**
  - `npm run check`: syntax + check-assets + check-ids + check-sw-cache OK; **387 unit pass / 0 fail** (exit 0).
  - `npm run typecheck`: clean (exit 0).
  - `npm run e2e`: **463 passed / 0 failed** (31.1 s).
  - `node tools/check-sw-cache.js`: OK — 14 assets, digest `c5b0179ef28e3ea2` (unchanged). `gym-v410`.

commit: af575db (docs) — lead-verified: docs-only diff (GLOSSARY/RESEARCH/BACKLOG/TEST-REPORT), no app/version/hash change, gates re-run personally (387 unit / typecheck clean / 463 e2e).

---

# TEST-REPORT — Cell X (gym UI/UX loop, survey round 9 F2)

## v410 — the import boundary rounds count fields too

- **Baseline (v409, HEAD ccf0232):** 385 unit / typecheck clean / 463 e2e; precache **1,097 B headroom** (336,823 B under the 337,920 B ceiling; `node tools/check-sw-cache.js` OK, digest `225bd6b5e2bef05b`).
- **Defect (lead-verified, re-verified in code):** v406 rounded loads/reps/RIR at the sanitize boundary but deliberately skipped COUNT fields. `sanitizeRecord`'s `done`/`topHits` (`store.js:179-180`) and `sanitizeEntry`'s `setsDone` (`:214`) went through `clampCount` (returns the number unrounded, `store.js:100-103`), so an imported `done: 2.6` rendered `"Set 2.6 of 3"` (`app.js:652`, also `:958,1448`), `"2.6/24 sets"` in the day band (`:407`, via the `totalDone` accumulation at `:383`), fractional arithmetic in `renderSetLog` (`:628,651` `"· 2.6 extra"` class), and a fractional finish-summary count (`:1661,1678`); a fractional `topHits` polluted `progressScore` merge ties (`store.js:117`, `(r.topHits || 0)`); and `setsDone: 2.5` rendered `"2.5 sets"` in both Prev fallbacks (`app.js:494,505` — the sets-less branches that print `newest.setsDone`/`su.last.setsDone` raw). Every in-app writer stores integers: `s.done = s.sets.length` (`app.js:1496`), `topHits++` (`:1498`), `bankEntry`'s `setsDone: s.sets.length` (`store.js:756`).
- **Wider count sweep (verified in code, deliberately NOT changed):**
  - `entrySets` — **already correct** (r9 note confirmed): `Math.max(0, Math.round(e.setsDone || 0))` at synthesis (`stats.js:71`); the stored value now rounds at the same boundary anyway, so the two agree.
  - `durationSec` — rounds at write: `sessionElapsedSec` (`store.js:856`) and `finalizeSession` (`:868`) both `clampCount(Math.round(...))`. The sanitize clamp (`:253`) is unrounded, but the stored value reaches display only through `fmt()` (`program.js:182`, `Math.round`s) via `showSummary`'s `dur` (`app.js:1670,1677`). Not re-fixed.
  - `accSec` (`store.js:250`) — a fractional-second clock by design (`pauseSessionClock` adds ms/1000); every reader rounds (`sessionElapsedSec`, `fmt()`). Not a count; not re-fixed.
  - `idx` — whole-number gate (`store.js:299`); `t` — already `Math.round`s (`:152`); timestamps — not counts. Sweep of every `coerceNum`/`clampCount` field in `store.js` (grep): the three count sites were the **only** unrounded count fields reaching raw display/math.
- **Fix (mirrors v406, three lines, `store.js` only):** `Math.round(clampCount(...))` at `:179` (`done`, `DONE_MAX`), `:180` (`topHits`, `DONE_MAX`), `:214` (`setsDone`, `SETS_MAX`) — clamp-then-round, in-range rounding lands in-range. `clampCount` itself untouched (its remaining callers — `durationSec`, load/reps/rir paths — round at their sites); `own()` guards kept, so absent stays absent; `0.4 → 0` is a legal zero (metric 0, same as v406's reps), no special handling. All entry points funnel through `migrate → normalize → sanitize*` (`load`/`importRaw`/`importMerge`/`salvage`; session-log `lifts` records ride `sanitizeSession → sanitizeRecord`), one boundary.
- **Failing-first evidence (pre-fix, HEAD ccf0232 + tests only — `node --test test/store.test.js`):**
  ```
  ✖ migrate rounds fractional done/topHits/setsDone at the boundary (v410) (test/store.test.js:1545)
      AssertionError [ERR_ASSERTION]: done 2.6 → 3 (writers store s.sets.length)
          actual: 2.6, expected: 3
  ✖ migrate count rounding pins: halves, range edges, caps (v410) (test/store.test.js:1559)
      AssertionError [ERR_ASSERTION]: done 2.5 → 3 (halves round up, like reps)
          actual: 2.5, expected: 3
  ```
  140 pass / 2 fail in `test/store.test.js` pre-fix (both new; every existing pin green, including the v406 block's `"counts are untouched"` assertion on integer `done: 2`).
- **Existing-test updates: none.** Swept `test/` for fractional count fixtures (`grep -E '(done|topHits|setsDone|durationSec|accSec)\s*[:=]\s*-?[0-9]+\.[0-9]'` — zero matches): no fixture asserted verbatim fractional storage. The new pins carry `e2e/`-side nothing — the import/display specs were expected unchanged and the full run below confirms it.
- **Precache:** 336,823 → **336,966 B, headroom 1,097 → 954 B** (no funding needed; ceiling untouched). `program.js` untouched.
- **Gate after fix:**
  - `npm run check`: syntax + check-assets + check-ids + check-sw-cache OK; **387 unit pass / 0 fail** (385 baseline + 2 new v410 pins; exit 0).
  - `npm run typecheck`: clean (exit 0).
  - Targeted: none expected to change (import/display ride the full run) — full suite run directly, per the cell brief.
  - Full: `npm run e2e` — **463 passed / 0 failed** (34.6 s; baseline 463, none added or removed — the pins are unit-level).
  - `node tools/check-sw-cache.js`: OK — 14 assets, digest `c5b0179ef28e3ea2`. `gym-v410`.

commit: PENDING-LEAD

---

# TEST-REPORT — Cell W (gym UI/UX loop, survey round 9 F1)

## v409 — the split toggle clears the plan note

- **Baseline (v408, HEAD 8f2ffbe):** 385 unit / typecheck clean / 462 e2e; precache **1,112 B headroom** (336,808 B under the 337,920 B ceiling; `node tools/check-sw-cache.js` OK, digest `392492ab3780780a`).
- **Defect (verified in code):** `setSplit()` (`app.js:2440-2460`) ran `cancelPendingAdvance(); resetEdit(); clearUndo();` (`app.js:2445-2446`) but never cleared `planMsg`. Enumeration of every `planMsg = ""` clear site (grep-verified): `startFresh` (`:1217`), `doRestartLift` (`:1560`), `finishWorkout` (`:1701`), `switchDay` (`:1804`), backup-replace (`:2076`), merge (`:2101`), `doResetDay` (`:2379`), `doClearAll` (`:2385`), snapshot-restore (`:2481`), `reloadFromStorage` (`:2520`) — nine of ten in the byte-identical sibling line `resetEdit(); planMsg = ""; timerIdle("", "");`. `planMsg`'s sole writer is the Plan handler (`app.js:1634-1636`); the sole reader is the day-summary append (`app.js:400`, `if (planMsg && totalDone === 0)`). Repro: Plan on an empty 3-day Friday (note shown, `totalDone` 0) → Menu → toggle 4-day → the new day's summary still appended the 3-day note.
- **Fix (one statement, `app.js:2446`):** `planMsg = "";` joins the reset line: `resetEdit(); planMsg = ""; clearUndo();`, mirroring sibling placement exactly (same position relative to `resetEdit`, before the `payload.split = mode` mutation — ordering is inert either way since nothing between reads `planMsg`, but the siblings run it before their mutations). **No `timerIdle` added:** `setSplit` has none today; round 9 verified the split toggle mid-rest leaves sets intact via reconcile/rehome, so a live rest legitimately survives the toggle — idling it would change behavior and is out of scope. Only `planMsg`.
- **Typo fix (same commit, comment-only):** `app.js:676` — `/* ND-2: theediting row's name tracks its visible text */` → `the editing row's`. Zero behavior.
- **Failing-first evidence (pre-fix, HEAD 8f2ffbe + test only):**
  ```
  Error: the new day must not inherit the other split's plan note
  expect(locator).not.toContainText(expected) failed
  Locator: locator('#daySummary')
  Expected substring: not "Planned"
  Received string: "7 lifts · 21 sets · ~90 min · Planned · all keep"
  ```
  Pin **U165** (`e2e/features.spec.js:2550`, placed beside U161 — the `startFresh` planMsg-clear pin, which is the same shape): seed history on all 3-day Friday lifts → Plan → assert summary contains "Planned" → menu → `#split4Btn` → assert summary does **not** contain "Planned". (U162–U164 are taken in `a11y.spec.js`, so this is U165.)
- **Gate after fix:**
  - `npm run check`: syntax + check-assets + check-ids + check-sw-cache OK; **385 unit pass / 0 fail**.
  - `npm run typecheck`: clean (exit 0). `program.js` untouched.
  - Targeted: `e2e/features.spec.js e2e/split.spec.js` — **160 passed** (includes U165 + U161 + all split-toggle flow tests at both viewports).
  - Full: `npm run e2e` — **463 passed / 0 failed** (462 baseline + U165; 31.0 s).
  - `node tools/check-sw-cache.js`: OK — 14 assets, digest `225bd6b5e2bef05b`. `gym-v409`. Precache 336,808 → **336,823 B, headroom 1,112 → 1,097 B** (+15 B: `planMsg = "";` 14 B + the typo space 1 B; no funding needed).
- commit: PENDING-LEAD

# TEST-REPORT — Cell V (gym UI/UX loop, ND-2)

## v408 — assisted loads read as help to screen readers, not bare negatives

- **Baseline (v407, HEAD f73641f):** 385 unit / typecheck clean / 459 e2e; precache **10 B headroom** (337,910 B under the 337,920 B ceiling; `node tools/check-sw-cache.js` OK, digest `fdbcfaf4a3389263`).
- **Defect:** `assistLabel` (`app.js:584`) renders `"-45"`/`"BW"` and `assistWord` (`:585`) `"help 45 lb"`/`"bodyweight"`. The visual negative convention (N26) is deliberate and unchanged; the accessible layer never expanded it — SRs heard "minus 45" on six surfaces. Group A (focusable/role=button, no aria alternative): set-log rows (`role="button"`, name = content only), the load mid, the direct-edit input. Group B (static text): Prev line, Suggest line, rest-prep load. Group C already correct, untouched: `#exPres`, day rows, up-next/restNext, PR hint.

### Suffix scheme (one, everywhere)

- assist number > 0 → sr-only `" lb help"` after the number (spelled by `assistSr(load)`, `app.js:591`).
- 0 help → sr-only `" bodyweight"` (mirrors `assistWord`'s 0-branch).
- Visible glyphs byte-identical on every Group B surface (asserted in tests by stripping `.sr-only` spans — Chrome's `innerText` includes clipped text, so visible-glyph checks walk child nodes instead).

### Group A — aria-labels (must contain the visible text, v393)

1. **Set-log rows:** assist rows only (non-assist rows keep name = content, zero blast radius). Render: `aria-label="-45 × 6, help 45 lb, at 2 RIR"`; live patch in `updateLiftReadouts` keeps it in step while editing (stepper clicks previously left it stale). Attribute built with `esc(...).replace(/"/g, "&quot;")` — `esc()` escapes `&<>` only, and a bare `"` terminated the attribute in the first failing run (`Received: "\"-45"` with junk attributes `×="" 2="" 6,…`).
2. **Load mid:** both render painters (`updateLiftReadouts`, `renderLift`) replaced by one writer, `loadMid(e, s, wl)` — grep-verified the only `#loadVal` writer (typed edits + Apply funnel through `commit(); render()`; step held updates through `updateLiftReadouts`; rest-prep steppers never touch it). Assist (non-swapped): `"Load (lb) -45, help 45 lb"` / `"Load (lb) 0, bodyweight"` — contains the visible `Load (lb)` + `-45`. Every other row **removes** the attribute (the v353 "visible text is the name" pattern at `:1403`).
3. **Direct-edit input:** implemented **with zero plumbing** — `editValue` already branches on `valueEl.id` (v396); the assist state reads `ex()/curSt()` in scope there. Assisted non-swapped → `"Enter load (lb) — amount of help"`; otherwise v396 strings unchanged (the v396 a11y pin still passes on a plain lift).

### Group B — sr-only suffixes (esc'd innerHTML)

4. **Prev** (`renderPrev`): both branches converted `textContent → innerHTML`; the swap branch deliberately **stays `textContent`** (it interpolates `newest.swap`, a user-imported string — no assist semantics there, and the e2e swap pins at `alts.spec.js:302` / `features.spec.js:887` are DOM-text-exact anyway).
5. **Suggest** (`renderSuggest`): `loadNumSr()` = `esc(loadNum(...))` + suffix, on deload base + "try", stall reset, qualified-2 "try", and both "keep" branches (the last two converted `textContent → innerHTML`).
6. **Rest-prep** (`renderRestPrep`): assist rows paint `esc(prepLoad)` + suffix (`prepLoad === "BW"` → `" bodyweight"`); non-assist unchanged `textContent`.

### Escaping audit (perconverted site)

- **Provably-number/fixed values:** `loadLabel` output (sanitize-bounded number, or fixed glyph `BW`/`light`/`—`), `loadNum` output (same sources), `st.reps`, `su.last.reps/rir`, `newest.reps/setsDone`, `dl/stall.load/su.suggest` (program/store-derived numbers) — store.js clamps + rounds every one at the v406 boundary; in-app writers round too.
- **`fmtDate` output:** regex `^(\d{4})-(\d{2})-(\d{2})$` → static month word + integer day; `DAY_LABEL` is static program text. `esc()`'d anyway.
- **`prepLoad`:** built in `prep()` from `assistLabel/swLoadText/loadText` over bounded numbers; `esc()`'d, and the only markup is our own `.sr-only` span.
- **No user-controlled string** (lift names, swap alts) reaches any converted site — lift names never interpolate into Prev/Suggest at all. The one user-string site (Prev-swap `newest.swap`) was left on `textContent`. `program.js` untouched — `esc` was already exported (`program.js:184`).

### Failing-first evidence (pre-fix, HEAD f73641f labels)

New tests in `e2e/a11y.spec.js` (3), all failed on the defect itself (`npx playwright test e2e/a11y.spec.js -g "ND-2"`):

```
1) assisted set-log rows and load mid announce help, not bare negatives (ND-2)
    Error: expect(locator).toHaveAccessibleName(/help 45 lb/) failed
    Received string:  "1 -45 × 6 @2 RIR"

2) assisted suggest line carries sr-only help suffixes (ND-2)
    Error: base + try suffixes
    Expected: 2
    Received: 0

3) assisted rest-prep load carries…
    Error: expect(locator).toHaveCount(1) failed — locator('#restPrepLoad .sr-only')
    Expected: 1
    Received: 0
```

Findings during the loop (each fixed in-test or in-code, all recorded): `esc()` does not escape `"` — the first render attempt spilled the label into junk attributes (`aria-label=""-45"`, then `×="" 2="" 6,…`); `.replace(/"/g, "&quot;")` added. Chrome's `innerText` **includes** clipped `.sr-only` text — `not.toContainText("-45 lb")` style assertions can't prove visible-glyph identity, so the committed tests strip `.sr-only` spans by walking child nodes. The hold-repeater (400 ms + 70 ms ticks) makes stepper landing counts fluid under Playwright clicks — the live-patch assertion is relational (the row name must track whatever `#loadVal` shows) rather than an exact −45 landing, which is the honest contract. An early seed shape landed on the "keep" branch (not "hit top twice") — replaced with `sunday.spec.js:136`'s proven reps-8 shape. Also found: `sunday.spec.js:99`'s pin must flip (below).

### Existing-pin update

- `e2e/sunday.spec.js:99-101` (the v172 rest-prep pin): `toHaveText("-45")` → textContent exactly `"-45 lb help"` + visible-glyph check (children minus `.sr-only` === `"-45"`) + `.sr-only` text `" lb help"`. Reason: the sr-only suffix legitimately rides in `textContent`; the v172 guarantee — the *visible* card reads bare `-45`, never `-45 lb` — is preserved and now asserted exactly. No other existing pin broke (full-suite run below).

### Gate after fix

- `npm run check`: syntax + check-assets + check-ids + check-sw-cache OK; **385 unit pass / 0 fail**. (One JSDoc cast added for `el.parentNode` — typecheck clean.)
- `npm run typecheck`: clean (exit 0). `program.js` untouched.
- Targeted: `e2e/a11y.spec.js e2e/sunday.spec.js e2e/rest.spec.js e2e/alts.spec.js e2e/deload.spec.js e2e/deloadfollow.spec.js e2e/phase2.spec.js` — **111 passed**.
- Full: `npm run e2e` — **462 passed / 0 failed** (459 baseline + 3 new ND-2 tests; 31.6 s).
- `node tools/check-sw-cache.js`: OK — 14 assets, digest `392492ab3780780a`. `gym-v408`. Precache 337,910 → **336,808 B, headroom 10 → 1,112 B** (funded by condensing ~20 historical app.js comments — rules unchanged where they live, reasoning in their BACKLOG entries — plus one-liner trimming of this change's own comments; ceiling untouched).

commit: PENDING-LEAD

## v407 — a PR on a partials-flagged finish appends after the partials cue instead of vanishing

- **Baseline (v406, HEAD 8052f22):** 385 unit / typecheck clean / 458 e2e; precache **62 B headroom** (`node tools/check-sw-cache.js` OK, digest `8d024fd2c3a0f110`; 337,858 B under the 337,920 B ceiling — `test/size.test.js:54` asserts `< 330 * 1024`).
- **Defect (re-verified in code):** `restMsg` (`rest.js:90-95` pre-fix) returned only `"Add bottom-half partials to failure — then rest."` when `note === "partials"`, ignoring its `hint` param — so a PR set on the final set of a flagged lift (`app.js:1490-1495` sets `hintText` unconditionally, independent of the partials branch at `:1497`) never reached `#restMsg` (the aria-live rest surface, `index.html:39`). `#hint` is `display:none` under rest-quiet (`style.css:367`), and GO-advance cannot carry it either: the `advanceTo` handler runs `resetEdit()` (`app.js:962`), which clears `hintText` (`app.js:1741`) — a hint deferred to GO dies on advance. The hint path itself is live: `restctl.start` stores it (`restctl.js:152`) and calls `Rest.restMsg(note, sec, deps.exRest(), ctx.hint)` (`restctl.js:154`); read-coherence checked — `ctx.hint` is the same string set just before this `start` call (`app.js:1511` passes `hintText`, still intact because `resetEdit` ran before the PR was computed at `app.js:1484`... no: `hintText` is cleared at `:1484` and the PR set at `:1491`, `restNote` at `:1500`, `start` at `:1511` — so `ctx.hint` carried the PR string; only `restMsg`'s partials branch dropped it).
- **Fix (rest.js one branch):** the partials branch composes `"Add bottom-half partials to failure — then rest." + (hint ? " " + hint : "")`; the `+30s` prefix at `rest.js:94` wraps the composed string unchanged; non-partials paths byte-identical. `app.js` hint-setting flow and `restctl` untouched; `program.js` untouched.
- **Precedence rationale (as approved):** the partials cue is a time-sensitive instruction for the rest about to happen; the PR is information about the set just logged. Appending loses neither. Queue-at-GO rejected because GO-tap advance clears `hintText` via `resetEdit` (`app.js:962` → `:1741`).
- **Wrap check (390px):** `.tlabel span` is `display:block` with no `nowrap` (`style.css:290`); only `strong` carries `nowrap/ellipsis` (`:289`); `.tlabel` is `flex:1;min-width:0` (`:288`) inside the flex `.timer`. The longest hint `app.js:1491-1493` can build — `New PR — 1,000 lb × 12 (est. 1RM 1500)` — composes to ~99 chars beside the cue; it wraps rather than clips, and the e2e pins `scrollHeight <= innerHeight + 1` with the live timer at the suite's 390px width.
- **Failing-first evidence (pre-fix, HEAD 8052f22 + tests only):**
  ```
  ✖ restMsg picks the partials or stretch cue, prefixing only when lengthened (test/rest.test.js:49)
      AssertionError: 'Add bottom-half partials to failure — then rest.' == 'Add bottom-half partials to failure — then rest. New PR — 60 × 6'
        at TestContext.<anonymous> (test/rest.test.js:64:10)
  ```
  ```
  ✘  2 e2e/features.spec.js:82:1 › a PR on a partials finish shows beside the partials cue on the rest screen
      Error: expect(locator).toContainText(expected) failed
      Locator: locator('#restMsg')
      Expected substring: "New PR"
      Received string:    "+30s for 0–1 RIR · Add bottom-half partials to failure — then rest."
  ```
  **The old unit pin flipped intentionally:** `test/rest.test.js:61` asserted the discard (`// the in-rest cue wins`) — it encoded the bug. Rewritten to the append contract: `restMsg("partials", 120, 120, "New PR — 60 × 6")` → cue + `" New PR — 60 × 6"`; the lengthened variant (`restMsg("partials", 150, 120, …)`) keeps the `+30s for 0–1 RIR · ` prefix leading the composed string; empty-hint partials stays byte-identical. The unit total does not change (385 — pins rewritten in place, not added).
- **E2E seed note:** `fri:4` is Pec deck fly (`partial:1`, `program.js:29`, 3 sets, load 100) — idx 4, seated fifth in Friday's list (the existing partials tests use `fri:5` Leg extension). Final set at RIR 1 logging 100×8 beats the seeded `50×6` history best (metric 66.7 vs 100) and today's earlier sets only if they are seeded lighter: `app.js:1473-1475` folds today's banked sets into `prevBest`, so same-day 100×8 sets would suppress the PR entirely (the first post-fix seed did exactly that and read partials-only with an empty hint; corrected to 100×6).
- **Sites changed:** `rest.js` (one branch + two comment trims); `test/rest.test.js` (pin flip + new asserts, same test); `e2e/features.spec.js` (test `:57` title extended + new test `:85`). `app.js`, `restctl.js`, `program.js` untouched.
- **Precache:** 337,858 → 337,910 B, headroom 62 → **10 B** (funded by condensing the `restMsg` JSDoc header and this change's comments only; ceiling untouched; `test/size.test.js` `< 330 * 1024` still green).
- **Gate (post-fix):** `npm run check` — 385 unit, 0 fail (output pasted in the cell report); `npm run typecheck` — clean; `npm run e2e` — 459 passed (458 + 1 new ND-1 test), 0 failed; `node tools/check-sw-cache.js` — OK, digest `fdbcfaf4a3389263`. `gym-v407`.

---

# TEST-REPORT — Cell T (gym UI/UX loop, survey round 8 item T1-3)

## v406 — the import boundary rounds numeric fields like every in-app writer

- **Baseline (v405, HEAD b8b4f86):** 381 unit / typecheck clean / 458 e2e; precache **45 B headroom** (`node tools/check-sw-cache.js` OK, digest `b0f0f8a45239f5aa`; 337,875 B under the 337,920 B ceiling — `test/size.test.js` asserts `< 330 * 1024`).
- **Defect (re-verified in code):** the store sanitizes (clamps) but never ROUNDS numeric fields at the import/load boundary. `sanitizeSets` (`store.js:139-158` pre-fix), `sanitizeRecord` (`:171-203`), `sanitizeEntry` (`:205-237`) coerce + clamp `load`/`reps`/`rir`/`swapLoad` and store the result verbatim, so a backup carrying `load: 72.50000000001, reps: 6.5, rir: 1.5` survives sanitize and renders raw everywhere the stored value is read (`app.js` setlog/day rows/suggest, `stats.js` tonnage/PR math). Every in-app writer rounds before storing, so this is import-only reachability — but a hand-edited/foreign backup's fractional reps/RIR also flow unrounded into tonnage/PR math.
- **Writer-by-writer rules (each verified against its writer):**
  - `load`/`swapLoad` → **2 decimal places** — stepper `Math.round((wl + dir*step)*100)/100` (`app.js:1319`), typed `Gym.round2(typed)` (`app.js:1395`), program `round2(n) = Math.round(n*100)/100` (`program.js:186`, exported). Store-side `Gym.round2` does **not exist** (`store.js` exports no `round2` — grep clean; `app.js:1395`'s `Gym.*` is program.js's flat-namespace export, loaded before store.js per `index.html:238-239`). Fix adds an unexported local `round2` in `store.js` (after `clampCount`, `:106`), byte-identical to program's.
  - `reps` → **integer `Math.round`** — typed `clampReps(Math.round(v))` (`app.js:1400`); stepper adds integer `d` to a stored integer (`app.js:1329`); program-side reps are integers (`Math.round(e.r/2)`). No in-app path stores fractional reps.
  - `rir` → **integer `Math.round`** — buttons write `rv` ∈ 0–4 (`app.js:1253-1259`); no fractional RIR writer exists (typed `.vin` exists only for load/reps, `app.js:1404`). Display already truncates (`rirText` `rir | 0`, `app.js:1251`); stored rounds so math agrees with display.
  - `lastRir` — **included** (integer): it is `s.rir` copied at log time (`app.js:1481`), compared against integer targets (`app.js:1497,1501`); same coercion point as `rir` (`store.js:182`). `t` (per-set timestamps) already `Math.round`s (`store.js:153`) — untouched.
  - `done`/`topHits`/`setsDone`/`durationSec` — **not rounded**: genuine counts/seconds; `durationSec`/`sessionElapsedSec` already round at write (`store.js:855,867`), and `entrySets` already `Math.round`s `setsDone` when synthesizing (`stats.js:71`). Counts stay counts.
  - `bodyweight` — **included, 1dp**: decision — the writer rounds 1dp (`saveBw`: `v = Math.round(v*10)/10`, `app.js:2394`; field is one-decimal step input), but `normalize` (`store.js:302`) validates range only, so an imported `165.567` displays verbatim in `#bwInput` (`app.js:2404`). The same 2dp-style rule clearly applies, at the writer's own 1dp grain. Range check unchanged (66–700 gate in `saveBw`, 0<w≤700 fallback 165 in `normalize`).
  - `bwKg` (banked bodyweight on an entry) — **included, 2dp like a load**: it is a copy of `p.bodyweight` at bank time (`store.js:766`) and feeds the metric (`resolveBodyweight`, `stats.js:95`). `migrateV3`'s kg→lb conversion already rounds 1dp (`store.js:359,366`); 2dp at the sanitize boundary is a lossless superset of that grain and matches the load rule. Range gate unchanged (0<w≤700 else delete, `store.js:221-224`).
- **Order: clamp-then-round.** Bounds are enforced first, then rounding is applied to the in-range value. In-range rounding can never cross a bound except the top edge (`1999.999 → 2000`), which is the bound itself; the integer ceilings likewise (`999.6 → clamp 999 → 999`; `4.6 → 4`). Round-then-clamp lands identically on every checked case; clamp-then-round reuses the existing per-field lines with one wrapper and keeps `clampCount` as the single bound authority.
- **Sites changed (all in `store.js`, all clamp-then-round, existing keys only — absent stays absent; `done`/`topHits`/`setsDone` untouched):** `sanitizeSets` load/reps/rir (`:147-149`); `sanitizeRecord` load/swapLoad/reps/rir (`:176-179`); `swapLoads` map values (`:194`, previously capped at `SET_LOAD_MAX` unrounded); `sanitizeEntry` load/reps/rir (`:212-214`) + `bwKg` (`:221-224`); `normalize` bodyweight (`:302`); `sanitizeRecord` lastRir (`:182`). Sweep: `grep` across `store.js` for every `coerceNum`/`clampCount` field — `accSec` (session clock, `Math.min` path `:250`), `durationSec` (`:253`, write-side rounded), `idx` (whole-number gate `:299`), `startedAt`/`endedAt`/`runningSince` timestamps — none carry display/math fractions; left as-is. `mergePayload`'s bodyweight adoption (`:1037`) flows through `normalize` (`:1049`), so merged backups round at the same boundary; `load()`/`importRaw`/`importMerge`/`prepareMerge`/`salvage*` all funnel through `migrate → normalize → sanitize*`.
- **0-rep sets:** `reps: 0.4 → 0` is a legal stored zero — `clampCount` floor is 0, and a 0-rep set's metric/tonnage is 0 (`entryVolume` multiplies; `entrySets` synthesizes `{reps: e.reps || 0}`). No reader divides by reps. Pinned in the boundary test rather than assumed.
- **Failing-first evidence (pre-fix, HEAD b8b4f86 + tests only):**
  ```
  ✖ migrate rounds fractional set load/reps/rir at the import boundary (v406) (test/store.test.js:1465)
      AssertionError: actual: { load: 72.50000000001, reps: 6.5, rir: 1.5 }, expected: { load: 72.5, reps: 7, rir: 2 }
  ✖ migrate boundary rounding pins: clean 2dp halves, range edges, absent stays absent (v406) (test/store.test.js:1489)
      AssertionError: 72.567 → 72.57 (2dp) — actual: 72.567
  ✖ migrate rounds bodyweight to one decimal and bwKg to two at the boundary (v406) (test/store.test.js:1517)
      AssertionError: bodyweight rounds 1dp like saveBw (app.js:2394) — actual: 165.56, expected: 165.6
  ✖ load() rounds a stored fractional payload at the same boundary (v406) (test/store.test.js:1527)
      AssertionError: 72.567 == 72.57 — actual: 72.567
  ```
  136 pass / 4 fail in `test/store.test.js` pre-fix (all four new; every existing pin green).
- **Existing-test updates: none.** Swept `test/store.test.js` for fractional fixtures: `122.5` (1dp, kept by 2dp rounding), `165.3` (migrateV2 conversion output, 1dp), `idx: 1.5` (whole-number gate, untouched). No fixture asserted verbatim storage of a >2dp load or fractional reps/rir.
- **Funding:** the change as first written (+569 B net incl. comments, precache 338,444 B) overran the 337,920 B ceiling by 524 B. Funded by condensing historical comments in `store.js` only (file-header trailing rule, `todayDay` split note, `validDate` JSDoc, `unsafeKey` phantom-key note, `progressScore` trailing spaces, `reconcile` N20 record + per-entry routing notes) plus trimming this change's own new comments to the rule statements — rule text unchanged wherever it lives, reasoning preserved in the BACKLOG entries that introduced each. Ceiling untouched, `program.js` untouched.
- **Precache:** 337,875 → 337,858 B; headroom 45 → **62 B** under the 330 KiB ceiling (`test/size.test.js:54`).
- **Gate after fix:**
  - `npm run check`: **385 unit pass / 0 fail** (381 baseline + 4 new v406 pins), syntax + check-assets + check-ids + check-sw-cache OK.
  - `npm run typecheck`: clean (exit 0).
  - Targeted: `npx playwright test e2e/features.spec.js e2e/enhancements.spec.js e2e/bodyweight.spec.js e2e/alts.spec.js` (import/merge/display specs — grep for `importRaw`, `loadVal`, `setlog`) — **177 passed** (15.6 s).
  - Full: `npm run e2e` — **458 passed / 0 failed** (32.7 s; baseline 458, none added or removed — the pins are unit-level).
  - `node tools/check-sw-cache.js`: OK — 14 assets, digest `8d024fd2c3a0f110`. `gym-v406`.

commit: PENDING-LEAD

## v405 — the finish summary's PR count is session-scoped, not date-scoped

- **Baseline (v404, HEAD ab38ef1):** 380 unit / typecheck clean / 457 e2e; precache **434 B headroom** (`node tools/check-sw-cache.js` OK, digest `00e8c2c4aeeaf31b`).
- **Defect (re-verified in code):** `showSummary` counted PRs by best-set date (`app.js:1652` pre-fix: `.filter(p => p.date === sessionDay)`), and `personalRecords` (`stats.js:425,429`) returned no `sid` — the best record captured only load/reps/date. A second same-day session that set no PR therefore showed "1 new PR" for the morning session's same-day best. Everything else on the summary (sets/vol from live `st()` state, duration from the finishing session's `entry`, `app.js:1642-1653`) was session-scoped; the PR count alone was date-scoped. The v365 sid stamp (`store.js:769`, `entry.sid = p.active.id` at bank time) exists precisely for this same-day distinction.
- **Sid-source proof (`entry.id`, not a re-read of `payload.active.id`):** `finalizeSession` (`store.js:858-888`) never mints a new id — it constructs the log `entry` with `id: a.id` (`store.js:876`, `a = p.active` at `:860`) and mutates only `a.endedAt`/`a.status` on the still-current `p.active` (`:886`). `finishWorkout` calls `Gym.finalizeSession(payload)` then `commit(); render(); syncClock(); showSummary(entry)` (`app.js:1691-1694`) — nothing between finalize and showSummary replaces `payload.active` (render/syncClock read it; they do not reassign it). So `entry.id === payload.active.id` at summary time; `entry` is used anyway because it is already showSummary's duration source and is provably the finishing session even if a future finalize started rotating ids. A new id is minted only by `emptySession`/`startSession` (`store.js:80-85`, `:890-900`, `uid("ses")`), i.e. by `startFresh`/roll — never by finalize. **Roll path:** `rollSession` (`store.js:904-914`) banks the stale session under its OLD sid via the shared `bankSessionLifts` and then `startSession`s a fresh one; `showSummary` has exactly one call site (`finishWorkout`, `app.js:1694`; grep confirms no other caller), so no summary is ever shown for a rolled session under a mismatched id.
- **personalRecords consumer audit (additive `sid` field):** exactly two production consumers. (1) `showSummary` (`app.js:1652`) — the fixed site. (2) `progressSnapshot` (`stats.js:529`: `pr: personalRecords(payload, DAYS, metric)[0] || null`) → Progress PR card (`app.js:886-890`: reads `pr.name`, `pr.bw`, `pr.assist`, `pr.load`, `pr.metric`, `pr.reps` only) — a new inert key cannot break it. Unit tests read individual fields (`prs[0].load/.metric/.date/.name`); **no `deepStrictEqual`/`toEqual` shape pin exists** in `test/` (grep clean), so no pin updates were needed. `personalRecords`' exclusion rules (swap/deload/partial at `stats.js:417`) untouched — what counts as a PR is unchanged.
- **Fix:** Part 1 — `stats.js:425` `best` gains `sid: e.sid` (the ENTRY's v365 stamp; `undefined` for legacy unsigned entries) and `:429` pushes `sid: best.sid`; the JSDoc `@returns` gains `sid:(string|undefined)`. Part 2 — `app.js:1650-1657`: `var finishSid = entry ? entry.id : (payload.active && payload.active.id);` and the filter becomes `p.sid ? p.sid === finishSid : p.date === sessionDay` — signed bests match exactly on the finishing session's sid (date implicit: an entry's sid only ever stamps its own session date, `store.js:769` + `sessionDate`), unsigned legacy bests keep the pre-v405 date fallback verbatim. `progressMetric`/`DAYS` args unchanged.
- **Failing-first evidence (pre-fix, HEAD ab38ef1 + tests only):**
  ```
  ✖ personalRecords carries the best entry's sid; unsigned bests carry none (v405) (test/stats.test.js:137)
      AssertionError [ERR_ASSERTION]: the PR carries the sid of the session that set it
          actual: undefined, expected: 'ses_a'
  ```
  ```
  ✘ e2e/features.spec.js:2297 › second same-day session's summary shows no PR it did not set (v405)
      Error: expect(locator).toHaveText(expected) failed
      Locator: locator('#sumPrs')  Expected: "—"  Received: "1 new"  Timeout: 20000ms
  ```
  Unit fixture: `fri:0` with two same-date entries (sid `ses_a` at 100×6 best overall, sid `ses_b` at 90×6) → best carries `sid: "ses_a"`; a lone unsigned entry's best carries `sid: undefined`. E2e fixture follows U99's proven shape (`features.spec.js:2273`): every lift owns a stronger 2000-01-01 past best except fri:0, whose only history is today's — the morning session finishes and the summary pins `1 new`; pill ×2 (`#sessBtn` arm + confirm → `startFresh`, `app.js:1198-1203`) mints a fresh sid (asserted ≠ `ses_a` in storage before proceeding); the evening logs one non-PR set through the real UI (`.liftrow` → Set Done → skip rest → Back → Finish, the `partial.spec.js:22-29` chain) and finishes partial — post-fix `#sumPrs` reads `—`. (First e2e draft hung at the Finish click — rest-quiet hides day view; the partial.spec chain above is the proven route back. One-time harness fix, not a product issue.)
- **Post-fix:** both pins pass; U99 still passes (its seeded same-day hist entry is unsigned → date fallback preserves `1 new`). **No historical comment condensing was needed** — the change as first written overran the ceiling by 138 B (337,486 + 572 B of code/comments vs 434 B headroom); trimming this change's own two new comments (the rule statements stayed; only the prose around them shrank) brought it to +389 B net. Ceiling untouched, `program.js` untouched (empty diff).
- **Precache:** 337,486 → 337,875 B; headroom 434 → **45 B** under the 330 KiB ceiling (`test/size.test.js:54`).
- **Gate after fix:**
  - `npm run check`: **381 unit pass / 0 fail** (380 baseline + 1 new), syntax + check-assets + check-ids + check-sw-cache OK.
  - `npm run typecheck`: clean (exit 0).
  - Targeted: summary/PR neighborhoods — **61 passed** (`features`/`journeys`/`progress`/`enhancements` × `-g "summary|PR|journey|tonnage|midnight|partial"`, incl. both midnight journeys pinning `#sumPrs` "8 new" post-fix).
  - Full: `npm run e2e` — **458 passed / 0 failed** (457 baseline + 1 new; 31.1 s).
  - `node tools/check-sw-cache.js`: OK — 14 assets, digest `b0f0f8a45239f5aa`. `gym-v405`.

---

# TEST-REPORT — Cell R (gym UI/UX loop, survey round 8 item T1-1)

## v404 — restarting a lift says when there is no undo copy

- **Baseline (v403, HEAD c616b1b):** 380 unit / typecheck clean / 455 e2e; precache **545 B headroom** (`node tools/check-sw-cache.js` OK, digest `a31ad40fdcf11508`).
- **Defect (re-verified in code):** `doRestartLift()` (`app.js:1543-1545`) called `Gym.snapshot(payload, "pre-restart-lift")` and ignored its return — the only one of six snapshot-write sites that does. The other five capture the bool and surface it via `saveResult(snapOk)` (`app.js:2047`), which appends ` (no undo copy — storage full)` on failure: restore (`app.js:2060`), merge (`app.js:2087`), reset-day (`app.js:2368`), clear-all (`app.js:2374`), snapshot-restore (`app.js:2471`). On a quota failure restart-lift therefore cleared the sets with no undo copy and no signal. (Cell M left this exact nit noted out of scope in the v399 BACKLOG entry; survey round 8 T1-1 is it.)
- **Channel verification (why `#hint`, not `setMsg`):** siblings speak through `setMsg` into `#modalMsg` inside the menu modal — hidden in lift view. The lift view's own channel is `#hint` (`index.html:149`, `aria-live="polite"`), painted by `renderLift` from the module vars `hintText`/`hintGood` (`app.js:818-819`). Reachability: `#resetLiftBtn` (`index.html:120`) exists only inside `#liftView` (`#liftView` is `display:none` outside lift view, `app.js:294`; `.sethead` is also `display:none` under rest-quiet, `style.css:362`, with `#hint` hidden by the same rule at `:367`) — there is no day-view instance, so no save-bar fallback is needed and none was built. The one mid-rest path (Cell M's peek → set-row tap → Restart) runs with rest-quiet lifted by `startEdit` (`editSet >= 0` clears the quiet, `app.js:983-985`) and the trio then idles the rest anyway (`app.js:986`'s `syncRestQuiet` re-evaluates with the idle phase), so the hint paints in that chain too.
- **Ordering verification:** `doRestartLift` opens with `resetEdit(); planMsg = ""; timerIdle("", "")` (`app.js:1544`). `resetEdit` clears `hintText`/`hintGood` (`app.js:1737`); `timerIdle`'s `apply()` (`app.js:1067`) never touches `hintText` (its idle paint only re-evaluates rest-quiet and rest-label text). So the failure branch sets `hintText` **after** both clears (right after `Gym.resetLift`) and **before** `commit(); render()`, letting `renderLift` paint it. On success the branch does not run — `hintText` stays `""` (set by `resetEdit`), zero behavior change on the happy path.
- **Fix (`app.js`, 2 statements):** `var snapOk = Gym.snapshot(payload, "pre-restart-lift");` (was a bare call) + `if (!snapOk) { hintText = "Sets cleared (no undo copy — storage full)"; hintGood = false; }` after `Gym.resetLift(...)`. The exact house suffix from `saveResult` (`app.js:2047`) is embedded verbatim after a complete honest sentence; no success message added (failure-only surfacing, per lead scope). `snapshot()` itself (`store.js:650-652`) and the other five sites are untouched.
- **Failing-first evidence (pre-fix, HEAD c616b1b + tests only), `npx playwright test e2e/features.spec.js -g "v404"`:**
  ```
  ✘ restarting a lift with a failed snapshot write says so (v404)
      Error: the lift restarts, but the lost undo copy must be said in the lift view
      expect(locator).toContainText(" (no undo copy — storage full)") failed
      Locator: 'gid=hint'  Expected substring: "(no undo copy — storage full)"  Received string: ""
  ✓ a successful restart shows no storage-full hint (v404)
  ```
  Harness shape: the key-scoped `Storage.prototype.setItem` stub from `pass3.spec.js:252` (throws only for keys containing `-snapshot`) — the main payload write and `commit()` still land, so the save bar stays quiet and cannot mask or substitute for the hint; the discriminating observable is `#hint` content plus the absent `gym-tool-v2-snapshot` key. Post-fix: **13 passed** in the restart neighborhood (`-g "restart"`, incl. Cell M's `features.spec.js:189` mid-rest pin and U115/U87 focus pins).
- **Precache:** 337,375 → 337,486 B (+111 B: the capture + hint line, version bump); headroom 545 → **434 B** under the 330 KiB ceiling (`test/size.test.js:54`) — no comment condensing needed, ceiling untouched, `program.js` untouched (empty diff).
- **Gate after fix:**
  - `npm run check`: **380 unit pass / 0 fail**, syntax + check-assets + check-ids + check-sw-cache OK.
  - `npm run typecheck`: clean (exit 0).
  - Targeted: restart neighborhood — **13 passed**; `pass3`+`notify`+`progress` snapshot/undo neighborhood — **56 passed**.
  - Full: `npm run e2e` — **457 passed / 0 failed** (455 baseline + 2 new; 33.8 s).
  - `node tools/check-sw-cache.js`: OK — 14 assets, digest `00e8c2c4aeeaf31b`. `gym-v404`.

---

# TEST-REPORT — Cell Q (gym UI/UX loop, survey round 7 item T1-3)

## v403 — the print sheet re-renders the day on `beforeprint`, so it never prints boot rows

- **Baseline (v402, HEAD 9b51370):** 380 unit / typecheck clean / 452 e2e; precache **1,061 B headroom** (`node tools/check-sw-cache.js` OK, digest `78635d5430062e9c`).
- **Defect (re-verified in code):** `render()` (`app.js:901-909`) paints only the current view (`day` → `renderDay()`, `progress` → `renderProgress()`, else `renderLift()`). The print CSS resurrects `#dayView` unconditionally (`style.css:757-758`: `.view{display:none!important}` + `#dayView{display:flex!important}`). So the forced day sheet can be STALE: boot → open a lift → log/step sets (persisted via `commit()`, `app.js:230`) → print without returning to day view → the sheet shows boot-time rows (old loads, no ✓ marks), because `#dayView`'s DOM was last rendered at boot (or whenever day view last showed). Same staleness from Progress view. Data on screen ≠ data on paper — the printed sheet lied.
- **Render-structure verification:** `renderDay()` is the day-specific renderer (`app.js:380` pre-fix / `:387` post-fix); it reads live state via `st(cur, i)` (`app.js:43`) and `workingLoad(s)` (`app.js:434`), so a fresh call paints truth. Calling `render()` on `beforeprint` would NOT fix it: while a lift is open it dispatches to `renderLift()` and never touches `#dayView`. (Verified empirically in the failing-first tests: the boot rows persist across the whole lift-view flow pre-fix.) `applyVisibility()` (`app.js:288-297`) toggles `dayView.style.display` by view — but the print sheet overrides with `!important`, and `renderDay()` does not call `applyVisibility`, so the print display is unaffected. **`afterprint`: nothing to restore** — the print CSS is media-scoped and the refresh is idempotent DOM; no state changes persist.
- **Focus-disturbance reasoning:** `renderDay()` rebuilds only `#dayView` internals (day rows, week tabs, summary text) and never touches the lift or progress views, so a focused element in the open lift/progress view cannot be disturbed. A focused day row/tab (focusable inside `#dayView`, e.g. `.liftrow[tabindex="0"]`, `app.js:440`) can exist only while day view is shown — where re-rendering is a refresh, and `beforeprint` fires while the print dialog is opening anyway. U164 pins this: `#doneBtn` focused in the lift view → dispatch `beforeprint` → still focused, still logs its set.
- **Fix (`app.js`, 8 lines incl. comment):** `window.addEventListener("beforeprint", function () { renderDay(); });` immediately above `renderDay` (post-fix `:387`). Placement: it sits between `renderDayWeek` and `renderDay`, inside the same IIFE, so `renderDay` is in scope (function declaration, hoisted). No other listener exists for `beforeprint`/`afterprint` (grep clean pre-fix). Alternatives considered and declined: rendering the day on every `commit()` (wasteful, out of scope); CSS-only (impossible — the staleness is DOM content, not styling). `beforeprint` is the standard hook and fires synchronously before the sheet renders, so a synchronous DOM rebuild is what the browser prints.
- **Failing-first evidence (pre-fix, HEAD 9b51370 + tests only), `npx playwright test e2e/a11y.spec.js -g "U162|U163|U164"`:**
  ```
  ✘ print sheet shows the current working load, not the boot rows (U162)
      Expected substring: "Load 75"  Received string: "3×6 · Load 60 · 3:00 rest"  (boot rows)
  ✘ print sheet shows a completed lift's ✓ after finishing it in the lift view (U163)
      Expected: "✓"  Received: ""  (boot rows, pre-fix)
  ✓ beforeprint in normal flow keeps the lift view and its focus (U164) — regression pin, passes pre/post by design
  ```
  Fixture notes (each re-verified against the source, not assumed): the row meta is `"Load <n>"` with no trailing `lb` (`app.js:438`); two `hitTop` history entries at 70 lb are needed for `qualified === 2` so `#applyLoad` (not `#applyBtn`) actually shows (`app.js:538-541`); the `#loadVal` readout is the bare number (`"75"`, `app.js:638`), not `"75 lb"`. U163's chain: log a set → rest → peek open (keyboard Enter on `#detailsBtn`, re-focused/retried — the 200 ms rest tick blurs timerBar focus on phase changes, `app.js:983-984`) → tap the set row into edit (lifts rest-quiet, `app.js:1274-1282`) → End rest → hide peek (commits the edit) → log the next set; after set 3 the lift is complete (`#goNextBtn` unhidden) and `#dayView` has never been shown since boot. Playwright's `page.emulateMedia({ media: "print" })` does NOT fire `beforeprint` (verified: no listener fired pre-fix), hence the manual `window.dispatchEvent(new Event("beforeprint"))`, which exercises an `addEventListener` handler faithfully. Assertions are on DOM content (`liftmeta`/`liftstatus` text, `done` class) — the defect is content staleness, not pixels.
- **Post-fix:** `npx playwright test e2e/a11y.spec.js -g "U162|U163|U164"` — **3 passed**. Print neighborhood (`-g "print|U138|U140|U146|U148|U149"`) — **9 passed** (all six pre-existing print pins still green).
- **Precache:** 336,859 → 337,375 B (+516 B: the listener + comment, version bump); headroom 1,061 → **545 B** — fits under the 330 KB ceiling, no comment condensing needed, ceiling untouched, `program.js` untouched (empty diff).
- **Gate after fix:**
  - `npm run check`: **380 unit pass / 0 fail**, syntax + check-assets + check-ids + check-sw-cache OK.
  - `npm run typecheck`: clean (exit 0).
  - Targeted: U162/U163/U164 — **3 passed**; print neighborhood — **9 passed**.
  - Full: `npm run e2e` — **455 passed / 0 failed** (452 baseline + 3 new; 33.3 s).
  - `node tools/check-sw-cache.js`: OK — 14 assets, digest `a31ad40fdcf11508`. `gym-v403`.

---

# TEST-REPORT — Cell P (gym UI/UX loop, survey round 7 item T1-2)

## v402 — the finished-pill restart abandons a set edit and a stale plan note

- **Baseline (v401, HEAD 5dca9f3):** 380 unit / typecheck clean / 449 e2e; precache **1,111 B headroom** (`node tools/check-sw-cache.js` OK, digest `753851996fc029fb`).
- **Defect (re-verified in code):** `startFresh()` (`app.js:1190-1194`) replaced the whole session via `Gym.startSession(payload, ...)` (`store.js:890`, which zeroes every lift's done/sets and swaps in `emptySession`) with **none** of the sequence every other session-replacing path runs. Verified siblings: `doResetDay`/`doClearAll` (`app.js:2358`/`2364`, before their snapshots), `doRestartLift` (`app.js:1535`, before its snapshot), replace (`app.js:2050`, before snapshot+swap), merge (`app.js:2075`, before merge+snapshot), snapshot-restore (`app.js:2461`, before snapshot+swap), `reloadFromStorage` (`app.js:2502`, at entry) — all byte-identical `resetEdit(); planMsg = ""; timerIdle("", "");`. `finishWorkout` (`app.js:1674-1676`) runs the same trio split around its day-switch (`resetEdit(); planMsg = "";` then `timerIdle("", "Workout complete — nice work.")` before `finalizeSession`). `startFresh` was the only session-replacing path with no trio at all.
- **Consequence 1 — reachable (pinned U159):** finish → open a lift → tap a set row to edit (`startEdit` has no complete-status guard, `app.js:1273-1282`; `#doneBtn` reads "Done editing" when `editSet >= 0`, `app.js:784`) → pill ×2 → fresh session with `editSet` still ≥ 0: `#doneBtn` reads "Done editing" on a lift with no sets; one dead tap on it (`finishEdit` → `applySetEdit`'s missing-set branch, `app.js:1263-1266`) recovers. The header (pill included) stays up in the lift view after finish (`applyVisibility`, `app.js:288-297` — only a *resting* peek hides it), so the chain is real.
- **Consequence 2 — REFUTED as specified (pinned as its correction, U160):** "log an extra set after finishing → pill-restart → stale rest keeps counting" cannot fire. `doneBtn` on a complete session with `sInt` null calls `startSessionTimer()` (`app.js:1506`), which replaces the finished session with a NEW `emptySession` at `app.js:1174` and starts the clock — from then on `sessBtn.onclick` (`app.js:1195-1197`) takes the `sInt` pause branch and never reaches the `complete` two-tap arm, so `startFresh` is unreachable with that rest running. Verified empirically: after finish → extra set, taps pause/resume the clock, the active id is the replacement session (not `ses_u160`), sets survive, rest stays `active`. U160 pins exactly that (passes pre- and post-fix). The fix is still defense-in-depth for this path: with the trio, no future pill-routing change can silently inherit a live rest/edit/plan note.
- **Consequence 3 — reachable (pinned U161):** `planMsg` is set by Plan lifts (`app.js:1608-1610`) and shown only when `totalDone === 0` (`app.js:400`). U105 clears it at finish (`app.js:1674`) before pill-restart, so the leak needs Plan tapped *after* finish with an empty day: partial finish → Reset day (keeps `status:"complete"`, `store.js:1192`; also clears `planMsg` itself) → Plan (sets it; the day is empty so it shows) → pill ×2 → the fresh session's day summary still reads "Planned · all keep". Pre-fix received string: `"8 lifts · 24 sets · ~105 min · Planned · all keep"`.
- **Fix (`app.js:1191`, one statement):** `resetEdit(); planMsg = ""; timerIdle("", "");` at the top of `startFresh`, mirroring `doResetDay` exactly (before the mutation). Ordering hazards checked: (a) `resetEdit()` must run before `Gym.startSession` wipes `sets` — it restores the edited set into `s.sets[editSet]` (`app.js:1725`) and working values from `editBackup` (`app.js:1726`); running it after would write the backup into the fresh (empty) lift's working load/reps/RIR — corrupting the new session's prescription with the old edit's baseline. Before, it is a clean abandonment exactly like the siblings. (b) `timerIdle`'s `apply()` (`app.js:945`): `restCtl.idle` emits only `pushCancel` (`restctl.js:160-164`); `applyPushEffect` (`app.js:2232-2235`) nulls `pushIntent` and POSTs `/api/cancel` — it reads no `payload.active`, so running it before `startSession` is order-safe, and `renderRestView`'s idle paint is immediately superseded by `render()` after the mutation. (c) `startSessionTimer` after `render()`/`switchDay` is untouched and independent: it only stamps the new session's clock (`store.js:829-837`) and paints the pill. The two-tap arm and `sessBtn` routing are untouched.
- **Failing-first evidence (pre-fix, HEAD 5dca9f3 + tests only), `npx playwright test e2e/features.spec.js -g "U159|U160|U161"`:**
  ```
  ✘ finished pill restart abandons an open set edit (U159) — Expected: "Set Done" Received: "Done editing"
  ✘ finished pill restart clears a stale plan note (U161) — Received string: "8 lifts · 24 sets · ~105 min · Planned · all keep" (expected: not "Planned")
  ✓ an extra set's rest keeps counting after the finish — the pill never restarts (U160) — passes pre-fix by design (see consequence 2)
  ```
- **Precache:** 336,809 → 336,859 B (+50 B: the one statement + version bump); headroom 1,111 → **1,061 B** — no comment condensing needed, ceiling untouched, `program.js` untouched.
- **Gate after fix:**
  - `npm run check`: **380 unit pass / 0 fail**, syntax + check-assets + check-ids + check-sw-cache OK.
  - `npm run typecheck`: clean (exit 0).
  - Targeted: `U159|U160|U161|U158|U65|U105` — **6 passed**; features+notify+rest+restquiet — **173 passed**.
  - Full: `npm run e2e` — **452 passed / 0 failed** (449 baseline + 3 new; 31.9 s).
  - `node tools/check-sw-cache.js`: OK — 14 assets, digest `78635d5430062e9c`. `gym-v402`.

---

# TEST-REPORT — Cell O (gym UI/UX loop, survey round 7 item T1-1)

## v401 — merging a backup no longer persists an abandoned set edit's working load

- **Baseline (v400, HEAD d4ab7b3):** 380 unit / typecheck clean / 448 e2e; precache 337,267 B, **653 B headroom** under the 330 KB ceiling (`test/size.test.js:54`: `bytes < 330 * 1024` = 337,920 B).
- **Defect (re-verified in code):** round 28 (`resetEdit()` before the merge, BACKLOG:95) was re-broken by round 38's parse-before-mutate reorder (Nov 23, BACKLOG:105): `Gym.importMerge(payload, ...)` (`app.js:2074` pre-fix) deep-clones the base inside `mergePayload` (`store.js:977`, `JSON.parse(JSON.stringify(base))`) and saves it (`store.js:1084` pre-fix) **before** `resetEdit()` (`app.js:2075` pre-fix) — the clone carries the live edit's working load (`startEdit` set working load 77, captured `editBackup` 60, `app.js:1277-1279`). When the local record wins the merge, the stored record keeps 77 instead of the pre-edit 60. The replace path is unaffected (`importRaw` does not clone the live payload; `resetEdit` at `app.js:2050` still acts on the old object).
- **Correction to the spec's trace (immaterial):** the abandoned edit also leaks through the **pre-merge snapshot** — `Gym.snapshot(payload, "pre-merge")` ran after `resetEdit()` on the live object (correct values) but the *merged/stored* payload came from the pre-reset clone, so Undo restored pre-edit values while the live log held 77 (divergent — arguably worse than a simple leak). Post-fix both agree at 60.
- **Fix shape (Option A — parse split, app-side validate):** `importMerge`'s parse phase extracted verbatim as pure `prepareMerge(raw)` (`store.js:1054-1071`): `checkImportSize` → `migrate` → `__future` throw ("Backup is from a newer version of the app") → salvage (recovered>0 → normalized empty payload + `salvaged` marker) → else "Not a valid Gym backup". `importMerge` (`store.js:1076-1082`) now delegates: `prepareMerge` → `mergePayload` → `save` → copies the marker onto the merged result (marker was previously stamped on the merged object — same observable shape for its one reader, `app.js:2088`). Exported (`store.js:1222`). Handler (`app.js:2071-2089`): `Gym.prepareMerge(...)` first; only on success `resetEdit(); planMsg = ""; timerIdle("", "")` (byte-identical sibling line, `app.js:2077`), then `importMerge`, then `Gym.snapshot(payload, "pre-merge")` (`app.js:2080`) — the snapshot now captures the **post-resetEdit** (pre-edit) payload, per round 72's rule.
- **Error-parity verification:** both throw strings are single-sourced in `prepareMerge` and flow to the unchanged catch (`app.js:2089`): future → "That backup is from a newer version of the app — reload the app, then try again"; invalid → "Import failed — not a Gym backup". The salvaged branch returns a prepared payload identically to pre-fix `importMerge`'s salvage construction (same `emptyPayload`+normalize), and the marker reaches the merged result (U17s asserts the "Recovered" message). The second parse inside `importMerge` is deterministic (pure functions of the same raw string) and `save()` never throws (returns boolean, `store.js:637-642`), so a validated file cannot fail between validate and merge.
- **Failing-first evidence (pre-fix, HEAD d4ab7b3 + tests only), `npx playwright test e2e/features.spec.js -g "U17"`:**
  ```
  ✖ merging a backup abandons a set edit before applying (U17) (features.spec.js:378)
      Expected: 60  Received: 77  (stored.state["fri:0"].load)
  ✖ merging a salvaged backup also abandons a set edit before applying (U17s) (features.spec.js:405)
      Expected: 60  Received: 77
  ```
  U17's pre-existing "Done editing gone" assertion kept; the two stored-load assertions (`load 60` pre-edit, `sets[0].load 77` intact) pin the leak on both the clean and salvaged merge branches.
- **Post-fix targeted:** `npx playwright test e2e/features.spec.js -g "U17|U22|U28"` — **4 passed** (U17, U17s, U22 parse-failure preservation, U28 rest+edit preservation). Import/merge/restore neighborhood (`features+enhancements+progress+pass3`): **193 passed**.
- **Precache:** 337,267 → 338,071 B after the fix (+804 B gross), **151 B over** the ceiling — funded by condensing seven historical comments in the touched files (the two new v401 comments, B3-17 size guard, B5-06 `importRaw` JSDoc, B4-02 salvage banner, the `migrate` header, `cancelPendingAdvance` — wording only, rules unchanged where they live, reasoning in their BACKLOG entries) → 336,809 B, headroom 653 → **1,111 B**. Ceiling untouched; `program.js` untouched (empty diff).
- **Gate after fix:**
  - `npm run check`: **380 unit pass / 0 fail**, syntax + check-assets + check-ids + check-sw-cache OK.
  - `npm run typecheck`: clean (exit 0).
  - Targeted: U17/U17s/U22/U28 — **4 passed**; features+enhancements+progress+pass3 — **193 passed**.
  - Full: `npm run e2e` — **449 passed / 0 failed** (448 baseline + 1 new U17s; 31.9 s).
  - `node tools/check-sw-cache.js`: OK — 14 assets, digest `753851996fc029fb`. `gym-v401`.

commit: bbeb18a

---

# TEST-REPORT — Cell N (gym UI/UX loop, survey round 6 item T1-2)

## v400 — a bare {"v":5} is not a backup

- **Baseline (v399, HEAD a571ec8):** 375 unit / typecheck clean / 447 e2e; precache 337,827 B, **93 B headroom** under the 330 KB ceiling (`test/size.test.js:54`: `bytes < 330 * 1024` = 337,920 B).
- **Defect (re-verified in code + live probe):** `migrate()` (`store.js:389-400`) accepted any object with `v === CURRENT` (or v1–4) and `normalize()` filled every missing field with defaults — no payload-bearing key was ever required. Live probe pre-fix: `importRaw('{"v":5}')` succeeded and overwrote stored `state`/`liftHistory` with `{}`; `salvage('{"v":5}')` = `{liftHistory:{}, sessionLog:[], recovered:0}`. The app's Restore swaps it in and reports "Backup restored ✓" (`app.js:2047-2061`).
- **Placement decision (trace):** `migrateV2` (`store.js:348-364`) reads `p.state`/`p.liftHistory` (`352-353`) and synthesizes `sessionLog: []` (`355`); `migrateV3` (`368-384`) reads `p.bodyweight`/`p.liftHistory` (`370-373`). A post-migration check on the final normalize input could never reject bare v1/v2 (all three keys always present after `migrateV2`), so the guard runs on the **raw** parse: `store.js:397` — own-key check for `state`/`liftHistory`/`sessionLog` before any migration. A real v1 payload carries its data under those same keys, so it survives (pinned). The future check (`typeof p.v === "number" && p.v > CURRENT` → `{__future}`) moved ahead of the guard (`store.js:396`): without that, a keyless `{"v":99}` would null instead of flagging — `__future` handling otherwise untouched (v377 semantics intact). All three `migrate()` callers inherit it: `load()` (`store.js:617`) now quarantines a stored bare object (bytes are only ever written full by `save()`, `store.js:644-649`, so a bare stored object can only be tampering; quarantine is the honest handling — verified safe), `importRaw`/`importMerge` reject via the existing salvage-fallback throw. `mergePayload` logic untouched (real files unaffected); snapshot-restore (`app.js:2457`) inherits the boundary.
- **Failing-first evidence (pre-fix, HEAD a571ec8 + tests only), `node --test test/store.test.js`:**
  ```
  ✖ a bare {v:5} backup is rejected, never normalized into an empty log (store.test.js:1356)
      actual: { v: 5, state: {}, liftHistory: {}, idx: 0, cur: 'fri', ... }  expected: null
  ✖ bare {v:1..4} shapes are rejected at the same boundary (store.test.js:1365)
      actual: { v: 5, cur: 'fri', idx: 0, state: {}, liftHistory: {}, ... bodyweight: 165.3 }  expected: null
  ✖ load quarantines a stored bare {v:5} instead of silently normalizing it (v376 shape) (store.test.js:1390)
      TypeError: Cannot read properties of null (reading 'kind')   (loadError was null — silently normalized)
  ℹ tests 136 / pass 133 / fail 3
  ```
  And `npx playwright test e2e/enhancements.spec.js -g "bare"` pre-fix:
  ```
  Error: a zero-data file must not read as restored
  expect(locator).toContainText("Restore failed — not a Gym backup") failed
  Received string: "Backup restored — current data replaced ✓"
  ```
- **Fix (`store.js:389-405`):** future-check moved first (`store.js:396`); payload-key guard second (`store.js:397`): `if (!own(p,"state") && !own(p,"liftHistory") && !own(p,"sessionLog")) return null;` — `null` exactly where today it would normalize an empty shell; everything else (v1–v4 migration, `__future`, salvage) unchanged. Damaged-but-real backups behave exactly as before (probe: truncated salvage still `{recovered:1, dropped:1}`; `emptyPayload()` export still imports — it owns all three keys).
- **Fixture adjustments (3 existing pins, behavior pinned unchanged):** the v371 `lastBackup` pin (`store.test.js:197`), B6-03 (d) v4 `bodyweightSet` pin (`store.test.js:1206`), and the deloadSince pin (`store.test.js:1712`) called `migrate()` on keyless minimal shapes to probe `normalize()` field rules; each gained `"state":{}` so the probe reaches `normalize`. The B6-03 (d) derivation itself is now pinned both ways (keyless v4 → `null`; keyed v4 → `true`).
- **Post-fix targeted:** `node --test test/store.test.js` — **136 pass / 0 fail** (131 pre-existing − 0 removed + 5 new = 136; the 3 fixture-keyed pins pass unchanged in intent). `npx playwright test e2e/enhancements.spec.js -g "bare|salvage|newer-version"` — **3 passed** (new bare rejection on Restore+Merge with log intact, B5-06 salvage, B5-07 future).
- **Precache:** 337,827 → 338,156 B after the guard (+329 B: guard 229 B + comment 100 B), **236 B over** the ceiling — funded by condensing ten historical `store.js` comments (clampCount rationale, B5-15 boundary clamps ×3, B6-06 swap markers ×2, N14 swapLoads, date-drop rule, v366 id trim, sanitizePayload JSDoc — rules unchanged where they live, reasoning in BACKLOG) → 337,267 B, headroom 93 → **653 B**. Ceiling untouched; `program.js` untouched (empty diff).
- **Gate after fix:**
  - `npm run check`: **380 unit pass / 0 fail**, syntax + check-assets + check-ids + check-sw-cache OK.
  - `npm run typecheck`: clean (exit 0).
  - Full: `npm run e2e` — **448 passed / 0 failed** (447 baseline + 1 new; 31.3 s).
  - `node tools/check-sw-cache.js`: OK — 14 assets, digest `fbbd01beee0aac26`. `gym-v400`.

commit: 70f2d1a (Cell AD; TEST-REPORT hash line updated to the committed digest after the last app edit — see BACKLOG for the funding record)

---

# TEST-REPORT — Cell M (gym UI/UX loop, survey round 6 item T1-1)

## v399 — restarting a lift mid-rest idles the rest

- **Baseline (v398, HEAD 3ad1899):** 375 unit / typecheck clean / 445 e2e; precache 337,794 B, **126 B headroom** under the 330 KB ceiling (`test/size.test.js:54`: `bytes < 330 * 1024` = 337,920 B).
- **Defect (re-verified in code):** the v219 (round-24, BACKLOG:79) fix idled the rest in `doResetDay`/`doClearAll` — `resetEdit(); planMsg = ""; timerIdle("", "");` before their snapshots (`app.js:2356`, `:2362`) — but missed `doRestartLift` (`app.js:1534-1544`): `resetEdit()` → `Gym.snapshot(...)` → `Gym.resetLift(payload, cur, idx)` → `commit(); render()`, no rest idle. Every other sets-clearing sibling idles the rest (`undoSet` `app.js:1139` included). Restarting mid-rest left the countdown running for the cleared lift: Set Done hidden behind rest-quiet (`style.css:369`), the armed away push still scheduled, GO beep/vibrate/banner still firing for a lift with no sets; recovery required End rest/Start next set. Reachability: the Restart `.sethead` is `display:none` under rest-quiet (`style.css:362`), so mid-rest it is reachable only after tapping a set row in the peek (`startEdit` lifts the quiet, `app.js:1273` via `:1513`) — or at GO phase, where quiet is off. The v196 honest GO label (`restctl.view()` `done >= sets` check) became moot for this path once idle; no label copy invented (siblings pass `""`).
- **Fix (`app.js:1535`, one statement):** `resetEdit(); planMsg = ""; timerIdle("", "");` — the identical sequence, in the siblings' order relative to the snapshot (idle *before* `Gym.snapshot`, mirroring `doResetDay`/`doClearAll`). `planMsg = ""` rides along because that is the sibling line verbatim; it also matches `undoSet`'s precedent of clearing the stale "Plan ready" notice at `app.js:400` (`planMsg && totalDone === 0`) — a restarted lift has zero sets, so without the clear the notice would reappear. Push-cancel verification: `timerIdle` (`app.js:1059`) = `apply(restCtl.idle(label, msg))`; `restctl.idle` (`restctl.js:160-164`) returns `[{type: "pushCancel"}]` and `toIdle` clears the machine + pending advance; `apply` (`app.js:953`) routes `pushCancel` to `applyPushEffect` (`app.js:2220-2234`), which nulls `pushIntent` and POSTs `/api/cancel` via `pushPost` (`app.js:2182`). So the stale away push is cancelled by the same call — pinned by the notify test below.
- **Failing-first evidence (pre-fix, HEAD 3ad1899 + tests only), `npx playwright test e2e/features.spec.js e2e/notify.spec.js -g "idles the rest|cancels the away push"`:**

```
✘ 1 e2e/notify.spec.js:278:1 › restarting a lift mid-rest cancels the away push (v399)
✘ 2 e2e/features.spec.js:189:1 › restarting a lift mid-rest idles the rest (v399)

1) e2e/features.spec.js:189:1 › restarting a lift mid-rest idles the rest (v399)
    Error: a restarted lift must not leave its rest counting down
    expect(locator).not.toHaveClass(/active|go|paused/) failed
    Received string: "timer active"
      at /Users/khang/Projects/dev/gym/e2e/features.spec.js:203:105

2) e2e/notify.spec.js:278:1 › restarting a lift mid-rest cancels the away push (v399)
    Error: expect(received).toBe(expected) // Object.is equality
    Expected: 3
    Received: 2
      at /Users/khang/Projects/dev/gym/e2e/notify.spec.js:292:41
  2 failed
```

  Both drive the real mid-rest chain (log set → `Show workout` peek → tap a set row, lifting the quiet → Restart ×2). The features test asserts `#timerBar` carries no `active|go|paused` and `#doneBtn` is visible again; the notify test (the `push.test` capture harness) asserts a `/api/cancel` POST follows the `/api/schedule`. The GO-phase variant was not needed: the mid-rest chain drove deterministically, and `timerIdle` is unconditional in `restCtl.idle` either way.
- **Post-fix targeted:** `npx playwright test e2e/features.spec.js e2e/notify.spec.js -g "idles the rest|cancels the away push|restart lift clears sets|restart confirm disarms|restart lift on a past day|restart after|restart lift keeps keyboard focus"` — **8 passed** (2 new + 6 pre-existing restart tests). `npx playwright test e2e/rest.spec.js e2e/restquiet.spec.js` — **13 passed**.
- **Precache:** 337,794 → 337,827 B, headroom 126 → **93 B** under the 330 KB ceiling. No condensation needed; ceiling untouched; `program.js` untouched (empty diff).
- **Gate after fix:**
  - `npm run check`: **375 unit pass / 0 fail**, syntax + check-assets + check-ids + check-sw-cache OK.
  - `npm run typecheck`: clean (exit 0).
  - Full: `npm run e2e` — **447 passed / 0 failed** (445 baseline + 2 new; 32.7 s).
  - `node tools/check-sw-cache.js`: OK — 14 assets, digest `336442557adc6191`. `gym-v399`.

commit: PENDING-LEAD

---

# TEST-REPORT — Cell K (gym UI/UX loop, survey round 5 verdict V1)

## v398 — dead `.step[aria-label]` focus branch deleted from `editValue().finish()`

- **Baseline (v397, HEAD 92be13a):** 375 unit / typecheck clean / 444 e2e; precache 337,847 B, **73 B headroom** under the 330 KB ceiling (`test/size.test.js:54`: `bytes < 330 * 1024` = 337,920 B).
- **Inertness trace (re-verified in code, not trusted from the surveyor):** `editValue` (`app.js:1356–1376`) captures `prev = document.activeElement` at open (`:1359`) — on the keyboard path the mid itself (tabindex=0, `:1397`; click/Enter/Space handlers `:1395–1399`). `finish()` is single-shot via the `editingValue` guard (`:1365–1366`). Three exits, one line each:
  - **Enter** (`:1374` → `finish(true)`): `!fromBlur` → `ft.focus()` runs (`:1372`); `prev` (the mid) is connected with rects → first ternary arm wins, dead branch never evaluated.
  - **Escape** (`:1374` → `finish(false)`): `render()` runs (`:1369`) but `.mid` is static HTML (`index.html:131–142`), so `prev` still passes isConnected+rects → same first arm. (`inp.remove()` at `:1368` precedes the query at `:1371`, so even the live `.mid` subtree then holds only `span.k`/`span.v`.)
  - **Blur/Tab** (`:1375` → `finish(true, 1)`): `if (!fromBlur && ft)` (`:1372`) is false → focus skipped entirely (v257 semantics); `ft` is computed and discarded, so the query's result cannot affect anything.
  The branch could only fire differently if `prev` failed **and** a `.step[aria-label]` descendant existed in `.mid`; neither is reachable (class is `stepbtn`; steppers are `.ctl` siblings outside `lmEl`'s subtree, `index.html:132–141`). Repo-wide grep for `.step[` / `class="step"` / `stepbtn` aria-label usage: only this line queries `.step[`; steppers DO carry aria-labels (`index.html:133/135/138/140`) — that's fine, nothing else queries them. **Conclusion: inert; deleted.**
- **Fix (`app.js:1371`, the only change):** dropped `(lmEl && lmEl.querySelector(".step[aria-label]")) || `; the chain is now `prev-visible ? prev : lmEl`, with `prev`/`lmEl` semantics byte-identical. No comment referenced the branch, so none needed adjusting.
- **Pin evidence (deletion discipline — behavior-identical pre/post, so the proof is green both sides):**

```
$ npx playwright test e2e/features.spec.js -g "focus restores|Tab advances focus"   # HEAD, pre-change
  ✓ inline value editor Tab advances focus (U59)
  ✓ load/reps value can be keyboard-edited and focus restores (U31)
  $ npx playwright test e2e/a11y.spec.js -g "field-specific names"                   # HEAD, pre-change
  ✓ direct-edit inputs have field-specific names (v396)
  $ npx playwright test e2e/features.spec.js -g "Escape from a direct edit"          # HEAD, pre-change (new pin)
  ✓ Escape from a direct edit cancels and restores focus to the mid (v398)
```

  The Escape path of `finish()` had no focus assertion anywhere (a11y v396 presses Escape but asserts only names), so one small pin was added (`e2e/features.spec.js:869`: focus mid → Enter → fill 999 → Escape → `.vin` gone, mid focused, displayed value unchanged) — it passes on HEAD pre-change, proving it pins current behavior. Post-change the same trio + pin:

```
$ npx playwright test e2e/features.spec.js -g "focus restores|Tab advances focus|Escape from a direct edit"
  ✓ inline value editor Tab advances focus (U59)
  ✓ load/reps value can be keyboard-edited and focus restores (U31)
  ✓ Escape from a direct edit cancels and restores focus to the mid (v398)
```

- **Precache:** the deletion shrinks the precache — 337,847 → 337,794 B, headroom 73 → **126 B**. No funding needed; `program.js` untouched (empty diff).
- **Gate after fix:**
  - `npm run check`: **375 unit pass / 0 fail**, syntax + check-assets + check-ids + check-sw-cache OK.
  - `npm run typecheck`: clean (exit 0).
  - Targeted: `npx playwright test e2e/features.spec.js -g "focus restores|Tab advances focus|Escape from a direct edit"` — **3 passed** (U31, U59, new v398 pin; identical pre- and post-change).
  - Full: `npm run e2e` — **445 passed / 0 failed** (444 baseline + 1 new pin; 31.8 s).
  - `node tools/check-sw-cache.js`: OK — 14 assets, digest `f732f3ca7fa8949c`. `gym-v398`.

commit: PENDING-LEAD

---

# TEST-REPORT — Cell J (gym UI/UX loop, survey round 5 item T1-1)

## v397 — a direct-editing tab no longer auto-reloads mid-type

- **Baseline (v396, HEAD f4eea02):** 375 unit / typecheck clean / 443 e2e; precache 337,907 B, **13 B headroom** under the 330 KB ceiling (`test/size.test.js:54`: `bytes < 330 * 1024` = 337,920 B).
- **Defect (re-verified in code):** the v389 storage-event clean-check (`app.js:2529`) requires `!saveDirty && !saveTimer && rest idle && editSet < 0 && modal/summary hidden` — but not `!editingValue`. `resetEdit()` (`app.js:1723-1730`) restores `editSetOrig`/`editBackup` and clears `editSet`/`swapOpen`/hint only; it never clears `editingValue` (declared `app.js:1356`, same IIFE scope as the handler at `:2525`) nor removes the `.vin` input (`editValue`, `app.js:1357-1377` — only `finish()` does). Typing sets no `saveDirty`. Verified mechanism (failing-first snapshot): the auto-reload's v392 focus landing (`dt.focus()`, `app.js:2519-2520`) blurs the focused `.vin`, firing `onblur → finish(true)` (`app.js:1376`) — which removes the input and applies the typed value via `editLoad()`'s closure over `s = curSt()` captured at open (`app.js:1379`), an orphaned pre-reload record — then `commit()` persists the new (stamp-adopted) payload. Typed value silently lost, no message.
- **Fix (`app.js:2529`, one condition):** `!editingValue` joins the clean-check. `reloadFromStorage()`'s sequence and the manual Reload-button path (explicit consent, blurs/commits first) are untouched; a busy tab now refuses honestly at its next write per v389 (`staleSaved` bar).
- **Failing-first evidence (pre-fix, HEAD f4eea02), `npx playwright test e2e/partial.spec.js -g "typing a direct edit"`:**

```
1) e2e/partial.spec.js:301:1 › a tab typing a direct edit does not auto-reload (v397)

    Error: expect(locator).toBeVisible() failed

    Locator: locator('.vin')
    Expected: visible
    Timeout: 5000ms
    Error: element(s) not found
```

  The failure snapshot shows B thrown to the day view with the "Updated in another tab ✓" bar and the `.vin` gone — the reload ran mid-type and the blur-finish removed the input. Post-fix the same test passes: input survives visible/focused with "123", `#loadVal` still shows B's program load (60), storage stamp unadopted; Enter then yields the honest stale bar ("Another tab saved newer data") and A's set survives in storage. Two assertion assumptions of the *test* (not the app) were corrected during development: B's empty-boot stamp is its mount commit's `savedAt`, not 0; and lift 1's displayed load is the program 60, not 0.
- **Precache funding:** the fix condition + tag add +25 B; funded inside `app.js` by condensing two historical comments — B6-09 effSets (`app.js:46`, 132→81 B) and bodyweight-in-force (`app.js:120`, 137→115 B) — wording trimmed, rules unchanged where they live (full reasoning stays in their BACKLOG entries). Net precache 337,847 B, **73 B headroom** (ceiling untouched). `program.js` untouched (empty diff).
- **Gate after fix:**
  - `npm run check`: **375 unit pass / 0 fail**, syntax + check-assets + check-ids + check-sw-cache OK.
  - `npm run typecheck`: clean (exit 0).
  - Targeted: `npx playwright test e2e/partial.spec.js` — **9 passed** (includes the new v397 test and the v389/v392 two-page pins).
  - Full: `npm run e2e` — **444 passed / 0 failed** (443 baseline + 1 new test; 34.4 s).
  - `node tools/check-sw-cache.js`: OK — 14 assets, digest `94691160392a9697`. `gym-v397`.

---

# TEST-REPORT — Cell H (gym UI/UX loop, survey round 4 item T1-2)

## v396 — direct-edit inputs carry field-specific names

- **Baseline (v395, HEAD 3dc426c):** 375 unit / typecheck clean / 442 e2e; precache 337,908 B, **12 B headroom** under the 330 KB ceiling (`test/size.test.js:54`: `bytes < 330 * 1024` = 337,920 B).
- **Defect (re-verified):** `editValue(valueEl, …)` (`app.js:1357`) set `aria-label="Enter value"` on the created `.vin` input (`app.js:1363`), called from `editLoad()` (`app.js:1382`, `valueEl.id === "loadVal"`) and `editReps()` (`app.js:1391`, `valueEl.id === "repVal"`). The visible field labels "Load (lb)"/"Reps" live in the parent `.mid` (`index.html:134/139`) with no programmatic association to the input; on activation the mid's name is lost, so a rotor/elements list shows two identical "Enter value" entries.
- **Fix (`app.js:1363`, inside `editValue`, no signature change):** the label branches on `valueEl.id` — `"loadVal"` → **"Enter load (lb)"**, otherwise **"Enter reps"**. Branching inside `editValue` over an optional label param: `valueEl.id` is the field identity `finish()` already re-reads (`app.js:1368`), so it's one ternary at the single labelling site and both callers stay untouched. `finish()`/focus-restore logic untouched.
- **Recorded, not fixed (scope):** the dead selector `".step[aria-label]"` (`app.js:1372` — the class is `stepbtn`) never matches; the `lmEl` mid fallback lands focus correctly anyway. Left for a later cell per one-cell-one-item.
- **Failing-first evidence (pre-fix, HEAD 3dc426c), `npx playwright test e2e/a11y.spec.js -g "field-specific"`:**

```
1) e2e/a11y.spec.js:1285:1 › direct-edit inputs have field-specific names (v396)

    Error: expect(locator).toHaveAccessibleName(expected) failed

    Locator:  locator('.vin')
    Expected: "Enter load (lb)"
    Received: "Enter value"
```

The test halts at the load assertion; the reps side carries the identical pre-fix label (same line, same string). The committed test drives keyboard Enter on each mid (the U59 direct-edit flow, `e2e/features.spec.js:1252`) and asserts the computed accessible name via `toHaveAccessibleName` — the house assertion for inputs (same idiom at `e2e/a11y.spec.js:360/378/467`, and the v393 containment test's sibling in the same file).

- **Precache funding:** the label change adds +56 B; funded inside `app.js` by condensing three historical comments — B6-07/N14 (`app.js:434`), B6-09 (`app.js:518`), Day-switch guard (`app.js:1435`) — wording trimmed, rules unchanged where they live (full reasoning stays in their BACKLOG entries). Net precache 337,907 B, **13 B headroom** (ceiling untouched). `program.js` untouched (empty diff).
- **Gate after fix:**
  - `npm run check`: **375 unit pass / 0 fail**, syntax + check-assets + check-ids + check-sw-cache OK.
  - `npm run typecheck`: clean (exit 0).
  - Targeted: `npx playwright test e2e/a11y.spec.js e2e/features.spec.js e2e/enhancements.spec.js` — **198 passed** (includes the new v396 test and the U59 inline-editor pin).
  - Full: `npm run e2e` — **443 passed / 0 failed** (442 baseline + 1 new test; 29.4 s).
  - `node tools/check-sw-cache.js`: OK — 14 assets, digest `8e9f38dfe1f48deb`. `gym-v396`.

---

# TEST-REPORT — Cell G (gym UI/UX loop, survey round 4 item T1-1)

## v395 — rest-peek lift navigation keeps a visible focus landing

- **Baseline (v394, HEAD f075932):** 375 unit / typecheck clean / 441 e2e; precache 337,765 B, 155 B headroom under the 330 KB ceiling (`test/size.test.js:54`: `bytes < 330 * 1024` = 337,920 B).
- **Defect (re-verified at these lines):** `syncRestQuiet()` (`app.js:978-980`) toggles `.rest-quiet` while a rest is active/paused and no set edit is in progress; `.app.rest-quiet #exName{display:none}` (`style.css:356-369`). `openLift()` (`app.js:1751`) and `navigateLift()` (`app.js:1758` pre-fix) then called `document.getElementById("exName").focus()` unguarded. The chevron id in `index.html:105` is `#nextLift` (not `#nextLiftBtn`); `#detailsBtn` (`index.html:49`) is not in the rest-quiet hide list and stays visible while resting (`style.css:345/402`).
- **Reachable chains — decided by live Chrome probe (channel chrome, Dec 12; one-off scripts, not shipped):**
  - *Row chain drops to `<body>` (keyboard AND mouse):* log a set → rest → peek (`#detailsBtn`) → Back/`showDay` → Enter (or mouse-click) a lift row → `openLift` renders the lift view, the focused row's day view goes `display:none`, `focus()` on the hidden `#exName` no-ops, and Chrome settles focus off the now-hidden row to `<body>` within ~150 ms (timing probed: t=0 `LI rects=0`, t=150 `BODY`). Mouse-click activation verified identical — both activations end in the same `openLift` handler with the row rebuilt/hidden under focus, so the no-op is activation-independent.
  - *Chevron chain does NOT drop to body in Chrome:* Enter on `#nextLift` in the peek → `navigateLift` + `focus()` no-op on hidden `#exName` → focus **stays on `#nextLift`** (the new lift's chevron). Engine-dependent: the landing is chevron-or-body depending on the browser's hidden-focus semantics, i.e. nondeterministic by engine. The fix makes it deterministic (`#detailsBtn`) everywhere.
  - *`showDay` guard NOT included (scope, per brief):* the hypothesized peek→Progress→close-peek→Escape chain is broken at its first link in code — `style.css:519` (`.app.lift-mode #progressBtn{display:none}`) hides `#progressBtn` in the lift view, so Progress is unreachable from the resting peek's lift view (probe: `#progressBtn` has 0 rects under rest+peek; Enter re-hits the focused `#detailsBtn`). Every reachable `showDay` under rest+peek is from the lift view with the peek open, where `applyVisibility()` shows the day view and the row has rects (probe: focus lands on `.liftrow.now`). The double-Escape path (close-peek → `detailsBtn.focus()`, then `showDay`) keeps focus on the visible `#detailsBtn` in Chrome — no body drop reproduces. Not cleanly verifiable as a defect in code → left alone.
- **Fix (`app.js:1750/1757`, inline — the house guarded pattern at `app.js:975`, no new helper):** both sites now resolve `#exName`, fall back to `#detailsBtn` (the already-bound var at `app.js:248`) when it has no client rects, and focus only a target with rects. Non-rest path unchanged (`#exName` visible → same landing as today; pinned by the pre-existing "view changes place keyboard focus where the user is looking" test).
- **Pre-fix (failing-first), `npx playwright test e2e/a11y.spec.js -g "rest peek"`:**

```
  1) e2e/a11y.spec.js:1239:1 › rest peek: chevron and row navigation land focus on #detailsBtn, not <body> (v395) 

    Error: chevron nav in a rest peek falls back to the visible #detailsBtn

    expect(received).toBe(expected) // Object.is equality

    Expected: "detailsBtn"
    Received: "nextLift"
```

The row chain's pre-fix `BODY` was recorded in isolation (temporary probe spec, deleted after the run): `ROW t=0ms: LI#(none) rects=0` → `ROW t=150ms: BODY#(none) rects=1`. The shipped test waits 200 ms before the row-chain read so the pre-fix failure is deterministic `BODY`; post-fix focus lands on `#detailsBtn` synchronously in the handler, so the wait is inert.

- **Precache funding:** the two guards add +283 B (incl. a one-line `v395` tag at each site); funded inside `app.js` by condensing three historical comments — the N15/N26 assist-label pair (`app.js:577/580-581`), the bodyweight-metric note (`app.js:111-112`), and the B5-20 light-path note (`app.js:632`) — wording trimmed, rules unchanged where they live. Net precache 337,908 B, **12 B headroom** (ceiling untouched). `program.js` untouched (empty diff).
- **Gate after fix:**
  - `npm run check`: **375 unit pass / 0 fail**, syntax + check-assets + check-ids + check-sw-cache OK.
  - `npm run typecheck`: clean (exit 0).
  - Targeted: `npx playwright test e2e/a11y.spec.js e2e/restquiet.spec.js e2e/rest.spec.js` — **58 passed** (includes the new v395 rest-peek test + the pre-existing non-rest `#exName` pin).
  - Full: `npm run e2e` — **442 passed / 0 failed** (441 baseline + 1 new test; 31.7 s).
  - `node tools/check-sw-cache.js`: OK — 14 assets, digest `9f28a64a7777e1c1`. `gym-v395`.

---

# TEST-REPORT — Cell E (gym UI/UX loop, survey round 3 item 4)

## v394 — programmatic focus landings carry the author ring

- **Baseline (v393, HEAD a342f8e):** 375 unit pass, typecheck clean, 440 e2e pass (per BACKLOG v393; precache 337,735 B, 185 B headroom under the 330 KB ceiling — measured: `wc -c` over the 14 ASSETS = 337,735 B; the ceiling tool prints only digest/OK).
- **Defect:** `style.css:53` scoped the author focus ring to `button, [role="button"], input` only. The three programmatic landings — `#restTime` (`app.js:1512`, after Set Done, v213), `#exName` (`app.js:1751/1758/975`, lift open/nav/rest-end), `#progTitle` (`app.js:1745`, progress) — are `tabindex="-1"` divs/h1 with no author ring. Audit: `grep tabindex` over index.html + app.js finds exactly three `tabindex="-1"` elements (also `index.html:38/107/156`) and no other `-1`; every other `.focus()` target is a native `button`, an `input`, a `[role="button"]` lift/set row or `.mid`, or a modal/summary control — already covered by the existing rule. Load-bearing non-matches kept ring-less intentionally: the v246 `focusLift` fallback prefers `doneBtn`/edited row during an edit (never `#exName`); GO pre-move at `app.js:1092` targets `#skipRest` (a covered button).
- **Fix (`style.css:53`, one selector):** extended the rule with `[tabindex="-1"]:focus-visible` — minimal, covers all three plus any future landing, reuses the house token `2px solid var(--accent)` + 2px offset.
- **`:focus-visible` vs `:focus` — decided by live probe (real Chrome, channel chrome, Dec 12; one-off scripts, not shipped):**
  - After keyboard activation (Enter on lift row → `openLift`; Enter on `#doneBtn` → `#restTime`; Enter on `#progressBtn`), `element.matches(":focus-visible")` is `true` on all three landings, and an injected `[tabindex="-1"]:focus-visible{outline:3px solid rgb(255,0,0)}` paints (3px red). So `:focus-visible` covers the defect scenario.
  - After a mouse click (row click → `openLift`; `#doneBtn` click), `:focus-visible` does **not** match (`outline-style: none`, width `3px` initial) — deliberately quiet. A `[tabindex="-1"]:focus` rule **does** paint there (probed: 3px green `solid`) — that is the house behaviour for buttons (no ring after click), so `:focus` on landings would be the inconsistent choice; `:focus-visible` matches every other control's rule.
  - Probe caveat noted: one `probe 2` reading (`B3c`) and the bare-script-focus case (`P3`) both read `BODY` — script `focus()` to `#restTime` from a page where `#restTime` sat inside a `display:none` timer never lands; that is pre-existing app behaviour, not ring-related, and the e2e drives the real flows. Also noted: iOS Safari's `:focus-visible` support/behaviour could not be probed here (no WebKit run) — the fix behaves at worst as today.
- **Clipping audit:** ancestor chains measured in Chrome — `#restTime`: `.timer` (visible, 22px padding rests) → `.app` → `body`; `#exName`: `h1` (`overflow:hidden` at `:187` — clips its contents, not its own outline) → `#liftView` → `.app` → `body`; `#progTitle`: `.phead` → `#progressView` → `.app` → `body`. No `overflow:hidden` ancestor clips the 2px-offset outline; no inset/box-shadow workaround needed.
- **Pre-fix (failing-first), `npx playwright test e2e/a11y.spec.js -g "programmatic landings"`:**

```
  1) e2e/a11y.spec.js:199:1 › programmatic landings show the author ring: #restTime, #exName, #progTitle (v394) 

    Error: openLift by Enter: #exName outline-style

    expect(received).toBe(expected) // Object.is equality

    Expected: "solid"
    Received: "auto"
```

Post-fix the same test passes (computed outline `solid`/`2px`/`--accent` colour/offset `2px` on all three landings — not selector presence). One test-authoring correction along the way: the raw `--accent` token string (`#1b1d21`) never equals the serialized `rgb(27, 29, 33)` computed colour, so the test reads the token through a probe div. Precache 337,771 B, **149 B headroom** (net +36 B; no comment funding).

### Gate after fix

- `npm run check`: **375 unit pass / 0 fail**, syntax + check-assets + check-ids + check-sw-cache OK.
- `npm run typecheck`: clean (exit 0).
- Targeted: `npx playwright test e2e/a11y.spec.js` — **44 passed** (includes the new v394 landing test).
- Full: `npm run e2e` — **441 passed / 0 failed** (440 baseline + 1 new test; 31.6 s).
- `node tools/check-sw-cache.js`: OK — 14 assets, digest `9a476a5a97c3c010`. `gym-v394`.
- `program.js` diff empty.

---

# TEST-REPORT — Cell B (gym UI/UX loop, survey round 3 item 1)

## v391 — notifications toggle truthfulness after Worker 404 / subscribe failure

- **Baseline (v390, HEAD 66fb1e8):** 375 unit pass, typecheck clean, 436 e2e pass (per BACKLOG v390; precache 337,866 B, 54 B headroom under the 330 KB ceiling).
- **Defect:** after a Worker 404 (or a failed subscribe), `renderNotify()` kept deriving "On" from `gym-notify` + permission only, so the toggle lied and the one-tap re-arm copy ("tap the notifications toggle to re-arm") actually took two taps — the first tap took the OFF branch; recovery needed `__subs` growth on tap 2.
- **Fix:** mirror `initNotify()`'s v370 permission-loss teardown at both sites —
  1. `pushPost` 404 branch (`app.js:2212`): unconditional downgrade (`gym-notify="0"` + `renderNotify()`) whenever `notifyOn()` was set and the record is cleared; the `setMsg` display stays gated on `!document.hidden` and the user-just-switched-off silence is preserved.
  2. `pushOn` subscribe-failure catch (`app.js:2288`): roll the opt-in back to `"0"` + `renderNotify()` before the existing failure message, so the toggle never claims "On" without a subscription.
  `pushResync()` and `program.js` untouched. Precache funded by condensing five historical comments in `app.js` (reasoning preserved in BACKLOG/DECISIONS): precache now 337,910 B, **+10 B headroom**.

### Failing-first evidence (pre-fix, HEAD app.js)

404 path, `npx playwright test e2e/notify.spec.js -g "a 404 from the Worker"`:

```
1) e2e/notify.spec.js:332:1 › a 404 from the Worker clears the record, stops posting, and says so (page visible)

    Error: 404 downgrades the opt-in

    expect(received).toBe(expected) // Object.is equality

    Expected: "0"
    Received: "1"
```

Subscribe-failure path, `npx playwright test e2e/notify.spec.js -g "a failed subscribe"`:

```
1) e2e/notify.spec.js:360:1 › a failed subscribe rolls the opt-in back to Off instead of showing On (v391)

    Error: expect(received).toBe(expected) // Object.is equality

    Expected: "0"
    Received: "1"

    Call Log:
    - Timeout 5000ms exceeded while waiting on the predicate
```

Both fail on the defect itself (`gym-notify` stuck at `"1"`), not on harness plumbing. The subscribe path was harnessable cheaply: the existing stub gained a `subFail` option rejecting with a `NotAllowedError`-named error, so no reliance on code symmetry alone.

### Gate after fix

- `npm run check`: syntax + check-assets + check-ids + check-sw-cache OK; **375 unit pass / 0 fail**.
- `npm run typecheck`: clean (exit 0).
- Targeted: `npx playwright test e2e/notify.spec.js` — **18 passed** (both new assertions green; the 404 test also pins one-tap re-arm: toggle reads Off, one tap re-subscribes and the `gym-push` record reappears).
- Full: `npm run e2e` — **437 passed / 0 failed** (436 baseline + 1 new test; 29.8 s).
- `node tools/check-sw-cache.js`: OK — 14 assets, digest `9358c96d6f8da88a`. `gym-v391`.

commit: 8a56e0f (v391) — lead-verified: diff read, program.js diff empty, gates re-run personally (375 unit / typecheck clean / 437 e2e / sw-cache OK).

---

# TEST-REPORT — Cell C (gym UI/UX loop, survey round 3 item 2)

## v392 — in-place reload keeps keyboard focus on a visible control

- **Baseline (v391, HEAD 8a56e0f):** 375 unit pass, typecheck clean, 437 e2e pass (per BACKLOG v391; precache 337,910 B, 10 B headroom under the 330 KB ceiling).
- **Defect:** `reloadFromStorage()` (`app.js:~2508`) ended with `render()` and no focus landing. `render()` rebuilds the day cluster (`innerHTML`) and the lift list and hides the lift view, so any focused control was destroyed/dropped and keyboard focus fell to `<body>`. Both trigger paths route through this one function (verified in code): the storage-event auto-reload (`app.js:~2533`) and the save bar's Reload button (`saveBarAction.onclick`, `app.js:~2487`, whose one-shot bar then hides the activated button). DESIGN.md accepted the day-view landing but never addressed focus.
- **Fix:** after `render(); syncClock();` in `reloadFromStorage()`, focus the rebuilt `.daytab[data-day=cur]` — the same landing `switchDay`'s tab-click refocus uses (v215 pattern, plain `.focus()`; no `preventScroll` anywhere in the codebase, and no scroll jump observed). Reload semantics unchanged. Precache funded by condensing three historical `app.js` comments (B6-07/N14, N15/N26, N8 — reasoning preserved in their BACKLOG entries): precache now 337,732 B, **188 B headroom**.

### Failing-first evidence (pre-fix, HEAD app.js)

`npx playwright test e2e/partial.spec.js -g "v392"`:

```
1) e2e/partial.spec.js:216:1 › an auto-reload keeps keyboard focus on a visible control (v392)

    Error: auto-reload leaves focus on a real element

    expect(received).not.toBe(expected) // Object.is equality

    Expected: not "BODY"

2) e2e/partial.spec.js:256:1 › the Reload button keeps keyboard focus off <body> (v392)

    Error: Reload leaves focus on a real element

    expect(received).not.toBe(expected) // Object.is equality

    Expected: not "BODY"

  2 failed
```

Both fail on the defect itself (`activeElement` is `BODY` after the reload), not on harness plumbing — the setup assertions (focus starts on the tab/Reload button) pass pre-fix. Both paths were harnessable with the existing two-page shape (`e2e/partial.spec.js` v389 test): repro A uses a clean page B focused on a day tab while page A flushes a newer write; repro B drives a busy tab to the honest stale bar (forced newer stamp, the v389 harness trick), focuses Reload, and activates it with Enter.

### Gate after fix

- `npm run check`: syntax + check-assets + check-ids + check-sw-cache OK; **375 unit pass / 0 fail**.
- `npm run typecheck`: clean (exit 0).
- Targeted: `npx playwright test e2e/partial.spec.js -g "v392"` — **2 passed**; full file **8 passed**.
- Full: `npm run e2e` — **439 passed / 0 failed** (437 baseline + 2 new tests; 32.3 s).
- `node tools/check-sw-cache.js`: OK — 14 assets, digest `af15883dea96b820`. `gym-v392`.

commit: PENDING-LEAD

---

# TEST-REPORT — Cell D (gym UI/UX loop, survey round 3 item 3)

## v393 — three dynamic buttons' accessible names contain their visible text (Label in Name)

- **Baseline (v392, HEAD ad56d77):** 375 unit pass, typecheck clean, 439 e2e pass (per BACKLOG v392; precache 337,732 B, **188 B headroom** under the 330 KB / 337,920 B ceiling — re-verified with `node tools/check-sw-cache.js`: OK, 14 assets, digest `af15883dea96b820`).
- **Defect (WCAG 2.5.3 Label in Name, the v214/v242/v281/v353 family):** three buttons' `aria-label`s did not verbatim-contain their visible text, so a voice-control user saying the visible words got no match —
  1. `#doneBtn` complete state (`app.js:789`), visible "✓ Add extra set", name "All sets done. Tap to add an extra set." (no capitalised "Add extra set" lead; the phrase sits lowercase mid-sentence).
  2. `#goNextBtn` next-lift state (`app.js:802`), visible "Next: X →", name "Go to the next unfinished lift: X".
  3. `#plus15` (`index.html:44`), visible "+15", name "Add 15 seconds to rest".
- **Fix (house pattern — visible text verbatim first, descriptive suffix after; each label's existing information preserved):**
  1. doneBtn complete: "All sets done. Tap to add an extra set." → **"Add extra set — all sets done"**.
  2. goNextBtn: "Go to the next unfinished lift: X" → **"Next: X — go to the next unfinished lift"**.
  3. plus15: "Add 15 seconds to rest" → **"+15 seconds of rest"**.
  The other `doneBtn` states were verified in code and already contain their visible text (editing: "Done editing — finish editing this set"; normal: "Set Done" verbatim), so they are untouched. The all-lifts-done sibling (visible "All lifts done ✓", name "All lifts done — back to the day view", pinned by `phase1.spec.js:125` U147) already contains its visible prefix and is untouched. A grep of `e2e/` for all three old strings found **no pins** — no existing assertion needed updating (the phase1 sibling pin stands as-is). `program.js` untouched. Precache net +3 B: 337,735 B, **185 B headroom** — no comment funding needed.

### Failing-first evidence (pre-fix, HEAD labels)

`npx playwright test e2e/a11y.spec.js -g "Label in Name"`:

```
1) e2e/a11y.spec.js:1122:1 › dynamic button names contain their visible text (Label in Name, v393)

    Error: complete Set Done name leads with its visible text

    expect(received).toContain(expected) // indexOf

    Expected substring: "Add extra set"
    Received string:    "All sets done. Tap to add an extra set."
```

The test halts at the first assertion, so the other two sites were probed live pre-fix with a throwaway spec (deleted after; not committed):

```
PROBE {"doneText":"✓ Add extra set","doneLabel":"All sets done. Tap to add an extra set.","goText":"Next: Smith incline press →","goLabel":"Go to the next unfinished lift: Smith incline press","plusText":"+15","plusLabel":"Add 15 seconds to rest"}
```

All three fail containment on the defect itself, not on harness plumbing. The committed test (`e2e/a11y.spec.js:1122`) reads each element's `aria-label` and asserts containment of the visible text — Playwright's `toHaveAccessibleName` is an exact match, which would forbid the legal descriptive suffixes, so containment is the honest check.

### Gate after fix

- `npm run check`: syntax + check-assets + check-ids + check-sw-cache OK; **375 unit pass / 0 fail**.
- `npm run typecheck`: clean (exit 0).
- Targeted: `npx playwright test e2e/a11y.spec.js e2e/phase1.spec.js` — **53 passed** (the new containment test green; phase1's U147 all-done sibling pin unchanged and green).
- Full: `npm run e2e` — **440 passed / 0 failed** (439 baseline + 1 new test; 33.0 s).
- `node tools/check-sw-cache.js`: OK — 14 assets, digest `bf67a00edb64ce10`. `gym-v393`. Precache 337,735 B, **185 B headroom**.

commit: PENDING-LEAD

## Cell Z — v411: N1 foreign-shape sniffing + the salvage-junk fold-in (round 10 item 1)

**Defect.** `migrate()` (`store.js`) rejected only zero-payload-key files (v400). A parseable file copying Gym key names with foreign-shaped values — `{"v":5,"liftHistory":{"foo":1}}`, a state record of foreign fields, a junk history entry — passed, `normalize`+sanitize emptied it, and Restore reported success over the real log (the pre-restore snapshot was the only backstop). Folded in (round-10 T1): `salvagePayload`/`salvageText` counted any `sanitizeEntry`-survivor as recovered, so `{"foo":"bar"}` "recovered" and saved via `importRaw`/`load()`.

**Fix.** `looksLikeGym(p)` on the RAW parse in `migrate()`, after the future check, before `migrateV2`/`V3` synthesize keys: (a) ≥1 of `state`/`liftHistory`/`sessionLog` present AND every present one the right container; (b) ≥1 datum (entry with valid date or finite numeric `load`/`reps`/`setsDone`; state record with finite numeric `done`/`load`/`reps`/`rir`/`topHits`/`swapLoad` or string `swapAlt`; sessionLog object with valid date) OR ≥1 signal (`active` object, finite `savedAt`, finite `bodyweight > 0`). Shape signals only, never counts. The same `entryDatum` predicate gates both salvage `recovered++` sites; sessionLog branches already required `validDate`, left as-is. `mergePayload`/`__future` untouched; `load`/`importRaw`/`importMerge` and snapshot-restore inherit through `migrate()`.

**Legit shapes re-verified against the predicate (all pass):** full/clean app export — `exportWithFreshBackup` stamps `lastBackup` and every stored/snapshot payload carries `active` + `bodyweight` (signals), `save()` stamps `savedAt` — incl. a fresh-install EMPTY export with zero entries (signal-admitted, pinned); slim v5 history-only (`test/store.test.js:1371`, datum); v1/v2 raw under `migrateV2`'s keys (`store.js:341-342` reads `p.state`/`p.liftHistory`, datum); keyed bodyweight-only v4 (`:1206/:1383`, signal); truncated-real salvage via `salvageText` (dated entries — unaffected, recovered 1 unchanged). **Residual:** a foreign file copying key names AND a numeric `bodyweight` still imports as near-empty — provenance unprovable by shape; sanitize + pre-restore snapshot bound it. Not attempted.

**Existing-fixture adjustments (pinned behavior unchanged; v400 precedent):** datum-less/signal-less fixture shells gained a payload key — unit: v2 round-trip (`:40`, now carries `{done:1}`), v371 `lastBackup` (`:197`), null-record `importMerge` (`:623`, dated entry added) and `backupDue` (`:660`, signal-only so `hasData` stays false), idx pins (`:1676`, `bodyweight` signal), `deloadSince` pins (`:1872`, signal), v380 300k-`{}` perf pin (`:1885`, signal — dated fillers would have bust the 5 MB ceiling), split pins (`test/split.test.js:79-81`, signal); e2e: `split.spec.js` seeds (`:116/:224/:258`, signal), `v133.spec.js` `openDay` (signal), B3-17 small-merge fixture (`progress.spec.js:95`, signal). No assertion text changed except the v2 fixture's expected `state`.

### Failing-first evidence (pre-fix, HEAD `64da2b4`)

Unit (`node --test test/store.test.js`):

```
✖ foreign-shaped files are rejected at the migrate boundary (v411) (0.3055ms)
✖ salvage counts no datum-less entry as recovered (v411 fold-in) (0.069333ms)
✔ a fresh install's legitimately-empty export still imports (v411) (0.044291ms)   ← accept-pin, green pre-fix by design
```

```
AssertionError [ERR_ASSERTION]: foreign liftHistory scalar: migrate must refuse
  actual: { v: 5, liftHistory: { foo: [] }, state: {}, … normalized empty payload … }
  expected: null
AssertionError [ERR_ASSERTION]: a junk entry carries no datum — nothing recovered
  actual: 1
  expected: 0
```

E2E (`npx playwright test e2e/enhancements.spec.js -g "foreign-shaped"`):

```
expect(locator).toContainText(expected) failed
Locator: locator('#modalMsg')
Expected substring: "Restore failed — not a Gym backup"
Received string:    "Backup restored — current data replaced ✓"
```

### Gate after fix

- `npm run check`: syntax + check-assets + check-ids + check-sw-cache OK; **390 unit pass / 0 fail** (387 baseline + 3 new).
- `npm run typecheck`: clean (exit 0).
- Targeted: `npx playwright test e2e/enhancements.spec.js` — **19 passed** (incl. the new v411 foreign-shape pin; the v400 bare-`{v:5}` pin green beside it).
- Full: `npm run e2e` — **464 passed / 0 failed** (463 baseline + 1 new).
- `node tools/check-sw-cache.js`: OK — 14 assets, digest `07ef4fed90569502`. `gym-v411`. Precache 337,912 B, **8 B headroom** (330 KB ceiling untouched; funded by condensing nine historical `store.js` comments).

commit: 5600796 (v411) — lead-verified: diff read, program.js/app.js diffs empty, gates re-run personally (390 unit / typecheck clean / 464 e2e). (8 older PENDING-LEAD placeholders in this file predate the fill-at-verify habit being applied consistently; left as-is — they belong to already-verified cells.)

## Cell AA — v412: Plan today skips a swapped lift (round 10 item 5, swap+Plan dormant-load)

**Defect.** The Plan handler (`app.js:1618-1632`) pre-filled `s.load` for a swapped lift from the ORIGINAL lift's history (`planFor` at `:1625`, write at `:1632`) and counted it (`up`/`down`/`keep` at `:1627-1629`). While `swapAlt` is set that load is dormant — the day row and lift view show `workingLoad`/`swapLoad` (`app.js:435`, `:591`, `:612`), never `s.load` — yet `planMsg` claimed the change ("Planned +1" for a lift whose visible load did not move), and the planned value resurfaced on un-swap (`app.js:1603-1611`, `s.swapAlt = null` exposes the dormant `s.load`). The number was correct FOR THE ORIGINAL lift (not corruption); the count was dishonest and the write pointless-while-swapped. Mirrors the B6-07 suggest hide (`renderSuggest`, `app.js:519`).

**Fix.** One condition: `if (s.swapAlt) return;` after the `done > 0` skip and BEFORE the `dflt`/manual check (`app.js:1623`). Placement reasoning: (1) after `done > 0` — an in-progress lift is invisible either way, same early-return shape, no behavior change there; (2) before `manual++` — `manual` only feeds the zero-change branch (`"Planned · no changes"` when `manual > 0 || !keep`, `:1634-1636`); a swapped lift counted as manual would force the "no changes" phrasing even when other lifts planned legitimately, and (when it is the only eligible lift) would say "no changes" for the wrong reason instead of the honest `!keep` path — post-fix a swapped-only day correctly reads "Planned · no changes". `planFor`, `deloadLoad`, the unswapped write, un-swap restore, and message copy are untouched; un-swap-then-rePlan recovery is automatic (done==0 + load==dflt path intact, pinned).

**Pin.** 1 new e2e (`e2e/alts.spec.js:416`, beside the B6-07 suggest-hide pins, reusing the house stored-state seed shape): swapped `fri:0` (`load` 60 = program default, `swapAlt` "Barbell back squat", `swapLoad` 10) + unswapped `fri:1`, each with two qualifying sessions (50×8 @2, top 6+2 → `planFor` "up" 52.5). Asserts: (a) summary counts ONLY the unswapped lift ("Planned +1", explicitly not "+2"); (b) stored swapped `s.load` still 60 / `swapLoad` still 10 / `swapAlt` intact, `fri:1` at 52.5; (c) un-swap shows the default 60 in `#loadVal` (no resurfacing planned value), re-Plan then applies 52.5 to `fri:0`.

### Failing-first evidence (pre-fix, HEAD `5600796`)

E2E (`npx playwright test e2e/alts.spec.js -g "Plan today skips a swapped"`):

```
expect(locator).toContainText(expected) failed
Locator: locator('#daySummary')
Expected substring: "Planned +1"
Received string:    "8 lifts · 24 sets · ~105 min · Planned +2"
```

### Gate after fix

- `npm run check`: syntax + check-assets + check-ids + check-sw-cache OK; **390 unit pass / 0 fail**.
- `npm run typecheck`: clean (exit 0).
- Targeted: `npx playwright test e2e/alts.spec.js e2e/swapfit.spec.js e2e/features.spec.js e2e/pass3.spec.js e2e/deload.spec.js` — **183 passed** (incl. the new v412 pin; features' U105/U161/U165 plan-note pins + pass3's Plan pins green beside it, no existing pin changed).
- Full: `npm run e2e` — **465 passed / 0 failed** (464 baseline + 1 new).
- `node tools/check-sw-cache.js`: OK — 14 assets, digest `88581f6ddc1e5843`. `gym-v412`. Precache 337,835 B, **85 B headroom** (was 8 B; 330 KB ceiling untouched; funded by condensing the ND-2 `loadMid` header at `app.js:586-588` — rule fully recorded in the v408 BACKLOG entry — to one line, net −77 B after the fix line).

commit: PENDING-LEAD

# TEST-REPORT — Cell AD-Fix (v414 critic fixup, round 10 item 3)

## v415 — N3 fixup: discharge only at settled ends; the bar never strands

- **Baseline (v414, HEAD `be43de4`):** 395 unit / typecheck clean / 473 e2e; precache **414 B headroom** (337,506 B under the 337,920 B ceiling; `node tools/check-sw-cache.js` OK, digest `6a492342af5bc0e3`). Lead-verified critic findings, re-verified in code before building (all line refs confirmed at HEAD): BLOCKER 2 — `dischargeReload()` at `apply()` entry (`app.js:979`) ahead of the effect loop; restctl idles state before returning effects (`restctl.js:211/:220`, `finishWorkout` effect at `:221`), so a skip-to-idle arrived clean and the reload ate `finishWorkout()` (banking/finalize/summary skipped). BLOCKER 1 — discharge wired only at `apply()`/visibility/`finishEdit()`; summary close, modal close, navigation-via-`resetEdit`, and `editValue.finish()` never evaluated it, while busy-Reload hid the bar (`:2623`) and visibility reshow was suppressed while `pendingReload` (`:1276`). The `saveFailed`/`staleSaved` early-return (`:272`) compounded both.
- **Design decision (A = option ii, hook-only; apply-end variant rejected on evidence):** an apply-END discharge during `finishWorkout` reads `pageIsClean() === true` whenever no save timer is armed (`resetEdit` ran, `timerIdle` idled, `commit()` not yet called — banking still pending at apply-end), so it would reload before `bankSessionLifts` unless gated by a finishing flag. The hook-only shape needs no flag: every hook is a settled user-action end, so nothing pending exists when discharge runs. `persistNow`-end discharge likewise rejected (fires inside `finishWorkout`'s commit — reload would replace the summary). `pageIsClean()` predicate byte-equivalent; `hadController` guard, passive-never-focus, print-hidden untouched.
- **Hook enumeration (every `dischargeReload()` call, post-fix):** `editValue.finish()` (after focus restore), `finishEdit()` (kept, after focus restore), `afterSummaryClose()` (after close+render+focus), `sheetFinishClose()` (the single modal-close choke — ×, backdrop, Escape, drag-dismiss, animated settle all route through it), navigation family `showDay`/`showProgress`/`openLift`/`navigateLift`/`switchDay` (after `resetEdit()+commit()+render()` + focus settle; `resetEdit`'s other callers are mid-action and deliberately NOT hooked), and the visibility-return handler (kept; reshow suppression removed). EXPLICITLY NOT hooked: `apply()` (entry or end), `persistNow()`/timer-commit, `commit()` — all can fire mid-flow.
- **Un-strand + copy:** busy Reload keeps the bar visible (`pendingReload=true ⟹ bar visible`; Later still dismisses, visibility-return re-shows); a save-blocked discharge clears `pendingReload` and shows the explanation; Reload under `saveFailed`/`staleSaved` writes bar copy ("Can't reload yet — save failed; use the save bar above." / stale variant) instead of dead-clicking. SHOULD-FIX 4: the restructured branches are pinned (clean immediate, busy defer + each discharge hook, saveBlocked gate).

### Failing-first evidence (pre-fix, HEAD `be43de4` + tests only — `npx playwright test e2e/sw.spec.js -g v415`, run per-pin since the file is serial)

```
✘ BLOCKER 2 — two-tap finish (sw.spec.js:264)
    locator('#summary') Expected: visible / Received: hidden — acc snapshot shows
    "Day 24/24 sets · done" + "Workout complete — nice work" (idle msg) with NO
    summary and NO banked sessionLog: the reload ate apply()'s finishWorkout effect.
✘ BLOCKER 1 — editValue close (sw.spec.js:319)
    TimeoutError: page.waitForFunction (boot counter never moved — editValue.finish
    never evaluated discharge; intent stranded, no visibility change involved).
✘ BLOCKER 1 — modal close (sw.spec.js:337)
    TimeoutError: page.waitForFunction (sheetFinishClose never discharged).
✘ BLOCKER 1 — summary close (sw.spec.js:354)
    TimeoutError: page.waitForFunction (afterSummaryClose never discharged).
✘ SHOULD-FIX 3 — Reload under saveFailed (sw.spec.js:381)
    locator('#updateBarText') Expected: "Can't reload yet — save failed; use the
    save bar above." / Received: "App updated — reload to use the new version."
    (static copy — silent dead click; save bar itself DID show).
✓ clean immediate-reload (sw.spec.js:401) — PASSED pre-fix (accept-pin; the
    branch was unpinned, now pinned).
```

Two harness subtleties found failing-first (drivers fixed, app untouched): (a) the BLOCKER 2 seed session must carry `day:"fri"` — the boot session is Sunday's, and the day-switch guard (`app.js:1481`) correctly refuses set logging on another day's session, so no rest ever started; (b) a real pointer click on Reload while a `.vin` input is open blurs it first — blur-finish commits and cleans BEFORE the handler runs, so the deferral never engages (the fix's semantics are correct either way; the pin uses an `evaluate`-click to exercise the busy path and keeps every post-click assertion). Pre-fix, the BLOCKER 2 pin additionally polls for "summary visible OR boot counter moved" so the failure asserts on the summary instead of timing out opaquely.

### Gate after fix

- `npm run check`: syntax + check-assets + check-ids + check-sw-cache OK (digest `86918dbc4976296a`); **395 unit pass / 0 fail**.
- `npm run typecheck`: clean (exit 0).
- Targeted: `npx playwright test e2e/sw.spec.js e2e/a11y.spec.js` — **69 passed** (incl. 6 new pins; the 2 v414 a11y N3 pins pass unchanged).
- Full: `npm run e2e` — **479 passed / 0 failed** (473 baseline + 6 new).
- `node tools/check-sw-cache.js`: OK — 14 assets, digest `86918dbc4976296a`. `gym-v415`. Precache 337,910 B, **10 B headroom** (414 B consumed + ~1,313 B overrun funded by condensing historical comments in `app.js` — bwFor banked-weight header, v389 fresher-tab, Prev-swap read, ND-2 ×3, N7 ramp, estimate grade, N12 chevrons, B5-05 switch note, import-button, SW/notify header, push overrides ×2, save-bar action header — rules unchanged where they live, reasoning in their BACKLOG entries; ceiling untouched). `program.js` untouched.

commit: PENDING-LEAD

# TEST-REPORT — Cell AE-Fix (v415 critic fixup, round 10 item 3)

## v416 — N3 discharge is scheduled, never synchronous in-handler

- **Baseline (v415, HEAD `4440a11`):** 395 unit / typecheck clean / 479 e2e; precache **10 B headroom** (337,910 B under the 337,920 B ceiling; `node tools/check-sw-cache.js` OK, digest `86918dbc4976296a`). The v415 critic re-review BLOCKED v415: BLOCKER-1R (clean-making settles that never evaluated discharge), SHOULD-FIX 1 (mid-handler discharges ate caller continuations), SHOULD-FIX 2 (`afterSummaryClose` discharged after its early return), SHOULD-FIX 3 (the `staleSaved` copy branch unpinned), NIT-1 (blocked copy never reset), NIT-2 (Later never cleared the intent), NIT-3 (dead `flushSave()` in `dischargeReload`) — all traces re-verified in code before building (rest-skip ends in `apply()` with no post-apply evaluation; the 250 ms coalesce clears `saveTimer` with no evaluation after; RIR/undo/restart/Plan/apply-load end in `commit()`→`persistNow()`; `switchDay`'s hook fires before `startSessionTimer()` in `sessBtn`/`startFresh`; `finishEdit`'s hook fires mid-`startEdit`; `editValue`'s Escape path calls `render()` not `commit()`; `afterSummaryClose` returns at the focus guard before its hook).
- **Fix (lead-approved — discharge is SCHEDULED, never synchronous in-handler):** `scheduleDischarge()` = idempotent `setTimeout(dischargeReload, 0)` (stacking-guarded, clears on fire). Schedule points: **apply-end** (after the effect loop + `renderRestView`), **persistNow-end** (sync path + 250 ms coalesce callback, including both refused-write returns), and the v415 settled hooks converted to schedule-only (`editValue.finish`, `finishEdit`, `afterSummaryClose` — moved BEFORE the focus guard per SHOULD-FIX 2, `sheetFinishClose`, navigation family, visibility-return). **Coverage analysis:** every busy→clean term transition now has a scheduled evaluation whose fire-time predicate check is authoritative — save terms clear only in `persistNow`/coalesce (both schedule); `editingValue` clears only in `editValue.finish` (schedules; the Escape path calls `render()`, never `commit()`, so persistNow never covers it — hook kept); `editSet` clears in `finishEdit` (schedules; its own `commit()` also schedules via persistNow-end — harmless duplicate deduped by the guard), `resetEdit` (navigation family schedules; `resetEdit`'s other callers are mid-action and reach a later schedule), and `advanceTo`'s `resetEdit` inside `apply()` (apply-end schedule covers the rest-skip settle); rest phase changes only via `apply()` (apply-end schedule) and `timerIdle`→`apply()`; modal/summary closes never commit (hooks kept there); navigation commits (persistNow-end + hook). **finishWorkout apply-end safety trace:** `finishWorkout`'s `timerIdle`→`apply()` idles the rest BEFORE `bankSessionLifts`, so at apply-end the predicate CAN read clean (`resetEdit` ran, phase idle, modal/summary hidden, no save timer armed, `commit()` not yet called) — but the discharge is now a `setTimeout(0)` that fires only after the synchronous `finishWorkout` stack completes (bank → finalize → commit → render → `showSummary`), where `summary.hidden === false` → the fire-time predicate BLOCKS the reload. `showSummary` is unconditional in `finishWorkout` (verified: no early return between `timerIdle` and `showSummary`), so the deferred evaluation can never eat banking or the summary — the deferral IS the safety property. **SHOULD-FIX 1 dies by construction:** no hook remains synchronous in-handler (only the timer callback and the visibility handler call `dischargeReload()` directly; neither has a caller continuation). **NIT-3:** the dead `flushSave()` dropped (the predicate already requires `!saveDirty && !saveTimer`; flushing would also mask the save-failure gate). **NIT-1:** both surfacing sites reset the bar text. **NIT-2:** Later clears `pendingReload`. `pageIsClean()` byte-equivalent; bar visible while `pendingReload` (except consensual Later); never focus; print-hidden; `hadController` guard; `saveFailed`/`staleSaved` never navigate.

### Failing-first evidence (pre-fix, HEAD `4440a11` + tests only — `e2e/sw.spec.js` v416 block, run per-pin since the file is serial)

```
✘ BLOCKER-1R(a) — skip-to-idle discharge (sw.spec.js:419)
    TimeoutError: page.waitForFunction (boot counter never moved — the skip
    settle ended in apply() with no post-apply evaluation; intent stranded).
✘ BLOCKER-1R(b) — coalesce-last discharge (sw.spec.js:435)
    TimeoutError: page.waitForFunction (sheetFinishClose evaluated against
    the armed saveTimer (busy); the coalesce callback cleared the last term
    with no evaluation after it).
✓ SHOULD-FIX 1 — scheduled discharge (sw.spec.js:471) — PASSED pre-fix twice.
    Timing-luck accept-pin, honestly recorded: location.reload() queues
    navigation, so startSessionTimer's stack finished first anyway (live
    probe at v415: the pill DID tick and runningSince WAS set pre-fix; the
    sync discharge inside switchDay still ate the intent's timing but not
    the observable outcome, and Location.prototype.reload interception does
    not engage in this Chromium — probed three ways). The pin asserts the
    persisted post-handler contract (clock resumed + persisted before the
    reload fires); the mechanism itself is pinned by construction (no sync
    in-handler discharge remains — grep-verified in the fix).
✘ SHOULD-FIX 3 — staleSaved copy (sw.spec.js:507)
    locator('#updateBarText') Expected: "App updated — reload to use the new version."
    Received: "Can't reload yet — another tab saved newer data; reload from the save bar above."
    (the blocked-copy pin itself passed pre-fix — the staleSaved branch was
    correctly implemented, merely unpinned; the failure lands exactly on the
    NIT-1 reset line.)
✘ NIT-2 — Later cancels (sw.spec.js:554)
    locator('#updateBar') Expected: visible / Received: hidden — after Later
    + skip-to-idle the page RELOADED (navigation settled), so the visibility
    return re-offer assert found the fresh document with the bar hidden.
```

Two harness notes from failing-first: (a) the SHOULD-FIX 1 pin's first shape (assert the pill ticks immediately after the click) passed pre-fix — the defect is real in the call order but masked by reload's async navigation; the final pin asserts the persisted post-handler state and documents the timing-luck explicitly rather than claiming a discrimination it cannot make. (b) The BLOCKER-1R(b) pin arms the coalesce under the open modal (`loadUp` click via evaluate — the modal covers the stepper) then closes the modal, so the coalesce callback is genuinely the last busy term to clear.

### Gate after fix

- `npm run check`: syntax + check-assets + check-ids + check-sw-cache OK (digest `bdc3492f7002cd0c`); **395 unit pass / 0 fail**.
- `npm run typecheck`: clean (exit 0).
- Targeted: `npx playwright test e2e/sw.spec.js` — **20 passed** (15 prior + 5 new).
- Full: `npm run e2e` — **484 passed / 0 failed** (479 baseline + 5 new).
- `node tools/check-sw-cache.js`: OK — 14 assets, digest `bdc3492f7002cd0c`. `gym-v416`. Precache 337,872 B, **48 B headroom** (10 B consumed + ~1,010 B overrun funded by condensing historical comments in `app.js` — v389 persistNow header, flushSave note, N3 bar header, ND-2 suffix, N41 spoken estimate, trend-window filter, import guard, stepper header, N8 guess, N2 per-side, undo/restart, v159 guard, partials cue, alternate-load, boot-bank note, file header, plus this cell's own comments trimmed — rules unchanged where they live, reasoning in their BACKLOG entries; ceiling untouched). `program.js` untouched.

commit: PENDING-LEAD

## Cell AD — v417: N2 multi-level undo (round 10 item 2)

### Verification of the sketch (line refs, current tree)

- Key `SNAPSHOT = STORE + "-snapshot"` (`store.js:23`); old write `snapshot()` (`store.js:680-682`, one-line `write(SNAPSHOT, JSON.stringify({at,label,payload}))`); old read `readSnapshot()` (`store.js:686-692`, `isObj(s.payload)` gate, junk `at`→0). `MAX_IMPORT_CHARS` at `store.js:704` (5,000,000); `SNAPSHOT_MAX_CHARS` added beside it in the N2 block.
- **Exactly six `snapshot()` call sites** (grep-verified): restart-lift `app.js:1586` (`pre-restart-lift`, bool→hint), replace `app.js:2109` (`pre-restore`), merge `app.js:2136` (`pre-merge`), reset-day `app.js:2403` (`pre-reset-day`), clear-all `app.js:2409` (`pre-clear`), snapshot-restore handler `app.js:2505` today (label `pre-snapshot-restore` — kept as the redo-push label). All six capture the bool (`saveResult(snapOk)` shape at `app.js:2096`; restart-lift hints instead, v404) — `snapshot()` keeps returning that bool, callers unchanged.
- **Readers of `readSnapshot()`:** exactly two — `updateFoot()` button render (`app.js:2014`) and the restore handler (`app.js:2500`). No boot-footer reader exists (the footer's snapshot naming is the button itself; `toISOString` appears only in the unit pin). `updateFoot` now reads the stack (depth matters); the handler reads the stack (pop/push-back).
- **`clearUndo()` (`app.js:1167`) is button-class only** (`appEl.classList.remove("can-undo")` — the set-level Undo affordance, synced by `syncUndo` `:937`). Call sites: apply-finish `994`, switchDay `1832`, replace `2117`, merge `2141`, clear-all `2413`, setSplit `2469`, restore `2527`, reloadFromStorage `2556`. None touches snapshot storage today; the destructive swaps snapshot BEFORE adopting, so the pre-swap payload becomes the undo entry by design — wiping the stack at any of these sites would destroy the undo they just created. Stack mutations therefore live only in `snapshot()` and the restore handler (minimal-risk rule, per the lead shape). Cross-split restore already `applySplit`s the adopted payload (v369, `e2e/split.spec.js:225`).
- **Downgrade verification:** old `readSnapshot()` on the new wrapper `{v:1,undo,redo}`: `isObj(s)` true, `isObj(s.payload)` false (`payload` is `undefined`) → `null` → button hidden, no throw. Pinned in the unit block (`raw.payload === undefined` after two pushes).

### Failing-first (HEAD `28bf1ac` + tests only)

```
ℹ tests 402
ℹ pass 395
ℹ fail 7
✖ snapshot stacks newest-first and reports depth (N2) — TypeError: S.readSnapshotStack is not a function
✖ the fourth snapshot drops the oldest (N2) — same
✖ a fresh snapshot clears the redo stack (N2) — same
✖ oversize stacks collapse to the newest entry alone (N2) — same
✖ a refused stack write leaves the prior stack intact (N2) — same
✖ a legacy single-slot snapshot reads as depth 1 (N2) — same
✖ junk stack entries are dropped or zeroed without throwing (N2) — same
```

```
e2e/enhancements.spec.js:346 › undo walks down the stack and redoes at the bottom (N2 v417)
  Error: expect(locator).toContainText("· 1 more saved") failed
  Received string: "Undo Clear (Nov 6)"
```

### Gate after fix

- `npm run check`: syntax + check-assets + check-ids + check-sw-cache OK (digest `7a5f9a3c34cec3b3`); **402 unit pass / 0 fail** (395 baseline + 7 new).
- `npm run typecheck`: clean (exit 0).
- Targeted: `npx playwright test` snapshot/undo/restart neighborhood (features/enhancements/progress/pass3/split) — **32 passed**, incl. U69/U70 (updated to `.undo[0].payload`, assertions byte-identical), v404 pair, pass3 quota pin, v369 split repaint.
- Full: `npm run e2e` — **485 passed / 0 failed** (484 baseline + 1 new).
- `node tools/check-sw-cache.js`: OK — 14 assets, digest `7a5f9a3c34cec3b3`. `gym-v417`. Precache 337,524 B, **396 B headroom** (48 B baseline; ~1,833 B overrun funded by condensing historical comments in `store.js`/`app.js` — rules unchanged where they live, reasoning in their BACKLOG entries; ceiling untouched). `program.js` untouched.
- Hook updates (shape-only): `e2e/features.spec.js` U69/U70 now read `.undo[0].payload` (the newest push) instead of the single-slot `.payload`; every assertion unchanged.

commit: 70f2d1a (Cell AD; TEST-REPORT hash line updated to the committed digest after the last app edit — see BACKLOG for the funding record)

# TEST-REPORT — Cell AF-Fix (v417 critic fixup, N2 close-out)

## v418 — redo becomes a stack; Undo×2 no longer destroys it

### The defect (critic BLOCK, lead-traced)

Restore handler (`app.js:~2515` pre-fix): the undo branch did `stk.redo = [moved]` (**assignment**). S0 —A→ S1 —B→ S2(live): Undo#1 → redo=[S2], adopt S1; Undo#2 → redo=[S1] overwrites [S2], adopt S0 — S2 exists nowhere. With the e2e shape it is worse: sets logged AFTER Clear all live only in the redo slot after Undo#1 (the handler `commit()`s the adopted payload over STORE), so Undo,Undo,Redo,Redo loses them silently. The v417 walk pin (`e2e/enhancements.spec.js:~346`) stopped after one Redo asserting S1, codifying the loss; `readSnapshotStack` also sliced redo to ≤1 (`store.js:~689`) and `trimStack` only ever popped undo.

### Direction model (verified by full walk trace before writing)

`nextDir` on the wrapper names the NEXT move the button offers. Every writer recomputes it from the post-move stacks (`nextDirOf`, keyed on `lastMoved`): continue the moved direction while that stack survives, else reverse. An initial `lastDir`-as-last-move variant was **traced and rejected on code evidence**: after Undo#1,Undo#2, `lastDir="undo"` with undo empty re-offers undo forever. Walk S0→S1→S2 (undo=[S1,S0]) → Undo#1 adopt S1 (redo=[S2], undo=[S0], next=undo) → Undo#2 adopt S0 (redo=[S1,S2], undo=[], next=redo) → Redo#1 adopt S1 (undo=[S0], redo=[S2], next=redo) → Redo#2 adopt S2 (undo=[S1,S0], next=undo) ✓. Depth-1 toggle: S0→S1 → Undo (redo=[S1], next=redo) → Redo (undo=[S0], next=undo) ✓. Compat: v417 `{v:1,undo,redo:[one]}` (no `nextDir`) reads losslessly; derivation empty-undo→"redo" else "undo"; legacy single-slot unchanged.

### Failing-first (HEAD `be0eb7c` + tests only)

Unit (`test/store.test.js` N2 block, 5 new — `npm run check` → **406 tests, 401 pass, 5 fail**):

```
✖ a v417 stack with one redo reads losslessly and derives nextDir (N2 v418) — nextDir undefined
✖ redo keeps the newest three through read, write, and trim (N2 v418) — redo sliced to 1
✖ oversize redo entries are trimmed into the shared byte budget (N2 v418)
✖ a fresh snapshot resets direction to undo and clears redo (N2 v418) — nextDir undefined == 'redo'
✖ nextDirOf continues a walk, then reverses at exhaustion (N2 v418) — not a function
```

E2E (critic repro, 1 new beside the v417 walk; its asserts untouched):

```
✘ 1 e2e/enhancements.spec.js:385:1 › undo×2 keeps the redo stack — redo×2 restores post-clear work (N2 v418 critic repro)
    Error: expect(locator).toContainText("· 1 more to redo") failed
    Received string:    "Redo snapshot restore (Nov 6)"
```

(Post-fix intermediate failure of the same pin at the final label — `Received: "Undo Snapshot restore (Nov 6) · 1 more saved"` — was a wrong test expectation, not a code defect: after two redos the undo-top is the last redo's `pre-snapshot-restore` payload, so "Undo Snapshot restore" is the honest label; the money assert — post-Clear sets byte-equal — already passed there. Fixed the expectation, kept the assert.)

### Gate after fix

- `npm run check`: syntax + check-assets + check-ids + check-sw-cache OK (digest `70d765c71b899259`); **407 unit pass / 0 fail** (402 baseline + 5 new).
- `npm run typecheck`: clean (exit 0).
- Targeted: `npx playwright test e2e/enhancements.spec.js e2e/features.spec.js --grep "undo|snapshot|Snapshot|restore|Restart|U69|U70"` — **40 passed**, incl. both walk pins, U69/U70, v404 pair, U27.
- Full: `npm run e2e` — **486 passed / 0 failed** (485 baseline + 1 new).
- `node tools/check-sw-cache.js`: OK — 14 assets, digest `70d765c71b899259`. `gym-v418`. Precache **337,863 B, headroom 57 B** (396 B baseline at v417; overrun funded by condensing historical comments in `store.js`/`app.js` — rules unchanged where they live, reasoning in their BACKLOG entries; ceiling untouched).
- **Concurrent-tree caveat (for the lead):** a second session edited this same checkout mid-cell — `program.js` (Sunday fly ↔ DB-lateral superset dropped, Khang's Dec 13 ask) + its staged tests (`test/program.test.js`, `e2e/features.spec.js`, `e2e/guideclamp.spec.js`, `e2e/sunday.spec.js`) and had already bumped `version.js` to gym-v418 / `sw.js` CACHE-HASH. The gate above was therefore run in an isolated worktree of `be0eb7c` + this cell's diff only (**407 / typecheck clean / 486**, digest `176cf47de6e9b0da`), then the fix was transported to this tree and the hash recomputed over both sessions' assets (`70d765c71b899259`, `check-sw-cache OK`, precache 337,863 B incl. their `program.js`). Only this cell's six files are in this commit; `program.js` is untouched *by this cell* — the other session must reconcile its hash when it commits (or the lead sequences them).

commit: PENDING-LEAD

---

# TEST-REPORT — Cell AG (gym UI/UX loop, survey round 11 T1-1 + T1-2 fold-in)

## v422 — reloadFromStorage strands saveDirty; blocked copy never resets at two re-surfacing sites

- **Baseline (v421, HEAD cc0ada1):** 408 unit / typecheck clean / 491 e2e; `node tools/check-sw-cache.js` OK, digest `a72c08e972ebf93a`; precache 337,072 B, headroom 848 B. Isolated worktree `gym-r11-wt`; `node_modules` symlinked for the gate and removed before commit.
- **Defect T1-1:** `reloadFromStorage()` adopts storage truth and clears `staleSaved` but never `saveDirty`/`saveTimer`. Strand: Update-bar Reload defers while busy → other tab writes → local `commit()` refused stale → save-bar Reload adoption leaves `saveDirty` true → `pageIsClean()` false forever → deferred discharge and cross-tab auto-adopt are dead until the next commit/flush. Hard constraint honored: `saveDirty` is NOT cleared in `persistNow`'s stale branch (divergent in-memory state must stay "unclean" so storage-event adopt can't silently discard it — v389); the 250ms coalesce clear at `:218` is pre-existing and untouched.
- **Fix:** in `reloadFromStorage()`, after adoption settles (roll/rehome + `lastSavedAt`/`staleSaved`, before render): cancel any armed save timer, `saveDirty = false`, then `scheduleDischarge()` (v416 setTimeout-0 primitive, never synchronous). **`saveFailed` NOT cleared** — every read traced (`syncSaveBar :159`, `blockReloadCopy :269`, `dischargeReload :282`, `saveResult :2105`, stale-branch assignments `:203`/`:218`, save-bar action `:2538`, `:2543`, update-bar block `:2647`): the flag describes the local write path (storage may be full), not the adopted payload; the save bar + Export consent must stay honest after a read-only adoption. No adverse consequence traced from keeping it. **T1-2:** visibility-return reshow and busy-defer re-surface reset `#updateBarText` to default copy (v416 surfacing-site shape); copy strings unchanged.
- **Failing-first evidence (HEAD cc0ada1 + tests only, tests appended as sw.spec.js `:582`/`:624`/`:651`):**
  ```
  ✘  1 e2e/sw.spec.js:582:1 › N3 (v422 T1-1): save-bar Reload adoption un-strands a deferred reload (11.6s)
      TimeoutError: page.waitForFunction: Timeout 10000ms exceeded.
        at bootBecomes (e2e/sw.spec.js:262:8)
        at /private/var/folders/ms/3mvh7n4x3_xfth8__w701lgc0000gn/T/opencode/gym-r11-wt/e2e/sw.spec.js:619:9  (await bootBecomes(B, n0 + 1))
      1 failed / 2 did not run (serial)

  ✘  1 e2e/sw.spec.js:624:1 › N3 (v422 T1-2): blocked copy resets on visibility return after recovery (5.3s)
      Error: expect(locator).toHaveText(expected) failed
      Expected: "App updated — reload to use the new version."
      Received: "Can't reload yet — save failed; use the save bar above."
        at e2e/sw.spec.js:647:48

  ✘  1 e2e/sw.spec.js:651:1 › N3 (v422 T1-2): blocked copy resets on the busy-defer re-surface after recovery
      Error: expect(locator).toHaveText(expected) failed
      Expected: "App updated — reload to use the new version."
      Received: "Can't reload yet — save failed; use the save bar above."
        at e2e/sw.spec.js:677:48
  ```
  Observable chosen for T1-1: the deferred-reload discharge itself (boot counter increments with no further action after save-bar adoption) — the direct invariant breach; the storage-event auto-adopt alternative was not needed since the full chain harness proved exact.
- **Harness note (found failing-first):** the refused-write must come through `commit()` (persistNow path keeps `saveDirty`); a coalesced stepper save takes the shipped `:218` callback clear and would not strand. The pin triggers refusal via a day-tab switch (switchDay → commit) while rest keeps the page busy, then idles via skip — the stranded flag is the only thing between the page and discharge.
- **Gate:**
  - `npm run check`: syntax + check-assets + check-ids + check-sw-cache OK; **408 unit pass / 0 fail** (unchanged).
  - `npm run typecheck`: clean (exit 0).
  - Targeted: `e2e/sw.spec.js` + `e2e/partial.spec.js` — **32 passed**.
  - Full: `npm run e2e` — **494 passed / 0 failed** (491 baseline + 3 new; 43.6 s).
  - `node tools/check-sw-cache.js`: OK — 14 assets, digest `dfade038b88b15ef`. `gym-v422`. Precache 337,072 → **337,793 B, headroom 127 B** (ceiling untouched; no comment condensation needed — the +721 B fix fits the 848 B headroom). `program.js` untouched.

commit: PENDING-LEAD

## Cell AE — round-10 item 4: font-metric tempo clip + 360px header overflow (gym-v421)

Isolated worktree `gym-ae-wt` at HEAD `5e51979` (gym-v420). Baseline lead-verified: 408 unit / typecheck clean / 487 e2e; precache headroom 10 B. Ships **gym-v421** (+3 e2e). NOTE: this worktree s `e2e/guideclamp.spec.js` is the PRE-drop version (both superset rows); the parallel session s rewrite of that file lands separately at merge (lead sequences) — the two versions were deliberately not reconciled here.

### Failing-first evidence (wide-font injection)

Font availability in the test Chromium (canvas measure of the 105-char superset cue, 15px 600): `system-ui` (SF) 724.6px, **Verdana 872.3px (+20.4%)**, DejaVu Sans 651.8px (still narrower than SF — rejected), Georgia 782.1px, Tahoma 776.4px, Arial 722.7px, monospace 942.2px. `document.fonts.check` true for Verdana. Plain Verdana (`*{font-family:Verdana!important}` via `addStyleTag`, no letter-spacing strengthening) reproduces BOTH defects on macOS — it is not merely a proxy: the guide geometry matches the Dec-12 Linux CI shape (guideBottom 304.03 pre-fix).

Pre-fix probe (temporary spec, deleted after capture):
- Guide, Verdana, 390x844, row 3 (Incline DB fly / DB lateral raise): `guideBottom 304.03, tempoBottom 325.03 (+21.00px below the clip), cueLines 3`.
- Header, Verdana, 360x800 (running session): tabs x 6.08 / 53.08 / 103.09, widths 44 / 47.02 / 54.63, pill 82.28 — **margin −7.92px** (tab 0 left of the header edge at 14). SF baseline: margin 0.00 (332.00 in 332).

Permanent pins run pre-fix (`npx playwright test e2e/guideclamp.spec.js e2e/layoutguards.spec.js --reporter=list`):
```
  ✘   1 e2e/guideclamp.spec.js:123:3 › guide clamp under a wide font (Verdana) 390x844 › the tempo line paints inside the guide on every Sunday superset lift
    Error: Incline DB fly ↔ DB lateral raise: the tempo line must end inside the guide block under Verdana (the 3-line clamp + nowrap hid it)
    Expected: <= 304.53125
    Received:    325.03125

  ✘   6 e2e/layoutguards.spec.js:210:1 › header holds under a wide font at 360x800 (Verdana injection)
    Error: day tab (Verdana) left inside
    Expected: >= 12
    Received:    6.078125

  2 failed / 10 passed
```

### Post-fix geometry (temporary probe, deleted)

- Guide, Verdana, 390x844: row 3 `guideBottom 327.22, tempoBottom 325.03 (inside; tempo wraps 2 lines)`, `scrollH 844 = innerH`; row 5 / control / row-3-at-667 all inside.
- Header, 360x800: SF tabs 44/44/46.17 + pill 72.55 (margin 0, right slack 0); Verdana 44/44/48.63 + pill 76.28 (margin 0, right slack 0). Row is still full by construction under both metrics — the pre-fix 7.92px Verdana overshoot is absorbed by the 22px reclaim. No tap target < 44px.

### Pin sweep (exact-width header risks)

Swept `e2e/layoutguards.spec.js`, `dayweek`, `a11y` for exact width/padding pins on `.daytab`/`.pill`/`.header`: all pins are containment + ≥44 + overlap + header-height ≤56 — none encodes the old padding exactly. No existing test needed updating.

### Gate after fix

- `npm run check`: syntax + check-assets + check-ids + check-sw-cache OK (digest `a72c08e972ebf93a`); **408 unit pass / 0 fail**.
- `npm run typecheck`: clean (exit 0).
- Targeted: `npx playwright test e2e/guideclamp.spec.js e2e/layoutguards.spec.js --reporter=list` — **12 passed** (9 existing incl. every SF pin byte-green + 3 new wide-font pins).
- Full: `npm run e2e` — **490 passed / 0 failed** (487 baseline + 3 new).
- `node tools/check-sw-cache.js`: OK — 14 assets, digest `a72c08e972ebf93a`. `gym-v421`. Precache 337,910 → **337,072 B, headroom 848 B** (10 B baseline; overrun funded by condensing historical comments in `style.css` — rules unchanged where they live, reasoning in the BACKLOG v421 entry; ceiling untouched). `program.js` untouched.

commit: PENDING-LEAD

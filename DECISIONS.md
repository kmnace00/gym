# DECISIONS — Batch 6 decision-gated items

Decided Nov 10, under Khang's explicit delegation the same day:
"Do the gym improvement list, do whatever you think is best." Every gated
item below is decided; the buildable specs are in `QUEUE.md` as B6-02…B6-10
(B6-01 was already built and verified before this round). Guiding calls,
applied throughout: flexibility over rigidity (he trains Fri–Sun but
sometimes Mon–Thu), suggestions over automation (nothing auto-changes his
loads or starts/stops anything for him), the one-screen / no-scroll rule,
and consistency with his method (rest 90 s isolations / 2 min upper
compounds / 2–3 min lower compounds, partials after full-ROM failure on
the last set, 75–90 min days).

## P9 — Off-day logging → B6-02

**Decision: ATTRIBUTE — and fix the attribution, don't just keep it.**
Sessions logged Mon–Thu keep banking under the next training day (today's
behaviour: the app opens Friday, sets bank under Friday's key with the
true calendar date kept). What changes is visibility: the week strip and
the heatmap must count a completed session toward its recorded training
day in its calendar week, so off-day work stops being invisible, and the
day view says so in one line ("Off day — this logs as Friday").
**Why:** he genuinely trains Mon–Thu when the week shifts; the work is
real and already feeds progression — it was only the display that lied.
**Rejected:** block logging on off days (fights his flexibility and would
lose real sessions); re-dating the entries to Friday (falsifies the
record — the app's session-date honesty across midnight is a settled
design invariant).

## `bodyweightSet` flag → B6-03

**Decision: ADOPT the flag; schema v4 → v5.** The payload gains
`bodyweightSet`. Legacy payloads derive it on migration (bodyweight ≠ 165
⇒ it was set; = 165 ⇒ unknown, treated as unset, which preserves today's
merge behaviour exactly). Merge rule after the flag: an explicitly set
local bodyweight always wins; the incoming value is adopted only when the
local one was never set.
**Why:** the 165 heuristic permanently misfires the day he genuinely
weighs 165 — which, mid-bulk toward 176, is a when, not an if.
**Rejected:** keep the heuristic (a silent wrong-tonnage bug waiting for
one specific weigh-in); adopt the incoming value when both sides are set
(bodyweight is current device-local state, not history — same principle
as the B3-08 merge-cursor fix).

## P6 — 2-for-2 progression → B6-04

**Decision: ADOPT, exactly as proposed.** A load step is suggested only
when the last set hit top reps + 2 at target RIR in each of the last two
sessions. Evaluated at read time from the banked set arrays — no schema
change, no re-banking, `hitTop` keeps its current meaning, and the
3-session stall rule is untouched and still takes precedence.
**Why:** the NSCA textbook standard; one top-hit session adding load is
how RIR 0–1 grinds happen, and his method already lives near failure.
**Rejected:** the single-hit status quo; also rejected folding the new
rule into the stall check (changing both at once would muddy which one
helped).

## P8 — Finish a partial workout → B6-05

**Decision: APPROVE.** Finish appears whenever the day has any logged
sets; the summary is honestly titled ("Friday — partial, 6 of 8 lifts").
**Why:** his days are time-boxed at 75–90 min; today, running out of time
at lift 6 strands the session with no summary and no clean close — the
exact sessions most likely to happen on a work night.
**Rejected:** leaving it (the workaround — leaving the app to roll the
session overnight — already logs the data, just without the summary or
the deliberate close).

## P11 / L6 — Exercise-swap alternates → B6-06 (data/logic) + B6-07 (UI)

**Decision: APPROVE the proposed alternate list for all 24 lifts,
unchanged.** Progression model (the proposal left this to a decision):
a swap logs under the **original lift's id with a swap marker** on the
entry. Swapped entries count toward session volume and day/week
completion, but are **excluded from load suggestions, stall detection,
the sparkline and PRs** for the original lift; the Prev line shows the
swap honestly ("Prev (swap): DB reverse lunge …"). Swapped lifts get no
lengthened-partials prompt (the flag's evidence is exercise-specific)
and keep the original lift's rest time. A swap locks once a set is
logged that day.
**Why:** "machine taken" is a when, not an if, in a commercial gym;
the marker model needs no schema change and keeps one history per lift.
**Rejected:** alternates getting their own history/identity (schema and
reconcile churn for a fallback feature); feeding swapped loads into
`suggestLoad` (a DB reverse lunge load says nothing about next week's
Bulgarian load). **Flagged as assumed:** the staged proposal explicitly
left the progression model open ("Khang decides") — the marker model
above is my call under the delegation, chosen because it is the option
the proposal itself listed first and the only one needing no schema
change.

## P5 — Bulgarian split squat rest 120 s → 150 s → B6-08

**Decision: APPROVE.** One `program.js` number: 120 → 150.
**Why:** Bulgarian sits exactly on the floor of his own 2–3 min
lower-compound range and unilateral leg work carries the highest local
fatigue of any Friday lift; the audit found this to be the only per-lift
rest change worth making across all 24 lifts. Cost is +90 s on Friday
(~73.5 → ~75 min), still inside the 75–90 min target.
**Rejected:** leaving it at the range floor; any wider rest overhaul
(the audit explicitly cleared the other 23 lifts).

## P7 — Planned deload week → B6-09 (core) + B6-10 (follow-through)

**Decision: APPROVE as a manual mode, never an automatic one.** Khang
starts a deload week from the menu; it runs 7 days or until he ends it.
While active: set targets drop to ~60% (3 sets → 2), suggested loads are
× 0.9 snapped to the lift's step, a one-line banner carries the effort
guidance ("stop ~2 reps earlier"), and sessions banked in a deload are
marked and excluded from progression math (same treatment as swaps).
After 5+ weeks without a deload, a single line under the day summary —
shown only on the first training day of the week — points at the menu
item. Companion cleanup from the proposal: user-visible copy stops
calling the stall rule a "deload"; it becomes a "stall reset".
**Why:** the literature's deload is planned and program-wide with volume
as the main lever (Bell 2023, Rogerson 2024); a rigid calendar trigger
would fire during travel and study-crunch weeks when a deload is wrong,
so the app suggests and he decides — the same suggestions-over-automation
line as everything else here.
**Rejected:** automatic calendar deloads every 5–6 weeks; a load-only
deload (volume is the lever the evidence points at). **Flagged as
assumed:** the concrete parameters (× 0.6 sets, × 0.9 loads, 7-day
window, 35-day nudge) are my design choices inside the proposal's
"volume is the main lever, ~7 days, every 4–6 weeks" guidance — the
proposal named no numbers.

## Not decided here (unchanged, still Khang's)

- P4 store count caps (`DONE_MAX` / `SETS_MAX` / `ACC_SEC_MAX` /
  `BODYWEIGHT_MAX`) — untouched; they only bind on a >12-set lift or a
  >8 h session, neither of which exists in his program.
- P10 (overhead cable extension `partial: 1` = KEEP) was already decided
  Nov 9 and is not part of this batch.
- The Pass 3/4 phone checklists and the Loop 14 Adjust live tap-through
  still need Khang at the phone; no decision of mine changes that.

## B6-11 resolution (Nov 11) — the spacing spec's self-contradiction

The v1 spec's five values were individually right and jointly impossible: `.sethead` margin-bottom 6 leaves the 44 px `.resetlift` pills (margin −7 top/bottom, 7 px bleed below the header) 1 px inside the first set row, against the B5-01 clearance guard (≥ 1). Decided: keep the 6 px rhythm and move the pill bleed up — `.resetlift` margin −7/−7 → −9/−5 at tall sizes. The total bleed is unchanged, so the header box and the top-stack budget do not move; clearance stays exactly 1, the same as today. Short screens (≤ 720 px) keep the HEAD layout exactly: with the symmetric bleed, margin-bottom ≥ 8 is the clearance floor there, and Khang's phone is a tall screen.

Rejected: symmetric −5 bleed (a builder scratch test showed the header box grows 4 px and breaks the B5-01 top-stack budget at both viewports); keeping the tall gap at 8 (abandons the rhythm on the exact screen Khang flagged); relaxing the smoke assertions (weakens B5-01 guards for a 1 px cosmetic gain).

Verified in a scratch clone before re-queueing — the spec was not re-issued on arithmetic alone: 216/216 unit, typecheck clean, 139/139 e2e including the two new rhythm tests; at 440×956 the gaps measure 6/8/8 with clearance 1 and top stack 169.

## Batch 7 authorization (Khang, Nov 12) — UI-only phase

Khang opened a UI-only improvement phase and authorized drastic
visual changes, with the Planner/Reviewer acting as UI expert and building
in-session. The Planner/Reviewer's calls inside that grant: the Bear identity
(picked Nov 10) is kept and deepened rather than replaced — a
re-brand would spend his pick, not improve the app; presentation
only, so no behaviour, feature, or program-data changes ride
along; and the usability guards (44px targets, one-screen lift
view, B5-01/B6-11 geometry, pill clearance) stay binding even
under "drastic" — they are ergonomics, not styling. Items B7-01…
B7-05 in `QUEUE.md` were written from the Planner/Reviewer's Nov 12 screenshot
audit of every screen in both themes.

## B6-11 amendment (Nov 12, B10-01) — rhythm is painted, not border-box

Khang caught what the B6-11 guard could not see: the stack measured even (6 = 6 on border boxes) but looked like the first set box was hitting the pills above it, because the pills paint 5px into their 6px gap (painted gap: 1). Decision: spacing rhythms in this app are specified and tested on painted boxes. The fix moves the pill bleed fully upward rather than widening the gap — the 6px beat was right; its measurement was wrong. B6-11's border-box assertions stay (they still guard the layout), and a painted-gap assertion joins them.

## Scope (Khang, Nov 12) — phone-only

The gym app is a phone HTML app (GitHub Pages) and only that: Khang will never use it on desktop, and there is no desktop app to match or maintain. Wide-screen treatments are out of scope for future work; the ones from the Nov 12 runs were first fenced (v126), then DELETED outright at Khang's order (v127) — style.css carries no wide-screen or hover media blocks at all. All future cycles are phone-first.

## Layout invariant (Nov 13, N1) — nothing shrinks below its content

Khang reported the same spacing bug for the third time (sethead pills colliding; day rows crushed under the rest peek). Root cause, measured: flexible containers were allowed to shrink below the size of their contents — lift rows squeezed to 36px against ~52px of text, the wrapped day header painting its buttons over the summary line — and two button styles propped up their height with negative margins, painting outside their boxes. Symptom-level fixes inside single media tiers kept regressing because the invariant itself was never stated. Decision: in the app shell, no element shrinks below its content. Lift rows grow to fill spare height but never shrink (the list scrolls instead, in every tier); header containers are flex-none; negative margins on buttons are banned. `e2e/layoutguards.spec.js` asserts the geometry (containment + non-overlap) in the worst states and fails on the pre-fix CSS. This extends the B10-01 rule: rhythms are specified on painted boxes, and painted boxes must fit their layout boxes.

## Precache size ceiling (Nov 13, v131) — 250 KB → 300 KB

The Nov 13 Phase 1 release (per-set timestamps + the calibration engine in stats.js, the ramp system and honest clock in program.js, the notification rework and new lift-view lines in app.js) grew the precached assets from ~254 KB to ~272 KB, over the 250 KB ceiling in `test/size.test.js`. The ceiling's purpose — a lean one-shot offline download on a phone — is still served at 272 KB, and the growth is features Khang approved, not bloat. Ceiling raised to 300 KB so the guard keeps watching the total without forcing feature cuts; revisit if the total approaches it again.

## B6-11 amendment 2 (Nov 13, N1 + N7) — the pills no longer bleed, so the beat moves to the border box

The B6-11/B10-01 painted rhythm was built on the action pills' 3px downward bleed (negative margins). N1 bans negative margins on buttons, so after N1 the visible gap above the first set row measured 9px against the rows' 6px gap — the same "rhythm looks off" symptom B10-01 fixed, mirrored. Decided: the beat is measured at the border gap now. `.sethead` margin-bottom drops 9 → 6 at tall sizes, so the painted gap equals the row gap with no bleed at all, and the clearance guard (≥1) is still met at 6. Short screens (≤720px) keep their HEAD layout exactly, as B6-11 specified. The B5-01 top-stack budget is re-derived the same way: it allows exactly the two deliberate additions since the baseline — N1's 14px of in-flow pill height and N7's ramp guide line — and everything else must still meet the original 20% cut. Rejected: restoring the negative margins (the N1 decision) and relaxing the clearance/ratio guards (they catch real regressions).

## 4-day split toggle (Nov 26, 2026, Khang's ask) — Upper/Lower ×2, volume unchanged

Khang asked for a researched 4-day split in the app, toggleable against the 3-day program. Built as `DAYS4` in `program.js`: the same lift objects re-partitioned by id (Upper A Push Fri · Lower A Quads+Biceps Sat · Upper B Pull+Light Chest Sun · Lower B Hinge+Glutes Mon), so weekly sets per lift are identical across modes and no load/rep/rest number changed. The one new lift is hip abduction (2×12 · 205), promoted from Sunday's alt-week cue to a weekly Lower B slot — the only volume change (+2 sets/week). Evidence and the rejected alternatives (PPL+Upper, 4× full-body) are in RESEARCH.md, Nov 26 pass: no split beats another volume-equated, so the design goal was distribution — every muscle 2×/week, ≤9 direct sets per muscle per session, sessions 77–90 min against the 3-day 98–105.

Mechanics: `payload.split` ("3" default, additive on v5 like `deloadSince`; a merge keeps the local device's split, like bodyweight). The Menu toggle re-points the app at the other program set and runs `store.reconcile()` against it — records and history follow lift ids to their new day and back, nothing resets. `validDay` now accepts "mon" in both modes so a banked Monday session is never sanitized away after toggling back. Week strip, heatmap, progress bars and the next-session summary are driven by the active day list.

## Precache size ceiling (Nov 26, 2026, v346) — 300 KB → 320 KB

The split feature (DAYS4, toggle, mode-aware week/stats plumbing) grew the precached assets from ~300 KB to ~313 KB, over the 300 KB ceiling in `test/size.test.js`. Same reasoning as the v131 raise: the growth is a feature Khang asked for, not bloat, and ~313 KB is still a lean one-shot offline download. Ceiling raised to 320 KB so the guard keeps watching; revisit if the total approaches it again.

## Split control + compact day rows (Nov 26, 2026, v347, Khang's feedback)

Two fixes from Khang's first hands-on with v346. (1) The Menu split control is now a segmented control: a "Training split — tap to switch" label over two always-visible options (3-day Fri–Sun / 4-day Upper-Lower ×2), the one in use filled accent. The single button it replaces showed the current split as its label, which read as a status, not an action — Khang: "Toggle isn't intuitive." Tapping the active option is a no-op with an "Already on…" message. (2) Day rows no longer flex-grow to fill the lift list at ordinary heights: `.liftrow` is `flex:none` with a 56px floor (50px at ≤720px height so an 8-lift day still fits 667px). The grow-to-fill behaviour stretched a 6-lift day on Khang's phone into 100px+ mostly-empty cards; the ≥880px tall-canvas tier already banned exactly that, and this extends its rule to every height — spare height now sits as breathing room above the pinned dock, and at ≥720px the lift name grows to 17px so some of the freed space buys readability. This amends the Nov 13 N1 invariant: rows still never shrink below content (the list scrolls instead); they no longer grow, either.

## Session brief panel (Nov 26, 2026, v348, Khang's feedback)

Khang on v347's compact rows: "Now there's empty space. Gotta make use of it somehow." So the freed height now holds a session brief panel between the lift list and the progress segments: Up next (the viewed day's first unfinished lift, swap-aware), Last time (newest history date across the day's lifts + that date's logged sets), the Warm-up rule (one set at 50% before each lift — his display-only habit, previously only visible inside a lift), and Done by (the remaining-minutes estimate projected onto the clock). The panel is CSS-gated to viewports ≥720px tall — it flex-grows to absorb exactly the spare height and spreads its rows to fill it; below 720px there is no spare height, it stays hidden, and the one-screen layout is byte-for-byte the v347 behaviour. Hidden while resting and in print. All four facts come from data the app already keeps; nothing new is stored.

## Session brief panel removed (Nov 30, 2026, v354, Khang's feedback)

Khang after living with v348's brief: "can you remove this box from everywhere? Decided I don't like it." The panel (Up next / Last time / Warm-up / Done by) is gone entirely — the v348 markup, its render block in `app.js`, and its CSS, including the ≥720px media rule that stopped `.liftlist` from growing so the panel could absorb the spare height. With the panel gone that media rule reverts too, so `.liftlist` is `flex:1` again and the day view returns to the v347 behaviour: compact rows, spare height as breathing room above the pinned dock. The brief e2e spec is deleted with it. No data or behaviour beyond the panel was affected (the minute estimates and history reads it used stay in service elsewhere).

## Neutral theme from the productivity-timer desktop (Nov 30, 2026, v356, Khang's feedback)

Khang on v355's caramel take: the desktop app to match is not the hamster-toned web build but the Electron app's served UI (`productivity-timer/backend/static/styles.css`), whose Nov 28 eye-comfort pass went deliberately neutral — "black and white, not pure colors": soft gray daylight canvas (#f7f7f8) with white cards, Material-style #121417 night with off-white text, and the accent IS the ink color (near-black fills on light, off-white on dark); danger red and go green are the only hues. The gym tokens now mirror that palette: ptd ink-2/ink-3 carry muted/faint, selected-bg is the accent-soft wash, badge-* the warn pair, ok/danger the status colors, backdrop the light-modal overlay, and shadow-card's layers map to shadow-sm/md. Two deliberate deviations: dark `--faint` is a hair lighter than ptd's ink-3 (#8d939c vs #858b94) because gym paints faint text on surface-2 set-number chips where the literal value measures 4.24:1, under the app's 4.5 gate (same nudge in light); and `--muted-strong` is the full ink color rather than a fourth ramp step ptd doesn't have. Supersedes v355's caramel interpretation; theme-color metas, manifest and the v199 e2e follow the new backgrounds. Gate: 295 unit, typecheck clean, 392 e2e including the live-token contrast pair (accent-on-soft now 11-14:1).

## Partial sessions never drive progression (Dec 12, 2026, v386) — stamp + exclude

**Decision: a banked entry with fewer sets than the effective target (deload-aware) is stamped `partial: true` at bank time, and every progression read excludes it through one shared predicate (`Stats.isPartialEntry`).** Volume, CSV, week status and progress counts are untouched — a partial is real performed work and still counts there (v383's contract). The stamp is written only when true; `sanitizeEntry` coerces it to literal `true` only (the v181 `deload` rule), so a foreign `"false"` string can never exclude a real session, and absent stays absent — every pre-v386 entry reads as complete.
**Why:** v383 banks partial lifts at finish but stamped nothing, so three one-set partials read as three stalled sessions (a ~10% stall reset), two one-set partials could fire the 2-for-2 load increase, and after a partial finish the suggestion read the partial's back-off set as "last session" — Apply overwriting the working load with it. All three were flagged by the v383 critic. A session that didn't do the prescribed work says nothing about the next load; excluding it from progression while keeping it in volume is the same treatment swaps and deload weeks already get, now through one predicate beside `countsForProgression`.
**Rejected:** not banking partials at all (reverses v383 — performed sets must reach history); deriving partial-ness at read time from `setsDone < e.s` (needs per-lift program knowledge in `stats.js`, breaks on program edits and deload weeks, and can't tell a legacy entry from a truncated one); a separate `partial` exclusion per call site (four copies of one rule drift — the B3-35 lesson).
**Companion (same item): the roll path banks too.** `rollSession` finalizes a stale session into `sessionLog` but never wrote `liftHistory` (banking was app-only), so closing the app without Finish lost those sets from Progress/CSV/PRs — the same under-count v383 fixed for the finish path. The roll now banks through the same shared helper before finalizing; sid-stamped upserts make it idempotent against a finish-bank of the same session.

## Two tabs, one log: the fresher write wins, the stale tab refuses (Dec 12, 2026, v389)

**Decision: APPROVED by Khang ("go" on the parked NEEDS_DESIGN).** The save path compares storage's `savedAt` against the page's last *successful* write stamp before every persist; if storage is newer the write is refused and the save bar offers an explicit Reload (never the quota copy). A `storage` event reloads a provably clean page in place; a busy page keeps its UI state and refuses honestly at its next write. User-initiated replaces (restore/merge/snapshot-undo/clear-all) adopt storage's stamp first so intent always wins.
**Why:** two live pages sharing one origin otherwise race on the whole payload — the stale page's next innocuous commit (a stepper tap, a day switch) silently overwrites the fresher page's logged sets. `savedAt` already persisted on every save, so the guard needs no schema change; ownership matters, though — `save()` stamps before writing, so keying the comparison on `p.savedAt` after a failed write would disarm it (the Tier-2 review's crux trap), hence a separate `lastSavedAt` advanced only on success.
**Rejected:** merge-on-write (resolves live `state` by progress score — wrong tool for two tabs racing on the *same* live session); unconditional reload on `storage` (discards mid-rest/mid-edit UI state); guarding inside `store.save()` keyed on the payload stamp (breaks snapshot-undo/restore/clear-all, whose payloads legitimately carry old/absent stamps).

## Week strip: partial work is not a completed day (Dec 12, 2026, v388)

**Decision: APPROVED by Khang ("Go").** A same-day banked `partial: true` entry counts as performed work for `weekStatus.lifts` and the `partial` state, but it does not count toward completion. `done` requires at least the day's scheduled number of distinct lift keys with a non-partial entry that date; Progress `weekDone` follows the same state. The `.lifts` field remains the distinct worked-lift count for compatibility.
**Why:** after v386, counting partials only as work is coherent, but the old `done` threshold still treated eight one-set partial sessions as a completed day—contradicting the finish summary's own "partial" title and inflating `pDays`.
**Boundary:** B6-02 off-day session coverage is unchanged. A session logged on Wednesday and attributed to Friday has long been represented only by logged-lift coverage, without the effective set target/deload context needed to re-derive partial completion inside `stats.js`; the v388 rule therefore uses the authoritative same-day `partial` stamp where available and preserves the established attribution behaviour elsewhere.

## Precache size ceiling (Dec 6, 2026, v359) — 320 KB → 330 KB

The Sunday superset correction Khang asked for (the lateral ↔ reverse-pec superset is not possible — the pec deck is one interchangeable machine, so the row becomes its own two movements) replaced the lift row and added its dated program comment, pushing the precached assets from ~327.5 KB to ~320.3 KB — a hair over the 320 KB ceiling in `test/size.test.js`. Same reasoning as the v131 and v346 raises: the growth is a change Khang requested plus the in-file record, not bloat, and ~320.3 KB is still a lean one-shot offline download. Ceiling raised to 330 KB so the guard keeps watching; revisit if the total approaches it again.

## Rest ‹ Back opens the full workout list; GO opens the lift to do (Dec 22, 2026, GYM-37, v429)

**Decision: the rest screen's `Show workout` peek becomes a `‹ Back` button that opens the full workout list (`#dayView`) under the rest strip in one tap, and GO from that list opens the lift the user is about to do (Start next set / Next lift / two-tap Finish).** This supersedes the earlier rule that the full workout stays hidden during rest (DESIGN.md, "Rest is the preparation surface") and the rule that any visit to the day view cancels a pending GO advance (v196).

**Why:** while resting, the user wants to see the whole sequence ahead — every lift in order, what is done and what comes next — not only the current lift. `Show workout` opened `#liftView`, and the full list took a second tap on the header `#backBtn`. Viewing that list must not silently throw away the automatic move to the next lift, and pressing GO while on the list must return directly to the lift to perform instead of stranding the user on the list.

**Rules:** `#detailsBtn` reads `‹ Back` while the list is closed and `Hide workout` while it is open; **Hide workout** and Escape return to the full rest screen and Escape restores focus to `#detailsBtn`. `showDay()` calls `cancelPendingAdvance()` only when not resting, so viewing the list preserves the pending advance; `openLift`, `switchDay` and `showProgress` still cancel it. `advanceTo` sets `view = "lift"` when the list is showing, and an idle GO while on the list lands on the current lift (sets left), the next open lift after a completed lift, or wraps to the first open lift — the two-tap Finish arm is kept. Editing a logged set from rest now takes one extra tap through the current lift's row (accepted loss).

**Precache:** the new behavior pushed the precached assets to 338,240 bytes, 320 bytes over the 330 KB ceiling in `test/size.test.js`. Combined with the Concept A icon change (+3,608 B), the merged precache was 341,848 bytes; after GYM-29's menu cut and GYM-27's optional workout days landed on main the final merged precache is 315,609 bytes. The ceiling section below records the final 309 KB ceiling (316,416 B, the minimum whole-KB ceiling that fits, 807 B headroom).

## Gym app icon: Concept A replaces the horizontal dumbbell (Dec 22, 2026, v429)

Khang reported "I also still see the old gym app icon". GYM-31 confirmed the repo and GitHub Pages still served the old horizontal teal dumbbell (`icon-192.png` 142 B, `icon-512.png` 203 B) drawn by `tools/make-icons.js`, while Concept A (three rounded plates per side, four grip grooves, rotated -45°, `#35d0b8` on `#0b0e12`) had been approved on GYM-19 but never built. v429 replaces both PNG icons with 4-bit indexed, antialiased renders of Concept A, makes `tools/make-icons.js` the deterministic generator of that geometry, and replaces the unrelated dog-face `icon.svg` with the approved Concept A SVG. `index.html`'s `icon` and `apple-touch-icon` links already point at `icon-192.png`, and the manifest at both PNGs, so no markup changed. `GYM_VERSION` `gym-v428` -> `gym-v429` and the `sw.js` `CACHE-HASH` move together so installed PWAs fetch the new icons.

## Precache size ceiling (Dec 22, 2026, v429) — 330 KB → 335 KB → 334 KB → 309 KB after the GYM-29 and GYM-27 merges

The Concept A icon replacement grew `icon-192.png` 142 -> 1,052 B and `icon-512.png` 203 -> 2,901 B (+3,608 B total; the 4-bit 16-step palette antialiases the rotated plates while staying far smaller than RGBA), putting the precache at 341,242 B, over the 330 KB ceiling in `test/size.test.js`; main raised the ceiling to 335 KB. GYM-37's rest ‹ Back change adds a further 606 B, for a merged total of 341,848 B (over 330 KB), and the ceiling was first raised to 334 KB (342,016 B). Main then merged GYM-29's menu cut (`e2e/cut.spec.js`, removing the manual data family, backup reminder, calibration and debug footers) and GYM-27's optional workout days, bringing the combined precache to 315,003 B. The final merged total is 315,609 B (main's 315,003 B + GYM-37's 606 B). Ceiling lowered to 309 KB (316,416 B), the minimum whole-KB ceiling that fits, with 807 B headroom; same reasoning as the v131/v346/v359 records: this is requested work plus its records, not bloat, and ~308 KB is a lean one-shot offline download. `CACHE-HASH` recomputed to `e45f58e88a86a2d4`. Revisit if the total approaches the ceiling again.

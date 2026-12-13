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

commit: PENDING-LEAD

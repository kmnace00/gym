# gym-push — the rest-timer push Worker (P2)

A suspended web page cannot fire anything: the in-app rest banner rides the
page's 200 ms tick loop (`app.js`), so with the phone locked or the app
backgrounded the code that would show the notification never runs. This
Worker is the fix — the app hands it each rest's schedule at rest start and
the Worker sends the Web Pushes at the right moments; a push wakes the
service worker (`sw.js` `push` handler), which shows the banner even on a
locked phone. iOS 16.4+, Home Screen install required (yours qualifies).

One Durable Object (`Scheduler`) holds subscriptions, pending rows and a
`seq` counter; `setAlarm` (never cron) wakes it when a row is due.

## Deploy (once)

```sh
cd worker
npm install                        # wrangler only — nothing at runtime

npx web-push generate-vapid-keys   # needs npx; prints PUBLIC + PRIVATE

npx wrangler login
npx wrangler secret put VAPID_PUBLIC_KEY    # paste the public key
npx wrangler secret put VAPID_PRIVATE_KEY   # paste the private key as printed

npx wrangler deploy                # prints https://gym-push.<subdomain>.workers.dev
```

The private key from `generate-vapid-keys` is the raw 32-byte scalar; the
Worker wraps it into PKCS8 itself, so paste it exactly as printed. Paste the
*same* public key into both `VAPID_PUBLIC_KEY` (above) and `PUSH_VAPID` in
`app.js` — the two copies are never cross-checked at runtime, and a mismatch
only shows up as silently dropped pushes.

Then wire the client: put the printed workers.dev URL into `PUSH_API` and the
public key into `PUSH_VAPID` in `app.js` (both constants sit right above the
push block, commented), commit, push — the Pages deploy picks it up.

`wrangler.toml`'s `ORIGINS` var lists the browser origins allowed to call the
API — check it matches the deployed Pages origin (the default assumes
`https://kmnace00.github.io`).

## Verify without the phone

```sh
npx wrangler dev                   # serves http://127.0.0.1:8787
# in another terminal — subscribe with a shaped subscription. p256dh must be a
# real 65-byte P-256 public key (0x04 + 64 bytes); zeros are rejected ("keys"):
P256DH=$(node -e 'console.log(require("crypto").createECDH("prime256v1").generateKeys().toString("base64url"))')
curl -s localhost:8787/api/subscribe -H 'Content-Type: application/json' \
  -d '{"subscription":{"endpoint":"https://fcm.googleapis.com/x","keys":{"p256dh":"'"$P256DH"'","auth":"AAAAAAAAAAAAAAAAAAAAAA"}}}'
```

The unit tests in `test/worker-push.test.js` (repo root, `npm run check`)
prove the crypto (encrypt→decrypt round-trip, VAPID signature verify),
validation, seq ordering and alarm picking against the same code the Worker
runs — everything except the actual delivery to a push service.

## Notes

- **Capability, not accounts**: the id returned by `/api/subscribe` is an
  unguessable UUIDv4 stored in the browser's localStorage; `/api/schedule`
  and `/api/cancel` only accept a known id. Anyone who can guess nothing can
  do nothing. Banner text is fixed Worker strings plus a sanitized lift line,
  so even a leaked id cannot put arbitrary text on your phone.
- **Ordering**: every request carries a monotonic `seq`; the DO drops
  anything at or below the last applied seq, so two requests racing (cancel
  vs reschedule) can never land out of order.
- **Timing**: while the page is visible, the GO push fires 4 s *after* the
  in-app GO time so a live page cancels its own push at GO (its tick beats
  the alarm by ~3.5 s); when the page is hidden, GO fires at rest end (on
  time) and a suspended page gets the banner — which is the entire point.
  The 10 s heads-up push is armed when the page goes hidden
  (`visibilitychange`), so an on-app rest never banners; a late schedule
  fires due rows immediately instead of rejecting the whole rest.
- **Clearing**: the declarative payload sets top-level `mutable: true` so
  iOS wakes `sw.js` and allows the banner to be closed later (immutable
  declarative banners never close on iOS). `sw.js` schedules a close of the
  `gym-rest` tag at 32 s — past WebKit's 30 s minimum before `close()` works
  — and a newer push resets that timer; the page also clears on app return,
  boot, and rest state changes. A push that arrives while the app is closed
  can only be closed by the service worker while it stays alive, or when the
  app is next opened (iOS allows no silent remote dismissal).
- **Accepted races**: delivery lags the alarm by ~1–3 s; skipping a rest on
  the app while the alarm is already firing may still deliver a truthful
  banner; being offline when a rest starts means no away push for that rest
  (the boot cancel that clears a dead page's rows is likewise best-effort —
  offline at reload can leave one stale row, cleared on the next cancel).
- **Privacy**: the DO stores your subscription and each rest's timing plus a
  ≤24-char lift line (Cloudflare encrypts DO storage at rest). Nothing else.
- **Free plan fit**: SQLite-backed DOs are included on Workers Free; a
  workout uses a handful of requests and alarms, far under the daily
  allowances.
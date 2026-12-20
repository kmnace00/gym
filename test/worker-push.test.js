/* The push Worker's machinery (P2): RFC 8291 encryption, RFC 8292 VAPID,
   validation, seq ordering and the Scheduler's storage/alarm behavior —
   the exact code the Worker runs, executed by Node's WebCrypto. The
   encrypt→decrypt round-trip and the JWT verify are executable specs:
   any drift in the crypto breaks these tests before it breaks delivery. */
const test = require("node:test");
const assert = require("node:assert");

let L = null;
let W = null;

test.before(async () => {
  L = await import("../worker/src/lib.js");
  W = await import("../worker/src/worker.js");
});

/** a real receiver keypair, exactly what a push subscription hands over */
async function makeSubscriptionKeys() {
  const kp = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  const auth = new Uint8Array(16);
  crypto.getRandomValues(auth);
  return { pair: kp, priv: kp.privateKey, pub: kp.publicKey, pubB64: L.bytesToB64url(pubRaw), authB64: L.bytesToB64url(auth) };
}

test("aes128gcm payload encrypts and decrypts round-trip (RFC 8291)", async () => {
  const k = await makeSubscriptionKeys();
  const enc = await L.encryptPush(k.pubB64, k.authB64, JSON.stringify({ hello: "gym" }));
  assert.equal(enc.headers["Content-Encoding"], "aes128gcm");
  assert.equal(enc.headers["Content-Type"], "application/octet-stream");
  assert.equal(enc.body[20], 65); // keyid length: the 65-byte ephemeral key
  const out = await L.decryptPush(enc.body, k.pair, k.authB64);
  assert.deepEqual(JSON.parse(out), { hello: "gym" });
});

test("aes128gcm ciphertext flips break the GCM tag (no silent corruption)", async () => {
  const k = await makeSubscriptionKeys();
  const enc = await L.encryptPush(k.pubB64, k.authB64, "rest done");
  enc.body[enc.body.length - 1] ^= 0xff;
  await assert.rejects(() => L.decryptPush(enc.body, k.pair, k.authB64));
});

test("each encryption uses a fresh ephemeral key (salt differs per send)", async () => {
  const k = await makeSubscriptionKeys();
  const a = await L.encryptPush(k.pubB64, k.authB64, "x");
  const b = await L.encryptPush(k.pubB64, k.authB64, "x");
  assert.notDeepEqual(a.body.slice(0, 16), b.body.slice(0, 16));
});

/* FCM rejects any request body ≥ 4096 bytes (found live Dec 6: every push
   400'd, rows silently dropped after 3 retries — zero deliveries ever).
   Records must be short (payload + delimiter), never padded to RS.        */
test("aes128gcm body stays under FCM's 4096-byte cap for the largest notice", async () => {
  const k = await makeSubscriptionKeys();
  const biggest = L.buildNotification("go", "x".repeat(24)); // lift line is capped at 24 chars
  const enc = await L.encryptPush(k.pubB64, k.authB64, JSON.stringify(biggest));
  assert.ok(enc.body.length < 4096, "body is " + enc.body.length + " bytes — FCM 400s at 4096");
  const out = await L.decryptPush(enc.body, k.pair, k.authB64);
  assert.deepEqual(JSON.parse(out), biggest, "a short record still round-trips");
});

test("VAPID header signs an ES256 JWT that verifies against the public key", async () => {
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const privB64 = L.bytesToB64url(new Uint8Array(await crypto.subtle.exportKey("pkcs8", kp.privateKey)));
  const pubB64 = L.bytesToB64url(new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey)));
  const now = Date.now();
  const h = await L.vapidHeader("https://fcm.googleapis.com/fcm/send/abc", privB64, pubB64, "mailto:test@example.com", now);
  assert.match(h.Authorization, /^vapid t=[^.]+\.[^.]+\.[^,]+, k=/);
  const jwt = (h.Authorization.match(/vapid t=([^,]+),/) || [])[1] || "";
  const [h64, p64, s64] = jwt.split(".");
  const head = JSON.parse(new TextDecoder().decode(L.b64urlToBytes(h64)));
  const claims = JSON.parse(new TextDecoder().decode(L.b64urlToBytes(p64)));
  assert.equal(head.alg, "ES256");
  assert.equal(head.typ, "JWT");
  assert.equal(claims.aud, "https://fcm.googleapis.com");
  assert.equal(claims.sub, "mailto:test@example.com");
  assert.ok(claims.exp > now / 1000);
  const key = await crypto.subtle.importKey("raw", L.b64urlToBytes(pubB64), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, L.b64urlToBytes(s64), new TextEncoder().encode(h64 + "." + p64));
  assert.ok(ok, "signature must verify");
});

test("subscriptions: real push-service endpoints only — no SSRF relay", () => {
  const keys = { p256dh: L.bytesToB64url(new Uint8Array(65).fill(4)), auth: L.bytesToB64url(new Uint8Array(16)) };
  assert.equal(L.subscriptionProblem({ endpoint: "https://fcm.googleapis.com/fcm/send/x", keys: keys }), null);
  assert.equal(L.subscriptionProblem({ endpoint: "https://web.push.apple.com/abc", keys: keys }), null);
  assert.equal(L.subscriptionProblem({ endpoint: "http://fcm.googleapis.com/x", keys: keys }), "endpoint");
  assert.equal(L.subscriptionProblem({ endpoint: "https://evil.example.com/collect", keys: keys }), "endpoint-host");
  assert.equal(L.subscriptionProblem({ endpoint: "https://fcm.googleapis.com/x" }), "keys");
  const shortKey = { p256dh: L.bytesToB64url(new Uint8Array(20).fill(4)), auth: keys.auth };
  assert.equal(L.subscriptionProblem({ endpoint: "https://fcm.googleapis.com/x", keys: shortKey }), "keys");
});

test("schedule windows: too-far-out and prep closer than 10 s rejected; past/near times accepted (GYM-4)", () => {
  const now = 1000000;
  assert.equal(L.scheduleProblem(now, { goAt: now + 90000, prepAt: now + 80000 }), null, "a full 10 s lead is accepted");
  assert.equal(L.scheduleProblem(now, { goAt: now + 90000, prepAt: now + 80001 }), "prepAt-window", "barely under 10 s is rejected");
  assert.equal(L.scheduleProblem(now, { goAt: now + 2000 }), null, "a near GO is accepted");
  assert.equal(L.scheduleProblem(now, { goAt: now - 1000 }), null, "a late GO fires immediately");
  assert.equal(L.scheduleProblem(now, { goAt: now + 7 * 3600000 }), "goAt-window");
  assert.equal(L.scheduleProblem(now, { goAt: now + 90000, prepAt: now - 5 }), null, "a late prep fires immediately");
  assert.equal(L.scheduleProblem(now, { goAt: now + 90000, prepAt: now + 89500 }), "prepAt-window");
  assert.equal(L.scheduleProblem(now, {}), "goAt");
});

test("banner text: fixed strings, sanitized lift line, silent prep", () => {
  const go = L.buildNotification("go", "Squat · set 2/3");
  const prep = L.buildNotification("prep", "Squat · set 2/3");
  assert.equal(go.web_push, 8030, "declarative marker");
  assert.equal(go.mutable, true, "mutable lets iOS wake the SW and close the banner later");
  assert.equal(prep.mutable, true, "the heads-up must be closable too");
  assert.equal(go.notification.title, "Rest done — GO");
  assert.equal(go.notification.body, "Up now — Squat · set 2/3");
  assert.equal(go.notification.silent, false);
  assert.equal(prep.notification.title, "Rest almost done");
  assert.equal(prep.notification.silent, true, "the heads-up makes no sound (v204 choice)");
  assert.equal(go.notification.tag, "gym-rest");
  assert.equal(L.buildNotification("go", "<b>hack</b>").notification.body, "Up now — bhack/b");
  assert.ok(L.buildNotification("go", "x".repeat(100)).notification.body.length <= 9 + 24);
  /* a mid-word cut backs off to the last word boundary, separator dropped */
  assert.equal(L.buildNotification("go", "Set 2 of 3 · 6 reps · low bar").notification.body, "Up now — Set 2 of 3 · 6 reps");
  assert.equal(L.buildNotification("go", "Bulgarian split squats today").notification.body, "Up now — Bulgarian split squats");
  /* a single long token has no boundary to break at: hard cut stands */
  assert.ok(/^Up now — x{24}$/.test(L.buildNotification("go", "x".repeat(40)).notification.body));
  assert.equal(L.buildNotification("go", "").notification.body, "Next set is up");
  /* the app sends the exercise name first, so both banners name it */
  assert.equal(L.buildNotification("prep", "Incline DB press · 2/3").notification.body, "Get ready — Incline DB press · 2/3");
  assert.equal(L.buildNotification("go", "Incline DB press · 2/3").notification.body, "Up now — Incline DB press · 2/3");
  assert.equal(L.buildNotification("prep", "Overhead cable extension").notification.body, "Get ready — Overhead cable extension");
  /* Safari 18.4+ requires title + ABSOLUTE navigate for a valid declarative
     notification; without it WebKit rejects the message and every delivery
     falls back to a classic SW push (silent-push revocation risk).        */
  assert.equal(go.notification.navigate, "https://kmnace00.github.io/gym/");
  assert.equal(prep.notification.navigate, "https://kmnace00.github.io/gym/");
});

test("hkdf derivation matches RFC 8188 §3.1's published intermediate values", async () => {
  /* the vector pins the info strings INCLUDING their zero octet — dropping
     the NUL silently derives different CEK/nonce bytes and every browser
     drops the payload (the failure the round-trip test cannot see)       */
  const salt = L.b64urlToBytes("I1BsxtFttlv3u_Oo94xnmw");
  const ikm = L.b64urlToBytes("yqdlZ-tYemfogSmv7Ws5PQ");
  const te = (s) => new TextEncoder().encode(s);
  const cek = L.bytesToB64url(await L.hkdf(salt, ikm, te("Content-Encoding: aes128gcm\0"), 16));
  const nonce = L.bytesToB64url(await L.hkdf(salt, ikm, te("Content-Encoding: nonce\0"), 12));
  assert.equal(cek, "_wniytB-ofscZDh4tbSjHw");
  assert.equal(nonce, "Bcs8gkIRKLI8GeI8");
});

test("vapidHeader accepts the raw 32-byte scalar web-push generate-vapid-keys emits", async () => {
  /* web-push emits the raw scalar (32 bytes, 43 b64url chars); importKey
     ("pkcs8") throws DataError on it unless it is wrapped first          */
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
  const pub = L.bytesToB64url(new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey)));
  const h = await L.vapidHeader("https://fcm.googleapis.com/fcm/send/x", jwk.d, pub, "mailto:t@e.st", Date.now());
  assert.match(h.Authorization, /^vapid t=/);
  /* end-to-end: the scalar lib wrapped must be THE key — the JWT's ES256
     signature has to verify against the original public key, or pushes
     die upstream. (WebCrypto takes ECDSA signatures as raw r||s — the
     JWT format — not DER.)                                             */
  const token = /^vapid t=([^,]+)/.exec(h.Authorization)[1];
  const signed = token.slice(0, token.lastIndexOf("."));
  const raw = L.b64urlToBytes(token.split(".")[2]);
  const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, kp.publicKey, raw, new TextEncoder().encode(signed));
  assert.ok(ok, "the wrapped scalar signs a JWT the published public key verifies");
  /* and a real PKCS8 DER still passes through untouched */
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", kp.privateKey));
  const h2 = await L.vapidHeader("https://fcm.googleapis.com/fcm/send/x", L.bytesToB64url(pkcs8), pub, "mailto:t@e.st", Date.now());
  const token2 = /^vapid t=([^,]+)/.exec(h2.Authorization)[1];
  assert.equal(token2.split(".")[0], token.split(".")[0], "same JWT header either way");
});

test("seq ordering: at-or-below lastSeq is stale, fresh seq passes", () => {
  assert.equal(L.seqStale(0, 1), false);
  assert.equal(L.seqStale(1, 1), true);
  assert.equal(L.seqStale(3, 2), true);
  assert.equal(L.seqStale(3, 4), false);
  assert.equal(L.seqStale(undefined, 1), false);
  assert.equal(L.seqStale(5, 0), true, "seq must be positive");
  assert.equal(L.seqStale(5, "7"), true, "seq must be a number");
});

test("alarm picking: due rows separate from pending, next alarm is earliest", () => {
  const rows = [
    { id: "a", kind: "go", at: 500 }, { id: "a", kind: "prep", at: 1500 }, { id: "b", kind: "go", at: 2500 }
  ];
  let p = L.pickAlarm(rows, 1000);
  assert.deepEqual(p.due, [rows[0]]);
  assert.equal(p.nextAt, 1500);
  p = L.pickAlarm(rows, 3000);
  assert.equal(p.due.length, 3);
  assert.equal(p.nextAt, null);
  p = L.pickAlarm(rows, 100);
  assert.equal(p.due.length, 0);
  assert.equal(p.nextAt, 500);
});

test("a due prep is sent before its GO so the GO banner lands last (v374)", () => {
  /* the DO lists rows in key order (row:id:go before row:id:prep); both can be
     due in one late alarm. Same tag on the phone means the last send wins,
     so sending GO first would leave the stale "get ready" banner.        */
  const rows = [
    { id: "a", kind: "go", at: 14000, lift: "" },
    { id: "a", kind: "prep", at: 5000, lift: "" }
  ];
  assert.deepEqual(L.pickAlarm(rows, 20000).due.map((r) => r.kind), ["prep", "go"]);
});

/* ── the Scheduler itself, against an in-memory DO storage shim ────────── */

function shimStorage() {
  const m = new Map();
  let alarm = null;
  return {
    map: m,
    async get(k) { return m.get(k); },
    async put(k, v) {
      if (typeof k === "object") { for (const key of Object.keys(k)) m.set(key, k[key]); }
      else m.set(k, v);
    },
    async delete(k) { if (Array.isArray(k)) k.forEach((x) => m.delete(x)); else m.delete(k); },
    async list(opts) {
      const out = new Map();
      for (const [k, v] of m) if (!opts || !opts.prefix || k.startsWith(opts.prefix)) out.set(k, v);
      return out;
    },
    async getAlarm() { return alarm; },
    async setAlarm(t) { alarm = t; },
    async deleteAlarm() { alarm = null; }
  };
}

function sched(store, env) { return new W.Scheduler({ storage: store }, env || {}); }

async function post(s, path, body) {
  const res = await s.fetch(new Request("https://worker/api" + path, {
    method: "POST", body: JSON.stringify(body)
  }));
  return { status: res.status, json: res.status === 204 ? null : await res.json() };
}

async function realSubscription() {
  const k = await makeSubscriptionKeys();
  return { subscription: { endpoint: "https://fcm.googleapis.com/fcm/send/test1", keys: { p256dh: k.pubB64, auth: k.authB64 } }, keys: k };
}

/** a real VAPID keypair — send() signs with it, so fakes would throw */
async function makeVapidEnv() {
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  return {
    VAPID_PRIVATE_KEY: L.bytesToB64url(new Uint8Array(await crypto.subtle.exportKey("pkcs8", kp.privateKey))),
    VAPID_PUBLIC_KEY: L.bytesToB64url(new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey)))
  };
}

test("Scheduler: subscribe mints an unguessable id; the same endpoint reuses it and keeps seq monotonic", async () => {
  const s = sched(shimStorage());
  const sub = await realSubscription();
  const r1 = await post(s, "/subscribe", sub);
  assert.equal(r1.status, 200);
  assert.match(r1.json.id, /^[0-9a-f]{8}-[0-9a-f]{4}/);
  await post(s, "/schedule", { id: r1.json.id, seq: 5, goAt: Date.now() + 90000 });
  const r2 = await post(s, "/subscribe", sub);
  assert.equal(r2.json.id, r1.json.id, "one row per device");
  assert.equal(r2.json.reused, true);
  assert.equal(r2.json.seq, 5, "the response carries the Worker's lastSeq so the client continues from it");
  const r3 = await post(s, "/schedule", { id: r1.json.id, seq: 1, goAt: Date.now() + 90000 });
  assert.equal(r3.status, 200);
  assert.equal(r3.json.stale, true, "a dead page's old low-seq post can never win after a re-enroll");
});

test("Scheduler: schedule writes prep+go rows and arms the earliest alarm; replace is atomic", async () => {
  const store = shimStorage();
  const s = sched(store);
  const sub = await realSubscription();
  const { json } = await post(s, "/subscribe", sub);
  const now = Date.now();
  await post(s, "/schedule", { id: json.id, seq: 1, goAt: now + 90000, prepAt: now + 80000, lift: "Squat" });
  assert.equal(store.map.get("row:" + json.id + ":go").kind, "go");
  assert.equal(store.map.get("row:" + json.id + ":prep").at, now + 80000);
  assert.equal(store.map.get("row:" + json.id + ":go").at - store.map.get("row:" + json.id + ":prep").at, 10000, "prep is a full 10 s before GO");
  assert.equal(await store.getAlarm(), now + 80000);
  /* a new rest replaces both rows — the old prep can never leak through */
  await post(s, "/schedule", { id: json.id, seq: 2, goAt: now + 30000, lift: "Bench" });
  assert.equal(store.map.get("row:" + json.id + ":prep"), undefined);
  assert.equal(store.map.get("row:" + json.id + ":go").at, now + 30000);
  assert.equal(store.map.get("row:" + json.id + ":go").lift, "Bench");
  assert.equal(await store.getAlarm(), now + 30000);
  /* alarms only ever move earlier */
  await post(s, "/schedule", { id: json.id, seq: 3, goAt: now + 35000, lift: "Bench" });
  assert.equal(await store.getAlarm(), now + 30000);
});

test("a late prep keeps the GO row and fires the heads-up immediately (GYM-4)", async () => {
  const store = shimStorage();
  const s = sched(store, await makeVapidEnv());
  const sub = await realSubscription();
  const { json } = await post(s, "/subscribe", sub);
  const now = Date.now();
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => { sent.push({ url: String(url), opts }); return { ok: true, status: 200 }; };
  try {
    const r = await post(s, "/schedule", { id: json.id, seq: 1, goAt: now + 90000, prepAt: now - 1000, lift: "Squat · set 2/3" });
    assert.equal(r.status, 200, "a late prep must not reject the whole schedule");
    assert.ok(store.map.get("row:" + json.id + ":go"), "GO row survives");
    assert.equal(store.map.get("row:" + json.id + ":go").at, now + 90000);
    assert.ok(store.map.get("row:" + json.id + ":prep"), "late prep row is kept");
    assert.ok((await store.getAlarm()) <= Date.now(), "the late prep wakes the alarm now");
    await s.alarm();
  } finally { globalThis.fetch = realFetch; }
  assert.equal(sent.length, 1, "the late heads-up fires immediately");
  const body = JSON.parse(await L.decryptPush(new Uint8Array(sent[0].opts.body), sub.keys.pair, sub.keys.authB64));
  assert.equal(body.notification.title, "Rest almost done");
  assert.equal(body.notification.body, "Get ready — Squat · set 2/3", "the heads-up names the exercise");
  assert.equal(store.map.get("row:" + json.id + ":prep"), undefined, "sent prep row deleted");
  assert.ok(store.map.get("row:" + json.id + ":go"), "GO still pending");
});

test("a late GO fires immediately instead of dropping the schedule (GYM-4)", async () => {
  const store = shimStorage();
  const s = sched(store, await makeVapidEnv());
  const sub = await realSubscription();
  const { json } = await post(s, "/subscribe", sub);
  const now = Date.now();
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => { sent.push({ url: String(url), opts }); return { ok: true, status: 200 }; };
  try {
    const r = await post(s, "/schedule", { id: json.id, seq: 1, goAt: now - 1000, lift: "Squat · set 2/3" });
    assert.equal(r.status, 200, "a late GO must not reject the schedule");
    assert.ok(store.map.get("row:" + json.id + ":go"), "GO row written");
    assert.ok((await store.getAlarm()) <= Date.now(), "due GO wakes the alarm now");
    await s.alarm();
  } finally { globalThis.fetch = realFetch; }
  assert.equal(sent.length, 1);
  const body = JSON.parse(await L.decryptPush(new Uint8Array(sent[0].opts.body), sub.keys.pair, sub.keys.authB64));
  assert.equal(body.notification.title, "Rest done — GO");
  assert.equal(body.notification.body, "Up now — Squat · set 2/3", "the GO banner names the exercise");
  assert.equal(store.map.get("row:" + json.id + ":go"), undefined, "sent GO row deleted");
});

test("new subscriptions are rate-limited per source so one client can't exhaust the slots (v381)", async () => {
  const s = sched(shimStorage());
  const k = await makeSubscriptionKeys();
  const fake = (n) => ({
    endpoint: "https://fcm.googleapis.com/fcm/send/fake" + n,
    keys: { p256dh: k.pubB64, auth: k.authB64 }
  });
  const postIp = (n, ip) => s.fetch(new Request("https://worker/api/subscribe", {
    method: "POST", body: JSON.stringify({ subscription: fake(n) }),
    headers: { "CF-Connecting-IP": ip }
  }));
  for (let i = 0; i < 3; i++) assert.equal((await postIp(i, "10.0.0.1")).status, 200, "the first mints are fine");
  assert.equal((await postIp(3, "10.0.0.1")).status, 429, "one source cannot keep minting");
  assert.equal((await postIp(4, "10.0.0.2")).status, 200, "another source is unaffected");
});

test("Scheduler: unknown id, bad shape and stale seq are refused; a near GO is accepted (GYM-4)", async () => {
  const store = shimStorage();
  const s = sched(store);
  const ghost = crypto.randomUUID();
  assert.equal((await post(s, "/schedule", { id: ghost, seq: 1, goAt: Date.now() + 90000 })).status, 404);
  const sub = await realSubscription();
  const { json } = await post(s, "/subscribe", sub);
  assert.equal((await post(s, "/schedule", { id: "not-a-uuid", seq: 1, goAt: Date.now() + 90000 })).status, 400);
  assert.equal((await post(s, "/schedule", { id: json.id, seq: 1, goAt: Date.now() + 500 })).status, 200);
  const ok = await post(s, "/schedule", { id: json.id, seq: 4, goAt: Date.now() + 90000 });
  assert.equal(ok.status, 200);
  const rowAt = store.map.get("row:" + json.id + ":go").at;
  const stale = await post(s, "/schedule", { id: json.id, seq: 2, goAt: Date.now() + 120000 });
  assert.equal(stale.json.stale, true, "an out-of-order retry must not re-arm");
  assert.equal(store.map.get("row:" + json.id + ":go").at, rowAt, "the stale reschedule changed nothing");
});

test("Scheduler: alarm fires due rows — the captured body decrypts to the declarative banner", async () => {
  const store = shimStorage();
  const s = sched(store, await makeVapidEnv());
  const sub = await realSubscription();
  const { json } = await post(s, "/subscribe", sub);
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => { sent.push({ url: String(url), opts }); return { ok: true, status: 200 }; };
  try {
    /* force a due row rather than waiting a rest out */
    store.map.set("row:" + json.id + ":go", { id: json.id, kind: "go", at: Date.now() - 100, lift: "Squat · set 2/3", attempts: 0 });
    await s.alarm();
  } finally { globalThis.fetch = realFetch; }
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, "https://fcm.googleapis.com/fcm/send/test1");
  assert.equal(sent[0].opts.headers.TTL, "120");
  assert.match(sent[0].opts.headers.Authorization, /^vapid t=/);
  assert.equal(sent[0].opts.headers["Content-Encoding"], "aes128gcm");
  const body = JSON.parse(await L.decryptPush(new Uint8Array(sent[0].opts.body), sub.keys.pair, sub.keys.authB64));
  assert.equal(body.web_push, 8030);
  assert.equal(body.mutable, true, "the sent payload carries the top-level mutable flag");
  assert.equal(body.notification.title, "Rest done — GO");
  assert.equal(body.notification.body, "Up now — Squat · set 2/3");
  assert.equal(store.map.get("row:" + json.id + ":go"), undefined, "sent row is deleted");
});

test("a failed prep retry is dropped once its GO has gone out (v379)", async () => {
  const store = shimStorage();
  const s = sched(store, await makeVapidEnv());
  const sub = await realSubscription();
  const { json } = await post(s, "/subscribe", sub);
  const id = json.id;
  const sent = [];
  const realFetch = globalThis.fetch;
  let n = 0;
  globalThis.fetch = async (url, opts) => {
    n++;
    if (n === 1) return { ok: false, status: 500 }; // prep is sent first, and fails
    sent.push(opts);
    return { ok: true, status: 200 };
  };
  try {
    store.map.set("row:" + id + ":go", { id, kind: "go", at: Date.now() + 10000, lift: "", attempts: 0 });
    store.map.set("row:" + id + ":prep", { id, kind: "prep", at: Date.now() - 200, lift: "", attempts: 0 });
    await s.alarm(); // prep 500s and is retried 5 s out; GO is not due yet
    const prep = store.map.get("row:" + id + ":prep");
    assert.ok(prep, "the failed prep is pending a retry");
    store.map.get("row:" + id + ":go").at = Date.now() - 1;
    await s.alarm(); // GO is delivered
    assert.equal(store.map.get("row:" + id + ":go"), undefined, "GO was sent");
    prep.at = Date.now() - 1; // the prep retry comes due after the GO banner
    store.map.set("row:" + id + ":prep", prep);
    const before = sent.length;
    await s.alarm();
    assert.equal(sent.length, before, "the stale prep must not replace the GO banner");
    assert.equal(store.map.get("row:" + id + ":prep"), undefined, "the superseded retry is dropped, not re-queued");
  } finally { globalThis.fetch = realFetch; }
});

test("Scheduler: a 410 (uninstalled/expired) drops the row and the subscription; transient errors retry with a cap", async () => {
  const store = shimStorage();
  const s = sched(store, await makeVapidEnv());
  const sub = await realSubscription();
  const { json } = await post(s, "/subscribe", sub);
  const rowKey = "row:" + json.id + ":go";
  store.map.set(rowKey, { id: json.id, kind: "go", at: Date.now() - 100, lift: "", attempts: 0 });
  let code = 410;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: code });
  try {
    await s.alarm();
    assert.equal(store.map.get(rowKey), undefined, "row gone");
    assert.equal(store.map.get("sub:" + json.id), undefined, "dead subscription dropped");
    /* transient: row survives with attempts bumped, deleted at the cap */
    code = 500;
    const sub2 = await realSubscription();
    const r = await post(s, "/subscribe", sub2);
    const rk = "row:" + r.json.id + ":go";
    store.map.set(rk, { id: r.json.id, kind: "go", at: Date.now() - 100, lift: "", attempts: 0 });
    await s.alarm();
    assert.equal(store.map.get(rk).attempts, 1);
    assert.ok(store.map.get(rk).at > Date.now(), "a retry is pushed 5 s out, never re-fired instantly");
    store.map.get(rk).at = Date.now() - 100; // the retry delay passes
    await s.alarm();
    store.map.get(rk).at = Date.now() - 100;
    await s.alarm();
    assert.equal(store.map.get(rk), undefined, "poison row dropped at 3 attempts");
  } finally { globalThis.fetch = realFetch; }
});

test("Scheduler: cancel clears rows and the alarm; cancel-after-schedule can never resurrect", async () => {
  const store = shimStorage();
  const s = sched(store);
  const sub = await realSubscription();
  const { json } = await post(s, "/subscribe", sub);
  const now = Date.now();
  await post(s, "/schedule", { id: json.id, seq: 1, goAt: now + 90000, prepAt: now + 80000 });
  await post(s, "/cancel", { id: json.id, seq: 2 });
  assert.equal(store.map.get("row:" + json.id + ":go"), undefined);
  assert.equal(store.map.get("row:" + json.id + ":prep"), undefined);
  assert.equal(await store.getAlarm(), null);
  /* a delayed duplicate of the schedule (seq 1 ≤ lastSeq 2) is dropped */
  const dup = await post(s, "/schedule", { id: json.id, seq: 1, goAt: now + 90000, prepAt: now + 80000 });
  assert.equal(dup.json.stale, true);
  assert.equal(store.map.get("row:" + json.id + ":go"), undefined);
});

test("Scheduler: subscribe caps abuse — hostile endpoints and oversize bodies are rejected", async () => {
  const s = sched(shimStorage());
  const bad = await post(s, "/subscribe", { subscription: { endpoint: "https://evil.example/x", keys: { p256dh: L.bytesToB64url(new Uint8Array(65).fill(4)), auth: L.bytesToB64url(new Uint8Array(16)) } } });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error, "endpoint-host");
  const oversized = await post(s, "/schedule", { id: crypto.randomUUID(), seq: 1, goAt: Date.now() + 90000, lift: "x".repeat(5000) });
  assert.ok(oversized.status >= 400, "oversize body must not pass through");
});
test("Scheduler: unknown cancel writes nothing; due rows keep an alarm (round 12)", async () => {
  const store = shimStorage();
  const s = sched(store);
  const ghost = crypto.randomUUID();
  assert.equal((await post(s, "/cancel", { id: ghost, seq: 1 })).status, 404);
  assert.equal(store.map.has("seq:" + ghost), false);
  const sub = await realSubscription();
  const { json } = await post(s, "/subscribe", sub);
  store.map.set("row:" + json.id + ":go", { id: json.id, kind: "go", at: Date.now() - 100, lift: "Squat", attempts: 0 });
  store.map.set("row:" + json.id + ":prep", { id: json.id, kind: "prep", at: Date.now() + 3600000, lift: "Squat", attempts: 0 });
  await s.armEarliest();
  assert.ok((await store.getAlarm()) <= Date.now(), "a due row wakes now, not at the future row");
});

test("Scheduler: full store evicts the oldest idle legacy subscription instead of 507", async () => {
  const store = shimStorage();
  const s = sched(store);
  const k = await makeSubscriptionKeys();
  const ids = [];
  for (let i = 0; i < 8; i++) {
    const id = crypto.randomUUID();
    ids.push(id);
    /* legacy live-DO shape: createdAt only, no lastUsedAt */
    store.map.set("sub:" + id, {
      endpoint: "https://web.push.apple.com/legacy-" + i,
      p256dh: k.pubB64, auth: k.authB64, createdAt: 1000 + i * 100
    });
    store.map.set("seq:" + id, i + 1);
  }
  const r = await s.fetch(new Request("https://worker/api/subscribe", {
    method: "POST",
    body: JSON.stringify({ subscription: { endpoint: "https://web.push.apple.com/iphone-new", keys: { p256dh: k.pubB64, auth: k.authB64 } } }),
    headers: { "CF-Connecting-IP": "198.51.100.9" }
  }));
  assert.equal(r.status, 200, "a 9th subscribe must succeed instead of returning 507 full");
  const json = await r.json();
  assert.match(json.id, /^[0-9a-f]{8}-[0-9a-f]{4}/);
  assert.equal(json.seq, 0);
  const subKeys = [...store.map.keys()].filter((key) => key.startsWith("sub:"));
  assert.equal(subKeys.length, 8, "slot count remains capped at MAX_SUBS");
  assert.equal(store.map.has("sub:" + ids[0]), false, "oldest idle subscription evicted");
  assert.equal(store.map.has("seq:" + ids[0]), false, "evicted subscription seq deleted");
  for (let i = 1; i < 8; i++) assert.equal(store.map.has("sub:" + ids[i]), true, "newer slots kept");
  assert.equal((await post(s, "/schedule", { id: ids[0], seq: 10, goAt: Date.now() + 90000 })).status, 404);
  assert.equal((await post(s, "/cancel", { id: ids[0], seq: 11 })).status, 404);
  assert.equal((await post(s, "/schedule", { id: json.id, seq: 1, goAt: Date.now() + 90000 })).status, 200);
});

test("Scheduler: eviction protects recently scheduled and active-row subscriptions, and cleans evicted rows/alarm", async () => {
  const store = shimStorage();
  const s = sched(store);
  const k = await makeSubscriptionKeys();
  const ids = [];
  for (let i = 0; i < 8; i++) {
    const id = crypto.randomUUID();
    ids.push(id);
    store.map.set("sub:" + id, {
      endpoint: "https://web.push.apple.com/dev-" + i,
      p256dh: k.pubB64, auth: k.authB64, createdAt: 1000 + i * 100
    });
    store.map.set("seq:" + id, 0);
  }
  /* oldest device schedules a rest (updating lastUsedAt) then cancels so it is idle again */
  const now = Date.now();
  assert.equal((await post(s, "/schedule", { id: ids[0], seq: 1, goAt: now + 90000 })).status, 200);
  assert.equal((await post(s, "/cancel", { id: ids[0], seq: 2 })).status, 200);
  /* next-oldest (ids[1]) holds an active pending rest row despite older timestamp */
  store.map.set("row:" + ids[1] + ":go", { id: ids[1], kind: "go", at: now + 60000, lift: "Squat", attempts: 0 });
  await s.armEarliest();

  const mint = (name, ip) => s.fetch(new Request("https://worker/api/subscribe", {
    method: "POST",
    body: JSON.stringify({ subscription: { endpoint: "https://web.push.apple.com/" + name, keys: { p256dh: k.pubB64, auth: k.authB64 } } }),
    headers: { "CF-Connecting-IP": ip }
  }));

  const r1 = await mint("fresh-1", "198.51.100.20");
  assert.equal(r1.status, 200);
  assert.equal(store.map.has("sub:" + ids[0]), true, "recently scheduled device kept despite oldest createdAt");
  assert.equal(store.map.has("sub:" + ids[1]), true, "subscription with active rest row protected over idle slots");
  assert.equal(store.map.has("sub:" + ids[2]), false, "oldest idle unused subscription evicted");

  /* when every stored subscription has a pending row, eviction still succeeds and drops the evicted row + alarm */
  const storeAll = shimStorage();
  const sAll = sched(storeAll);
  const activeIds = [];
  for (let i = 0; i < 8; i++) {
    const id = crypto.randomUUID();
    activeIds.push(id);
    storeAll.map.set("sub:" + id, {
      endpoint: "https://web.push.apple.com/busy-" + i,
      p256dh: k.pubB64, auth: k.authB64, createdAt: 1000 + i * 100, lastUsedAt: 1000 + i * 100
    });
    storeAll.map.set("seq:" + id, 1);
    storeAll.map.set("row:" + id + ":go", { id: id, kind: "go", at: now + 30000 + i * 1000, lift: "Press", attempts: 0 });
  }
  await sAll.armEarliest();
  const rAll = await sAll.fetch(new Request("https://worker/api/subscribe", {
    method: "POST",
    body: JSON.stringify({ subscription: { endpoint: "https://web.push.apple.com/busy-new", keys: { p256dh: k.pubB64, auth: k.authB64 } } }),
    headers: { "CF-Connecting-IP": "198.51.100.30" }
  }));
  assert.equal(rAll.status, 200);
  assert.equal(storeAll.map.has("sub:" + activeIds[0]), false, "oldest active sub evicted when all 8 are busy");
  assert.equal(storeAll.map.has("row:" + activeIds[0] + ":go"), false, "evicted sub pending row cleaned up");
  assert.equal(storeAll.map.has("seq:" + activeIds[0]), false, "evicted sub seq cleaned up");
  assert.equal(await storeAll.getAlarm(), now + 30000, "remaining rows still keep an alarm");
});

test("Scheduler: rate limit blocks before eviction on a full store, and endpoint reuse evicts nothing", async () => {
  const store = shimStorage();
  const s = sched(store);
  const k = await makeSubscriptionKeys();
  const mint = (name, ip) => s.fetch(new Request("https://worker/api/subscribe", {
    method: "POST",
    body: JSON.stringify({ subscription: { endpoint: "https://web.push.apple.com/" + name, keys: { p256dh: k.pubB64, auth: k.authB64 } } }),
    headers: { "CF-Connecting-IP": ip }
  }));
  /* fill 8 slots across 3 IPs; 10.0.0.1 uses all 3 of its hourly mints */
  const firstIds = [];
  for (let i = 0; i < 3; i++) firstIds.push((await (await mint("a" + i, "10.0.0.1")).json()).id);
  for (let i = 0; i < 3; i++) firstIds.push((await (await mint("b" + i, "10.0.0.2")).json()).id);
  for (let i = 0; i < 2; i++) firstIds.push((await (await mint("c" + i, "10.0.0.3")).json()).id);

  /* reusing an existing endpoint on a full store (even from a rate-limited IP) succeeds without eviction */
  const reuse = await mint("a0", "10.0.0.1");
  assert.equal(reuse.status, 200);
  const reuseJson = await reuse.json();
  assert.equal(reuseJson.id, firstIds[0]);
  assert.equal(reuseJson.reused, true);
  assert.equal([...store.map.keys()].filter((key) => key.startsWith("sub:")).length, 8);

  /* a 4th new endpoint from 10.0.0.1 hits 429 and must not evict any existing subscription */
  const limited = await mint("a-overflow", "10.0.0.1");
  assert.equal(limited.status, 429, "rate limit must trigger before eviction on a full store");
  for (const id of firstIds) assert.equal(store.map.has("sub:" + id), true, "rate-limited call must evict nothing");
});

/* Pure Web Push machinery: RFC 8291 (aes128gcm payload encryption) and
   RFC 8292 (VAPID JWT), built on WebCrypto + nothing else — the `web-push`
   npm library needs Node's crypto.createECDH and https.request, which
   Workers don't provide (web-push issue #718), so the two RFCs are
   implemented directly and pinned by test/worker-push.test.js round-trips.
   Every function is synchronous-in-shape (async only for crypto) and free
   of runtime globals beyond `crypto`, so Node's test runner and the Worker
   runtime execute the exact same code.                                    */

const PUSH_ALLOW_HOSTS = [
  "fcm.googleapis.com", ".push.apple.com",
  "updates.push.services.mozilla.com", "notify.windows.com"
];

/** URL-safe base64 → bytes. */
function b64urlToBytes(s) {
  const pad = (4 - (s.length % 4)) % 4;
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(pad));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

/** bytes → URL-safe base64. */
function bytesToB64url(b) {
  let s = "";
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randBytes(n) {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}

function te(s) { return new TextEncoder().encode(s); }

async function hkdf(salt, ikm, info, len) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: salt, info: info }, key, len * 8);
  return new Uint8Array(bits);
}

/**
 * RFC 8292 VAPID: ES256 JWT for one endpoint.
 * @param {string} endpoint push-service URL (audience = its origin)
 * @param {string} privB64url the private key as `npx web-push
 *   generate-vapid-keys` emits it — the raw 32-byte scalar — or a full
 *   PKCS8 DER; both import (a raw scalar is wrapped into minimal PKCS8)
 * @param {string} pubB64url raw 65-byte uncompressed public key
 * @param {string} sub mailto contact
 * @param {number} nowMs
 * @returns {Promise<{authorization: string}>}
 */
const PKCS8_P256_PREFIX = /* minimal PKCS8 around a 32-byte P-256 scalar */
  new Uint8Array([0x30, 0x41, 0x02, 0x01, 0x00, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48,
    0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07,
    0x04, 0x27, 0x30, 0x25, 0x02, 0x01, 0x01, 0x04, 0x20]);
async function vapidHeader(endpoint, privB64url, pubB64url, sub, nowMs) {
  const head = bytesToB64url(te(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = bytesToB64url(te(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(nowMs / 1000) + 43200,
    sub: sub
  })));
  let der = b64urlToBytes(privB64url);
  if (der.length === 32) der = new Uint8Array([...PKCS8_P256_PREFIX, ...der]);
  const key = await crypto.subtle.importKey(
    "pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" }, key, te(head + "." + body)));
  return { Authorization: "vapid t=" + head + "." + body + "." + bytesToB64url(sig) + ", k=" + pubB64url };
}

/**
 * RFC 8291 aes128gcm encryption of one payload for one subscription.
 * @param {string} uaPubB64url subscription keys.p256dh (65-byte raw)
 * @param {string} authB64url subscription keys.auth (16 bytes)
 * @param {string} text JSON payload
 * @returns {Promise<{body: Uint8Array, headers: {"Content-Type": string, "Content-Encoding": string}}>}
 */
async function encryptPush(uaPubB64url, authB64url, text) {
  const uaPub = await crypto.subtle.importKey(
    "raw", b64urlToBytes(uaPubB64url), { name: "ECDH", namedCurve: "P-256" }, false, []);
  const eph = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const shared = new Uint8Array(await crypto.subtle.deriveBits(
    { name: "ECDH", public: uaPub }, eph.privateKey, 256));
  const ephPubRaw = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey));
  const ikm = await hkdf(b64urlToBytes(authB64url), shared,
    new Uint8Array([...te("WebPush: info"), 0, ...b64urlToBytes(uaPubB64url), ...ephPubRaw]), 32);
  const salt = randBytes(16);
  const cek = await hkdf(salt, ikm, te("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, te("Content-Encoding: nonce\0"), 12);
  const RS = 4096; // declared max record size in the header (RFC 8291 §5.2)
  const plain = te(text);
  /* a SHORT record: actual payload + 1 delimiter byte, never padded out to
     RS. Padding to the full record size made every body ~4181 bytes — over
     FCM's hard "< 4096 bytes" cap — so FCM 400'd every push and the rows
     died after 3 silent retries (found by the live probe, Dec 6). RFC 8291
     fixes a record's size by the ciphertext length, not by RS; the decrypt
     path slices the real body and never assumed RS.                        */
  const record = new Uint8Array(plain.length + 1);
  record.set(plain, 0);
  record[plain.length] = 2; // last-record delimiter, zero padding after
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce }, key, record));
  const header = new Uint8Array(16 + 4 + 1 + ephPubRaw.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, RS);
  header[20] = ephPubRaw.length;
  header.set(ephPubRaw, 21);
  const body = new Uint8Array(header.length + ct.length);
  body.set(header, 0);
  body.set(ct, header.length);
  return { body: body, headers: { "Content-Type": "application/octet-stream", "Content-Encoding": "aes128gcm" } };
}

/** Decrypt counterpart — exists so the Node tests can prove the construction
    against a real subscription keypair (executable spec, not shipped use).
    @param {CryptoKeyPair} uaKeyPair the subscription's ECDH P-256 pair     */
async function decryptPush(bodyBytes, uaKeyPair, authB64url) {
  const salt = bodyBytes.slice(0, 16);
  const idlen = bodyBytes[20];
  const ephPubRaw = bodyBytes.slice(21, 21 + idlen);
  const ct = bodyBytes.slice(21 + idlen);
  const ephPub = await crypto.subtle.importKey(
    "raw", ephPubRaw, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits(
    { name: "ECDH", public: ephPub }, uaKeyPair.privateKey, 256));
  const uaPubRaw = new Uint8Array(await crypto.subtle.exportKey("raw", uaKeyPair.publicKey));
  const ikm = await hkdf(b64urlToBytes(authB64url), shared,
    new Uint8Array([...te("WebPush: info"), 0, ...uaPubRaw, ...ephPubRaw]), 32);
  const cek = await hkdf(salt, ikm, te("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, te("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const pt = new Uint8Array(await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: nonce }, key, ct));
  let end = pt.length;
  while (end > 0 && pt[end - 1] === 0) end--;
  if (end === 0 || pt[end - 1] !== 2) throw new Error("bad padding");
  return new TextDecoder().decode(pt.slice(0, end - 1));
}

/**
 * A subscription is accepted only if its endpoint is one of the real push
 * services — anything else would turn the Worker into a request relay.
 * @returns {string|null} null when valid, else the reason
 */
function subscriptionProblem(sub) {
  if (!sub || typeof sub.endpoint !== "string" || sub.endpoint.indexOf("https://") !== 0) return "endpoint";
  let host = "";
  try { host = new URL(sub.endpoint).hostname; } catch (e) { return "endpoint"; }
  const ok = PUSH_ALLOW_HOSTS.some((h) => host === h || (h[0] === "." && host.endsWith(h)));
  if (!ok) return "endpoint-host";
  const k = sub.keys || {};
  if (typeof k.p256dh !== "string" || typeof k.auth !== "string") return "keys";
  let p, a;
  try { p = b64urlToBytes(k.p256dh); a = b64urlToBytes(k.auth); } catch (e) { return "keys"; }
  if (p.length !== 65 || p[0] !== 4 || a.length < 8) return "keys";
  return null;
}

const GO_DELAY_MS = 4000;      // visible-page GO delay so a live page can cancel first
const PREP_BEFORE_MS = 15000;  // mirror of restctl's PRE_NOTIFY_SEC heads-up (v384; unused — the client owns prepAt)

/**
 * Validate one schedule request's timing payload. Past times are accepted:
 * a late schedule fires due rows immediately instead of dropping the rest.
 * @returns {string|null} null when valid, else the reason
 */
function scheduleProblem(nowMs, s) {
  if (!s || typeof s.goAt !== "number" || !isFinite(s.goAt)) return "goAt";
  if (s.goAt > nowMs + 6 * 3600000) return "goAt-window";
  if (s.prepAt) {
    if (typeof s.prepAt !== "number" || !isFinite(s.prepAt)) return "prepAt";
    if (s.prepAt > s.goAt - 2000) return "prepAt-window";
  }
  return null;
}

/**
 * The banner text comes from fixed strings on the Worker — a leaked
 * capability id must never buy arbitrary text on the owner's phone. The one
 * variable is the lift line, sanitized and capped.
 * @returns {string}
 */
function sanitizeLift(s) {
  const clean = String(s || "").replace(/[<>\\{}[\]`|]/g, "").replace(/\s+/g, " ").trim();
  if (clean.length <= 24) return clean;
  const cut = clean.slice(0, 24).trimEnd();
  const sp = cut.lastIndexOf(" ");
  /* break at a word when the cut lands mid-word, then drop a dangling
     separator — "Set 2 of 3 · 6 reps · lo" reads broken, "Set 2 of 3 ·
     6 reps" reads finished; a lone 24-char token still hard-cuts      */
  const wordCut = sp >= 14 ? cut.slice(0, sp) : cut;
  return wordCut.replace(/[·–—-]\s*$/, "").trim() || cut;
}

/**
 * Declarative Web Push body ({"web_push":8030,…}): Safari 18.4+ shows it
   without waking the SW; older iOS and the other browsers fall back to the
   SW's push handler reading the same `notification` object. The prep push
   is silent (Khang's v204 choice: the heads-up makes no sound).
 */
function buildNotification(kind, lift) {
  const go = kind === "go";
  /* sanitized here too — buildNotification must be safe standalone, not
     only for rows that already passed schedule()'s validation            */
  lift = sanitizeLift(lift);
  return {
    web_push: 8030,
    /* mutable wakes the service worker on Safari so the banner can be closed
       later; an immutable declarative notification never closes on iOS.   */
    mutable: true,
    notification: {
      title: go ? "Rest done — GO" : "Rest almost done",
      body: lift ? (go ? "Up now — " + lift : "Get ready — " + lift) : (go ? "Next set is up" : "Next set soon"),
      /* navigate is REQUIRED for a valid declarative notification on
         Safari 18.4+ (title + absolute navigate URL is the minimum).
         Without it WebKit rejects the message and falls back to the SW
         push event, where a no-show counts toward subscription revocation
         (3 silent pushes) — away banners then stop entirely (Dec 12).    */
      navigate: "https://kmnace00.github.io/gym/",
      tag: "gym-rest",
      lang: "en",
      silent: !go
    }
  };
}

/**
 * One request per DO at a time; `seq` makes reordering across concurrent
 * requests harmless: anything at or below the last applied seq is dropped.
 * @returns {boolean} true when the request is stale
 */
function seqStale(lastSeq, seq) {
  if (typeof seq !== "number" || !isFinite(seq) || seq <= 0) return true;
  return typeof lastSeq === "number" && seq <= lastSeq;
}

/**
 * Which pending rows are due now, and when the alarm must next wake.
 * @param {{id: string, kind: string, at: number, lift: string}[]} rows
 * @param {number} nowMs
 * @returns {{due: object[], nextAt: number|null}}
 */
function pickAlarm(rows, nowMs) {
  const due = [], rest = [];
  for (let i = 0; i < rows.length; i++) (rows[i].at <= nowMs ? due : rest).push(rows[i]);
  /* the phone shares one notification tag, so the LAST due send wins: a prep
     must go before its GO (storage lists go first), or "get ready" replaces
     the GO banner. Stable sort keeps each kind's own order.               */
  due.sort((a, b) => (a.kind === "prep" ? 0 : 1) - (b.kind === "prep" ? 0 : 1));
  let nextAt = null;
  for (let i = 0; i < rest.length; i++) if (nextAt === null || rest[i].at < nextAt) nextAt = rest[i].at;
  return { due: due, nextAt: nextAt };
}

export {
  PUSH_ALLOW_HOSTS, GO_DELAY_MS, PREP_BEFORE_MS,
  b64urlToBytes, bytesToB64url, randBytes, hkdf,
  vapidHeader, encryptPush, decryptPush,
  subscriptionProblem, scheduleProblem, sanitizeLift, buildNotification,
  seqStale, pickAlarm
};
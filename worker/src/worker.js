/* Gym push Worker: accepts a push subscription, holds rest schedules and
   fires them at the right moment — the piece that makes rest banners work
   with the phone locked (a suspended page can't run its own tick loop; a
   push wakes the service worker). One Durable Object ("main") holds all
   state; alarms do the timing (setAlarm, never cron — Khang's P2 spec).
   Security posture: the capability id (UUIDv4) is the only credential, the
   banner text is fixed strings plus a sanitized lift line, endpoints are
   allow-listed to real push services, and per-id `seq` ordering makes
   reordered requests harmless. Deploy: see worker/README.md.             */
import * as L from "./lib.js";

const MAX_BODY = 2048;
const MAX_SUBS = 8;
const ROW_ATTEMPTS_MAX = 3;
const RETRY_DELAY_MS = 5000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAILTO = "mailto:kmnace00@gmail.com";
/* unauthenticated subscription minting is the one open door: cap it per source */
const RL_WINDOW_MS = 3600000;
const RL_MAX_MINTS = 3;

function bad(status, msg) { const e = new Error(msg); e.status = status; return e; }

/** CORS for the Pages origin only; every response carries Vary: Origin. */
function corsHeaders(origin, env) {
  const h = { "Vary": "Origin", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400" };
  const allowed = String(env.ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (origin && allowed.indexOf(origin) >= 0) h["Access-Control-Allow-Origin"] = origin;
  return h;
}

export class Scheduler {
  constructor(state, env) { this.state = state; this.env = env || {}; }

  async fetch(request) {
    try {
      const body = await request.json();
      if (JSON.stringify(body).length > MAX_BODY) throw bad(413, "body");
      const path = new URL(request.url).pathname;
      if (path === "/api/subscribe") return await this.subscribe(body, request);
      if (path === "/api/schedule") return await this.schedule(body);
      if (path === "/api/cancel") return await this.cancel(body);
      throw bad(404, "route");
    } catch (e) {
      return Response.json({ error: e.message || "error" }, { status: e.status || 500 });
    }
  }

  async subscribe(body, request) {
    const p = L.subscriptionProblem(body && body.subscription);
    if (p) throw bad(400, p);
    const sub = body.subscription, s = sub.keys;
    const now = Date.now();
    const subs = await this.state.storage.list({ prefix: "sub:" });
    /* one row per device: a re-subscribe of the same endpoint re-arms it
       in place (never a new UUID, so the row cap holds). lastSeq stays
       monotonic across the reuse and rides the response — resetting it
       would let a stale high-seq post from a dead page resurrect an old
       GO row after a re-enroll.                                         */
    for (const [key, val] of subs) {
      if (val.endpoint === sub.endpoint) {
        await this.state.storage.put(key, { endpoint: sub.endpoint, p256dh: s.p256dh, auth: s.auth, createdAt: val.createdAt, lastUsedAt: now });
        const rid = key.slice(4);
        const lastSeq = (await this.state.storage.get("seq:" + rid)) || 0;
        return Response.json({ id: rid, seq: lastSeq, reused: true });
      }
    }
    /* Check the per-IP mint limit before evicting so a throttled client
       cannot churn stored slots. Cloudflare sets CF-Connecting-IP.      */
    const ip = (request && request.headers.get("CF-Connecting-IP")) || "unknown";
    const rlKey = "rl:" + ip;
    let rl = await this.state.storage.get(rlKey);
    if (!rl || rl.resetAt <= now) rl = { n: 0, resetAt: now + RL_WINDOW_MS };
    if (rl.n >= RL_MAX_MINTS) throw bad(429, "slow down");
    if (subs.size >= MAX_SUBS) await this.evictSubs(subs, subs.size - MAX_SUBS + 1);
    rl.n++;
    await this.state.storage.put(rlKey, rl);
    const id = crypto.randomUUID();
    await this.state.storage.put("sub:" + id, { endpoint: sub.endpoint, p256dh: s.p256dh, auth: s.auth, createdAt: now, lastUsedAt: now });
    await this.state.storage.put("seq:" + id, 0);
    return Response.json({ id: id, seq: 0 });
  }

  /* Toggle-off, reinstalls, and expired endpoints orphan slots that never
     get another send to trigger 404/410 cleanup. Evict the least-recently-
     used idle slot(s) first so /api/subscribe never locks out at 507;
     legacy rows without lastUsedAt fall back to createdAt.              */
  async evictSubs(subs, dropCount) {
    const rows = await this.state.storage.list({ prefix: "row:" });
    const activeIds = new Set();
    for (const row of rows.values()) if (row && row.id) activeIds.add(row.id);
    const ordered = [...subs.entries()].sort((a, b) => {
      const idA = a[0].slice(4), idB = b[0].slice(4);
      const actDiff = (activeIds.has(idA) ? 1 : 0) - (activeIds.has(idB) ? 1 : 0);
      if (actDiff) return actDiff;
      const useA = (a[1] && (a[1].lastUsedAt || a[1].createdAt)) || 0;
      const useB = (b[1] && (b[1].lastUsedAt || b[1].createdAt)) || 0;
      if (useA !== useB) return useA - useB;
      return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
    });
    let droppedRows = false;
    for (let i = 0; i < dropCount && i < ordered.length; i++) {
      const evictId = ordered[i][0].slice(4);
      if (activeIds.has(evictId)) {
        await this.delRows(evictId);
        droppedRows = true;
      }
      await this.state.storage.delete(["sub:" + evictId, "seq:" + evictId]);
    }
    if (droppedRows) await this.armEarliest();
  }

  async schedule(body) {
    const id = body && body.id;
    if (typeof id !== "string" || !UUID_RE.test(id)) throw bad(400, "id");
    const lastSeq = await this.state.storage.get("seq:" + id);
    if (L.seqStale(lastSeq, body.seq)) return Response.json({ ok: true, stale: true });
    const sub = await this.state.storage.get("sub:" + id);
    if (!sub) throw bad(404, "unknown-id");
    const now = Date.now();
    const p = L.scheduleProblem(now, body);
    if (p) throw bad(400, p);
    const lift = L.sanitizeLift(body.lift);
    await this.delRows(id);
    const rows = {};
    rows["row:" + id + ":go"] = { id: id, kind: "go", at: body.goAt, lift: lift, attempts: 0 };
    if (body.prepAt) rows["row:" + id + ":prep"] = { id: id, kind: "prep", at: body.prepAt, lift: lift, attempts: 0 };
    rows["sub:" + id] = Object.assign({}, sub, { lastUsedAt: now });
    await this.state.storage.put(rows);
    await this.armEarliest();
    await this.state.storage.put("seq:" + id, body.seq);
    return Response.json({ ok: true });
  }

  async cancel(body) {
    const id = body && body.id;
    if (typeof id !== "string" || !UUID_RE.test(id)) throw bad(400, "id");
    const lastSeq = await this.state.storage.get("seq:" + id);
    if (L.seqStale(lastSeq, body.seq)) return Response.json({ ok: true, stale: true });
    if (!(await this.state.storage.get("sub:" + id))) throw bad(404, "unknown-id");
    await this.delRows(id);
    await this.armEarliest();
    await this.state.storage.put("seq:" + id, body.seq);
    return Response.json({ ok: true });
  }

  async delRows(id) {
    const rows = await this.state.storage.list({ prefix: "row:" + id + ":" });
    if (rows.size) await this.state.storage.delete([...rows.keys()]);
  }

  /* Alarms only ever move earlier: a schedule that lands mid-alarm must not
     push a pending row further out (the classic DO alarm race). With no
     rows left the alarm is dropped — waking for an empty pass is waste.  */
  async armEarliest() {
    const rows = await this.state.storage.list({ prefix: "row:" });
    const now = Date.now();
    const picked = L.pickAlarm([...rows.values()], now);
    const next = picked.due.length ? now : picked.nextAt;
    const cur = await this.state.storage.getAlarm();
    if (next === null) { if (cur !== null) await this.state.storage.deleteAlarm(); return; }
    if (cur === null || next < cur) await this.state.storage.setAlarm(next);
  }

  async alarm() {
    const now = Date.now();
    const rows = await this.state.storage.list({ prefix: "row:" });
    const due = L.pickAlarm([...rows.values()], now).due;
    for (const row of due) {
      const sub = await this.state.storage.get("sub:" + row.id);
      if (!sub) { await this.state.storage.delete("row:" + row.id + ":" + row.kind); continue; }
      /* a prep with no GO sibling is a leftover retry after GO went out (or
         the whole schedule was cancelled): both share the phone's tag, so
         sending it would replace the GO banner. Drop it. */
      if (row.kind === "prep" && !(await this.state.storage.get("row:" + row.id + ":go"))) {
        await this.state.storage.delete("row:" + row.id + ":prep");
        continue;
      }
      try {
        await this.send(sub, row);
        await this.state.storage.delete("row:" + row.id + ":" + row.kind);
      } catch (e) {
        if (e && (e.status === 404 || e.status === 410)) {
          /* subscription gone (app re-subscribed / expired) — drop it all
             (re-subscribe mints a fresh seq: 0, so the old counter can go) */
          await this.state.storage.delete("row:" + row.id + ":" + row.kind);
          await this.state.storage.delete("sub:" + row.id);
          await this.state.storage.delete("seq:" + row.id);
          continue;
        }
        const attempts = (row.attempts || 0) + 1;
        if (attempts >= ROW_ATTEMPTS_MAX) await this.state.storage.delete("row:" + row.id + ":" + row.kind);
        else await this.state.storage.put("row:" + row.id + ":" + row.kind,
          /* push the retry 5 s out — re-putting the already-past `at` would
             re-fire instantly and burn the whole attempt budget at once   */
          Object.assign({}, row, { attempts: attempts, at: Date.now() + RETRY_DELAY_MS }));
      }
    }
    await this.armEarliest();
  }

  async send(sub, row) {
    const notice = L.buildNotification(row.kind, row.lift);
    const enc = await L.encryptPush(sub.p256dh, sub.auth, JSON.stringify(notice));
    const vapid = await L.vapidHeader(sub.endpoint, this.env.VAPID_PRIVATE_KEY, this.env.VAPID_PUBLIC_KEY, MAILTO, Date.now());
    const res = await fetch(sub.endpoint, {
      method: "POST", body: enc.body,
      headers: Object.assign({}, enc.headers, vapid, { TTL: "120", Urgency: "high" })
    });
    /* one log line per failed send — the retry loop below otherwise swallows
       the push service's status + body and a dead pipeline is undiagnosable */
    if (!res.ok) {
      const detail = await Promise.resolve(typeof res.text === "function" ? res.text() : "").catch(() => "");
      console.error("push send failed", JSON.stringify({ kind: row.kind, endpoint: sub.endpoint.split("/").slice(0, 3).join("/"), status: res.status, detail: String(detail).slice(0, 400) }));
    }
    if (res.status === 404 || res.status === 410) { const e = new Error("gone"); e.status = res.status; throw e; }
    if (!res.ok) throw new Error("push " + res.status);
  }
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    const cors = corsHeaders(origin, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "POST") return new Response(null, { status: 405, headers: cors });
    const len = parseInt(request.headers.get("Content-Length") || "0", 10);
    if (len > MAX_BODY) return new Response(null, { status: 413, headers: cors });
    const stub = env.SCHEDULER.get(env.SCHEDULER.idFromName("main"));
    const res = await stub.fetch(request);
    const headers = new Headers(res.headers);
    for (const k in cors) headers.set(k, cors[k]);
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: headers });
  }
};
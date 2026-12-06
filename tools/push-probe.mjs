/* standalone probe — full control over launch flags */
import { chromium } from "playwright";
import { mkdtempSync, mkdirSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

const SITE = "https://kmnace00.github.io/gym/";
const VAPID = "BGcLQOgsyVbUdYDML85oLfRD4RP9JbIPKbfSmMULCOoao4hh1pWHjplpp0SQiYAueoOagoyNLX3LlpRN1LE4NqM";

/* headless Chromium denies notifications regardless of CDP grants, so seed
   the permission as a profile content-setting exception instead */
const profDir = mkdtempSync(join(tmpdir(), "push-probe-"));
mkdirSync(join(profDir, "Default"), { recursive: true });
const prefs = { profile: { content_settings: { exceptions: { notifications: { "https://kmnace00.github.io:443,*": { setting: 1 } } } } } };
writeFileSync(join(profDir, "Default", "Preferences"), JSON.stringify(prefs));
const browser = await chromium.launchPersistentContext(profDir, {
  headless: true,
  channel: "chrome", // bundled Chromium lacks the FCM keys — system Chrome has them
  args: ["--enable-features=PushAPI,Notifications", "--disable-features=PushAPIMessagingDisallowed"],
});
const page = browser.pages()[0] || await browser.newPage();
await page.goto(SITE);
const permNow = await page.evaluate(() => Notification.permission);
console.log("PROBE permission after CDP grant:", permNow);
const setup = await page.evaluate(async (vapidB64) => {
  const perm = Notification.permission;
  const reg = await navigator.serviceWorker.ready;
  if (!reg.pushManager) return { fail: "no pushManager", perm };
  const pad = (s) => s + "=".repeat((4 - (s.length % 4)) % 4);
  const raw = atob(pad(vapidB64).replace(/-/g, "+").replace(/_/g, "/"));
  const key = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) key[i] = raw.charCodeAt(i);
  try {
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    const post = async (path, body) => {
      const r = await fetch("https://gym-push.kmnace00.workers.dev" + path, {
        method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8" },
        body: JSON.stringify(body), credentials: "omit",
      });
      return { status: r.status, text: await r.text() };
    };
    const sres = await post("/api/subscribe", { subscription: sub.toJSON() });
    if (sres.status !== 200) return { fail: "subscribe " + sres.status + " " + sres.text, perm };
    const sjson = JSON.parse(sres.text);
    const seq = (sjson.seq || 0) + 1;
    const now = Date.now();
    const cres = await post("/api/schedule", { id: sjson.id, seq: seq, goAt: now + 15000, prepAt: now + 5000, lift: "probe squat" });
    return { perm, id: sjson.id, seq, schedule: cres.status + " " + cres.text };
  } catch (e) {
    return { fail: "subscribe threw: " + (e && e.message), perm };
  }
}, VAPID);
console.log("PROBE setup:", JSON.stringify(setup));
if (setup.fail) { await browser.close(); process.exit(1); }

for (let i = 0; i < 9; i++) {
  await page.waitForTimeout(5000);
  const notes = await page.evaluate(() => navigator.serviceWorker.ready.then((reg) => reg.getNotifications().then((ns) => ns.map((n) => n.title))));
  console.log(`PROBE t+${(i + 1) * 5}s:`, JSON.stringify(notes));
  if (notes.includes("Rest done — GO")) { console.log("PROBE RESULT: GO push DELIVERED"); await browser.close(); process.exit(0); }
}
console.log("PROBE RESULT: GO push NOT delivered");
await browser.close();
process.exit(1);
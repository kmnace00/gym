/* Khang: "I also still see the old gym app icon" (GYM-34). The page links and
   the manifest must resolve over HTTP to the approved Concept A icon, and the
   browser must decode them: teal centre, dark corners, no horizontal bar.
   This exercises the real link elements, manifest and PNG decoder;
   test/icons.test.js owns the exact pixel geometry (three plates per side,
   four grip grooves and the SVG-to-generator match). */
const { test, expect } = require("@playwright/test");
const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png"
};

let server = null;
let base = "";

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
    const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
    const file = path.resolve(ROOT, rel);
    if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("not found");
      return;
    }
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(file)] || "application/octet-stream",
      "Cache-Control": "no-store"
    });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = "http://127.0.0.1:" + server.address().port + "/";
});

test.afterAll(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

test("the page links and manifest serve the Concept A icon the browser decodes", async ({ page }) => {
  await page.goto(base);
  const refs = await page.evaluate(async () => {
    const links = Array.from(document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]'))
      .map((l) => ({ rel: l.getAttribute("rel"), href: l.getAttribute("href") }));
    const manifest = await (await fetch("manifest.webmanifest")).json();
    return { links, manifestIcons: (manifest.icons || []).map((i) => i.src) };
  });
  expect(refs.links).toEqual([
    { rel: "icon", href: "icon-192.png" },
    { rel: "apple-touch-icon", href: "icon-192.png" }
  ]);
  expect(refs.manifestIcons).toEqual(["icon-192.png", "icon-512.png"]);

  const urls = Array.from(new Set([...refs.links.map((l) => l.href), ...refs.manifestIcons]));
  for (const rel of urls) {
    const result = await page.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const at = (fx, fy) => Array.from(ctx.getImageData(
        Math.floor(fx * c.width), Math.floor(fy * c.height), 1, 1
      ).data.slice(0, 3));
      return {
        width: img.naturalWidth,
        height: img.naturalHeight,
        corner: at(0.01, 0.01),
        center: at(0.5, 0.5),
        oldLeftStep: at(0.19, 0.5),
        oldRightStep: at(0.81, 0.5)
      };
    }, rel);
    const expected = /icon-192\.png$/.test(rel) ? 192 : 512;
    expect(result.width, rel + " width").toBe(expected);
    expect(result.height, rel + " height").toBe(expected);
    expect(result.corner, rel + " corner background").toEqual([11, 14, 18]);
    expect(result.center, rel + " centre is teal").toEqual([53, 208, 184]);
    expect(result.oldLeftStep, rel + " old horizontal left step is gone").toEqual([11, 14, 18]);
    expect(result.oldRightStep, rel + " old horizontal right step is gone").toEqual([11, 14, 18]);
  }
});

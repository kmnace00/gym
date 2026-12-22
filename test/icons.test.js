const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { make, CONCEPT_A, PALETTE_STEPS } = require("../tools/make-icons.js");

/* Khang: "I also still see the old gym app icon" (GYM-34). The approved
   Concept A is a diagonal three-plate dumbbell: #35d0b8 on #0b0e12, rotated
   -45°, three rounded plates per side, four grip grooves on the knurled
   handle. These tests decode the real shipped PNGs and assert that shape, so
   a stale icon or a regression to the old horizontal bar fails the gate.    */

const ROOT = path.join(__dirname, "..");
const BACKGROUND = [11, 14, 18]; // #0b0e12
const FOREGROUND = [53, 208, 184]; // #35d0b8
const COS45 = Math.SQRT1_2;

function decodePng(buf, label) {
  assert.ok(buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), label + ": PNG signature");
  let o = 8, ihdr = null, plte = null;
  const idat = [];
  while (o < buf.length) {
    const len = buf.readUInt32BE(o);
    const type = buf.toString("ascii", o + 4, o + 8);
    const data = buf.subarray(o + 8, o + 8 + len);
    if (type === "IHDR") ihdr = data;
    else if (type === "PLTE") plte = data;
    else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    o += 12 + len;
  }
  assert.ok(ihdr, label + ": has IHDR");
  assert.ok(plte, label + ": has PLTE");
  const width = ihdr.readUInt32BE(0);
  const height = ihdr.readUInt32BE(4);
  const depth = ihdr[8];
  const colorType = ihdr[9];
  assert.equal(colorType, 3, label + ": indexed-colour PNG");
  assert.equal(depth, 4, label + ": 4-bit palette");
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const rowBytes = (width * depth + 7) >> 3;
  const palette = [];
  for (let i = 0; i < plte.length; i += 3) palette.push([plte[i], plte[i + 1], plte[i + 2]]);
  const pixels = new Uint8Array(width * height);
  o = 0;
  for (let y = 0; y < height; y++) {
    assert.equal(raw[o++], 0, label + ": row " + y + " uses filter none");
    for (let x = 0; x < width; x++) {
      const byte = raw[o + (x >> 1)];
      pixels[y * width + x] = x & 1 ? (byte & 0x0f) : (byte >> 4);
    }
    o += rowBytes;
  }
  return {
    width, height, palette, pixels,
    color(x, y) { return palette[pixels[y * width + x]]; },
    /* sample a point in the 512-unit SVG coordinate space */
    atSvg(x, y) {
      return this.color(Math.floor(x * width / 512), Math.floor(y * height / 512));
    }
  };
}

/* World position of a point in the icon's local (unrotated) frame:
   translate(256 256) rotate(-45), exactly as in icon.svg. */
function localToSvg(lx, ly) {
  return [256 + COS45 * (lx + ly), 256 + COS45 * (-lx + ly)];
}

function assertConceptA(icon, label) {
  assert.equal(icon.width, icon.height, label + ": square icon");
  assert.equal(icon.palette.length, PALETTE_STEPS, label + ": 16-entry palette");
  const at = (lx, ly) => icon.atSvg(...localToSvg(lx, ly));
  const bg = (lx, ly) => assert.deepEqual(at(lx, ly), BACKGROUND, label + ": background at local " + lx + "," + ly);
  const fg = (lx, ly) => assert.deepEqual(at(lx, ly), FOREGROUND, label + ": teal at local " + lx + "," + ly);

  assert.deepEqual(icon.atSvg(2, 2), BACKGROUND, label + ": corner is #0b0e12");
  assert.deepEqual(icon.atSvg(0.19 * 512, 256), BACKGROUND, label + ": old horizontal left step is gone");
  assert.deepEqual(icon.atSvg(0.81 * 512, 256), BACKGROUND, label + ": old horizontal right step is gone");

  fg(0, 0); // centre of the handle
  fg(100, 0); fg(-100, 0); // diagonal orientation, not horizontal

  for (const x of [-181, -143, -93, 93, 143, 181]) {
    fg(x, 40); fg(x, -40); // each of the three plates spans both sides of the axis
  }
  for (const x of [-164, -122, 122, 164]) {
    bg(x, 40); // clear gaps between the plates
  }
  for (const x of [-18, -6, 6, 18]) bg(x, 0); // four grip grooves
  for (const x of [-12, 0, 12]) fg(x, 0); // teal knurl between the grooves
}

function pageIconHrefs() {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  return [...html.matchAll(/<link\b[^>]*>/g)]
    .map((m) => m[0])
    .filter((tag) => /rel="(?:icon|apple-touch-icon)"/.test(tag))
    .map((tag) => /href="([^"]+)"/.exec(tag)[1]);
}

test("every icon the page and manifest reference is the Concept A three-plate dumbbell", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.webmanifest"), "utf8"));
  const manifestIcons = manifest.icons || [];
  const refs = new Set(pageIconHrefs());
  for (const icon of manifestIcons) refs.add(icon.src);
  assert.ok(refs.has("icon-192.png"), "the page/manifest references icon-192.png");
  assert.ok(refs.has("icon-512.png"), "the page/manifest references icon-512.png");

  for (const rel of refs) {
    const icon = decodePng(fs.readFileSync(path.join(ROOT, rel)), rel);
    const declared = manifestIcons.find((i) => i.src === rel);
    if (declared) {
      const m = /^(\d+)x(\d+)$/.exec(declared.sizes);
      assert.ok(m, rel + ": manifest declares a WxH size");
      assert.equal(icon.width, Number(m[1]), rel + ": width matches manifest");
      assert.equal(icon.height, Number(m[2]), rel + ": height matches manifest");
    }
    assertConceptA(icon, rel);
  }
});

test("tools/make-icons.js regenerates the committed icons pixel for pixel", () => {
  for (const size of [192, 512]) {
    const rel = "icon-" + size + ".png";
    const committed = decodePng(fs.readFileSync(path.join(ROOT, rel)), rel);
    const first = make(size);
    const second = make(size);
    assert.ok(first.equals(second), rel + ": generator output is deterministic");
    const generated = decodePng(first, "generated " + rel);
    assert.equal(generated.width, committed.width, rel + ": width");
    assert.equal(generated.height, committed.height, rel + ": height");
    assert.deepEqual(generated.palette, committed.palette, rel + ": palette");
    assert.deepEqual(Array.from(generated.pixels), Array.from(committed.pixels), rel + ": every pixel matches the generator");
  }
});

function parseSvgShapes(svg) {
  const rects = [];
  const transforms = [];
  const stack = [];
  const tagRe = /<(\/?)([a-zA-Z]+)\b([^>]*)>/g;
  let m;
  while ((m = tagRe.exec(svg))) {
    const closing = m[1] === "/";
    const name = m[2];
    const attrText = m[3];
    if (name === "g") {
      if (closing) stack.pop();
      else {
        const attrs = {};
        for (const a of attrText.matchAll(/([\w-]+)="([^"]*)"/g)) attrs[a[1]] = a[2];
        if (attrs.transform) transforms.push(attrs.transform);
        stack.push(attrs);
      }
    } else if (name === "rect") {
      const attrs = {};
      for (const a of attrText.matchAll(/([\w-]+)="([^"]*)"/g)) attrs[a[1]] = a[2];
      let x = Number(attrs.x || 0);
      const y = Number(attrs.y || 0);
      const width = Number(attrs.width);
      const height = Number(attrs.height);
      const rx = Number(attrs.rx || 0);
      if (stack.some((g) => /^scale\(-1,?\s*1\)$/.test(g.transform || ""))) x = -(x + width);
      let fill = attrs.fill;
      for (let i = stack.length - 1; i >= 0 && !fill; i--) fill = stack[i].fill;
      rects.push({ x, y, width, height, rx, fill });
    }
  }
  return { rects, transforms };
}

test("icon.svg carries the same Concept A geometry as the generator", () => {
  const svg = fs.readFileSync(path.join(ROOT, "icon.svg"), "utf8");
  const tags = [...new Set([...svg.matchAll(/<([a-zA-Z]+)/g)].map((m) => m[1]))];
  assert.deepEqual(tags, ["svg", "rect", "g"], "icon.svg contains only the Concept A background and dumbbell rects (the old dog face is gone)");
  const { rects, transforms } = parseSvgShapes(svg);
  assert.ok(transforms.includes("translate(256 256) rotate(-45)"), "the dumbbell is rotated -45° like Concept A");

  const expected = [
    { x: 0, y: 0, width: 512, height: 512, rx: 0, fill: CONCEPT_A.background },
    { ...CONCEPT_A.handle, fill: CONCEPT_A.foreground },
    { ...CONCEPT_A.knurl, fill: CONCEPT_A.foreground },
    ...CONCEPT_A.grooves.map((g) => ({ ...g, fill: CONCEPT_A.background })),
    ...CONCEPT_A.plates.map((p) => ({ ...p, fill: CONCEPT_A.foreground }))
  ];
  assert.deepEqual(rects, expected, "icon.svg rects match the generator's geometry (mirrored plates included)");
});

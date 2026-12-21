import { describe, expect, it } from "vitest";
import { addTraceMark, bestMatch, readPage, traceScore, TRACE_MATCH } from "@/lib/trace-mark";

const W = 1275;
const H = 1650;

/** A page of a script: white paper and lines of dark "letters", with a light gray name across it. */
function page(seed = 1): Uint8ClampedArray {
  const px = new Uint8ClampedArray(W * H * 4).fill(255);
  let s = seed;
  const rand = () => ((s = (s * 1103515245 + 12345) >>> 0) / 2 ** 32);
  for (let line = 150; line < H - 150; line += 34) {
    if (rand() < 0.25) continue;
    const start = 180 + Math.floor(rand() * 200);
    const end = start + 300 + Math.floor(rand() * 600);
    for (let x = start; x < Math.min(end, W - 150); x += 14) {
      if (rand() < 0.15) continue;
      for (let y = line; y < line + 18; y++) for (let dx = 0; dx < 9; dx++) px.fill(20, ((y * W + x + dx) * 4), ((y * W + x + dx) * 4) + 3);
    }
  }
  return px;
}

const OTHERS = Array.from({ length: 60 }, (_, i) => `${String(i).padStart(4, "0")}-Q4XD`);

/** Paints a band across the page white: someone retouching the visible name away. */
function paintOver(px: Uint8ClampedArray) {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (Math.abs(y - (x * H) / W) < 160) px.fill(255, (y * W + x) * 4, (y * W + x) * 4 + 3);
}

/** What saving and compressing again does, roughly: a soft blur and a little noise. */
function blurAndNoise(px: Uint8ClampedArray): Uint8ClampedArray {
  const out = new Uint8ClampedArray(px.length);
  let s = 7;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      for (let k = 0; k < 3; k++) {
        let sum = 0;
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (y + dy >= 0 && y + dy < H && x + dx >= 0 && x + dx < W) (sum += px[((y + dy) * W + x + dx) * 4 + k]), n++;
        s = (s * 1103515245 + 12345) >>> 0;
        out[(y * W + x) * 4 + k] = Math.round(sum / n + ((s >>> 16) % 3) - 1);
      }
      out[(y * W + x) * 4 + 3] = 255;
    }
  return out;
}

/** The page at another size, each new pixel the average of those it covers. */
function resize(px: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * W) / w), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * W) / w));
      const y0 = Math.floor((y * H) / h), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * H) / h));
      for (let k = 0; k < 3; k++) {
        let sum = 0;
        for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) sum += px[(yy * W + xx) * 4 + k];
        out[(y * w + x) * 4 + k] = sum / ((x1 - x0) * (y1 - y0));
      }
      out[(y * w + x) * 4 + 3] = 255;
    }
  return out;
}

describe("the hidden mark of a copy", () => {
  it("changes no pixel by more than three shades, and leaves the edges of its squares alone", () => {
    const plain = page();
    const marked = page();
    addTraceMark(marked, W, H, "7K2M-Q4XD");
    let most = 0;
    let changed = 0;
    for (let i = 0; i < plain.length; i++) {
      most = Math.max(most, Math.abs(plain[i] - marked[i]));
      if (plain[i] !== marked[i]) changed++;
    }
    expect(most).toBeLessThanOrEqual(3);
    expect(changed).toBeGreaterThan(plain.length / 12);
    // The first column of pixels is the edge of the first squares: untouched.
    for (let y = 0; y < H; y++) expect(marked[y * W * 4]).toBe(plain[y * W * 4]);
  });

  it("names the copy a page came from, and no other", () => {
    const px = page();
    addTraceMark(px, W, H, "7K2M-Q4XD");
    const reading = readPage(px, W, H);
    expect(traceScore(reading, "7K2M-Q4XD")).toBeGreaterThan(30);
    for (const other of OTHERS) expect(Math.abs(traceScore(reading, other))).toBeLessThan(5);
    expect(bestMatch([reading], [...OTHERS, "7K2M-Q4XD"]).code).toBe("7K2M-Q4XD");
  });

  it("is still found once the visible name is painted over, the page blurred, saved again and shrunk", () => {
    let px = page(3);
    addTraceMark(px, W, H, "ABCD-1234");
    paintOver(px);
    px = blurAndNoise(px);
    const w = Math.round(W * 0.62);
    const h = Math.round(H * 0.62);
    const reading = readPage(resize(px, w, h), w, h);
    const result = bestMatch([reading], [...OTHERS, "ABCD-1234"]);
    expect(result.code).toBe("ABCD-1234");
    expect(result.scores[0].score).toBeGreaterThan(TRACE_MATCH * 2);
  });

  it("finds nothing on a page that was never marked", () => {
    const reading = readPage(page(5), W, H);
    expect(bestMatch([reading], OTHERS).code).toBeNull();
  });

  it("does not take one guest's copy for another's", () => {
    const px = page(9);
    addTraceMark(px, W, H, "GUEST-AAAA");
    expect(bestMatch([readPage(px, W, H)], ["GUEST-AAAB", "GUEST-AAAA", "GUEST-BAAA"]).code).toBe("GUEST-AAAA");
  });
});

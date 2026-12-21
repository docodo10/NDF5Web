/**
 * The hidden mark of a guest's copy.
 *
 * Every page a guest downloads is a picture; on it, a grid of small squares,
 * each either left as it is or darkened in its middle by at most three shades
 * out of 255, fading to nothing at its edges, in an order drawn from the copy's
 * number. The eye does not see it: there is no edge for it to catch. It stays when the
 * visible name is painted over, the file is saved again, compressed, or its
 * pages are resized, because it is spread over the whole page and each square
 * is large compared with what compression smooths.
 *
 * Reading it back does not decode the number. The page is compared with the
 * pattern of every copy number the log holds, and the one that matches stands
 * far above the others: a page that is not one of them matches none. A photo
 * of a screen, or a page cut down, no longer lines up with the grid and is not
 * recognized.
 */

/** Squares across a page; down, as many as keep them square. */
export const TRACE_COLUMNS = 96;
/** How much darker the middle of a marked square is, out of 255. */
const STRENGTH = 2;
/** Above this a page is taken to be the copy: a page that is not scores around 0, rarely beyond 4. */
export const TRACE_MATCH = 7;

export interface Grid {
  columns: number;
  rows: number;
}

export const gridFor = (width: number, height: number): Grid => ({ columns: TRACE_COLUMNS, rows: Math.max(1, Math.round((TRACE_COLUMNS * height) / Math.max(1, width))) });

function seedOf(text: string): number {
  // FNV-1a: the same number always gives the same pattern, on every device.
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** The squares a copy number darkens (1) and leaves (−1), row after row. */
export function tracePattern(code: string, grid: Grid): Int8Array {
  let state = seedOf(`ndf5-trace|${code.toUpperCase()}`);
  const out = new Int8Array(grid.columns * grid.rows);
  for (let i = 0; i < out.length; i++) {
    // mulberry32
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    out[i] = ((t ^ (t >>> 14)) >>> 0) & 1 ? 1 : -1;
  }
  return out;
}

/** Writes a copy's mark into the pixels of a page (RGBA, as a canvas gives them). */
export function addTraceMark(pixels: Uint8ClampedArray, width: number, height: number, code: string): void {
  const grid = gridFor(width, height);
  const pattern = tracePattern(code, grid);
  // Where each pixel falls in its square, as a weight that is 1 in the middle and 0 at the edges.
  const fade = (u: number) => Math.sin(Math.PI * (u - Math.floor(u))) ** 2;
  const columnOf = new Int32Array(width);
  const across = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    const u = ((x + 0.5) * grid.columns) / width;
    columnOf[x] = Math.min(grid.columns - 1, Math.floor(u));
    across[x] = fade(u);
  }
  for (let y = 0; y < height; y++) {
    const v = ((y + 0.5) * grid.rows) / height;
    const row = Math.min(grid.rows - 1, Math.floor(v)) * grid.columns;
    const down = fade(v) * STRENGTH;
    let at = y * width * 4;
    for (let x = 0; x < width; x++, at += 4) {
      if (pattern[row + columnOf[x]] !== 1) continue;
      const shade = Math.round(down * across[x]);
      if (!shade) continue;
      pixels[at] -= shade;
      pixels[at + 1] -= shade;
      pixels[at + 2] -= shade;
    }
  }
}

/** What a page says, square by square: how far each smooth square stands from its neighbors. NaN where a square is too busy to tell. */
export interface PageReading {
  grid: Grid;
  residual: Float32Array;
}

/** Reads a page's pixels (RGBA) for comparison with the copies' patterns. */
export function readPage(pixels: Uint8ClampedArray, width: number, height: number): PageReading {
  const grid = gridFor(width, height);
  const cells = grid.columns * grid.rows;
  const mean = new Float32Array(cells).fill(NaN);
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.columns; c++) {
      // The middle of each square only: its edges may have blended with the next one when the page was resized or compressed.
      const x0 = (c * width) / grid.columns;
      const x1 = ((c + 1) * width) / grid.columns;
      const y0 = (r * height) / grid.rows;
      const y1 = ((r + 1) * height) / grid.rows;
      const ix0 = Math.ceil(x0 + (x1 - x0) * 0.2);
      const ix1 = Math.floor(x1 - (x1 - x0) * 0.2);
      const iy0 = Math.ceil(y0 + (y1 - y0) * 0.2);
      const iy1 = Math.floor(y1 - (y1 - y0) * 0.2);
      let sum = 0;
      let n = 0;
      let low = 255;
      let high = 0;
      for (let y = iy0; y < iy1; y++) {
        for (let x = ix0; x < ix1; x++) {
          const at = (y * width + x) * 4;
          const v = 0.299 * pixels[at] + 0.587 * pixels[at + 1] + 0.114 * pixels[at + 2];
          sum += v;
          n++;
          if (v < low) low = v;
          if (v > high) high = v;
        }
      }
      // Letters and pictures change more within a square than the mark does: such squares say nothing.
      if (n > 0 && high - low <= 24) mean[r * grid.columns + c] = sum / n;
    }
  }
  const residual = new Float32Array(cells).fill(NaN);
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.columns; c++) {
      const m = mean[r * grid.columns + c];
      if (Number.isNaN(m)) continue;
      let sum = 0;
      let n = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if ((!dr && !dc) || r + dr < 0 || r + dr >= grid.rows || c + dc < 0 || c + dc >= grid.columns) continue;
          const v = mean[(r + dr) * grid.columns + c + dc];
          if (!Number.isNaN(v)) {
            sum += v;
            n++;
          }
        }
      }
      if (n >= 3) residual[r * grid.columns + c] = Math.max(-4, Math.min(4, m - sum / n));
    }
  }
  return { grid, residual };
}

/**
 * How strongly a page carries one copy's mark: around 0 for a page that does
 * not, far above `TRACE_MATCH` for one that does.
 */
export function traceScore(page: PageReading, code: string): number {
  const pattern = tracePattern(code, page.grid);
  let dot = 0;
  let energy = 0;
  for (let i = 0; i < pattern.length; i++) {
    const r = page.residual[i];
    if (Number.isNaN(r)) continue;
    dot -= r * pattern[i];
    energy += r * r;
  }
  return energy > 0 ? dot / Math.sqrt(energy) : 0;
}

/** The copy whose mark the pages carry, if one stands out; with each candidate's score, the best first. */
export function bestMatch(pages: PageReading[], codes: string[]): { code: string | null; scores: { code: string; score: number }[] } {
  const scores = codes
    .map((code) => ({ code, score: pages.length ? pages.reduce((sum, p) => sum + traceScore(p, code), 0) / Math.sqrt(pages.length) : 0 }))
    .sort((a, b) => b.score - a.score);
  const [first, second] = scores;
  const found = first && first.score >= TRACE_MATCH && (!second || first.score - second.score >= 3) ? first.code : null;
  return { code: found, scores };
}

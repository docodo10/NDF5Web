/**
 * A Word document set as a PDF, for a guest who downloads it.
 *
 * A Word file that leaves the room keeps a watermark anyone can delete; a PDF
 * holds it. When the owner attached no PDF of their own, the copy is set here
 * from what the Vault reads of the Word file (`readDocx`): headings, bold,
 * italic and underlined text, lists, tables and page breaks, on Letter pages
 * with their numbers. Pictures, page headers and footers, fonts and exact
 * spacing are Word's own and are not carried over: the owner's own PDF, saved
 * from Word, keeps them.
 */
import type { PDFFont, PDFPage } from "pdf-lib";
import { readDocx, type DocBlock, type DocRun } from "./office";
import { winAnsiSafe } from "./stamp";

const PAGE = { w: 612, h: 792 };
const MARGIN = { x: 72, top: 72, bottom: 64 };
const BODY = 10.5;
const HEADING_SIZE = [BODY, 18, 14, 12] as const;
const LEADING = 1.38;
const INK = { r: 0.08, g: 0.08, b: 0.08 };

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
  italic: PDFFont;
  boldItalic: PDFFont;
}

interface Word {
  text: string;
  font: PDFFont;
  underline: boolean;
  /** A space comes before it on the same line. */
  spaced: boolean;
}

const fontOf = (fonts: Fonts, run: Pick<DocRun, "bold" | "italic">) => (run.bold ? (run.italic ? fonts.boldItalic : fonts.bold) : run.italic ? fonts.italic : fonts.regular);

/** The runs of a paragraph, as words that keep their style; a line break inside a run is kept as its own mark. */
function words(runs: DocRun[], fonts: Fonts, bold: boolean): (Word | "\n")[] {
  const out: (Word | "\n")[] = [];
  let pendingSpace = false;
  for (const run of runs) {
    const font = fontOf(fonts, { bold: bold || run.bold, italic: run.italic });
    const pieces = winAnsiSafe(run.text.replace(/\t/g, " ")).split(/(\n| +)/);
    for (const piece of pieces) {
      if (piece === "") continue;
      if (piece === "\n") {
        out.push("\n");
        pendingSpace = false;
      } else if (/^ +$/.test(piece)) pendingSpace = true;
      else {
        // A run can start in the middle of a word ("bold" then "er"): no space unless the text had one.
        // A non-breaking space keeps its words on one line, and is drawn as a space: the standard fonts have no width for its own glyph.
        out.push({ text: piece.replace(/\u00a0/g, " "), font, underline: run.underline === true, spaced: pendingSpace });
        pendingSpace = false;
      }
    }
  }
  return out;
}

/** Breaks words into lines no wider than `width`; a word wider than a line is cut. */
function lines(items: (Word | "\n")[], size: number, width: number): Word[][] {
  const out: Word[][] = [[]];
  let used = 0;
  const space = (font: PDFFont) => font.widthOfTextAtSize(" ", size);
  for (const item of items) {
    if (item === "\n") {
      out.push([]);
      used = 0;
      continue;
    }
    let word = item;
    let w = word.font.widthOfTextAtSize(word.text, size);
    const line = out[out.length - 1];
    const gap = line.length && word.spaced ? space(word.font) : 0;
    if (line.length && used + gap + w > width) {
      out.push([]);
      used = 0;
      word = { ...word, spaced: false };
    }
    // A single word longer than the line: cut it where it fits.
    while (w > width && word.text.length > 1) {
      let cut = word.text.length - 1;
      while (cut > 1 && word.font.widthOfTextAtSize(word.text.slice(0, cut), size) > width - used) cut--;
      out[out.length - 1].push({ ...word, text: word.text.slice(0, cut) });
      out.push([]);
      used = 0;
      word = { ...word, text: word.text.slice(cut), spaced: false };
      w = word.font.widthOfTextAtSize(word.text, size);
    }
    const current = out[out.length - 1];
    used += (current.length && word.spaced ? space(word.font) : 0) + w;
    current.push(current.length ? word : { ...word, spaced: false });
  }
  return out;
}

const lineWidth = (line: Word[], size: number) => line.reduce((sum, w) => sum + (w.spaced ? w.font.widthOfTextAtSize(" ", size) : 0) + w.font.widthOfTextAtSize(w.text, size), 0);

/** Lays the document's blocks out on pages, then numbers them. */
async function layout(blocks: DocBlock[], truncatedNote: string | null): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const fonts: Fonts = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    italic: await doc.embedFont(StandardFonts.HelveticaOblique),
    boldItalic: await doc.embedFont(StandardFonts.HelveticaBoldOblique),
  };
  const ink = rgb(INK.r, INK.g, INK.b);
  const width = PAGE.w - 2 * MARGIN.x;
  let page: PDFPage = doc.addPage([PAGE.w, PAGE.h]);
  let y = PAGE.h - MARGIN.top;
  const fresh = () => {
    page = doc.addPage([PAGE.w, PAGE.h]);
    y = PAGE.h - MARGIN.top;
  };
  const room = (height: number) => {
    if (y - height < MARGIN.bottom && y < PAGE.h - MARGIN.top) fresh();
  };

  const drawLine = (line: Word[], size: number, x: number, baseline: number) => {
    // Words of one style are drawn as one piece with their real spaces, so that copying or searching the PDF finds them apart.
    const pieces: { text: string; font: PDFFont; underline: boolean; spaced: boolean }[] = [];
    for (const w of line) {
      const last = pieces[pieces.length - 1];
      if (last && last.font === w.font && last.underline === w.underline) last.text += (w.spaced ? " " : "") + w.text;
      else pieces.push({ ...w });
    }
    let at = x;
    for (const p of pieces) {
      if (p.spaced) at += p.font.widthOfTextAtSize(" ", size);
      const length = p.font.widthOfTextAtSize(p.text, size);
      page.drawText(p.text, { x: at, y: baseline, size, font: p.font, color: ink });
      if (p.underline) page.drawLine({ start: { x: at, y: baseline - size * 0.12 }, end: { x: at + length, y: baseline - size * 0.12 }, thickness: size * 0.06, color: ink });
      at += length;
    }
  };

  const paragraph = (block: Extract<DocBlock, { type: "paragraph" }>) => {
    const size = HEADING_SIZE[block.heading];
    const step = size * LEADING;
    const indent = block.list ? 16 : 0;
    const items = words(block.runs, fonts, block.heading > 0);
    if (!items.some((i) => i !== "\n")) {
      // An empty paragraph is the blank line the author left.
      room(step);
      y -= step * 0.8;
      return;
    }
    if (block.heading) y -= size * 0.6;
    const set = lines(items, size, width - indent);
    // A heading is not left alone at the foot of a page.
    if (block.heading) room(step * 3);
    set.forEach((line, i) => {
      room(step);
      const baseline = y - size;
      const free = width - indent - lineWidth(line, size);
      const x = MARGIN.x + indent + (block.align === "center" ? free / 2 : block.align === "right" ? free : 0);
      if (block.list && i === 0) page.drawText("•", { x: MARGIN.x + 4, y: baseline, size, font: fonts.regular, color: ink });
      drawLine(line, size, x, baseline);
      y -= step;
    });
    y -= block.heading ? size * 0.35 : size * 0.55;
  };

  const table = (rows: string[][]) => {
    const columns = Math.max(1, ...rows.map((r) => r.length));
    const size = columns > 6 ? 7.5 : 9;
    const pad = 4;
    const colWidth = width / columns;
    const step = size * 1.3;
    y -= 4;
    rows.forEach((row, r) => {
      const cells = Array.from({ length: columns }, (_, c) => lines(words([{ text: row[c] ?? "", bold: r === 0 }], fonts, false), size, colWidth - 2 * pad));
      const most = Math.floor((PAGE.h - MARGIN.top - MARGIN.bottom - 2 * pad) / step);
      const tall = Math.min(most, Math.max(1, ...cells.map((c) => c.length)));
      const height = tall * step + 2 * pad;
      room(height);
      if (r === 0) page.drawRectangle({ x: MARGIN.x, y: y - height, width, height, color: rgb(0.93, 0.93, 0.93) });
      cells.forEach((cell, c) => {
        const x = MARGIN.x + c * colWidth;
        page.drawRectangle({ x, y: y - height, width: colWidth, height, borderColor: rgb(0.7, 0.7, 0.7), borderWidth: 0.5 });
        cell.slice(0, tall).forEach((line, i) => drawLine(line, size, x + pad, y - pad - size - i * step));
      });
      y -= height;
    });
    y -= 8;
  };

  for (const block of blocks) {
    if (block.type === "pageBreak") fresh();
    else if (block.type === "table") table(block.rows);
    else paragraph(block);
  }
  if (truncatedNote) paragraph({ type: "paragraph", heading: 0, list: false, align: "left", runs: [{ text: truncatedNote, italic: true }] });

  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const label = `${i + 1} / ${pages.length}`;
    p.drawText(label, { x: (PAGE.w - fonts.regular.widthOfTextAtSize(label, 8)) / 2, y: 36, size: 8, font: fonts.regular, color: rgb(0.45, 0.45, 0.45) });
  });
  return doc.save();
}

/**
 * A PDF of a Word document, set from its content. Throws when the file cannot
 * be read as a Word document. `truncatedNote` ends a document that is longer
 * than what can be set.
 */
export async function docxToPdf(file: Blob, truncatedNote: string): Promise<Blob> {
  const content = await readDocx(file, 20_000);
  const bytes = await layout(content.blocks, content.truncated ? truncatedNote : null);
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" });
}

/** For tests: the layout alone, from blocks already read. */
export const layoutForTest = (blocks: DocBlock[]) => layout(blocks, null);

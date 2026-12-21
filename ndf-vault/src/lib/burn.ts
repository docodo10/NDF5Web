/**
 * A guest's PDF copy with its marking burned into the pages.
 *
 * The marked PDF is drawn page by page: each page becomes a picture where the guest's name is part of the page
 * itself, with nothing a PDF editor can select and delete. The hidden mark of
 * the copy (`trace-mark.ts`) is written into each picture as it is made. The
 * text can no longer be searched or copied, which is the point.
 *
 * A copy keeps within about 20 MB, so that it can still be emailed and opened
 * on a phone: the pages share that budget, and each is drawn as sharp as what
 * is left of it allows. A short document keeps the best settings throughout; a
 * long one steps down, page by page, only as far as it must.
 */
import { addTraceMark } from "./trace-mark";
import { openPdf } from "./pdf";

/** What the pages of one copy may weigh together, leaving room for the PDF around them. */
export const COPY_BUDGET = 19.5 * 1024 * 1024;
/** No page is drawn larger than this on its long side, whatever its size: a poster stays within memory. */
const MOST_PIXELS = 2600;
/**
 * From the best to the lightest. 125 ppi at 0.72 is a page of a script read in
 * comfort, about 150 KB; 110 ppi at 0.6, about 105 KB, is the softest a page
 * goes: below that the text looks blurred. A copy of a very heavy document
 * goes over the budget rather than below that step.
 */
export const STEPS = [
  { dpi: 125, quality: 0.72 },
  { dpi: 125, quality: 0.6 },
  { dpi: 110, quality: 0.6 },
] as const;

/**
 * Burns a marked PDF into pictures, one per page, each carrying the hidden
 * mark of copy `code`. `onPage` is told after each page. `budget` is for tests.
 */
export async function burnPdf(marked: Blob, code: string, onPage?: (done: number, total: number) => void, budget = COPY_BUDGET): Promise<Blob> {
  const { PDFDocument } = await import("pdf-lib");
  const source = await openPdf(marked);
  const out = await PDFDocument.create();
  out.setProducer("NDF Vault");
  out.setCreator("NDF Vault");
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("no canvas");
  let used = 0;
  // Where the last page settled: the next one starts there, so that most pages are drawn once.
  let step = 0;
  try {
    for (let n = 1; n <= source.numPages; n++) {
      const page = await source.getPage(n);
      const size = page.getViewport({ scale: 1 });
      // What this page may weigh: its share of what is left.
      const share = (budget - used) / (source.numPages - n + 1);
      let drawnAt = 0;
      let jpeg: Blob | null = null;
      for (;;) {
        const { dpi, quality } = STEPS[step];
        if (drawnAt !== dpi) {
          const viewport = page.getViewport({ scale: Math.min(dpi / 72, MOST_PIXELS / Math.max(size.width, size.height)) });
          canvas.width = Math.max(1, Math.round(viewport.width));
          canvas.height = Math.max(1, Math.round(viewport.height));
          // PDF.js draws on the context made above (the one canvas has only one), starting from white paper.
          await page.render({ canvas, viewport }).promise;
          const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
          addTraceMark(pixels.data, canvas.width, canvas.height, code);
          ctx.putImageData(pixels, 0, 0);
          drawnAt = dpi;
        }
        jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
        if (!jpeg) throw new Error("page export failed");
        if (jpeg.size <= share || step === STEPS.length - 1) break;
        step++;
      }
      page.cleanup();
      used += jpeg.size;
      const image = await out.embedJpg(new Uint8Array(await jpeg.arrayBuffer()));
      out.addPage([size.width, size.height]).drawImage(image, { x: 0, y: 0, width: size.width, height: size.height });
      // A light page leaves room: the next one may go back up a step.
      if (step > 0 && jpeg.size < share * 0.7) step--;
      onPage?.(n, source.numPages);
    }
  } finally {
    await source.loadingTask.destroy();
    canvas.width = canvas.height = 0;
  }
  const bytes = await out.save();
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" });
}

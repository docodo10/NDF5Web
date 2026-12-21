/**
 * Reads a file someone found outside the room, to compare it with the
 * copies guests downloaded: a PDF, page by page, or a picture.
 */
import { openPdf } from "./pdf";
import { readPage, type PageReading } from "./trace-mark";

/** Pages read from a PDF: enough to be sure, few enough to stay quick. */
const MOST_PAGES = 8;
/** The width pages are drawn at. The grid does not depend on it. */
const WIDTH = 1100;

function readCanvas(canvas: HTMLCanvasElement): PageReading {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("no canvas");
  return readPage(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
}

/** The pages of a found file, ready to be compared. Throws when it is neither a PDF nor a picture the browser can open. */
export async function readFoundCopy(file: Blob): Promise<PageReading[]> {
  const head = new TextDecoder().decode(await file.slice(0, 5).arrayBuffer());
  const canvas = document.createElement("canvas");
  try {
    if (head === "%PDF-") {
      const pdf = await openPdf(file);
      try {
        const pages: PageReading[] = [];
        for (let n = 1; n <= Math.min(pdf.numPages, MOST_PAGES); n++) {
          const page = await pdf.getPage(n);
          const viewport = page.getViewport({ scale: WIDTH / page.getViewport({ scale: 1 }).width });
          canvas.width = Math.round(viewport.width);
          canvas.height = Math.round(viewport.height);
          canvas.getContext("2d", { willReadFrequently: true });
          await page.render({ canvas, viewport }).promise;
          page.cleanup();
          pages.push(readCanvas(canvas));
        }
        return pages;
      } finally {
        await pdf.loadingTask.destroy();
      }
    }
    const bitmap = await createImageBitmap(file);
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("no canvas");
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return [readCanvas(canvas)];
  } finally {
    canvas.width = canvas.height = 0;
  }
}

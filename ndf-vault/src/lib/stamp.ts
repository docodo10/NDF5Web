import { formatDate, formatTime } from "./format";
import { t } from "./i18n";
import { addTraceMark } from "./trace-mark";
import type { Profile } from "./types";

const pad = (n: number) => String(n).padStart(2, "0");

/** The personal watermark line: who is looking, and when. */
export function watermarkText(profile: Profile, at = new Date()): string {
  const iso = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}:00`;
  return [profile.name, profile.company, profile.email, `${formatDate(iso)}, ${formatTime(iso)}`, t("Confidentiel – NDF5", "Confidential – NDF5")]
    .map((s) => s.trim())
    .filter(Boolean)
    .join(" · ");
}

/**
 * What a copy that leaves the room says, as studios mark the scripts they send
 * out: the name of the person it was made for, alone, in large light letters
 * across every page, their company under it, and the details that trace it
 * in a small line.
 */
export interface CopyMark {
  /** "AVERY CHEN": large, across the page. */
  name: string;
  /** "NORTHLIGHT PICTURES": smaller, just under the name. Empty when they gave none. */
  company: string;
  /** "Prepared for Avery Chen · Northlight Pictures · address · moment · Copy no. 7K2M-Q4XD · Confidential – Not for distribution" */
  detail: string;
}

/** The words of the copy a guest downloads. */
export function copyMark(profile: Profile, code: string, at = new Date()): CopyMark {
  const iso = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}:00`;
  const who = profile.name.trim() || profile.email.trim();
  return {
    name: who.toLocaleUpperCase(),
    company: profile.company.trim().toLocaleUpperCase(),
    detail: [
      t(`Préparé pour ${who}`, `Prepared for ${who}`),
      profile.company,
      profile.email === who ? "" : profile.email,
      `${formatDate(iso)}, ${formatTime(iso)}`,
      code && t(`Copie no ${code}`, `Copy no. ${code}`),
      t("Confidentiel – Ne pas diffuser", "Confidential – Not for distribution"),
    ]
      .map((s) => s.trim())
      .filter(Boolean)
      .join(" · "),
  };
}

/** The standard PDF fonts only cover Windows-1252; anything else becomes "?". */
export function winAnsiSafe(text: string): string {
  return text.replace(/[^\x20-\x7e -ÿ–—‘’“”•…€]/g, "?");
}

/**
 * Write the watermark across every page of a PDF. Throws when the document
 * cannot be opened (password-protected or damaged).
 */
export async function stampPdf(blob: Blob, text: string, copy?: Pick<CopyMark, "name" | "company">): Promise<Blob> {
  const { PDFDocument, StandardFonts, rgb, degrees } = await import("pdf-lib");
  const doc = await PDFDocument.load(await blob.arrayBuffer(), { updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const line = winAnsiSafe(text);
  const angle = 32;
  const rad = (angle * Math.PI) / 180;
  const bold = copy ? await doc.embedFont(StandardFonts.HelveticaBold) : null;
  for (const page of doc.getPages()) {
    const { width, height } = page.getSize();
    if (copy && bold) {
      // The name, large and light, along the page's diagonal; the company under it; the details in a line at the foot.
      const name = winAnsiSafe(copy.name);
      const company = winAnsiSafe(copy.company);
      const tilt = Math.atan2(height, width);
      const reach = Math.hypot(width, height) * 0.64;
      const nameSize = Math.min(Math.min(width, height) * 0.11, (reach / bold.widthOfTextAtSize(name, 1)) * 0.98);
      const companySize = company ? Math.min(nameSize * 0.42, (reach / bold.widthOfTextAtSize(company, 1)) * 0.98) : 0;
      const across = (s: string, size: number, drop: number, opacity: number) => {
        const length = bold.widthOfTextAtSize(s, size);
        // From the centre of the page: back half the line along the diagonal, then down across it so that the letters sit on the middle.
        const down = drop + size * 0.35;
        page.drawText(s, {
          x: width / 2 - (Math.cos(tilt) * length) / 2 + Math.sin(tilt) * down,
          y: height / 2 - (Math.sin(tilt) * length) / 2 - Math.cos(tilt) * down,
          size,
          font: bold,
          color: rgb(0.5, 0.5, 0.5),
          opacity,
          rotate: degrees((tilt * 180) / Math.PI),
        });
      };
      // The pair sits on the middle of the page as a whole.
      const lift = companySize ? (companySize * 1.3) / 2 : 0;
      across(name, nameSize, -lift, 0.2);
      if (companySize) across(company, companySize, nameSize * 0.55 + companySize * 0.75 - lift, 0.32);
      const footSize = Math.min(7, ((width - 36) / font.widthOfTextAtSize(line, 1)) * 0.98);
      page.drawText(line, { x: (width - font.widthOfTextAtSize(line, footSize)) / 2, y: 12, size: footSize, font, color: rgb(0.35, 0.35, 0.35), opacity: 0.8 });
      continue;
    }
    const size = Math.max(7, Math.min(width, height) / 40);
    const length = font.widthOfTextAtSize(line, size);
    for (const k of [0.2, 0.5, 0.8]) {
      page.drawText(line, {
        x: width / 2 - (Math.cos(rad) * length) / 2,
        y: height * k - (Math.sin(rad) * length) / 2,
        size,
        font,
        color: rgb(0.35, 0.35, 0.35),
        opacity: 0.22,
        rotate: degrees(angle),
      });
    }
    page.drawText(line, { x: 18, y: 10, size: 6.5, font, color: rgb(0.35, 0.35, 0.35), opacity: 0.75 });
  }
  const bytes = await doc.save();
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" });
}

const IMAGE_TYPE: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/png" };
const TYPE_EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

/** Draw the watermark over an image. The result may change format (an animated GIF becomes a PNG). */
export async function stampImage(blob: Blob, text: string, ext: string, copy?: Pick<CopyMark, "name" | "company">, traceCode?: string): Promise<{ blob: Blob; ext: string }> {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  if (copy) {
    // The name, large and light, along the diagonal; the company under it; the details in a line at the foot.
    const { width, height } = canvas;
    const reach = Math.hypot(width, height) * 0.64;
    const fit = (s: string, most: number, weight = 700) => {
      ctx.font = `${weight} 100px system-ui, sans-serif`;
      return Math.max(9, Math.min(most, (100 * reach) / Math.max(1, ctx.measureText(s).width)));
    };
    const nameSize = fit(copy.name, Math.min(width, height) * 0.11);
    const companySize = copy.company ? fit(copy.company, nameSize * 0.42) : 0;
    const lift = companySize ? (companySize * 1.3) / 2 : 0;
    const draw = (s: string, size: number, y: number, weight: number, alpha: number) => {
      ctx.font = `${weight} ${size}px system-ui, sans-serif`;
      ctx.lineWidth = Math.max(2, size / 10);
      ctx.strokeStyle = "rgba(255,255,255,0.25)";
      ctx.strokeText(s, 0, y);
      ctx.fillStyle = `rgba(40,40,40,${alpha})`;
      ctx.fillText(s, 0, y);
    };
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.rotate(-Math.atan2(height, width));
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    draw(copy.name, nameSize, -lift, 700, 0.22);
    if (companySize) draw(copy.company, companySize, nameSize * 0.55 + companySize * 0.75 - lift, 700, 0.32);
    ctx.restore();
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.font = "500 100px system-ui, sans-serif";
    const footSize = Math.max(8, Math.min(Math.max(10, height / 60), (100 * width * 0.95) / Math.max(1, ctx.measureText(text).width)));
    ctx.font = `500 ${footSize}px system-ui, sans-serif`;
    ctx.lineWidth = Math.max(2, footSize / 5);
    ctx.strokeStyle = "rgba(255,255,255,0.6)";
    ctx.strokeText(text, width / 2, height - footSize * 0.6);
    ctx.fillStyle = "rgba(30,30,30,0.75)";
    ctx.fillText(text, width / 2, height - footSize * 0.6);
    ctx.restore();
    if (traceCode) {
      // The copy's hidden mark, under the visible one: it stays when the name is painted over.
      const pixels = ctx.getImageData(0, 0, width, height);
      addTraceMark(pixels.data, width, height, traceCode);
      ctx.putImageData(pixels, 0, 0);
    }
    const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, IMAGE_TYPE[ext] ?? "image/png", 0.92));
    if (!out) throw new Error("image export failed");
    return { blob: out, ext: TYPE_EXT[out.type] ?? "png" };
  }
  const size = Math.max(11, Math.round(Math.min(canvas.width, canvas.height) / 34));
  ctx.font = `600 ${size}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const k of [0.2, 0.5, 0.8]) {
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height * k);
    ctx.rotate((-28 * Math.PI) / 180);
    // A light halo under a dark line stays legible on bright and dark pictures alike.
    ctx.lineWidth = Math.max(2, size / 6);
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = "rgba(20,20,20,0.42)";
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }
  const wanted = IMAGE_TYPE[ext] ?? "image/png";
  const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, wanted, 0.92));
  if (!out) throw new Error("image export failed");
  return { blob: out, ext: TYPE_EXT[out.type] ?? "png" };
}

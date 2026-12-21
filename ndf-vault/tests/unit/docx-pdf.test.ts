import { decodePDFRawStream, PDFArray, PDFDocument, PDFName, PDFRawStream, type PDFObject } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { docxToPdf, layoutForTest } from "@/lib/docx-pdf";
import type { DocBlock } from "@/lib/office";
import { copyMark, stampPdf } from "@/lib/stamp";
import { docx, para, table } from "../fixtures/office";

/** The pieces of text drawn on each page, in the order they are drawn. */
async function drawn(bytes: Uint8Array | ArrayBuffer): Promise<string[][]> {
  const doc = await PDFDocument.load(bytes);
  const pieces = (stream: PDFObject | undefined): string[] => {
    if (stream instanceof PDFArray) return stream.asArray().flatMap((s) => pieces(doc.context.lookup(s)));
    if (!(stream instanceof PDFRawStream)) return [];
    const content = Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1");
    return [...content.matchAll(/<([0-9A-Fa-f]*)>\s*Tj/g)].map((m) => Buffer.from(m[1], "hex").toString("latin1"));
  };
  return doc.getPages().map((p) => pieces(doc.context.lookup(p.node.get(PDFName.of("Contents")))));
}

const paragraph = (text: string, more: Partial<Extract<DocBlock, { type: "paragraph" }>> = {}): DocBlock => ({ type: "paragraph", heading: 0, list: false, align: "left", runs: [{ text }], ...more });

describe("a Word document set as a PDF", () => {
  it("keeps the words of one style together with their spaces, so that the PDF can be searched and copied", async () => {
    const pages = await drawn(await layoutForTest([{ type: "paragraph", heading: 0, list: false, align: "left", runs: [{ text: "becomes its own scene, " }, { text: "2.1.4S EXT. ESTATE FOREST", bold: true }, { text: ", 0.75 minutes." }] }]));
    expect(pages[0]).toEqual(["becomes its own scene,", "2.1.4S EXT. ESTATE FOREST", ", 0.75 minutes.", "1 / 1"]);
  });

  it("wraps long paragraphs, cuts a word longer than a line, and numbers its pages", async () => {
    const long = Array.from({ length: 400 }, (_, i) => `word${i}`).join(" ");
    const pages = await drawn(await layoutForTest([paragraph(long), paragraph("x".repeat(300)), { type: "pageBreak" }, paragraph("After the break.")]));
    expect(pages.length).toBeGreaterThanOrEqual(2);
    expect(pages.at(-1)).toEqual(["After the break.", `${pages.length} / ${pages.length}`]);
    // Every word of the paragraph is there, once, in order.
    const text = pages.flat().join(" ");
    expect(text.match(/word\d+/g)).toEqual(long.split(" "));
    // The over-long word is spread over several lines, none of them lost.
    expect(pages.flat().filter((p) => /^x+$/.test(p)).join("")).toBe("x".repeat(300));
  });

  it("sets headings, list items and tables", async () => {
    const pages = await drawn(
      await layoutForTest([
        paragraph("Chapter one", { heading: 1, runs: [{ text: "Chapter one" }] }),
        paragraph("First point", { list: true }),
        { type: "table", rows: [["Scene", "Minutes"], ["1.6.1E", "0.875"]] },
      ]),
    );
    // The bullet is written in the standard fonts' own encoding, where it is byte 0x95.
    expect(pages[0]).toEqual(["Chapter one", "\u0095", "First point", "Scene", "Minutes", "1.6.1E", "0.875", "1 / 1"]);
  });

  it("reads a Word file, and refuses what is not one", async () => {
    const file = new Blob([new Uint8Array(docx(`${para("Dear partners.")}${table([["A", "B"]])}`))]);
    const pdf = await docxToPdf(file, "…");
    expect(pdf.type).toBe("application/pdf");
    expect((await drawn(await pdf.arrayBuffer()))[0]).toEqual(["Dear partners.", "A", "B", "1 / 1"]);
    await expect(docxToPdf(new Blob(["not a word file"]), "…")).rejects.toThrow();
  });

  it("takes the guest's name across every page once stamped", async () => {
    const pdf = await docxToPdf(new Blob([new Uint8Array(docx(para("Dear partners.")))]), "…");
    const mark = copyMark({ name: "Avery Chen", company: "Northlight", email: "avery@northlight.test" }, "7K2M-Q4XD", new Date("2026-12-21T15:00:00Z"));
    const pages = await drawn(await (await stampPdf(pdf, mark.detail, mark)).arrayBuffer());
    expect(pages[0]).toEqual(expect.arrayContaining(["Dear partners.", "AVERY CHEN", "NORTHLIGHT", expect.stringContaining("7K2M-Q4XD")]));
  });
});

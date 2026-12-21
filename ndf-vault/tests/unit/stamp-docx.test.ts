import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { stampDocxBytes } from "@/lib/stamp-docx";
import { copyMark } from "@/lib/stamp";

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const TYPES = '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>';

function docx(body: string, extra: Record<string, string> = {}, rels = ""): Uint8Array {
  return zipSync({
    "[Content_Types].xml": strToU8(TYPES),
    "word/document.xml": strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`),
    "word/_rels/document.xml.rels": strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`),
    ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, strToU8(v)])),
  });
}

const open = (bytes: Uint8Array) => Object.fromEntries(Object.entries(unzipSync(bytes)).map(([k, v]) => [k, strFromU8(v)]));
const MARK = { name: "AVERY CHEN", company: "STUDIO <NORTH> & CO", detail: "Prepared for Avery Chen · Studio <North> & Co · Copy no. 1NFK-H6R7" };

describe("a Word copy that leaves the room", () => {
  it("puts the watermark in the header the document already has, inside its first paragraph", () => {
    const header = `<?xml version="1.0"?><w:hdr ${W}><w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:t>Running title</w:t></w:r></w:p></w:hdr>`;
    const out = open(
      stampDocxBytes(
        docx('<w:p><w:r><w:t>Hello</w:t></w:r></w:p><w:sectPr><w:headerReference w:type="default" r:id="rId6"/><w:pgSz w:w="12240" w:h="15840"/></w:sectPr>', { "word/header1.xml": header }, '<Relationship Id="rId6" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>'), MARK,
      ),
    );
    const hdr = out["word/header1.xml"];
    // The name, alone and large, then the company, as studios mark their scripts.
    expect(hdr).toContain('string="AVERY CHEN"');
    // Escaped, so that the header stays well-formed.
    expect(hdr).toContain('string="STUDIO &lt;NORTH&gt; &amp; CO"');
    // After the paragraph's properties, before its text: the header keeps its one line.
    expect(hdr.indexOf("</w:pPr>")).toBeLessThan(hdr.indexOf("<w:pict>"));
    expect(hdr.indexOf("<w:pict>")).toBeLessThan(hdr.indexOf("Running title"));
    expect(hdr.match(/<w:p>/g)).toHaveLength(1);
    // The namespaces the shapes use are declared.
    expect(hdr).toMatch(/<w:hdr [^>]*xmlns:v="urn:schemas-microsoft-com:vml"/);
    expect(hdr).toMatch(/<w:hdr [^>]*xmlns:o="urn:schemas-microsoft-com:office:office"/);
    // The first and even pages have no header of their own: they get the watermark through a new one.
    expect(out["word/document.xml"]).toContain('<w:headerReference w:type="first" r:id="rIdNdf5Copy1"/>');
    expect(out["word/document.xml"]).toContain('<w:headerReference w:type="even" r:id="rIdNdf5Copy1"/>');
    expect(out["word/document.xml"]).not.toContain('w:type="default" r:id="rIdNdf5Copy1"');
  });

  it("gives a document without any header one that holds the watermark, and declares it", () => {
    const out = open(stampDocxBytes(docx("<w:p><w:r><w:t>Hello</w:t></w:r></w:p><w:sectPr/>"), MARK));
    expect(out["word/header-ndf5-copy.xml"]).toContain('string="AVERY CHEN"');
    expect(out["word/_rels/document.xml.rels"]).toContain('Id="rIdNdf5Copy1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header-ndf5-copy.xml"');
    expect(out["[Content_Types].xml"]).toContain('<Override PartName="/word/header-ndf5-copy.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>');
    expect(out["word/document.xml"]).toMatch(/<w:sectPr><w:headerReference w:type="default" r:id="rIdNdf5Copy1"\/>.*<\/w:sectPr>/);
  });

  it("copes with a document that comes without its list of links", () => {
    const bare = zipSync({ "[Content_Types].xml": strToU8(TYPES), "word/document.xml": strToU8(`<w:document ${W}><w:body><w:p/><w:sectPr/></w:body></w:document>`) });
    const out = open(stampDocxBytes(bare, MARK));
    expect(out["word/_rels/document.xml.rels"]).toContain('Target="header-ndf5-copy.xml"');
    expect(out["word/header-ndf5-copy.xml"]).toContain("AVERY CHEN");
  });

  it("opens the document with the line that traces the copy, for viewers that do not draw headers", () => {
    const out = open(stampDocxBytes(docx("<w:p><w:r><w:t>Hello</w:t></w:r></w:p><w:sectPr/>"), MARK));
    const body = out["word/document.xml"];
    expect(body.indexOf("Prepared for Avery Chen · Studio &lt;North&gt; &amp; Co · Copy no. 1NFK-H6R7")).toBeGreaterThan(-1);
    expect(body.indexOf("Prepared for Avery Chen")).toBeLessThan(body.indexOf("Hello"));
  });

  it("leaves a later section to inherit the header the first one was given", () => {
    const out = open(stampDocxBytes(docx('<w:p><w:pPr><w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:pPr></w:p><w:p/><w:sectPr><w:pgSz w:w="15840" w:h="12240"/></w:sectPr>'), MARK));
    expect(out["word/document.xml"].match(/rIdNdf5Copy1/g)).toHaveLength(3);
  });

  it("refuses what is not a Word document, rather than letting it out unmarked", () => {
    expect(() => stampDocxBytes(zipSync({ "a.txt": strToU8("x") }), MARK)).toThrow();
    expect(() => stampDocxBytes(strToU8("not a zip"), MARK)).toThrow();
  });
});

describe("the words of a guest's copy", () => {
  it("put the guest's name alone in capitals, the company under it, and the details that trace the copy in a line", () => {
    const mark = copyMark({ name: "Avery Chen", company: "North Studio", email: "avery@studio.com" }, "1NFK-H6R7", new Date(2026, 11, 21, 22, 19));
    expect(mark.name).toBe("AVERY CHEN");
    expect(mark.company).toBe("NORTH STUDIO");
    expect(mark.detail).toMatch(/^(Prepared for|Préparé pour) Avery Chen · North Studio · avery@studio\.com · .+ · (Copy no\.|Copie no) 1NFK-H6R7 · Confidenti/);
  });

  it("leave the company out when the guest gave none", () => {
    expect(copyMark({ name: "Avery Chen", company: "", email: "avery@studio.com" }, "X").company).toBe("");
  });

  it("fall back on the address when the guest gave no name", () => {
    const mark = copyMark({ name: " ", company: "", email: "avery@studio.com" }, "X");
    expect(mark.name).toBe("AVERY@STUDIO.COM");
    // The address is not repeated when it already stands for the name.
    expect(mark.detail.match(/avery@studio\.com/g)).toHaveLength(1);
  });
});

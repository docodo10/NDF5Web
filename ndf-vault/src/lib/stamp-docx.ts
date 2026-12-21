/**
 * The watermark of a Word document that leaves the room.
 *
 * As studios mark the scripts they send out: the name of the person the copy
 * was made for, in large light capitals across every page, their company
 * under it, and a small line that traces the copy (see `copyMark`).
 *
 * Word keeps its own watermarks in the page headers: a shape drawn behind the
 * text of every page, diagonally, the way Word's Design → Watermark does it.
 * That is what is written here, so that Word, Pages and LibreOffice all show
 * it where people expect one. Every header the document uses gets it; a
 * section without a header of its own is given one that holds nothing else.
 *
 * Some viewers (the quick previews of phones and mail apps) do not draw page
 * headers at all. So the line that traces the copy also opens the document,
 * small and grey, above its first paragraph: whatever shows the text shows
 * whom the copy was made for.
 *
 * A Word watermark can be taken out by anyone who knows where Word keeps it.
 * It says who the copy was made for; it does not lock anything. A PDF holds
 * its watermark better, which is why sensitive documents are best published
 * as PDF.
 */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import type { CopyMark } from "./stamp";

const RELS_TYPE_HEADER = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/header";
const HEADER_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml";
const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NAMESPACES: Record<string, string> = { w: W_NS, r: R_NS, v: "urn:schemas-microsoft-com:vml", o: "urn:schemas-microsoft-com:office:office" };
const KINDS = ["default", "first", "even"] as const;
const NEW_HEADER = "word/header-ndf5-copy.xml";

export const escapeXml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/** Word's own shape for a text watermark, as Word writes it. */
const SHAPE_TYPE =
  '<v:shapetype id="_x0000_t136" coordsize="21600,21600" o:spt="136" adj="10800" path="m@7,l@8,m@5,21600l@6,21600e"><v:formulas><v:f eqn="sum #0 0 10800"/><v:f eqn="prod #0 2 1"/><v:f eqn="sum 21600 0 @1"/><v:f eqn="sum 0 0 @2"/><v:f eqn="sum 21600 0 @3"/><v:f eqn="if @0 @3 0"/><v:f eqn="if @0 21600 @1"/><v:f eqn="if @0 0 @2"/><v:f eqn="if @0 @4 21600"/><v:f eqn="mid @5 @6"/><v:f eqn="mid @8 @5"/><v:f eqn="mid @7 @8"/><v:f eqn="mid @6 @7"/><v:f eqn="sum @6 0 @5"/></v:formulas><v:path textpathok="t" o:connecttype="custom" o:connectlocs="@9,0;@10,10800;@11,21600;@12,10800" o:connectangles="270,180,90,0"/><v:textpath on="t" fitshape="t"/><v:handles><v:h position="#0,bottomRight" xrange="6629,14971"/></v:handles><o:lock v:ext="edit" text="t" shapetype="t"/></v:shapetype>';

interface Page {
  /** Width and height, in points. */
  w: number;
  h: number;
}

const round = (n: number) => Math.round(n * 10) / 10;

/**
 * One line of text stretched into a box turned along the page's diagonal.
 * The box keeps about the proportions of the text, so that the letters are
 * not squeezed.
 */
function line(id: string, spid: number, text: string, page: Page, height: number, perLetter: number, offset: number, opacity: string): string {
  const angle = Math.atan2(page.h, page.w);
  const reach = Math.hypot(page.w, page.h) * 0.64;
  let h = height;
  let w = h * perLetter * Math.max(text.length, 4);
  if (w > reach) {
    h *= reach / w;
    w = reach;
  }
  // The centre of the box: the middle of the page, moved across the diagonal by `offset` (towards the bottom right).
  const cx = page.w / 2 + Math.sin(angle) * offset;
  const cy = page.h / 2 + Math.cos(angle) * offset;
  const rotation = round(360 - (angle * 180) / Math.PI);
  const style = [
    "position:absolute",
    `margin-left:${round(cx - w / 2)}pt`,
    `margin-top:${round(cy - h / 2)}pt`,
    `width:${round(w)}pt`,
    `height:${round(h)}pt`,
    `rotation:${rotation}`,
    "z-index:-251654144",
    "mso-position-horizontal-relative:page",
    "mso-position-vertical-relative:page",
  ].join(";");
  return `<v:shape id="${id}" o:spid="_x0000_s${spid}" type="#_x0000_t136" style="${style}" o:allowincell="f" fillcolor="silver" stroked="f"><v:fill opacity="${opacity}"/><v:textpath style="font-family:&quot;Arial&quot;;font-size:1pt" string="${escapeXml(text)}"/><w10:wrap anchorx="page" anchory="page"/></v:shape>`;
}

/** The run that draws the name across the middle of the page, light, and the company just under it. */
function watermarkRun(name: string, company: string, page: Page): string {
  const big = Math.min(page.w, page.h) * 0.11;
  const small = big * 0.42;
  const lift = company ? (small * 1.3) / 2 : 0;
  const run = (shape: string) => `<w:r><w:rPr><w:noProof/></w:rPr><w:pict>${shape}</w:pict></w:r>`;
  // One shape to a drawing: some programs draw only the first shape of each.
  return (
    run(SHAPE_TYPE + line("NDF5CopyName", 2049, name, page, big, 0.62, -lift, ".5")) +
    (company ? run(line("NDF5CopyCompany", 2050, company, page, small, 0.62, big * 0.55 + small * 0.75 - lift, ".65")) : "")
  );
}

/** The small grey line that opens the document. */
function openingLine(text: string): string {
  return `<w:p><w:pPr><w:spacing w:before="0" w:after="160"/><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:color w:val="808080"/><w:sz w:val="14"/><w:szCs w:val="14"/></w:rPr><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
}

/** Adds to a part's root element the namespaces the watermark uses, when it does not declare them. */
function declare(xml: string, root: string, prefixes: string[]): string {
  const open = xml.match(new RegExp(`<${root}\\b[^>]*>`));
  if (!open) throw new Error(`no <${root}>`);
  const tag = open[0];
  const missing = [...prefixes, "w10"].filter((p) => !new RegExp(`\\sxmlns:${p}=`).test(tag));
  if (missing.length === 0) return xml;
  const all: Record<string, string> = { ...NAMESPACES, w10: "urn:schemas-microsoft-com:office:word" };
  const added = missing.map((p) => ` xmlns:${p}="${all[p]}"`).join("");
  const closing = tag.endsWith("/>") ? "/>" : ">";
  return xml.replace(tag, tag.slice(0, -closing.length) + added + closing);
}

/** Puts the run inside the header's first paragraph, so that the header keeps its height. */
function stampHeader(xml: string, run: string): string {
  const withNs = declare(xml, "w:hdr", ["v", "o", "w"]);
  const first = withNs.match(/<w:p(\s[^>]*?)?(\/?)>/);
  if (!first || first.index === undefined) return withNs.replace(/<\/w:hdr>/, `<w:p>${run}</w:p></w:hdr>`);
  const at = first.index;
  if (first[2] === "/") return withNs.slice(0, at) + `<w:p${first[1] ?? ""}>${run}</w:p>` + withNs.slice(at + first[0].length);
  // After the paragraph's own properties, which have to come first.
  let insertAt = at + first[0].length;
  const rest = withNs.slice(insertAt);
  if (rest.startsWith("<w:pPr")) {
    const end = rest.indexOf("</w:pPr>");
    const selfClosed = rest.match(/^<w:pPr\b[^>]*\/>/);
    insertAt += selfClosed ? selfClosed[0].length : end + "</w:pPr>".length;
  }
  return withNs.slice(0, insertAt) + run + withNs.slice(insertAt);
}

/** The page size of a section, in points; Letter when the section does not say. */
function pageOf(sectPr: string): Page {
  const size = sectPr.match(/<w:pgSz\b[^>]*>/)?.[0] ?? "";
  const w = Number(size.match(/w:w="(\d+)"/)?.[1] ?? 12240) / 20;
  const h = Number(size.match(/w:h="(\d+)"/)?.[1] ?? 15840) / 20;
  return { w: w > 0 ? w : 612, h: h > 0 ? h : 792 };
}

/** Where a relationship's target lives in the package. */
function partPath(target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const parts = `word/${target}`.split("/");
  const out: string[] = [];
  for (const p of parts) {
    if (p === "..") out.pop();
    else if (p !== ".") out.push(p);
  }
  return out.join("/");
}

/**
 * Returns a copy of the .docx with the watermark in every page header and the
 * same words above its first paragraph. Throws when the file is not a Word
 * document it can read.
 */
export function stampDocxBytes(bytes: Uint8Array, mark: CopyMark): Uint8Array {
  const files = unzipSync(bytes);
  const read = (path: string) => {
    const f = files[path];
    if (!f) throw new Error(`missing ${path}`);
    return strFromU8(f);
  };
  let documentXml = read("word/document.xml");
  // A document that links to nothing may come without its list of links: it is given an empty one.
  let rels = files["word/_rels/document.xml.rels"]
    ? read("word/_rels/document.xml.rels")
    : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
  let types = read("[Content_Types].xml");
  if (!documentXml.includes("<w:body")) throw new Error("not a Word document this can read");

  const targets = new Map<string, string>();
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = m[0].match(/\sId="([^"]+)"/)?.[1];
    const target = m[0].match(/\sTarget="([^"]+)"/)?.[1];
    if (id && target && /\/header"/.test(m[0])) targets.set(id, partPath(target));
  }

  const sections = [...documentXml.matchAll(/<w:sectPr\b[^>]*?(\/>|>[\s\S]*?<\/w:sectPr>)/g)];
  const firstPage = pageOf(sections[0]?.[0] ?? "");
  const run = watermarkRun(mark.name, mark.company, firstPage);
  const stamped = new Set<string>();
  const inherited: Partial<Record<(typeof KINDS)[number], string>> = {};
  let newId = "";
  const ensureNewHeader = () => {
    if (newId) return newId;
    let n = 1;
    while (rels.includes(`Id="rIdNdf5Copy${n}"`)) n++;
    newId = `rIdNdf5Copy${n}`;
    files[NEW_HEADER] = strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr xmlns:w="${W_NS}" xmlns:r="${R_NS}" xmlns:v="${NAMESPACES.v}" xmlns:o="${NAMESPACES.o}" xmlns:w10="urn:schemas-microsoft-com:office:word"><w:p><w:pPr><w:pStyle w:val="Header"/></w:pPr>${run}</w:p></w:hdr>`,
    );
    rels = rels.replace(/<\/Relationships>/, `<Relationship Id="${newId}" Type="${RELS_TYPE_HEADER}" Target="${NEW_HEADER.slice("word/".length)}"/></Relationships>`);
    if (!types.includes(`PartName="/${NEW_HEADER}"`)) types = types.replace(/<\/Types>/, `<Override PartName="/${NEW_HEADER}" ContentType="${HEADER_CONTENT_TYPE}"/></Types>`);
    return newId;
  };

  // Section by section: a header a section names gets the watermark; a kind of header it does not name is
  // carried over from the section before, and the first section, which has none to carry, gets the new one.
  const edits: { from: number; to: number; text: string }[] = [];
  for (const section of sections) {
    const xml = section[0];
    const own: Partial<Record<(typeof KINDS)[number], string>> = {};
    for (const ref of xml.matchAll(/<w:headerReference\b[^>]*>/g)) {
      const kind = ref[0].match(/w:type="([^"]+)"/)?.[1] as (typeof KINDS)[number] | undefined;
      const id = ref[0].match(/r:id="([^"]+)"/)?.[1];
      if (kind && id) own[kind] = id;
    }
    const add: string[] = [];
    for (const kind of KINDS) {
      if (own[kind]) {
        const path = targets.get(own[kind]!);
        if (path && files[path]) stamped.add(path);
        inherited[kind] = own[kind];
      } else if (!inherited[kind]) {
        const id = ensureNewHeader();
        add.push(`<w:headerReference w:type="${kind}" r:id="${id}"/>`);
        inherited[kind] = id;
      }
    }
    if (add.length === 0) continue;
    const from = section.index!;
    const text = xml.endsWith("/>") && !xml.includes("</w:sectPr>") ? `${xml.slice(0, -2)}>${add.join("")}</w:sectPr>` : xml.replace(/^<w:sectPr\b[^>]*>/, (open) => open + add.join(""));
    edits.push({ from, to: from + xml.length, text });
  }
  // A document with no section properties at all: one is added at the end of the body, with the new header.
  if (sections.length === 0) {
    const id = ensureNewHeader();
    const end = documentXml.lastIndexOf("</w:body>");
    edits.push({ from: end, to: end, text: KINDS.map((k) => `<w:headerReference w:type="${k}" r:id="${id}"/>`).join("").replace(/^/, "<w:sectPr>") + "</w:sectPr>" });
  }
  for (const e of edits.sort((a, b) => b.from - a.from)) documentXml = documentXml.slice(0, e.from) + e.text + documentXml.slice(e.to);

  // The line that opens the document.
  documentXml = documentXml.replace(/<w:body>/, `<w:body>${openingLine(mark.detail)}`);
  if (newId) documentXml = declare(documentXml, "w:document", ["r"]);

  for (const path of stamped) files[path] = strToU8(stampHeader(read(path), run));
  files["word/document.xml"] = strToU8(documentXml);
  files["word/_rels/document.xml.rels"] = strToU8(rels);
  files["[Content_Types].xml"] = strToU8(types);

  // [Content_Types].xml first, as Word writes it; every part compressed.
  const ordered: Zippable = {};
  ordered["[Content_Types].xml"] = files["[Content_Types].xml"];
  for (const [path, data] of Object.entries(files)) if (path !== "[Content_Types].xml") ordered[path] = data;
  return zipSync(ordered, { level: 6 });
}

/** The same, for a file the browser holds. */
export async function stampDocx(blob: Blob, mark: CopyMark): Promise<Blob> {
  const out = stampDocxBytes(new Uint8Array(await blob.arrayBuffer()), mark);
  return new Blob([out as Uint8Array<ArrayBuffer>], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
}

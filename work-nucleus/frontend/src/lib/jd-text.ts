/** Reads the text of an uploaded job description file, keeping its line breaks and bullets. */

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_PDF_PAGES = 50;
export const MAX_JD_TEXT_LENGTH = 40_000;

export interface PdfTextItem {
  str?: string;
  hasEOL?: boolean;
  transform?: number[];
}

/** One page of pdf.js text. pdf.js already emits the spaces between spans, so none are added. */
export function joinPdfTextItems(items: PdfTextItem[]): string {
  let text = "";
  let lastY: number | null = null;
  for (const item of items) {
    // Empty items only mark a line end, and their position is that of the next line.
    if (item.str) {
      const y = item.transform ? item.transform[5] : null;
      const hasMoved = y !== null && lastY !== null && Math.abs(y - lastY) > 5;
      if (hasMoved && !text.endsWith("\n")) text += "\n";
      text += item.str;
      lastY = y ?? lastY;
    }
    if (item.hasEOL) text += "\n";
  }
  return text;
}

type Block = { text: string; kind: "paragraph" | "item" | "row"; list?: List };
type List = { ordered: boolean; count: number };
type Row = { cells: Block[][]; cellStart: number };

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

/** One line for a simple table row ("Location: Pune"), or the cells' own lines for a layout table. */
function rowBlocks(cells: Block[][]): Block[] {
  const filled = cells.filter((cell) => cell.length > 0);
  const isSimple = filled.every((cell) => cell.length === 1 && !cell[0].list);
  if (!isSimple || filled.length < 2) return filled.reduce((all, cell) => all.concat(cell), []);
  const texts = filled.map((cell) => cell[0].text);
  const isLabelled = texts.length === 2 && texts[0].length <= 40 && !/[\n:]/.test(texts[0]);
  return [{ text: texts.join(isLabelled ? ": " : " | "), kind: "row" }];
}

/** Turns mammoth's HTML into plain text. Its own plain-text mode drops soft line breaks and bullets. */
export function htmlToJdText(html: string): string {
  const blocks: Block[] = [];
  const lists: List[] = [];
  const rows: Row[] = [];
  let openItem: List | undefined;
  let text = "";

  const flush = () => {
    const clean = decodeEntities(text).trim();
    if (clean) {
      if (openItem) openItem.count += 1;
      blocks.push({ text: clean, kind: openItem ? "item" : "paragraph", list: openItem });
      openItem = undefined; // further paragraphs of the same item are plain text
    }
    text = "";
  };

  for (const token of html.match(/<[^>]*>|[^<]+/g) || []) {
    const tag = token.match(/^<(\/?)([a-z][a-z0-9]*)/i);
    if (!tag) {
      if (token[0] !== "<") text += token;
      continue;
    }
    const isClosing = tag[1] === "/";
    const name = tag[2].toLowerCase();
    const row = rows[rows.length - 1];
    if (name === "br") {
      text += "\n";
    } else if (/^(?:p|h[1-6]|table)$/.test(name)) {
      flush();
    } else if (name === "ul" || name === "ol") {
      flush();
      if (isClosing) lists.pop();
      else lists.push({ ordered: name === "ol", count: 0 });
    } else if (name === "li") {
      flush();
      openItem = isClosing ? undefined : lists[lists.length - 1];
    } else if (name === "tr") {
      if (!isClosing) rows.push({ cells: [], cellStart: blocks.length });
      else if (row) {
        rows.pop();
        blocks.push(...rowBlocks(row.cells));
      }
    } else if ((name === "td" || name === "th") && row) {
      if (!isClosing) {
        row.cellStart = blocks.length;
      } else {
        flush();
        row.cells.push(blocks.splice(row.cellStart));
      }
    }
  }
  flush();

  const numbers = new Map<List, number>();
  let result = "";
  blocks.forEach((block, index) => {
    let prefix = "";
    if (block.list && !block.list.ordered) {
      prefix = "• ";
    } else if (block.list && block.list.count > 1) {
      // A numbered "list" of one is a numbered heading, and Word doesn't tell us its number.
      const number = (numbers.get(block.list) || 0) + 1;
      numbers.set(block.list, number);
      prefix = `${number}. `;
    }
    const isTight = block.kind !== "paragraph" && blocks[index - 1]?.kind === block.kind;
    result += (index === 0 ? "" : isTight ? "\n" : "\n\n") + prefix + block.text;
  });
  return result;
}

export function normalizeJdText(raw: string): string {
  return raw
    .replace(/[\u0000\u200b\ufeff]/g, "")
    .replace(/[\u00a0\u2007\u202f]/g, " ")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** `truncated` means the file held more text than we keep, so tell the user. */
export async function extractJobDescriptionText(
  file: File,
): Promise<{ text: string; truncated: boolean }> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error("Job description files must be 10 MB or smaller.");
  }
  const extension = file.name.split(".").pop()?.toLowerCase();
  let raw = "";

  if (extension === "txt") {
    raw = await file.text();
  } else if (extension === "docx") {
    const mammoth = await import("mammoth/mammoth.browser.js");
    const { value } = await mammoth.convertToHtml(
      { arrayBuffer: await file.arrayBuffer() },
      { convertImage: mammoth.images.imgElement(async () => ({ src: "" })) },
    );
    raw = htmlToJdText(value);
  } else if (extension === "pdf") {
    const pdfjsLib = await import("pdfjs-dist");
    pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.js";
    const pdf = await pdfjsLib.getDocument({
      data: await file.arrayBuffer(),
      isEvalSupported: false,
    }).promise;
    if (pdf.numPages > MAX_PDF_PAGES) {
      throw new Error(`Please use a PDF with ${MAX_PDF_PAGES} pages or fewer.`);
    }
    for (let page = 1; page <= pdf.numPages && raw.length <= MAX_JD_TEXT_LENGTH; page += 1) {
      const content = await (await pdf.getPage(page)).getTextContent();
      raw += `${joinPdfTextItems(content.items as PdfTextItem[])}\n`;
    }
  } else {
    throw new Error("Choose a PDF, DOCX, or TXT job description file.");
  }

  const text = normalizeJdText(raw);
  if (!text) {
    throw new Error("No readable text was found. Use a text-based PDF, DOCX, or TXT file.");
  }
  return {
    text: text.slice(0, MAX_JD_TEXT_LENGTH).trim(),
    truncated: text.length > MAX_JD_TEXT_LENGTH,
  };
}

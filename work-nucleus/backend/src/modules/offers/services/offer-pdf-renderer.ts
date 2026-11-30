import PDFDocument = require('pdfkit');

export interface OfferPdfCompensation {
  currency: string;
  fixedAnnual: string;
  variableAnnual: string;
  joiningBonus?: string;
  retentionBonus?: string;
}

export interface RenderOfferPdfArgs {
  orgName: string;
  candidateName: string;
  candidateEmail?: string;
  roleTitle?: string;
  department?: string;
  expiresAt?: string;
  bodyHtml: string;
  branding?: { primaryColor?: string; fontFamily?: string };
  compensation?: OfferPdfCompensation | null;
  documentTitle?: string;
}

interface PdfBlock {
  kind: 'heading' | 'paragraph' | 'list' | 'rule';
  level?: 1 | 2 | 3;
  text: string;
}

/**
 * Renders a branded A4 offer letter PDF in pure Node.js (pdfkit) without Chromium,
 * keeping memory usage safe for low-RAM containers such as Render's 512 MB tier.
 */
export async function renderOfferPdfBuffer(
  args: RenderOfferPdfArgs,
): Promise<Buffer> {
  const accent = safeHexColor(args.branding?.primaryColor, '#0f172a');
  const { regularFont, boldFont } = pickPdfFonts(args.branding?.fontFamily);
  const title = normalizePdfText(args.documentTitle || 'Offer of Employment');
  const orgName = normalizePdfText(args.orgName || 'Organization');
  const candidateName = normalizePdfText(args.candidateName || 'Candidate');

  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 44, bottom: 56, left: 50, right: 50 },
    bufferPages: true,
    info: {
      Title: `${title} - ${candidateName}`,
      Author: orgName,
      Creator: 'QuestEdge',
    },
  });

  const chunks: Buffer[] = [];
  const pdfDone = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer | Uint8Array) =>
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)),
    );
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const pageWidth = doc.page.width;
  const contentWidth = pageWidth - doc.page.margins.left - doc.page.margins.right;

  // Top accent strip
  doc.rect(0, 0, pageWidth, 6).fill(accent);

  // Header block
  doc.y = 34;
  doc
    .font(boldFont)
    .fontSize(17)
    .fillColor(accent)
    .text(orgName, doc.page.margins.left, doc.y, { width: contentWidth });

  doc
    .font(boldFont)
    .fontSize(9)
    .fillColor('#64748b')
    .text(title.toUpperCase(), { width: contentWidth });

  doc.moveDown(0.5);
  const ruleY = doc.y;
  doc
    .moveTo(doc.page.margins.left, ruleY)
    .lineTo(doc.page.margins.left + contentWidth, ruleY)
    .lineWidth(1.25)
    .strokeColor(accent)
    .stroke();
  doc.moveDown(0.6);

  // Metadata summary box
  const issueDate = new Date().toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const metaLines: string[] = [
    `Date: ${issueDate}`,
    `Prepared for: ${candidateName}${args.candidateEmail ? ` (${normalizePdfText(args.candidateEmail)})` : ''}`,
  ];
  const roleParts = [args.roleTitle, args.department]
    .filter((v): v is string => Boolean(v && v.trim()))
    .map((v) => normalizePdfText(v));
  if (roleParts.length > 0) {
    metaLines.push(`Position: ${roleParts.join(' — ')}`);
  }
  if (args.expiresAt) {
    metaLines.push(`Offer Valid Until: ${normalizePdfText(args.expiresAt)}`);
  }

  const metaStartY = doc.y;
  const metaPadding = 9;
  let metaTextHeight = 0;
  doc.font(regularFont).fontSize(9);
  for (const line of metaLines) {
    metaTextHeight += doc.heightOfString(line, {
      width: contentWidth - metaPadding * 2,
    });
  }
  const metaBoxHeight = metaTextHeight + metaPadding * 2 + 2;
  doc
    .roundedRect(doc.page.margins.left, metaStartY, contentWidth, metaBoxHeight, 4)
    .fillAndStroke('#f8fafc', '#e2e8f0');

  doc
    .font(regularFont)
    .fontSize(9)
    .fillColor('#334155');
  let cursorY = metaStartY + metaPadding;
  for (const line of metaLines) {
    doc.text(line, doc.page.margins.left + metaPadding, cursorY, {
      width: contentWidth - metaPadding * 2,
    });
    cursorY = doc.y;
  }
  doc.y = metaStartY + metaBoxHeight + 12;

  // Formal Subject Line
  const subjectTitle = args.roleTitle
    ? `Subject: Offer of Employment -- ${normalizePdfText(args.roleTitle)}`
    : 'Subject: Offer of Employment';
  doc
    .font(boldFont)
    .fontSize(10.5)
    .fillColor('#0f172a')
    .text(subjectTitle, doc.page.margins.left, doc.y, { width: contentWidth });
  doc.moveDown(0.5);

  // Body paragraphs / headings / lists
  const blocks = extractPdfBlocks(args.bodyHtml);
  for (const block of blocks) {
    if (doc.y > doc.page.height - doc.page.margins.bottom - 36) {
      doc.addPage();
    }

    if (block.kind === 'rule') {
      const y = doc.y + 4;
      doc
        .moveTo(doc.page.margins.left, y)
        .lineTo(doc.page.margins.left + contentWidth, y)
        .lineWidth(0.75)
        .strokeColor('#cbd5e1')
        .stroke();
      doc.y = y + 8;
      continue;
    }

    if (block.kind === 'heading') {
      const fontSize = block.level === 1 ? 13 : block.level === 2 ? 11.5 : 10.5;
      doc.moveDown(0.25);
      doc
        .font(boldFont)
        .fontSize(fontSize)
        .fillColor(accent)
        .text(block.text, doc.page.margins.left, doc.y, {
          width: contentWidth,
          lineGap: 2,
        });
      doc.moveDown(0.3);
      continue;
    }

    if (block.kind === 'list') {
      const indent = 14;
      const startY = doc.y;
      doc
        .font(boldFont)
        .fontSize(10)
        .fillColor(accent)
        .text('-', doc.page.margins.left + 4, startY, { lineBreak: false });
      doc
        .font(regularFont)
        .fontSize(10)
        .fillColor('#0f172a')
        .text(block.text, doc.page.margins.left + indent, startY, {
          width: contentWidth - indent,
          lineGap: 2.5,
        });
      doc.moveDown(0.2);
      continue;
    }

    doc
      .font(regularFont)
      .fontSize(10)
      .fillColor('#0f172a')
      .text(block.text, doc.page.margins.left, doc.y, {
        width: contentWidth,
        lineGap: 2.5,
      });
    doc.moveDown(0.32);
  }

  // Always render the structured compensation table when compensation data exists
  const rawPlain = blocks.map((b) => b.text).join(' ');
  if (args.compensation) {
    const fmt = (raw: string | undefined) => {
      const n = Number(raw || 0);
      return Number.isFinite(n) ? n.toLocaleString('en-IN') : String(raw || '0');
    };
    const compRows: Array<{ label: string; value: string; isTotal?: boolean }> = [
      {
        label: 'Fixed Annual',
        value: `${args.compensation.currency} ${fmt(args.compensation.fixedAnnual)}`,
      },
    ];
    if (Number(args.compensation.variableAnnual) > 0) {
      compRows.push({
        label: 'Variable Annual',
        value: `${args.compensation.currency} ${fmt(args.compensation.variableAnnual)}`,
      });
    }
    if (Number(args.compensation.joiningBonus) > 0) {
      compRows.push({
        label: 'Joining Bonus',
        value: `${args.compensation.currency} ${fmt(args.compensation.joiningBonus)}`,
      });
    }
    if (Number(args.compensation.retentionBonus) > 0) {
      compRows.push({
        label: 'Retention Bonus',
        value: `${args.compensation.currency} ${fmt(args.compensation.retentionBonus)}`,
      });
    }
    const totalPackage =
      Number(args.compensation.fixedAnnual || 0) +
      Number(args.compensation.variableAnnual || 0) +
      Number(args.compensation.joiningBonus || 0) +
      Number(args.compensation.retentionBonus || 0);
    const hasOneTimeBonus =
      Number(args.compensation.joiningBonus || 0) > 0 ||
      Number(args.compensation.retentionBonus || 0) > 0;
    compRows.push({
      label: hasOneTimeBonus ? 'Total Compensation' : 'Total Annual CTC',
      value: `${args.compensation.currency} ${totalPackage.toLocaleString('en-IN')}`,
      isTotal: true,
    });

    const rowHeight = 18;
    const boxHeight = compRows.length * rowHeight + 34;
    if (doc.y + boxHeight > doc.page.height - doc.page.margins.bottom) {
      doc.addPage();
    }

    const boxY = doc.y + 6;
    doc
      .roundedRect(doc.page.margins.left, boxY, contentWidth, boxHeight, 4)
      .fillAndStroke('#f8fafc', '#e2e8f0');

    doc
      .font(boldFont)
      .fontSize(10)
      .fillColor(accent)
      .text('Compensation Summary', doc.page.margins.left + 12, boxY + 8, {
        width: contentWidth - 24,
      });

    let y = boxY + 26;
    for (const row of compRows) {
      if (row.isTotal) {
        doc
          .moveTo(doc.page.margins.left + 12, y - 2)
          .lineTo(doc.page.margins.left + contentWidth - 12, y - 2)
          .lineWidth(0.5)
          .strokeColor('#cbd5e1')
          .stroke();
        y += 4;
      }
      doc
        .font(boldFont)
        .fontSize(9.5)
        .fillColor(row.isTotal ? accent : '#334155')
        .text(normalizePdfText(row.label), doc.page.margins.left + 12, y, {
          width: contentWidth / 2 - 12,
        });
      doc
        .font(row.isTotal ? boldFont : regularFont)
        .fontSize(9.5)
        .fillColor(row.isTotal ? accent : '#0f172a')
        .text(normalizePdfText(row.value), doc.page.margins.left + contentWidth / 2, y, {
          width: contentWidth / 2 - 12,
          align: 'right',
        });
      y += rowHeight;
    }
    doc.y = boxY + boxHeight + 14;
  }

  // Validity clause + Closing & Authorised Signatory block
  if (args.expiresAt && !/valid until|sign and return/i.test(rawPlain)) {
    if (doc.y + 32 > doc.page.height - doc.page.margins.bottom) {
      doc.addPage();
    }
    doc
      .font(regularFont)
      .fontSize(9.5)
      .fillColor('#334155')
      .text(
        `This offer is valid until ${normalizePdfText(args.expiresAt)}. Kindly sign and confirm your acceptance electronically.`,
        doc.page.margins.left,
        doc.y,
        { width: contentWidth, lineGap: 2 },
      );
    doc.moveDown(0.6);
  }

  if (!/warm regards|authorised signatory/i.test(rawPlain)) {
    const signHeight = 70;
    if (doc.y + signHeight > doc.page.height - doc.page.margins.bottom) {
      doc.addPage();
    }
    doc
      .font(regularFont)
      .fontSize(10)
      .fillColor('#0f172a')
      .text('Warm regards,', doc.page.margins.left, doc.y, {
        width: contentWidth,
      });
    doc.moveDown(1.2);
    const sigLineY = doc.y;
    doc
      .moveTo(doc.page.margins.left, sigLineY)
      .lineTo(doc.page.margins.left + 130, sigLineY)
      .lineWidth(0.6)
      .strokeColor('#cbd5e1')
      .stroke();
    doc.y = sigLineY + 6;
    doc
      .font(boldFont)
      .fontSize(9.5)
      .fillColor('#1e293b')
      .text('Authorised Signatory', doc.page.margins.left, doc.y, {
        width: contentWidth,
      });
    doc
      .font(regularFont)
      .fontSize(9)
      .fillColor('#64748b')
      .text(orgName, doc.page.margins.left, doc.y, {
        width: contentWidth,
      });
  }

  // Stamp footer onto existing pages without triggering PDFKit auto-pagination below bottom margin
  const range = doc.bufferedPageRange();
  const totalPages = range.count;
  for (let i = 0; i < totalPages; i++) {
    doc.switchToPage(range.start + i);
    const page = doc.page;
    const prevBottomMargin = page.margins.bottom;
    page.margins.bottom = 0;

    const footerY = page.height - 42;
    doc
      .moveTo(page.margins.left, footerY - 8)
      .lineTo(page.margins.left + contentWidth, footerY - 8)
      .lineWidth(0.5)
      .strokeColor('#cbd5e1')
      .stroke();

    doc
      .font(regularFont)
      .fontSize(8.5)
      .fillColor('#64748b')
      .text(
        `Generated by ${orgName} via QuestEdge`,
        page.margins.left,
        footerY,
        { width: contentWidth * 0.7, height: 14, lineBreak: false },
      );

    doc
      .font(regularFont)
      .fontSize(8.5)
      .fillColor('#64748b')
      .text(
        `Page ${i + 1} of ${totalPages}`,
        page.margins.left + contentWidth * 0.7,
        footerY,
        { width: contentWidth * 0.3, height: 14, align: 'right', lineBreak: false },
      );

    page.margins.bottom = prevBottomMargin;
  }

  doc.end();
  return pdfDone;
}

/**
 * Parses safe template HTML into ordered layout blocks for PDFKit rendering.
 */
export function extractPdfBlocks(bodyHtml: string): PdfBlock[] {
  const cleaned = String(bodyHtml || '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<(iframe|object|embed|link|meta|base)[^>]*>/gi, '');

  // Normalize structural HTML boundaries into tagged markers so block boundaries survive tag stripping.
  const marked = cleaned
    .replace(/<hr\s*\/?>/gi, '\n@@RULE@@\n')
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, (_, inner) => `\n@@H1@@${inner}\n`)
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, (_, inner) => `\n@@H2@@${inner}\n`)
    .replace(/<h[3-6][^>]*>([\s\S]*?)<\/h[3-6]>/gi, (_, inner) => `\n@@H3@@${inner}\n`)
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, inner) => `\n@@LI@@${inner}\n`)
    .replace(/<tr[^>]*>([\s\S]*?)<\/tr>/gi, (_, rowHtml) => {
      const cells = rowHtml
        .replace(/<\/t[dh]>\s*<t[dh][^>]*>/gi, ' | ')
        .replace(/<\/?t[dh][^>]*>/gi, '');
      return `\n${cells}\n`;
    })
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|blockquote|table|ul|ol)>/gi, '\n\n')
    .replace(/<[^>]+>/g, '');

  const rawSegments = marked.split(/\n{2,}/);
  const blocks: PdfBlock[] = [];

  for (const segment of rawSegments) {
    const lines = segment
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    let paragraphBuffer: string[] = [];
    const flushParagraph = () => {
      if (paragraphBuffer.length > 0) {
        blocks.push({
          kind: 'paragraph',
          text: paragraphBuffer.join('\n'),
        });
        paragraphBuffer = [];
      }
    };

    const headingLevels: Record<string, 1 | 2 | 3> = {
      '@@H1@@': 1,
      '@@H2@@': 2,
      '@@H3@@': 3,
    };

    for (const line of lines) {
      if (line === '@@RULE@@') {
        flushParagraph();
        blocks.push({ kind: 'rule', text: '' });
        continue;
      }
      const prefix = line.slice(0, 6);
      if (prefix in headingLevels) {
        flushParagraph();
        const text = normalizePdfText(decodeHtmlEntities(line.slice(6))).trim();
        if (text) {
          blocks.push({
            kind: 'heading',
            level: headingLevels[prefix],
            text,
          });
        }
        continue;
      }
      if (line.startsWith('@@LI@@')) {
        flushParagraph();
        const text = normalizePdfText(decodeHtmlEntities(line.slice(6))).trim();
        if (text) blocks.push({ kind: 'list', text });
        continue;
      }
      const text = normalizePdfText(decodeHtmlEntities(line)).trim();
      if (text) paragraphBuffer.push(text);
    }

    flushParagraph();
  }

  return blocks;
}

function pickPdfFonts(fontFamily?: string): {
  regularFont: string;
  boldFont: string;
} {
  const f = (fontFamily || '').toLowerCase();
  if (/\bcourier\b|\bmono\b|\bconsolas\b/.test(f)) {
    return { regularFont: 'Courier', boldFont: 'Courier-Bold' };
  }
  if (!/sans-serif/.test(f) && /\bgeorgia\b|\btimes\b|\bserif\b/.test(f)) {
    return { regularFont: 'Times-Roman', boldFont: 'Times-Bold' };
  }
  return { regularFont: 'Helvetica', boldFont: 'Helvetica-Bold' };
}

function safeHexColor(color: string | undefined, fallback: string): string {
  const raw = (color || '').trim();
  const shortMatch = raw.match(/^#([0-9a-f]{3})$/i);
  if (shortMatch) {
    const [r, g, b] = shortMatch[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  if (/^#[0-9a-f]{6}$/i.test(raw)) {
    return raw.toLowerCase();
  }
  return fallback;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&mdash;/gi, '--')
    .replace(/&ndash;/gi, '-')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
      safeCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) => safeCodePoint(parseInt(dec, 10)));
}

function safeCodePoint(cp: number): string {
  if (!Number.isFinite(cp) || cp < 32 || cp > 0x10ffff) return '';
  try {
    return String.fromCodePoint(cp);
  } catch {
    return '';
  }
}

/**
 * Standard Type-1 PDF fonts use WinAnsi encoding, which corrupts non-Latin1 glyphs such as ₹.
 */
export function normalizePdfText(input: string): string {
  return String(input || '')
    .replace(/\u20b9/g, 'INR ')
    .replace(/\u20ac/g, 'EUR ')
    .replace(/\u00a3/g, 'GBP ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u2014/g, '--')
    .replace(/\u2013/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '-')
    .replace(/[^\t\n\r\x20-\x7e\u00a0-\u00ff]/g, '')
    .replace(/[ \t]{2,}/g, ' ');
}

import PDFDocument = require('pdfkit');
import { normalizePdfText } from '../offers/services/offer-pdf-renderer';
import { ExportPipelineDto } from './dto/export-pipeline.dto';

export type PipelineOutcomeBucket =
  | 'MADE_IT'
  | 'IN_PROGRESS'
  | 'ON_HOLD'
  | 'REJECTED';

export interface PipelineOutcomeInfo {
  bucket: PipelineOutcomeBucket;
  label: string;
}

export interface PipelinePdfApplication {
  id: string;
  status?: string | null;
  appliedAt?: Date | string | null;
  completedAt?: Date | string | null;
  aiMatchScore?: number | string | { toString(): string } | null;
  rejectionReason?: string | null;
  selectionNotes?: string | null;
  isReferral?: boolean;
  channelSource?: string | null;
  channelLabel?: string | null;
  linkedinUrl?: string | null;
  offer?: { id: string; status: string } | null;
  decision?: { id: string; decision: string } | null;
  _count?: { feedbacks?: number };
  currentStage?: {
    id: string;
    name: string;
    stageOrder?: number;
  } | null;
  candidateProfile?: {
    name?: string | null;
    email?: string | null;
    headline?: string | null;
    currentCompany?: string | null;
    experienceYears?: number | string | { toString(): string } | null;
  } | null;
  referral?: {
    recruiter?: { name?: string | null } | null;
    status?: string | null;
  } | null;
}

export interface RenderPipelineReportArgs {
  orgName: string;
  mandate: {
    title: string;
    department?: string | null;
    location?: string | null;
    workModel?: string | null;
    status?: string | null;
    numberOfOpenings?: number | null;
  };
  applications: PipelinePdfApplication[];
  totalPipelineCount: number;
  sourcedStageName?: string;
  sourcedStageId?: string;
  filters?: ExportPipelineDto;
}

const MAX_PDF_ROWS = 400;

function formatOfferStatus(raw: string): string {
  return raw
    .toLowerCase()
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function toFiniteNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function formatDateIst(val?: Date | string | null): string {
  if (!val) return '';
  const d = val instanceof Date ? val : new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Classifies a pipeline application into a clear hiring outcome bucket and label
 * so company stakeholders can immediately separate selected/hired from rejected or active.
 */
export function classifyPipelineOutcome(
  app: Pick<PipelinePdfApplication, 'status' | 'offer' | 'decision' | 'referral'>,
): PipelineOutcomeInfo {
  const status = String(app.status || 'ACTIVE').toUpperCase();
  const decision = String(app.decision?.decision || '').toUpperCase();
  const offerStatus = String(app.offer?.status || '').toUpperCase();
  const referralStatus = String(app.referral?.status || '').toUpperCase();

  if (
    status === 'REJECTED' ||
    decision === 'REJECTED' ||
    referralStatus === 'REJECTED'
  ) {
    return { bucket: 'REJECTED', label: 'Rejected' };
  }

  if (offerStatus === 'DECLINED') {
    return { bucket: 'REJECTED', label: 'Offer Declined' };
  }
  if (offerStatus === 'REVOKED') {
    return { bucket: 'REJECTED', label: 'Offer Revoked' };
  }
  if (offerStatus === 'EXPIRED') {
    return { bucket: 'REJECTED', label: 'Offer Expired' };
  }
  if (status === 'WITHDRAWN' || referralStatus === 'WITHDRAWN') {
    return { bucket: 'REJECTED', label: 'Withdrawn' };
  }

  if (offerStatus === 'ACCEPTED' || referralStatus === 'HIRED') {
    return { bucket: 'MADE_IT', label: 'Hired / Offer Accepted' };
  }

  if (
    status === 'SELECTED' ||
    decision === 'SELECTED' ||
    referralStatus === 'SELECTED'
  ) {
    return {
      bucket: 'MADE_IT',
      label: offerStatus
        ? `Selected (Offer ${formatOfferStatus(offerStatus)})`
        : 'Selected',
    };
  }

  if (status === 'ON_HOLD') {
    return { bucket: 'ON_HOLD', label: 'On Hold' };
  }

  return { bucket: 'IN_PROGRESS', label: 'In Progress' };
}

export function filterAndSortPipelineApps<T extends PipelinePdfApplication>(
  apps: T[],
  filters?: ExportPipelineDto,
  sourcedStageId?: string,
): T[] {
  const outcome = filters?.outcome && filters.outcome !== 'ALL' ? filters.outcome : null;
  const source = filters?.source && filters.source !== 'ALL' ? filters.source : null;
  const stageId = filters?.stageId && filters.stageId !== 'ALL' ? filters.stageId : null;
  const q = (filters?.q || '').trim().toLowerCase();

  const filtered = apps.filter((app) => {
    if (outcome && classifyPipelineOutcome(app).bucket !== outcome) {
      return false;
    }

    const isRef = Boolean(app.referral || app.isReferral);
    if (source === 'REFERRAL' && !isRef) return false;
    if (source === 'DIRECT' && isRef) return false;

    if (stageId) {
      const effectiveStageId = app.currentStage?.id || sourcedStageId || '';
      if (effectiveStageId !== stageId) return false;
    }

    if (q) {
      const haystack = [
        app.candidateProfile?.name,
        app.candidateProfile?.email,
        app.candidateProfile?.headline,
        app.candidateProfile?.currentCompany,
        app.referral?.recruiter?.name,
        app.channelLabel,
        app.channelSource,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });

  const sortBy = filters?.sortBy || 'newest';
  if (sortBy === 'newest') return filtered;

  return [...filtered].sort((a, b) => {
    if (sortBy === 'aiMatch') {
      return (toFiniteNumber(b.aiMatchScore) ?? -1) - (toFiniteNumber(a.aiMatchScore) ?? -1);
    }
    return (
      (toFiniteNumber(b.candidateProfile?.experienceYears) ?? 0) -
      (toFiniteNumber(a.candidateProfile?.experienceYears) ?? 0)
    );
  });
}

export function buildPipelineReportFilename(
  mandateTitle: string | null | undefined,
  outcome: string | undefined,
  ext: 'pdf' | 'csv',
): string {
  const slug =
    String(mandateTitle || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'mandate';
  const scopeSuffix =
    outcome && outcome !== 'ALL'
      ? `-${outcome.toLowerCase().replace(/_/g, '-')}`
      : '';
  const dateStr = new Date().toISOString().slice(0, 10);
  return `${slug}${scopeSuffix}-pipeline-${dateStr}.${ext}`;
}

/**
 * Renders a clean, branded A4 Mandate Candidate Pipeline PDF report in pure Node.js
 * using PDFKit (no headless browser required, safe on 512 MB containers).
 */
export async function renderMandatePipelinePdfBuffer(
  args: RenderPipelineReportArgs,
): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 36, bottom: 52, left: 40, right: 40 },
    bufferPages: true,
    info: {
      Title: `${normalizePdfText(args.mandate.title || 'Mandate')} - Candidate Pipeline Report`,
      Author: normalizePdfText(args.orgName || 'QuestEdge'),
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
  const leftMargin = doc.page.margins.left;
  const contentWidth = pageWidth - doc.page.margins.left - doc.page.margins.right;
  const bottomLimit = () => doc.page.height - doc.page.margins.bottom;

  const primaryHex = '#064e3b';
  const accentHex = '#047857';
  const regularFont = 'Helvetica';
  const boldFont = 'Helvetica-Bold';

  // Top brand strip
  doc.rect(0, 0, pageWidth, 6).fill(primaryHex);

  const generatedAt = new Date().toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  // Header
  doc.y = 26;
  doc
    .font(boldFont)
    .fontSize(8.5)
    .fillColor(accentHex)
    .text(
      `${normalizePdfText(args.orgName || 'Organization').toUpperCase()}  |  CANDIDATE PIPELINE REPORT`,
      leftMargin,
      doc.y,
      { width: contentWidth * 0.68 },
    );

  doc
    .font(regularFont)
    .fontSize(8)
    .fillColor('#64748b')
    .text(`Generated ${generatedAt} IST`, leftMargin + contentWidth * 0.68, 26, {
      width: contentWidth * 0.32,
      align: 'right',
    });

  doc.y = 40;
  doc
    .font(boldFont)
    .fontSize(15)
    .fillColor('#0f172a')
    .text(normalizePdfText(args.mandate.title || 'Job Mandate'), leftMargin, doc.y, {
      width: contentWidth,
    });

  const roleMeta = [
    args.mandate.department,
    args.mandate.location,
    args.mandate.workModel,
    args.mandate.numberOfOpenings
      ? `${args.mandate.numberOfOpenings} opening${args.mandate.numberOfOpenings === 1 ? '' : 's'}`
      : null,
    args.mandate.status ? `Status: ${args.mandate.status}` : null,
  ]
    .filter(Boolean)
    .map((v) => normalizePdfText(String(v)))
    .join('  |  ');

  if (roleMeta) {
    doc
      .font(regularFont)
      .fontSize(8.5)
      .fillColor('#475569')
      .text(roleMeta, leftMargin, doc.y + 2, { width: contentWidth });
  }

  // Active filter pill line if filtered
  const filterParts: string[] = [];
  if (args.filters?.outcome && args.filters.outcome !== 'ALL') {
    const map: Record<string, string> = {
      MADE_IT: 'Selected / Hired',
      IN_PROGRESS: 'In Progress',
      ON_HOLD: 'On Hold',
      REJECTED: 'Not Selected / Rejected',
    };
    filterParts.push(`Outcome: ${map[args.filters.outcome] || args.filters.outcome}`);
  }
  if (args.filters?.source && args.filters.source !== 'ALL') {
    filterParts.push(
      `Source: ${args.filters.source === 'REFERRAL' ? 'Referrals Only' : 'Direct Apps Only'}`,
    );
  }
  if (args.filters?.stageId && args.filters.stageId !== 'ALL') {
    filterParts.push('Stage Filtered');
  }
  if (args.filters?.q?.trim()) {
    filterParts.push(`Search: "${normalizePdfText(args.filters.q.trim())}"`);
  }

  if (filterParts.length > 0) {
    doc
      .font(boldFont)
      .fontSize(8)
      .fillColor('#0f766e')
      .text(`View Filter: ${filterParts.join('  ·  ')}`, leftMargin, doc.y + 4, {
        width: contentWidth,
      });
  }

  // Counts summary bar
  const enriched = args.applications.map((app) => ({
    app,
    outcome: classifyPipelineOutcome(app),
  }));
  const madeItList = enriched.filter((e) => e.outcome.bucket === 'MADE_IT');
  const inProgressList = enriched.filter((e) => e.outcome.bucket === 'IN_PROGRESS');
  const onHoldList = enriched.filter((e) => e.outcome.bucket === 'ON_HOLD');
  const rejectedList = enriched.filter((e) => e.outcome.bucket === 'REJECTED');
  const referralTotal = args.applications.filter((a) =>
    Boolean(a.referral || a.isReferral),
  ).length;
  const directTotal = args.applications.length - referralTotal;

  const summaryY = doc.y + 10;
  const cardGap = 8;
  const cardWidth = (contentWidth - cardGap * 3) / 4;
  const cardHeight = 44;

  const kpis: Array<{
    label: string;
    value: string;
    sub: string;
    bg: string;
    border: string;
    accent: string;
  }> = [
    {
      label: 'CANDIDATES SHOWN',
      value: String(args.applications.length),
      sub: `${referralTotal} ref · ${directTotal} direct`,
      bg: '#f8fafc',
      border: '#cbd5e1',
      accent: '#0f172a',
    },
    {
      label: 'MADE IT (SELECTED)',
      value: String(madeItList.length),
      sub: 'Selected / Offer',
      bg: '#ecfdf5',
      border: '#a7f3d0',
      accent: '#047857',
    },
    {
      label: 'IN PROCESS / HOLD',
      value: String(inProgressList.length + onHoldList.length),
      sub: `${onHoldList.length} on hold`,
      bg: '#fffbeb',
      border: '#fde68a',
      accent: '#b45309',
    },
    {
      label: 'NOT SELECTED',
      value: String(rejectedList.length),
      sub: 'Rejected / Exited',
      bg: '#fff1f2',
      border: '#fecdd3',
      accent: '#be123c',
    },
  ];

  kpis.forEach((kpi, idx) => {
    const x = leftMargin + idx * (cardWidth + cardGap);
    doc.roundedRect(x, summaryY, cardWidth, cardHeight, 4).fillAndStroke(kpi.bg, kpi.border);
    doc
      .font(boldFont)
      .fontSize(6.8)
      .fillColor('#64748b')
      .text(kpi.label, x + 8, summaryY + 6, { width: cardWidth - 16, lineBreak: false });
    doc
      .font(boldFont)
      .fontSize(14)
      .fillColor(kpi.accent)
      .text(kpi.value, x + 8, summaryY + 16, { width: cardWidth - 16, lineBreak: false });
    doc
      .font(regularFont)
      .fontSize(7)
      .fillColor('#64748b')
      .text(kpi.sub, x + 8, summaryY + 32, { width: cardWidth - 16, lineBreak: false });
  });

  doc.y = summaryY + cardHeight + 14;

  // Sections ordered clearly so decision makers immediately see who made it vs who didn't
  const sections: Array<{
    title: string;
    subtitle: string;
    accent: string;
    badgeBg: string;
    badgeBorder: string;
    items: typeof enriched;
  }> = [
    {
      title: `Made It — Selected & Hired (${madeItList.length})`,
      subtitle: 'Candidates selected or with active/accepted offers',
      accent: '#047857',
      badgeBg: '#ecfdf5',
      badgeBorder: '#a7f3d0',
      items: madeItList,
    },
    {
      title: `In Progress — Active Stages (${inProgressList.length})`,
      subtitle: 'Candidates currently moving through screening and interviews',
      accent: '#0f766e',
      badgeBg: '#f0fdfa',
      badgeBorder: '#99f6e4',
      items: inProgressList,
    },
    {
      title: `On Hold (${onHoldList.length})`,
      subtitle: 'Candidates temporarily paused in the pipeline',
      accent: '#b45309',
      badgeBg: '#fffbeb',
      badgeBorder: '#fde68a',
      items: onHoldList,
    },
    {
      title: `Not Selected — Rejected & Exited (${rejectedList.length})`,
      subtitle: 'Rejected, withdrawn, or declined/expired offer candidates',
      accent: '#be123c',
      badgeBg: '#fff1f2',
      badgeBorder: '#fecdd3',
      items: rejectedList,
    },
  ].filter((sec) => sec.items.length > 0);

  if (sections.length === 0) {
    const emptyY = doc.y;
    doc
      .roundedRect(leftMargin, emptyY, contentWidth, 54, 4)
      .fillAndStroke('#f8fafc', '#e2e8f0');
    doc
      .font(boldFont)
      .fontSize(10)
      .fillColor('#334155')
      .text('No candidates match the selected filters.', leftMargin + 14, emptyY + 14, {
        width: contentWidth - 28,
      });
    doc
      .font(regularFont)
      .fontSize(8.5)
      .fillColor('#64748b')
      .text(
        `Total pipeline applications for this mandate: ${args.totalPipelineCount}`,
        leftMargin + 14,
        emptyY + 30,
        { width: contentWidth - 28 },
      );
  }

  let renderedRows = 0;
  let truncated = false;

  for (const section of sections) {
    if (renderedRows >= MAX_PDF_ROWS) {
      truncated = true;
      break;
    }

    // Reserve space for section header + at least 1 candidate row
    if (doc.y + 82 > bottomLimit()) {
      doc.addPage();
    }

    const secHeaderY = doc.y;
    doc
      .moveTo(leftMargin, secHeaderY + 16)
      .lineTo(leftMargin + contentWidth, secHeaderY + 16)
      .lineWidth(1)
      .strokeColor(section.accent)
      .stroke();

    doc
      .font(boldFont)
      .fontSize(10.5)
      .fillColor(section.accent)
      .text(normalizePdfText(section.title), leftMargin, secHeaderY, {
        width: contentWidth * 0.65,
        lineBreak: false,
      });

    doc
      .font(regularFont)
      .fontSize(7.5)
      .fillColor('#64748b')
      .text(normalizePdfText(section.subtitle), leftMargin + contentWidth * 0.45, secHeaderY + 2, {
        width: contentWidth * 0.55,
        align: 'right',
        lineBreak: false,
      });

    doc.y = secHeaderY + 22;

    for (const { app, outcome } of section.items) {
      if (renderedRows >= MAX_PDF_ROWS) {
        truncated = true;
        break;
      }

      const name = normalizePdfText(app.candidateProfile?.name || 'Candidate');
      const email = normalizePdfText(app.candidateProfile?.email || '');
      const headline = normalizePdfText(app.candidateProfile?.headline || '');
      const stageName = normalizePdfText(
        app.currentStage?.name || args.sourcedStageName || 'Sourced',
      );
      const expNum = toFiniteNumber(app.candidateProfile?.experienceYears);
      const expLabel = expNum !== null ? `${expNum} yrs exp` : 'Exp N/A';
      const aiNum = toFiniteNumber(app.aiMatchScore);
      const aiLabel = aiNum !== null ? `AI Match: ${Math.round(aiNum)}%` : 'AI Match: --';
      const fbCount = app._count?.feedbacks ?? 0;
      const sourceLabel = app.referral?.recruiter?.name
        ? `Referral (${normalizePdfText(app.referral.recruiter.name)})`
        : app.isReferral
          ? 'Referral'
          : app.channelLabel
            ? `Direct Application (${normalizePdfText(app.channelLabel)})`
            : 'Direct Application';
      const appliedStr = formatDateIst(app.appliedAt);
      const decidedStr = formatDateIst(app.completedAt);

      const noteRaw =
        outcome.bucket === 'REJECTED'
          ? app.rejectionReason || app.selectionNotes
          : app.selectionNotes || app.rejectionReason;
      const noteClean = noteRaw
        ? normalizePdfText(noteRaw).trim().slice(0, 260)
        : '';

      const leftColWidth = contentWidth - 150;
      const metaLine = [headline, expLabel]
        .filter(Boolean)
        .join('  ·  ');
      const detailLine = [
        `Stage: ${stageName}`,
        aiLabel,
        fbCount > 0 ? `${fbCount} feedback${fbCount === 1 ? '' : 's'}` : null,
        sourceLabel,
        appliedStr ? `Applied: ${appliedStr}` : null,
        decidedStr ? `Decided: ${decidedStr}` : null,
      ]
        .filter(Boolean)
        .join('  |  ');

      doc.font(regularFont).fontSize(8);
      const metaHeight = metaLine
        ? doc.heightOfString(metaLine, { width: contentWidth - 20 })
        : 0;
      const detailHeight = doc.heightOfString(detailLine, { width: contentWidth - 20 });
      const noteHeight = noteClean
        ? doc.heightOfString(`Notes: ${noteClean}`, { width: contentWidth - 20 }) + 4
        : 0;

      const cardPaddingTop = 8;
      const nameRowHeight = 14;
      const totalCardHeight =
        cardPaddingTop +
        nameRowHeight +
        (metaHeight > 0 ? metaHeight + 3 : 0) +
        detailHeight +
        noteHeight +
        9;

      if (doc.y + totalCardHeight > bottomLimit()) {
        doc.addPage();
      }

      const cardY = doc.y;
      doc
        .roundedRect(leftMargin, cardY, contentWidth, totalCardHeight, 4)
        .fillAndStroke('#ffffff', '#e2e8f0');

      // Left accent stripe
      doc.rect(leftMargin, cardY, 3, totalCardHeight).fill(section.accent);

      // Name + email on left, Outcome badge on right
      const titleText = email ? `${name}  (${email})` : name;
      doc
        .font(boldFont)
        .fontSize(9.5)
        .fillColor('#0f172a')
        .text(titleText, leftMargin + 10, cardY + cardPaddingTop, {
          width: leftColWidth,
          height: 13,
          ellipsis: true,
        });

      const badgeWidth = 132;
      const badgeX = leftMargin + contentWidth - badgeWidth - 8;
      doc
        .roundedRect(badgeX, cardY + 6, badgeWidth, 15, 3)
        .fillAndStroke(section.badgeBg, section.badgeBorder);
      doc
        .font(boldFont)
        .fontSize(7.2)
        .fillColor(section.accent)
        .text(normalizePdfText(outcome.label), badgeX + 4, cardY + 10, {
          width: badgeWidth - 8,
          align: 'center',
          lineBreak: false,
        });

      let cursorY = cardY + cardPaddingTop + nameRowHeight;
      if (metaLine) {
        doc
          .font(regularFont)
          .fontSize(8)
          .fillColor('#475569')
          .text(metaLine, leftMargin + 10, cursorY, { width: contentWidth - 20 });
        cursorY = doc.y + 2;
      }

      doc
        .font(regularFont)
        .fontSize(7.8)
        .fillColor('#334155')
        .text(detailLine, leftMargin + 10, cursorY, { width: contentWidth - 20 });
      cursorY = doc.y + 2;

      if (noteClean) {
        doc
          .font(boldFont)
          .fontSize(7.6)
          .fillColor('#334155')
          .text(`Notes: ${noteClean}`, leftMargin + 10, cursorY + 2, {
            width: contentWidth - 20,
          });
      }

      doc.y = cardY + totalCardHeight + 6;
      renderedRows += 1;
    }

    doc.y += 6;
  }

  if (truncated) {
    if (doc.y + 28 > bottomLimit()) {
      doc.addPage();
    }
    doc
      .font(boldFont)
      .fontSize(8.5)
      .fillColor('#b45309')
      .text(
        `Showing first ${MAX_PDF_ROWS} of ${args.applications.length} matching candidates. Use filters or Download CSV for the complete dataset.`,
        leftMargin,
        doc.y,
        { width: contentWidth },
      );
  }

  // Stamp footer safely across all pages without emitting extra pages
  const range = doc.bufferedPageRange();
  const totalPages = range.count;
  for (let i = 0; i < totalPages; i++) {
    doc.switchToPage(range.start + i);
    const page = doc.page;
    const prevBottomMargin = page.margins.bottom;
    page.margins.bottom = 0;

    const footerY = page.height - 34;
    doc
      .moveTo(page.margins.left, footerY - 7)
      .lineTo(page.margins.left + contentWidth, footerY - 7)
      .lineWidth(0.5)
      .strokeColor('#cbd5e1')
      .stroke();

    doc
      .font(regularFont)
      .fontSize(7.5)
      .fillColor('#64748b')
      .text(
        'Includes direct applications and accepted/progressed referrals. Pending/declined referrals remain in Referral Inbox.',
        page.margins.left,
        footerY,
        { width: contentWidth * 0.82, height: 12, lineBreak: false },
      );

    doc
      .font(regularFont)
      .fontSize(7.5)
      .fillColor('#64748b')
      .text(
        `Page ${i + 1} of ${totalPages}`,
        page.margins.left + contentWidth * 0.82,
        footerY,
        { width: contentWidth * 0.18, height: 12, align: 'right', lineBreak: false },
      );

    page.margins.bottom = prevBottomMargin;
  }

  doc.end();
  return pdfDone;
}

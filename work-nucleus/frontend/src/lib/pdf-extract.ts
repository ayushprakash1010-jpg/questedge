export const MAX_RESUME_BYTES = 10 * 1024 * 1024;
export const MAX_RESUME_PDF_BYTES = MAX_RESUME_BYTES;
export const RESUME_FILE_ACCEPT =
  ".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export function isPdfResumeFile(file: File | null | undefined): boolean {
  if (!file) return false;
  return (
    file.type === "application/pdf" ||
    file.name.toLowerCase().endsWith(".pdf")
  );
}

export function isDocxResumeFile(file: File | null | undefined): boolean {
  if (!file) return false;
  return (
    file.type === DOCX_MIME ||
    file.name.toLowerCase().endsWith(".docx")
  );
}

export function isSupportedResumeFile(file: File | null | undefined): boolean {
  return isPdfResumeFile(file) || isDocxResumeFile(file);
}

/**
 * Extracts readable text from a .docx ArrayBuffer client-side using mammoth.
 */
export async function extractTextFromDocxBuffer(
  arrayBuffer: ArrayBuffer,
): Promise<string> {
  const mammoth = await import("mammoth/mammoth.browser.js");
  const result = await mammoth.extractRawText({ arrayBuffer });
  return String(result?.value || "").replace(/\u0000/g, "").trim();
}

/**
 * Extracts readable text from a .docx file client-side using mammoth.
 */
export async function extractTextFromDocx(file: File): Promise<string> {
  const arrayBuffer = await file.arrayBuffer();
  return extractTextFromDocxBuffer(arrayBuffer);
}

/**
 * Extracts readable text and PDF hyperlink annotations client-side using pdfjs-dist
 * (or mammoth for .docx resumes) so onboarding and profile widgets can auto-fill cleanly.
 */
export async function extractTextFromPDF(file: File): Promise<string> {
  if (isDocxResumeFile(file)) {
    return extractTextFromDocx(file);
  }
  const pdfjsLib = await import("pdfjs-dist");
  pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.js";
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({
    data: arrayBuffer,
    isEvalSupported: false,
  }).promise;
  let text = "";

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    let lastY: number | null = null;
    let pageText = "";

    for (const item of content.items as any[]) {
      if (!item.str && !item.hasEOL) continue;
      if (lastY !== null && Math.abs(item.transform[5] - lastY) > 5) {
        pageText += "\n";
      } else if (
        pageText &&
        !pageText.endsWith(" ") &&
        !pageText.endsWith("\n") &&
        item.str
      ) {
        pageText += " ";
      }
      pageText += item.str;
      if (item.hasEOL) {
        pageText += "\n";
      }
      lastY = item.transform[5];
    }

    text += pageText + "\n\n";

    try {
      const annotations = await page.getAnnotations();
      const links = annotations
        .filter(
          (anno: any) =>
            anno.subtype === "Link" && (anno.url || anno.unsafeUrl),
        )
        .map((anno: any) => anno.url || anno.unsafeUrl)
        .filter(Boolean)
        .join(" ");
      if (links) {
        text += "\n[Links / Social Profiles in PDF: " + links + "]\n";
      }
    } catch {
      // Ignore PDF annotation parsing issues silently
    }
  }

  return text.replace(/\u0000/g, "").trim();
}

export const extractResumeText = extractTextFromPDF;

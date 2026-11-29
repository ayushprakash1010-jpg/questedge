const ALLOWED_TAGS = new Set([
  "p",
  "br",
  "b",
  "strong",
  "i",
  "em",
  "u",
  "ul",
  "ol",
  "li",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "blockquote",
  "pre",
  "code",
  "hr",
  "span",
  "div",
  "a",
]);

const STRIP_SUBTREE_TAGS = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "svg",
  "math",
  "noscript",
  "template",
  "form",
  "input",
  "button",
  "textarea",
  "select",
  "option",
  "link",
  "meta",
  "base",
]);

function escapePlainText(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isSafeHref(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = trimmed.replace(/[\u0000-\u0020]+/g, "").toLowerCase();
  if (
    normalized.startsWith("https://") ||
    normalized.startsWith("http://") ||
    normalized.startsWith("mailto:")
  ) {
    return trimmed;
  }
  return null;
}

function sanitizeNode(node: Node, outDoc: Document): Node | null {
  if (node.nodeType === Node.TEXT_NODE) {
    return outDoc.createTextNode(node.textContent || "");
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }

  const el = node as Element;
  const tag = el.tagName.toLowerCase();

  if (STRIP_SUBTREE_TAGS.has(tag)) {
    return null;
  }

  const fragment = outDoc.createDocumentFragment();
  for (const child of Array.from(el.childNodes)) {
    const cleanChild = sanitizeNode(child, outDoc);
    if (cleanChild) {
      fragment.appendChild(cleanChild);
    }
  }

  if (!ALLOWED_TAGS.has(tag)) {
    return fragment;
  }

  const cleanEl = outDoc.createElement(tag);
  if (tag === "a") {
    const safeHref = isSafeHref(el.getAttribute("href"));
    if (safeHref) {
      cleanEl.setAttribute("href", safeHref);
      cleanEl.setAttribute("target", "_blank");
      cleanEl.setAttribute("rel", "noopener noreferrer");
    }
  }
  cleanEl.appendChild(fragment);
  return cleanEl;
}

/**
 * Sanitizes third-party job description HTML using a strict tag/attribute allowlist
 * so embedded scripts, event handlers, iframes, and unsafe links cannot execute.
 */
export function sanitizeJobDescriptionHtml(rawHtml: string): string {
  if (!rawHtml) return "";

  const decoded =
    rawHtml.includes("&lt;") && rawHtml.includes("&gt;")
      ? rawHtml
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/&amp;/g, "&")
      : rawHtml;

  if (typeof window === "undefined" || typeof DOMParser === "undefined") {
    return escapePlainText(
      decoded.replace(/<[^>]*>|<[^>]*$/g, " ").replace(/\s+/g, " ").trim(),
    );
  }

  const parsed = new DOMParser().parseFromString(decoded, "text/html");
  const outDoc = document.implementation.createHTMLDocument("");
  const container = outDoc.createElement("div");

  for (const child of Array.from(parsed.body.childNodes)) {
    const cleanChild = sanitizeNode(child, outDoc);
    if (cleanChild) {
      container.appendChild(cleanChild);
    }
  }

  return container.innerHTML;
}

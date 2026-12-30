/**
 * A resume is written by a stranger and may contain text aimed at the AI, so its answer is not
 * trusted either: only the expected fields come through, with limited lengths and web links only.
 */
export interface ParsedResume {
  name: string;
  email: string;
  phone: string;
  headline: string;
  summary: string;
  currentDesignation: string;
  currentCompany: string;
  experienceYears: number;
  skills: string[];
  education: string[];
  certifications: { name: string; credentialUrl: string }[];
  projects: { name: string; description: string; technologies: string[]; projectUrl: string }[];
  currentLocation: string;
  linkedin: string;
  github: string;
  portfolio: string;
}

function text(value: unknown, maxLength: number): string {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return String(value)
    .replace(/<[^>]{0,500}>/g, ' ')
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/** Drops `javascript:` and other links that could run something when clicked. */
function webLink(value: unknown, host?: string): string {
  const typed = typeof value === 'string' ? value.trim() : '';
  if (!typed || typed.length > 500 || /[\s<>"'`]/.test(typed)) return '';
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(typed) ? typed : `https://${typed}`);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    if (url.username || url.password || !url.hostname.includes('.')) return '';
    const isHost = !host || url.hostname === host || url.hostname.endsWith(`.${host}`);
    return isHost ? url.toString() : '';
  } catch {
    return '';
  }
}

function list<T>(value: unknown, maxItems: number, read: (item: any) => T | null): T[] {
  if (!Array.isArray(value)) return [];
  const items: T[] = [];
  for (const item of value.slice(0, 200)) {
    const result = read(item);
    if (result !== null) items.push(result);
    if (items.length === maxItems) break;
  }
  return items;
}

const nonEmpty = (value: string): string | null => value || null;

/** Some answers give a degree as an object instead of one line. */
function educationLine(item: any): string | null {
  if (!item || typeof item !== 'object') return nonEmpty(text(item, 300));
  const parts = [
    item.degree ?? item.title ?? item.name,
    item.institution ?? item.school ?? item.university,
    item.year ?? item.endYear ?? item.graduationYear,
  ]
    .map((part) => text(part, 140))
    .filter(Boolean);
  return nonEmpty(parts.join(', '));
}

export function cleanParsedResume(answer: any): ParsedResume {
  const email = text(answer?.email, 254).toLowerCase();
  const years = Number(answer?.experienceYears);
  return {
    name: text(answer?.name, 120),
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '',
    phone: /^[+\d][\d\s().-]{5,24}$/.test(text(answer?.phone, 40)) ? text(answer?.phone, 40) : '',
    headline: text(answer?.headline, 300),
    summary: text(answer?.summary, 2000),
    currentDesignation: text(answer?.currentDesignation, 150),
    currentCompany: text(answer?.currentCompany, 150),
    experienceYears: Number.isFinite(years) ? Math.min(60, Math.max(0, Math.round(years))) : 0,
    skills: list(answer?.skills, 60, (item) => nonEmpty(text(item?.name ?? item, 80))),
    education: list(answer?.education, 10, educationLine),
    certifications: list(answer?.certifications, 20, (item) => {
      const name = text(item?.name ?? item, 200);
      return name ? { name, credentialUrl: webLink(item?.credentialUrl) } : null;
    }),
    projects: list(answer?.projects, 10, (item) => {
      const name = text(item?.name ?? item, 200);
      return name
        ? {
            name,
            description: text(item?.description, 1000),
            technologies: list(item?.technologies, 20, (tech) => nonEmpty(text(tech, 60))),
            projectUrl: webLink(item?.projectUrl),
          }
        : null;
    }),
    currentLocation: text(answer?.currentLocation, 150),
    linkedin: webLink(answer?.linkedin, 'linkedin.com'),
    github: webLink(answer?.github, 'github.com'),
    portfolio: webLink(answer?.portfolio),
  };
}

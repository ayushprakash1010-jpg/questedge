const SALES = /\b(?:sales|business\s+development|bdm|bde|account\s+(?:executive|manager))\b/i;
const MARKETING = /\bmarketing\b/i;
const OPERATIONS = /\boperations\b/i;

/** Skills to suggest for a role, keyed by what its title or department says. */
const ROLE_SKILLS: Array<[RegExp, string[]]> = [
  [/\breact\b/i, ['React', 'TypeScript', 'JavaScript (ES6+)', 'HTML5/CSS3', 'Next.js', 'Redux']],
  [/\bnode(?:\.js)?\b/i, ['Node.js', 'TypeScript', 'Express/NestJS', 'RESTful APIs', 'PostgreSQL', 'Docker']],
  [/\bfront-?end\b/i, ['React', 'TypeScript', 'CSS3/Tailwind', 'Next.js', 'Web Performance']],
  [/\bback-?end\b/i, ['Node.js', 'PostgreSQL', 'RESTful APIs', 'Docker', 'Redis', 'Microservices']],
  [/\bfull[\s-]?stack\b/i, ['React', 'Node.js', 'TypeScript', 'PostgreSQL', 'Tailwind CSS', 'Docker']],
  [/\bpython\b/i, ['Python', 'Django/FastAPI', 'PostgreSQL', 'Docker', 'REST APIs']],
  [/\bjava\b/i, ['Java', 'Spring Boot', 'Microservices', 'PostgreSQL', 'Docker']],
  [/\b(?:aws|devops)\b/i, ['AWS', 'Docker', 'Kubernetes', 'Terraform', 'CI/CD']],
  [/\bmobile\b/i, ['React Native / Flutter', 'TypeScript', 'iOS/Android', 'REST APIs']],
  [/\bflutter\b/i, ['Flutter', 'Dart', 'State Management', 'REST APIs']],
  [
    /\b(?:hr|human resources)\b/i,
    [
      'Human Resources',
      'Talent Acquisition',
      'Employee Relations',
      'Payroll & Compensation',
      'HRIS Systems',
      'Performance Management',
    ],
  ],
  [
    /\b(?:recruiter|recruitment|talent)\b/i,
    ['Talent Acquisition', 'Candidate Sourcing', 'Human Resources', 'Stakeholder Management'],
  ],
  [
    /\bfinance\b/i,
    ['Financial Accounting', 'Financial Modeling', 'Regulatory Compliance', 'Advanced Excel'],
  ],
  [
    /\baccountant\b/i,
    ['Financial Accounting', 'Tax Planning', 'Audit & Assurance', 'Advanced Excel'],
  ],
  [/\bqa\b/i, ['Automation Testing / QA', 'Playwright', 'Selenium', 'REST API Design']],
  [/\bdata\s+(?:analy|scien|engineer)/i, ['SQL', 'Data Analysis', 'Python', 'Power BI', 'Tableau']],
  [
    OPERATIONS,
    ['Operations Management', 'Supply Chain Management', 'Stakeholder Management'],
  ],
  [SALES, ['B2B Sales', 'Lead Generation', 'CRM', 'Negotiation']],
  [MARKETING, ['Growth Marketing', 'SEO/SEM', 'Content Strategy', 'Google Analytics']],
  // Design in the Figma sense, not "Analog IC Designer", "Interior Designer" or "Product Design
  // Engineer". Keep in step with ROLE_SKILL_HINTS in frontend/src/lib/skill-suggestions.ts.
  [
    /\b(?:ui|ux|(?:product|graphic|visual|web|brand|creative|motion|interaction|communication)\s+design(?:er)?(?!\s+engineer\b))\b|^(?:(?:senior|sr\.?|junior|jr\.?|lead|principal|associate)\s+)*designer(?:\s+(?:design|marketing|product))?$/i,
    ['Figma', 'UI/UX Design', 'Design Systems', 'Wireframing', 'User Research'],
  ],
  [
    /\bproduct (?:manager|owner|management)\b/i,
    ['Product Management', 'Roadmapping', 'Agile/Scrum', 'Data Analytics'],
  ],
];

const KNOWN_SKILLS = Array.from(new Set(ROLE_SKILLS.flatMap(([, skills]) => skills)));

/**
 * Typical skills for a title or department. Only for suggestions the user picks from.
 *
 * A sales title gets marketing or operations skills only if the title itself says so. The
 * department or a note in brackets isn't enough: "Business Development (Marketing) Manager".
 * Keep in step with `skipWhenTitleMatches` in frontend/src/lib/skill-suggestions.ts.
 */
export function skillsForRole(title: string, department: string): string[] {
  const titleOutsideBrackets = title.replace(/\([^)]*\)?/g, ' ');
  const isSalesTitle = SALES.test(titleOutsideBrackets);
  const matchesRole = (pattern: RegExp) =>
    pattern.test(
      isSalesTitle && (pattern === MARKETING || pattern === OPERATIONS)
        ? titleOutsideBrackets
        : `${title} ${department}`.trim(),
    );
  return Array.from(
    new Set(ROLE_SKILLS.filter(([pattern]) => matchesRole(pattern)).flatMap(([, skills]) => skills)),
  );
}

/** Known skills that the text names itself. Single words must match case: "react quickly" isn't React. */
export function skillsNamedIn(text: string): string[] {
  return KNOWN_SKILLS.filter((skill) => {
    const literal = skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<![\\w.])${literal}(?![\\w])`, /\s/.test(skill) ? 'i' : '').test(text);
  });
}

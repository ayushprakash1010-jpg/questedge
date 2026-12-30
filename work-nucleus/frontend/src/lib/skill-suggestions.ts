export interface BasicSkillOption {
  id: string;
  name: string;
  category?: string;
  industry?: string | null;
}

const AMBIGUOUS_CASE_SENSITIVE_SKILLS = new Set([
  "go",
  "r",
  "rust",
  "swift",
  "jest",
  "sales",
  "react",
  "sem",
]);

// Set phrases that contain a skill's name without meaning it.
const UNRELATED_PHRASES = /\bgo[-\s]to[-\s]market\b|\bgo[-\s]live\b/gi;

// Catalog entries whose parenthesized part names a specific product rather than an acronym,
// so generic mentions ("CRM", "ERP") must not suggest the vendor-specific skill.
const PRODUCT_QUALIFIED_SKILLS = new Set([
  "crm (salesforce)",
  "erp systems (sap)",
  "marketing automation (hubspot)",
]);

// For a product the text names itself. Above a preset skill that the JD also mentions (40 + 32),
// so "Salesforce" isn't pushed out of the list by the usual skills for the role.
const NAMED_PRODUCT_SCORE = 75;

const ROLE_SKILL_HINTS: Array<{
  pattern: RegExp;
  /**
   * Stricter wording for the JD text, where everyday words like "HR", "mobile" or "sales team"
   * say little about the role. Without it, `pattern` is used there too.
   */
  descPattern?: RegExp;
  /**
   * For titles with this main function, the preset needs its keyword in the title itself. The
   * department or a note in brackets isn't enough: "Business Development (Marketing) Manager".
   */
  skipWhenTitleMatches?: RegExp;
  skills: string[];
}> = [
  {
    pattern: /\b(hr|human\s+resources?|hrbp|people\s+ops|talent\s+acquisition|recruiter|recruiting|staffing|payroll)\b/i,
    descPattern: /\b(hrbp|hr\s+(?:operations|generalist|business\s+partner)|(?:full[- ]cycle|end[- ]to[- ]end)\s+recruit(?:ing|ment)|payroll\s+(?:processing|administration|management)|employee\s+relations)\b/i,
    skills: [
      "Human Resources",
      "Talent Acquisition",
      "Candidate Sourcing",
      "Employee Relations",
      "Payroll & Compensation",
      "HRIS Systems",
      "Campus Recruitment",
      "Performance Management",
      "Conflict Resolution",
    ],
  },
  {
    pattern: /\b(frontend|front[- ]end|react|next\.?js|angular|vue|ui\s+developer|web\s+developer)\b/i,
    descPattern: /\b(front[- ]?end\s+(?:developer|engineer|development)|react\.?js|next\.?js|angular|vue\.?js|ui\s+developer|web\s+developer)\b/i,
    skills: [
      "React",
      "TypeScript",
      "JavaScript",
      "Next.js",
      "HTML/CSS",
      "Tailwind CSS",
      "REST API Design",
    ],
  },
  {
    pattern: /\b(backend|back[- ]end|node\.?js|nestjs|express\.?js|api\s+engineer|server[- ]side)\b/i,
    skills: [
      "Node.js",
      "TypeScript",
      "PostgreSQL",
      "REST API Design",
      "Microservices Architecture",
      "Docker",
      "System Design",
      "Redis",
    ],
  },
  {
    pattern: /\b(full[- ]?stack)\b/i,
    skills: [
      "React",
      "TypeScript",
      "Node.js",
      "PostgreSQL",
      "Next.js",
      "REST API Design",
      "Docker",
      "AWS",
    ],
  },
  {
    pattern: /\b(java|spring\s+boot)\b/i,
    skills: ["Java", "Spring Boot", "Microservices Architecture", "SQL", "PostgreSQL", "Docker", "REST API Design"],
  },
  {
    pattern: /\b(python|django|fastapi)\b/i,
    skills: ["Python", "Django", "FastAPI", "PostgreSQL", "REST API Design", "Docker"],
  },
  {
    // Not the end of a web address: "www.example.net".
    pattern: /(?:^|[^\w.])(?:\.net|c#)(?!\w)|\b(?:dotnet|asp\.net)\b/i,
    skills: [".NET", "C#", "SQL", "REST API Design", "Azure", "Microservices Architecture"],
  },
  {
    pattern: /\b(php|laravel)\b/i,
    skills: ["PHP", "Laravel", "MySQL", "REST API Design", "JavaScript", "Git"],
  },
  {
    pattern: /\b(mobile|flutter|react\s+native|ios|android|kotlin|swift)\b/i,
    descPattern: /\b((?:mobile|android|ios)\s+(?:app(?:lication)?s?\s+)?(?:develop(?:er|ment)|engineer(?:ing)?)|flutter|react\s+native|kotlin|swiftui)\b/i,
    skills: ["React Native", "Flutter", "TypeScript", "Swift", "Kotlin", "REST API Design"],
  },
  {
    pattern: /\b(devops|sre|site\s+reliability|cloud\s+engineer|platform\s+engineer|infrastructure)\b/i,
    descPattern: /\b(devops|sre|site\s+reliability|cloud\s+engineer(?:ing)?|platform\s+engineer(?:ing)?|infrastructure\s+as\s+code)\b/i,
    skills: ["AWS", "Docker", "Kubernetes", "CI/CD", "Terraform", "Linux", "DevOps"],
  },
  {
    pattern: /\b(qa|quality\s+assurance|sdet|test\s+engineer|automation\s+test|selenium|playwright)\b/i,
    descPattern: /\b(sdet|qa\s+(?:automation|engineer)|test\s+engineer|automation\s+test(?:ing)?|automated\s+test(?:s|ing)|selenium|playwright)\b/i,
    skills: ["Automation Testing / QA", "Playwright", "Selenium", "Jest", "CI/CD", "REST API Design"],
  },
  {
    pattern: /\b(data\s+scientist|machine\s+learning|ai\s+engineer|ml\s+engineer|nlp|llm|generative\s+ai)\b/i,
    skills: [
      "Python",
      "Machine Learning",
      "Generative AI / LLMs",
      "Natural Language Processing (NLP)",
      "PyTorch",
      "TensorFlow",
      "SQL",
    ],
  },
  {
    pattern: /\b(data\s+analyst|business\s+analyst|analytics|bi\s+developer|power\s+bi|tableau)\b/i,
    descPattern: /\b(data\s+(?:analyst|analytics)|business\s+analyst|bi\s+developer|power\s+bi|tableau)\b/i,
    skills: ["SQL", "Data Analysis", "Power BI", "Tableau", "Advanced Excel", "Python", "Business Analysis"],
  },
  {
    pattern: /\b(data\s+engineer|etl|snowflake|spark|big\s+data)\b/i,
    descPattern: /\b(data\s+engineer(?:ing)?|etl|snowflake|apache\s+spark|pyspark|big\s+data)\b/i,
    skills: ["Python", "SQL", "Data Engineering / ETL", "Apache Spark", "Snowflake", "AWS", "Apache Kafka"],
  },
  {
    pattern: /\b(product\s+manager|product\s+owner|apm|program\s+manager|project\s+manager|scrum\s+master)\b/i,
    descPattern: /\bown(?:s|ing)?\s+the\s+product\s+(?:roadmap|backlog)\b/i,
    skills: [
      "Product Management",
      "Project Management",
      "Agile/Scrum",
      "Stakeholder Management",
      "Data Analysis",
      "Cross-Functional Collaboration",
    ],
  },
  {
    // Design in the Figma sense, not "Analog IC Designer", "Interior Designer" or "Product Design Engineer".
    pattern: /\b(?:ui|ux|(?:product|graphic|visual|web|brand|creative|motion|interaction|communication)\s+design(?:er)?(?!\s+engineer\b))\b|^(?:(?:senior|sr\.?|junior|jr\.?|lead|principal|associate)\s+)*designer(?:\s+(?:design|marketing|product))?$/i,
    descPattern: /\b(figma|(?:ui|ux)\s+design(?:er)?)\b/i,
    skills: ["Figma", "UX/UI Design", "Design Systems", "User Research", "Canva", "Cross-Functional Collaboration"],
  },
  {
    pattern: /\b(sales|business\s+development|bdm|bde|account\s+executive|account\s+manager|revenue|inside\s+sales)\b/i,
    descPattern: /\b((?:b2b|field|inside|direct|channel|enterprise)\s+sales|sales\s+(?:targets?|quotas?|pipelines?)|cold\s+call(?:s|ing))\b/i,
    skills: [
      "B2B Sales",
      "Business Development",
      "Lead Generation",
      "Account Management",
      "Negotiation",
      "CRM",
      "Verbal Communication",
    ],
  },
  {
    pattern: /\b(marketing|seo|sem|growth\s+(?:hacker|hacking|marketing|marketer|manager|lead|head|strategy|experiments?)|content\s+creator|social\s+media|brand\s+(?:manager|marketing|strategy|identity|awareness|design|building)|performance\s+marketing|copywriter)\b/i,
    descPattern: /\b(content\s+marketing|social\s+media\s+(?:marketing|management|campaigns?|strategy|content)|seo|search\s+engine\s+marketing|google\s+ads|meta\s+ads|performance\s+marketing|copywrit(?:ing|er)|digital\s+marketing|email\s+marketing|paid\s+(?:ads|media|search))\b/i,
    skipWhenTitleMatches: /\b(sales|business\s+development|bdm|bde|account\s+(?:executive|manager)|inside\s+sales)\b/i,
    skills: [
      "Content Marketing",
      "Social Media Marketing",
      "SEO/SEM",
      "Performance Marketing",
      "Google Analytics",
      "Google Ads / Meta Ads",
      "Brand Strategy",
      "Copywriting",
      "Canva",
    ],
  },
  {
    pattern: /\b(company\s+secretary|corporate\s+secretarial|secretarial\s+practice|secretarial\s+standards?|roc\s+filings?|mca\s+(?:portal|e-?filings?|compliances?)|companies\s+act)\b/i,
    skills: [
      "Companies Act, 2013",
      "LLP Act",
      "Secretarial Standards",
      "ROC Filings",
      "MCA Portal",
      "Corporate Secretarial Practice",
      "FEMA",
      "Corporate Governance",
      "Regulatory Compliance",
    ],
  },
  {
    pattern: /\b(finance|accountant|accounting|chartered\s+accountant|tax|audit|controller|cfo|financial\s+analyst)\b/i,
    descPattern: /\b(financial\s+(?:accounting|modeling|analyst|reporting|planning)|accounting|bookkeeping|income\s+tax|gst|direct\s+tax|indirect\s+tax|corporate\s+tax|tax\s+(?:planning|advisory|filing|returns?|compliance|audit)|taxation|internal\s+audit|statutory\s+audit|audit\s+(?:&|and)\s+assurance|fp&a|tally|balance\s+sheet)\b/i,
    skills: [
      "Financial Accounting",
      "Financial Modeling",
      "Tax Planning",
      "Audit & Assurance",
      "Regulatory Compliance",
      "Risk Assessment",
      "Advanced Excel",
    ],
  },
  {
    pattern: /\b(operations|supply\s+chain|logistics|procurement|inventory|warehouse|manufacturing|plant)\b/i,
    descPattern: /\b(supply\s+chain|logistics|procurement|inventory|warehouse|lean\s+manufacturing|production\s+planning)\b/i,
    skipWhenTitleMatches: /\b(sales|business\s+development|bdm|bde|account\s+(?:executive|manager)|inside\s+sales)\b/i,
    skills: [
      "Operations Management",
      "Supply Chain Management",
      "Production Planning",
      "Quality Control",
      "ERP Systems",
      "Stakeholder Management",
    ],
  },
  {
    pattern: /\b(customer\s+success|customer\s+support|client\s+success|client\s+relations)\b/i,
    descPattern: /\bcustomer\s+success\s+manag(?:er|ement)\b/i,
    skills: ["Customer Success", "Verbal Communication", "Written Communication", "Conflict Resolution", "CRM"],
  },
  {
    pattern: /\b(legal|counsel|compliance|contracts|advocate)\b/i,
    descPattern: /\b(legal\s+(?:counsel|advisory|contracts?|drafting|research|review)|contracts?\s+(?:drafting|negotiation|management|review)|advocate|litigation|arbitration|in-house\s+counsel)\b/i,
    skills: ["Legal & Contracts", "Regulatory Compliance", "Negotiation", "Risk Assessment", "Written Communication"],
  },
];

function normalizeDedupKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[,;]+/g, " ")
    .replace(/\s+/g, " ");
}

/** Drops preferred skills that are already mandatory, so no skill sits in both lists. */
export function withoutSkillOverlap<
  T extends { mandatorySkills: string[]; preferredSkills: string[] },
>(form: T): T {
  const mandatory = new Set(form.mandatorySkills.map(normalizeDedupKey));
  return {
    ...form,
    preferredSkills: form.preferredSkills.filter((s) => !mandatory.has(normalizeDedupKey(s))),
  };
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildAliases(skillName: string): string[] {
  const aliases = new Set<string>([skillName]);
  const isProductQualified = PRODUCT_QUALIFIED_SKILLS.has(skillName.trim().toLowerCase());
  const parenRemoved = skillName.replace(/\([^)]*\)/g, "").trim();
  if (!isProductQualified && parenRemoved && parenRemoved.length >= 2) aliases.add(parenRemoved);

  const parenMatches = skillName.match(/\(([^)]+)\)/g);
  if (parenMatches) {
    for (const raw of parenMatches) {
      const inner = raw.slice(1, -1).trim();
      if (inner.length >= 2) aliases.add(inner);
    }
  }

  if (!isProductQualified) {
    for (const part of skillName.split(/[\/,&]/)) {
      const cleaned = part.replace(/[()]/g, "").trim();
      if (cleaned.length >= 3) aliases.add(cleaned);
    }
  }

  return Array.from(aliases);
}

function textContainsAlias(
  text: string,
  textLower: string,
  alias: string,
  caseSensitive: boolean,
): boolean {
  const target = caseSensitive ? alias : alias.toLowerCase();
  const source = caseSensitive ? text : textLower;
  if (!target) return false;

  const escaped = escapeRegex(target);
  const regex = new RegExp(`(?:^|[^a-zA-Z0-9])${escaped}(?=$|[^a-zA-Z0-9])`);
  return regex.test(source);
}

/**
 * Computes context-aware mandatory/preferred skill suggestions from Job Title,
 * Department, and Job Description text combined with any AI-returned candidates.
 */
export function getContextualSkillSuggestions({
  title = "",
  department = "",
  description = "",
  catalog,
  selected = [],
  aiSuggested = [],
  limit = 8,
}: {
  title?: string;
  department?: string;
  description?: string;
  catalog: BasicSkillOption[];
  selected?: string[];
  aiSuggested?: string[];
  limit?: number;
}): string[] {
  const cleanTitle = title.replace(UNRELATED_PHRASES, " ").trim();
  const cleanDept = department.trim();
  const cleanDesc = description.replace(UNRELATED_PHRASES, " ").trim();
  if (!cleanTitle && !cleanDept && !cleanDesc && aiSuggested.length === 0) {
    return [];
  }

  const selectedSet = new Set(selected.map((s) => normalizeDedupKey(s)));
  const catalogByLower = new Map<string, BasicSkillOption>();
  for (const item of catalog) {
    catalogByLower.set(normalizeDedupKey(item.name), item);
  }

  const scored = new Map<string, { name: string; score: number; order: number }>();
  let orderCounter = 0;

  const bump = (rawName: string, delta: number) => {
    const trimmed = rawName.trim();
    if (!trimmed) return;
    const dedupKey = normalizeDedupKey(trimmed);
    if (selectedSet.has(dedupKey)) return;

    const canonical = catalogByLower.get(dedupKey)?.name ?? trimmed;
    const key = normalizeDedupKey(canonical);
    const existing = scored.get(key);
    if (existing) {
      existing.score += delta;
    } else {
      scored.set(key, { name: canonical, score: delta, order: orderCounter++ });
    }
  };

  // 1. AI-extracted/suggested skills get highest priority
  for (const aiSkill of aiSuggested) {
    bump(aiSkill, 100);
  }

  const titleAndDept = `${cleanTitle} ${cleanDept}`.trim();
  const titleOutsideBrackets = cleanTitle.replace(/\([^)]*\)?/g, " ");
  const titleLower = cleanTitle.toLowerCase();
  const deptLower = cleanDept.toLowerCase();
  const descLower = cleanDesc.toLowerCase();

  // 2. Role & department preset matches (helps immediately as soon as title is typed)
  if (titleAndDept || cleanDesc) {
    for (const rule of ROLE_SKILL_HINTS) {
      const roleText = rule.skipWhenTitleMatches?.test(titleOutsideBrackets)
        ? titleOutsideBrackets
        : titleAndDept;
      if (rule.pattern.test(roleText)) {
        rule.skills.forEach((skill, idx) => {
          bump(skill, 40 - idx);
        });
      } else if (cleanDesc && (rule.descPattern ?? rule.pattern).test(cleanDesc)) {
        rule.skills.slice(0, 5).forEach((skill, idx) => {
          bump(skill, 18 - idx);
        });
      }
    }
  }

  // 3. Direct catalog mentions inside Title, Department, or JD text
  for (const option of catalog) {
    const lowerName = option.name.trim().toLowerCase();
    if (selectedSet.has(normalizeDedupKey(option.name))) continue;

    const caseSensitive = AMBIGUOUS_CASE_SENSITIVE_SKILLS.has(lowerName);
    const aliases = buildAliases(option.name);
    let score = 0;

    for (const alias of aliases) {
      const aliasCaseSensitive =
        caseSensitive || AMBIGUOUS_CASE_SENSITIVE_SKILLS.has(alias.toLowerCase());
      if (cleanTitle && textContainsAlias(cleanTitle, titleLower, alias, aliasCaseSensitive)) {
        score = Math.max(score, 55);
      }
      if (cleanDesc && textContainsAlias(cleanDesc, descLower, alias, aliasCaseSensitive)) {
        score = Math.max(score, 32);
      }
      if (cleanDept && textContainsAlias(cleanDept, deptLower, alias, aliasCaseSensitive)) {
        score = Math.max(score, 22);
      }
    }

    if (score > 0) {
      bump(option.name, PRODUCT_QUALIFIED_SKILLS.has(lowerName) ? NAMED_PRODUCT_SCORE : score);
    }
  }

  return Array.from(scored.values())
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, limit)
    .map((entry) => entry.name);
}

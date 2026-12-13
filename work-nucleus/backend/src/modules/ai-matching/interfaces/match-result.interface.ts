export interface MatchScoreBreakdown {
  skillsFit: number; // 0 - 40 points
  experienceFit: number; // 0 - 25 points
  roleDomainFit: number; // 0 - 20 points
  preferencesFit: number; // 0 - 15 points (location, work model, notice period, compensation)
}

export interface MatchScoreBreakdownReasons {
  skillsFit: string;
  experienceFit: string;
  roleDomainFit: string;
  preferencesFit: string;
}

export type MatchVerdict = 'STRONG_MATCH' | 'GOOD_MATCH' | 'POTENTIAL_MATCH' | 'LOW_FIT';

export type MatchRelevance = 'RELATED' | 'UNRELATED';

export interface MatchEvaluationResult {
  matchScore: number; // 0 - 100
  verdict: MatchVerdict;
  relevance?: MatchRelevance;
  scoreBreakdown: MatchScoreBreakdown;
  breakdownReasons?: MatchScoreBreakdownReasons;
  matchedSkills: string[];
  missingSkills: string[];
  strengths: string[];
  gaps: string[];
  aiSummary: string;
  evaluatedAt: string;
  isAiGenerated: boolean;
}

export interface MandateMatchItem {
  mandate: {
    id: string;
    publicSlug?: string | null;
    title: string;
    department: string | null;
    location: string | null;
    workModel: string | null;
    requiredExperience?: string | null;
    numberOfOpenings?: number | null;
    mandatorySkills: string[];
    preferredSkills: string[];
    compensationMin?: number | null;
    compensationMax?: number | null;
    currency: string;
    status?: string;
    acceptsDirectApply?: boolean;
    publishedAt?: Date | string | null;
    applicationDeadline?: Date | string | null;
    organization: {
      id: string;
      name: string;
      industry?: string | null;
      description?: string | null;
      website?: string | null;
      location?: string | null;
      companySize?: string | null;
    };
  };
  match: MatchEvaluationResult;
}

export interface CandidateMatchItem {
  candidate: {
    id: string;
    name: string;
    email: string;
    headline: string | null;
    currentDesignation: string | null;
    currentCompany: string | null;
    experienceYears: number | null;
    skills: string[];
    currentLocation: string | null;
    workModel: string | null;
    noticePeriodDays: number | null;
  };
  match: MatchEvaluationResult;
}

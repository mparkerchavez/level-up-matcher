// ============================================
// INPUT TYPES
// ============================================

export interface YouthProfileInput {
  age: number;
  zip: string;
  ethnicity: string;
  gender: string;
  bio: string;
}

// ============================================
// LOCATION TYPES
// ============================================

export interface LocationContext {
  zip: string;
  neighborhood: string;
  adjacentNeighborhoods: string[];
  city: string;
  county: string;
  state: string;
}

// ============================================
// PROFILE ANALYSIS TYPES (Step 2)
// ============================================

export interface ProfileAnalysis {
  explicit: {
    interests: string[];
    formatPreference: string | null;
    goals: string[];
    mentorNeeds: string | null;
  };
  inferred: {
    interests: string[];
    formatPreference: "in-person" | "online" | "hybrid" | "flexible";
    programTypes: string[];
    goals: string[];
    vibe: string;
  };
  combined: {
    searchInterests: string[];
    formatPreference: string;
    programTypes: string[];
    goals: string[];
    vibe: string;
  };
  profileCompleteness: "sparse" | "moderate" | "detailed";
}

// ============================================
// SEARCH TYPES (Steps 3-4)
// ============================================

export interface GeneratedQueries {
  templateQueries: string[];
  aiGeneratedQueries: string[];
  totalQueries: number;
}

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  querySource: string;  // Which query found this result
}

export interface CoarseFilteredCandidate {
  url: string;
  title: string;
  snippet: string;
  coarseScore: number;
  dominated: string;  // Why it passed: "foster-specific", "interest-match", etc.
  originalUrl?: string; // Added for site-search URL replacement tracking
}

export interface CoarseFilterResult {
  candidates: CoarseFilteredCandidate[];
  discarded: Array<{ url: string; reason: string }>;
  candidateCount: number;
  diagnosis: string | null;  // If few candidates, why?
}

// ============================================
// DEEP INSPECTION TYPES (Step 5)
// ============================================

export interface FetchedPage {
  url: string;
  status: "success" | "failed" | "blocked";
  content: string | null;
  links: string[];
  fetchedAt: string;
}

export interface Program {
  // Core identity
  id: string;
  programName: string;
  organization: string;
  description: string;
  category: string;
  
  // Eligibility & access
  eligibility: string;
  ages: [number, number] | null;
  cost: "free" | "sliding-scale" | "scholarship-available" | "paid";
  isFree: boolean;
  format: "in-person" | "online" | "hybrid";
  
  // Location
  location: string | null;
  distanceEstimate: string | null;
  
  // Action URLs
  signupUrl: string | null;
  sourceUrl: string;
  
  // Actionability details
  signupMethod: "online-form" | "email" | "phone" | "in-person" | "contact-required" | "unknown";
  contactEmail: string | null;
  contactPhone: string | null;
  nextSteps: string[];
  
  // Freshness
  freshnessStatus: "active" | "likely-active" | "uncertain";
  freshnessEvidence: string;
  applicationDeadline: string | null;
  programDates: string | null;
  
  // Match quality
  matchScore: number;
  matchReasons: string[];
  concerns: string[];
  tier: "best-bet" | "good-option" | "worth-exploring";
  tierReasons: string[];
  
  // Metadata
  inspectedAt: string;
}

// ============================================
// QUALITY GATE TYPES (Step 6)
// ============================================

export interface QualityAssessment {
  bestBetsCount: number;
  goodOptionsCount: number;
  worthExploringCount: number;
  totalQualified: number;
  averageMatchScore: number;
  freshnessBreakdown: {
    active: number;
    likelyActive: number;
    uncertain: number;
  };
}

export interface IterationContext {
  count: number;
  maxIterations: number;
  previousDiagnoses: string[];
  queriesAlreadyRun: string[];
}

export interface LimitedResultsMessage {
  headline: string;
  diagnosis: string;
  suggestions: string[];
  showEditPrompt: boolean;
}

// ============================================
// FINAL OUTPUT TYPES
// ============================================

export interface FallbackResource {
  name: string;
  url: string;
  description: string;
  type: "national" | "state" | "county" | "online";
}

export interface ResultsTiered {
  bestBets: Program[];
  goodOptions: Program[];
  worthExploring: Program[];
  counts: {
    bestBets: number;
    goodOptions: number;
    worthExploring: number;
    total: number;
  };
}

export interface SearchStatus {
  outcome: "success" | "limited-results" | "no-results";
  limitedResultsMessage?: LimitedResultsMessage;
}

export interface SearchMetadata {
  searchId: string;
  timestamp: string;
  processingTimeMs: number;
  iterationCount: number;
  totalQueriesRun: number;
  totalPagesInspected: number;
  queryBreakdown: {
    templateQueries: number;
    aiGeneratedQueries: number;
    retryQueries: number;
  };
}

export interface MatchResponse {
  input: YouthProfileInput;
  location: LocationContext;
  profileAnalysis: ProfileAnalysis;
  results: ResultsTiered;
  status: SearchStatus;
  fallbackResources: FallbackResource[];
  metadata: SearchMetadata;
}

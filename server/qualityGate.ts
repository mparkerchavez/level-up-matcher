import type {
  Program,
  YouthProfileInput,
  ProfileAnalysis,
  LocationContext,
  CoarseFilterResult,
  QualityAssessment,
  LimitedResultsMessage,
} from "./types";

export function assessQuality(programs: Program[]): QualityAssessment {
  const bestBets = programs.filter(p => p.tier === "best-bet");
  const goodOptions = programs.filter(p => p.tier === "good-option");
  const worthExploring = programs.filter(p => p.tier === "worth-exploring");

  const scores = programs.map(p => p.matchScore);
  const averageScore = scores.length > 0 
    ? scores.reduce((a, b) => a + b, 0) / scores.length 
    : 0;

  return {
    bestBetsCount: bestBets.length,
    goodOptionsCount: goodOptions.length,
    worthExploringCount: worthExploring.length,
    totalQualified: programs.length,
    averageMatchScore: Math.round(averageScore),
    freshnessBreakdown: {
      active: programs.filter(p => p.freshnessStatus === "active").length,
      likelyActive: programs.filter(p => p.freshnessStatus === "likely-active").length,
      uncertain: programs.filter(p => p.freshnessStatus === "uncertain").length,
    },
  };
}

export type QualityDecision = "proceed" | "iterate" | "limited-results";

export function makeQualityDecision(
  assessment: QualityAssessment,
  iterationCount: number,
  maxIterations: number = 3
): QualityDecision {
  const { bestBetsCount, goodOptionsCount } = assessment;

  if (bestBetsCount >= 3) {
    return "proceed";
  }

  if (bestBetsCount >= 1 && (bestBetsCount + goodOptionsCount) >= 3) {
    return "proceed";
  }

  if (bestBetsCount === 0 && goodOptionsCount >= 3) {
    return "proceed";
  }

  if (iterationCount >= maxIterations) {
    return "limited-results";
  }

  if ((bestBetsCount + goodOptionsCount) < 2) {
    return "iterate";
  }

  if (iterationCount < maxIterations - 1) {
    return "iterate";
  }

  return "limited-results";
}

export interface QualityDiagnosis {
  primaryIssue: string;
  details: string;
  retryStrategy: string;
}

export function diagnoseQualityIssues(
  assessment: QualityAssessment,
  coarseFilterResult: CoarseFilterResult,
  programs: Program[],
  location: LocationContext
): QualityDiagnosis {
  const { candidateCount, discarded } = coarseFilterResult;

  if (candidateCount < 8 && discarded.length > candidateCount * 2) {
    const reasons = categorizeDiscardReasons(discarded);
    const topReason = Object.entries(reasons).sort((a, b) => b[1] - a[1])[0];

    if (topReason) {
      return {
        primaryIssue: `Most search results were ${topReason[0]}`,
        details: `${topReason[1]} out of ${discarded.length} discarded results were ${topReason[0]}`,
        retryStrategy: getRetryStrategyForReason(topReason[0]),
      };
    }
  }

  if (assessment.averageMatchScore < 50) {
    return {
      primaryIssue: "Programs found don't closely match the youth's interests",
      details: `Average match score was ${assessment.averageMatchScore}/100`,
      retryStrategy: "broaden-interests",
    };
  }

  if (assessment.freshnessBreakdown.uncertain > assessment.freshnessBreakdown.active + assessment.freshnessBreakdown.likelyActive) {
    return {
      primaryIssue: "Many programs have uncertain availability",
      details: `${assessment.freshnessBreakdown.uncertain} programs couldn't be confirmed as currently active`,
      retryStrategy: "target-known-orgs",
    };
  }

  const withSignup = programs.filter(p => p.signupUrl).length;
  if (withSignup < programs.length * 0.3) {
    return {
      primaryIssue: "Few programs have clear signup information",
      details: `Only ${withSignup} out of ${programs.length} programs have direct application links`,
      retryStrategy: "search-applications",
    };
  }

  if (programs.every(p => p.format === "online" || !p.location?.includes(location.neighborhood))) {
    return {
      primaryIssue: `Few programs found in ${location.neighborhood}`,
      details: "Most programs are either online or in other areas",
      retryStrategy: "expand-location",
    };
  }

  return {
    primaryIssue: "Limited programs found matching this profile",
    details: "The combination of interests, age, and location has few matching programs",
    retryStrategy: "broaden-search",
  };
}

function categorizeDiscardReasons(discarded: Array<{ url: string; reason: string }>): Record<string, number> {
  const categories: Record<string, number> = {};

  for (const d of discarded) {
    const reason = d.reason.toLowerCase();
    let category = "other";

    if (reason.includes("news") || reason.includes("article") || reason.includes("blog")) {
      category = "news articles";
    } else if (reason.includes("paid") || reason.includes("commercial") || reason.includes("fee")) {
      category = "paid services";
    } else if (reason.includes("age") || reason.includes("adult") || reason.includes("child")) {
      category = "wrong age group";
    } else if (reason.includes("location") || reason.includes("state") || reason.includes("city")) {
      category = "wrong location";
    } else if (reason.includes("listicle") || reason.includes("top 10") || reason.includes("best")) {
      category = "listicles";
    }

    categories[category] = (categories[category] || 0) + 1;
  }

  return categories;
}

function getRetryStrategyForReason(reason: string): string {
  switch (reason) {
    case "news articles":
      return "target-org-sites";
    case "paid services":
      return "add-free-nonprofit";
    case "wrong age group":
      return "adjust-age-terms";
    case "wrong location":
      return "expand-location";
    case "listicles":
      return "target-org-sites";
    default:
      return "broaden-search";
  }
}

export async function generateRetryQueries(
  diagnosis: QualityDiagnosis,
  input: YouthProfileInput,
  analysis: ProfileAnalysis,
  location: LocationContext,
  previousQueries: string[]
): Promise<string[]> {
  const strategy = diagnosis.retryStrategy;
  const queries: string[] = [];

  const { city, county } = location;
  const interests = analysis.combined.searchInterests;
  const primaryInterest = interests[0] || "youth development";

  switch (strategy) {
    case "target-org-sites":
      queries.push(`site:ymca.org youth programs ${city}`);
      queries.push(`site:bgca.org programs ${city}`);
      queries.push(`"foster youth" programs ${county} county site:.org`);
      queries.push(`free ${primaryInterest} nonprofit ${city}`);
      break;

    case "add-free-nonprofit":
      queries.push(`free ${primaryInterest} programs teens ${city} nonprofit`);
      queries.push(`no cost ${primaryInterest} youth ${county}`);
      queries.push(`scholarship ${primaryInterest} programs high school ${city}`);
      queries.push(`${primaryInterest} programs foster youth free`);
      break;

    case "adjust-age-terms":
      queries.push(`${primaryInterest} programs high school students ${city}`);
      queries.push(`${primaryInterest} teens 14-18 ${city} free`);
      queries.push(`${primaryInterest} youth programs ages ${input.age - 1}-${input.age + 2} ${city}`);
      break;

    case "expand-location":
      queries.push(`free ${primaryInterest} programs ${city}`);
      queries.push(`${primaryInterest} youth programs ${county} county`);
      queries.push(`online ${primaryInterest} programs teens free`);
      queries.push(`virtual ${primaryInterest} programs youth California`);
      for (const adjacent of location.adjacentNeighborhoods.slice(0, 2)) {
        queries.push(`free ${primaryInterest} programs ${adjacent} ${city}`);
      }
      break;

    case "broaden-interests":
      const relatedInterests = getRelatedInterests(primaryInterest);
      for (const related of relatedInterests.slice(0, 3)) {
        queries.push(`free ${related} programs teens ${city}`);
      }
      queries.push(`youth enrichment programs ${location.neighborhood} ${city}`);
      queries.push(`after school programs teens ${city} free`);
      break;

    case "target-known-orgs":
      queries.push(`YMCA ${city} teen programs`);
      queries.push(`Boys and Girls Club ${city} programs`);
      queries.push(`${city} parks recreation youth programs`);
      queries.push(`${county} library teen programs`);
      break;

    case "search-applications":
      queries.push(`${primaryInterest} program application youth ${city}`);
      queries.push(`register ${primaryInterest} program teens ${city}`);
      queries.push(`sign up youth ${primaryInterest} ${city} free`);
      break;

    default:
      queries.push(`youth programs ${city} free`);
      queries.push(`teen activities ${county} county`);
      queries.push(`foster youth resources ${city}`);
      queries.push(`free programs teenagers ${city}`);
      break;
  }

  const newQueries = queries.filter(q => {
    const qLower = q.toLowerCase();
    return !previousQueries.some(prev => {
      const prevLower = prev.toLowerCase();
      return qLower === prevLower || similarity(qLower, prevLower) > 0.7;
    });
  });

  return newQueries.slice(0, 5);
}

function getRelatedInterests(interest: string): string[] {
  const relatedMap: Record<string, string[]> = {
    "art": ["creative arts", "visual arts", "design", "drawing", "painting"],
    "music": ["performing arts", "band", "choir", "instruments", "audio production"],
    "technology": ["coding", "computers", "STEM", "robotics", "digital skills"],
    "coding": ["technology", "programming", "computer science", "web development", "STEM"],
    "sports": ["athletics", "fitness", "recreation", "team sports", "physical activity"],
    "writing": ["creative writing", "journalism", "communications", "storytelling", "poetry"],
    "gaming": ["esports", "game design", "technology", "digital media", "computers"],
  };

  const key = interest.toLowerCase();
  for (const [k, v] of Object.entries(relatedMap)) {
    if (key.includes(k)) return v;
  }

  return ["youth development", "enrichment", "skill building", "mentorship"];
}

function similarity(a: string, b: string): number {
  const wordsA = new Set(a.split(/\s+/));
  const wordsB = new Set(b.split(/\s+/));
  const intersection = [...wordsA].filter(w => wordsB.has(w)).length;
  const union = new Set([...wordsA, ...wordsB]).size;
  return intersection / union;
}

export function buildLimitedResultsMessage(
  diagnosis: QualityDiagnosis,
  assessment: QualityAssessment,
  location: LocationContext,
  analysis: ProfileAnalysis
): LimitedResultsMessage {
  const suggestions: string[] = [];

  switch (diagnosis.retryStrategy) {
    case "expand-location":
      suggestions.push("Mention if they're open to online or virtual programs");
      suggestions.push(`Add nearby areas they can travel to (e.g., "${location.adjacentNeighborhoods[0] || 'downtown'}")`);
      break;

    case "broaden-interests":
      suggestions.push("Broaden their interests - what related activities might they enjoy?");
      suggestions.push("Add more details about what they're hoping to get from a program");
      break;

    case "add-free-nonprofit":
      suggestions.push("We found mostly paid programs - try specifying 'looking for free programs'");
      break;

    case "adjust-age-terms":
      suggestions.push(`Confirm the age is correct (${analysis.combined.searchInterests[0]} programs for this age may be limited)`);
      break;

    default:
      suggestions.push("Add more details about their interests and goals");
      suggestions.push("Mention if they're open to online programs");
      break;
  }

  if (!suggestions.some(s => s.includes("online"))) {
    suggestions.push("Mention if they're open to online programs");
  }

  return {
    headline: "We found fewer matches than expected",
    diagnosis: diagnosis.primaryIssue,
    suggestions: suggestions.slice(0, 3),
    showEditPrompt: true,
  };
}

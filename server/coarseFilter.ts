import type {
  SearchResult,
  CoarseFilteredCandidate,
  CoarseFilterResult,
  YouthProfileInput,
  ProfileAnalysis,
  LocationContext,
} from "./types";

// ============================================
// DOMAIN AND PATTERN BLOCKLISTS
// ============================================

/**
 * Domains that should ALWAYS be discarded - never contain actual programs
 */
const BLOCKLIST_DOMAINS: string[] = [
  // Government admin pages (not programs)
  "dcfs.lacounty.gov", // Foster care admin, not programs
  "dpss.lacounty.gov", // Social services admin
  "dmh.lacounty.gov", // Mental health admin
  "lacoe.edu", // Education admin
  "lavote.gov", // Voting
  "lacounty.gov", // County admin pages

  // Wrong services entirely
  "laanimalservices.com", // Animal shelters!
  "animalservices", // Any animal services

  // Directory sites (list programs, ARE NOT programs)
  "yelp.com",
  "greatnonprofits.org",
  "idealist.org",
  "guidestar.org",
  "charitynavigator.org",
  "volunteermatch.org",
  "findhelp.org",
  "211la.org", // Directory, not programs

  // Social media (posts, not program pages)
  "facebook.com",
  "instagram.com",
  "twitter.com",
  "tiktok.com",
  "linkedin.com",
  "reddit.com",

  // Video/media (not program pages)
  "youtube.com",
  "vimeo.com",

  // News sites
  "latimes.com",
  "abc7.com",
  "nbclosangeles.com",
  "ktla.com",
  "dailynews.com",
  "laist.com",
  "patch.com",

  // Job boards
  "indeed.com",
  "glassdoor.com",
  "ziprecruiter.com",
  "linkedin.com/jobs",

  // Generic tourism/lifestyle
  "timeout.com",
  "tripadvisor.com",
  "yelp.com",
];

/**
 * URL path patterns that indicate non-program pages
 */
const BLOCKLIST_URL_PATTERNS: string[] = [
  "/news/",
  "/blog/",
  "/press-release",
  "/press/",
  "/media/",
  "/about-us",
  "/our-team",
  "/our-story",
  "/careers",
  "/jobs",
  "/employment",
  "/donate",
  "/volunteer", // Volunteer opportunities, not youth programs
  "/become-a-foster", // Recruiting foster parents, not youth programs
  "/become-a-volunteer",
  "/board-of-directors",
  "/annual-report",
  "/financials",
  "/privacy-policy",
  "/terms-of-service",
  "/vote",
  "/voting",
  "/election",
  ".pdf",
  "/download",
  "/printable",
];

/**
 * Title/snippet keywords that indicate non-program content
 * Checked as whole words to avoid false positives
 */
const BLOCKLIST_KEYWORDS: string[] = [
  "adopt a pet",
  "animal shelter",
  "animal services",
  "vote center",
  "voting center",
  "polling place",
  "election",
  "become a foster parent",
  "foster parent training",
  "foster family",
  "resource family", // Foster parent recruitment
  "now hiring",
  "job opening",
  "careers at",
  "work with us",
  "join our team",
  "top 10",
  "best programs",
  "things to do",
  "fun activities for teens",
];

/**
 * Keywords that indicate GOOD content - used for scoring boost
 */
const POSITIVE_KEYWORDS: string[] = [
  "enroll",
  "register",
  "apply now",
  "sign up",
  "application",
  "join us",
  "free program",
  "no cost",
  "youth program",
  "teen program",
  "ages 13",
  "ages 14",
  "ages 15",
  "ages 16",
  "ages 17",
  "ages 18",
  "high school",
  "middle school",
];

/**
 * Known good organizations - scoring boost
 */
const KNOWN_GOOD_ORGS: string[] = [
  "ymca",
  "boys and girls club",
  "boys & girls club",
  "big brothers big sisters",
  "peace4kids",
  "826la",
  "writegirl",
  "inner-city arts",
  "harmony project",
  "a place called home",
  "homeboy industries",
  "para los ninos",
  "children's bureau",
  "five acres",
  "seen and heard",
  "foster nation sparks",
  "kidsave",
  "stepping forward LA",
  "first star",
  "kollab youth workforce development program",
  "mentor for change",
  "los angeles team mentoring",
  "simply friends",
  "friends of the children LA",
  "be a mentor",
  "aim-n-inspire",
  "better youth",
  "the actors gang",
  "the academy project",
  "children's institute",
  "los angeles lgbt center lifeworks",
  "ifoster",
  "coalition for engaged education",
  "community college foundation",
  "la-tech",
];

// ============================================
// CODE-BASED PRE-FILTER
// ============================================

interface PreFilterResult {
  passed: SearchResult[];
  discarded: Array<{ url: string; reason: string }>;
}

/**
 * Hard-coded filtering that runs BEFORE the LLM
 * These rules are deterministic and always applied
 */
function codeBasedPreFilter(results: SearchResult[]): PreFilterResult {
  const passed: SearchResult[] = [];
  const discarded: Array<{ url: string; reason: string }> = [];

  for (const result of results) {
    const url = result.url.toLowerCase();
    const title = result.title.toLowerCase();
    const snippet = result.snippet.toLowerCase();
    const combined = `${title} ${snippet}`;

    let shouldDiscard = false;
    let discardReason = "";

    // Check domain blocklist
    for (const domain of BLOCKLIST_DOMAINS) {
      if (url.includes(domain)) {
        shouldDiscard = true;
        discardReason = `Blocked domain: ${domain}`;
        break;
      }
    }

    // Check URL patterns
    if (!shouldDiscard) {
      for (const pattern of BLOCKLIST_URL_PATTERNS) {
        if (url.includes(pattern)) {
          shouldDiscard = true;
          discardReason = `Blocked URL pattern: ${pattern}`;
          break;
        }
      }
    }

    // Check title/snippet keywords
    if (!shouldDiscard) {
      for (const keyword of BLOCKLIST_KEYWORDS) {
        if (combined.includes(keyword)) {
          shouldDiscard = true;
          discardReason = `Blocked keyword: ${keyword}`;
          break;
        }
      }
    }

    if (shouldDiscard) {
      discarded.push({ url: result.url, reason: discardReason });
    } else {
      passed.push(result);
    }
  }

  return { passed, discarded };
}

// ============================================
// SIMPLIFIED LLM FILTER
// ============================================

const SIMPLE_LLM_PROMPT = `You are filtering search results to find ACTUAL PROGRAM PAGES for youth.

TASK: For each result, decide KEEP or DISCARD based on one question:
"Does this appear to be an actual PROGRAM or SERVICE page where youth can learn about and potentially sign up for something?"

KEEP if:
- It's a specific program page (music lessons, mentorship, coding class, sports team, etc.)
- It's a nonprofit's program/services page
- It's a signup or enrollment page
- It describes what youth will DO and how to JOIN

DISCARD if:
- It's an organization's homepage with no specific program
- It's a "about us" or general information page
- It's a news article ABOUT programs (not a program itself)
- It's a list/directory of programs (not a single program)
- It's for foster PARENTS, not foster YOUTH
- It's a government administrative page
- It's fundraising, donation, or volunteer recruitment
- It's job postings or careers

OUTPUT FORMAT:
Respond with ONLY a valid JSON array:
[
  {"index": 1, "decision": "keep", "reason": "Youth music program page"},
  {"index": 2, "decision": "discard", "reason": "About us page, not a program"}
]

CRITICAL: Be STRICT. When in doubt, DISCARD. We can always find more results, but bad results waste time.`;

interface LLMDecision {
  index: number;
  decision: "keep" | "discard";
  reason: string;
}

async function llmFilter(
  results: SearchResult[],
  input: YouthProfileInput,
  analysis: ProfileAnalysis,
  location: LocationContext,
  apiKey: string,
  sessionId?: string,
  iteration?: number,
): Promise<{
  kept: SearchResult[];
  discarded: Array<{ url: string; reason: string }>;
}> {
  const kept: SearchResult[] = [];
  const discarded: Array<{ url: string; reason: string }> = [];

  if (results.length === 0) {
    return { kept, discarded };
  }

  const BATCH_SIZE = 15;
  const endpoint =
    "https://generativelanguage.googleapis.com/v1alpha/models/gemini-3-flash-preview:generateContent";

  for (let i = 0; i < results.length; i += BATCH_SIZE) {
    const batch = results.slice(i, i + BATCH_SIZE);
    const batchIndex = Math.floor(i / BATCH_SIZE) + 1;

    const resultsText = batch
      .map(
        (r, idx) =>
          `[${idx + 1}] Title: ${r.title}\n    URL: ${r.url}\n    Snippet: ${r.snippet}`,
      )
      .join("\n\n");

    const prompt = `${SIMPLE_LLM_PROMPT}

Youth is looking for: ${analysis.combined.searchInterests.slice(0, 3).join(", ")} programs
Location: ${location.neighborhood}, ${location.city}
Age: ${input.age}

Results to evaluate:
${resultsText}

Respond with ONLY a JSON array of decisions.`;

    const startTime = Date.now();

    try {
      const response = await fetch(`${endpoint}?key=${apiKey}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.1, // Low temperature for consistent decisions
            maxOutputTokens: 2048,
          },
        }),
      });

      const durationMs = Date.now() - startTime;

      if (!response.ok) {
        console.error(
          `LLM filter error batch ${batchIndex}: ${response.status}`,
        );
        if (sessionId) {
          const { logApiCall } = await import("./searchStorage");
          await logApiCall(sessionId, "gemini", endpoint, false, {
            statusCode: response.status,
            durationMs,
            iteration,
            metadata: { purpose: "coarse_filter_llm", batchSize: batch.length },
          });
        }
        // On error, be CONSERVATIVE - discard the batch
        for (const r of batch) {
          discarded.push({
            url: r.url,
            reason: "LLM filter unavailable - discarded for safety",
          });
        }
        continue;
      }

      const data = await response.json();
      const textResponse =
        data.candidates?.[0]?.content?.parts?.[0]?.text || "";

      if (sessionId) {
        const { logApiCall } = await import("./searchStorage");
        await logApiCall(sessionId, "gemini", endpoint, true, {
          statusCode: response.status,
          durationMs,
          iteration,
          metadata: { purpose: "coarse_filter_llm", batchSize: batch.length },
        });
      }

      const jsonMatch = textResponse.match(/\[[\s\S]*\]/);
      if (!jsonMatch) {
        console.error(
          `Could not parse LLM filter response batch ${batchIndex}`,
        );
        // On parse error, be CONSERVATIVE - discard the batch
        for (const r of batch) {
          discarded.push({
            url: r.url,
            reason: "LLM response parse error - discarded for safety",
          });
        }
        continue;
      }

      const decisions: LLMDecision[] = JSON.parse(jsonMatch[0]);

      // Process decisions
      const processedIndices = new Set<number>();
      for (const decision of decisions) {
        const idx = decision.index - 1;
        if (idx < 0 || idx >= batch.length) continue;
        processedIndices.add(idx);

        if (decision.decision === "keep") {
          kept.push(batch[idx]);
        } else {
          discarded.push({
            url: batch[idx].url,
            reason: decision.reason || "LLM: not a program page",
          });
        }
      }

      // Any unprocessed results get discarded (conservative)
      for (let j = 0; j < batch.length; j++) {
        if (!processedIndices.has(j)) {
          discarded.push({
            url: batch[j].url,
            reason: "Not evaluated by LLM - discarded for safety",
          });
        }
      }
    } catch (error) {
      console.error(`LLM filter exception batch ${batchIndex}:`, error);
      // On exception, be CONSERVATIVE - discard the batch
      for (const r of batch) {
        discarded.push({
          url: r.url,
          reason: "LLM exception - discarded for safety",
        });
      }
    }
  }

  return { kept, discarded };
}

// ============================================
// CODE-BASED SCORING
// ============================================

/**
 * Assigns scores based on objective signals in the URL/title/snippet
 * This replaces LLM-based scoring which was inconsistent
 */
function calculateScore(
  result: SearchResult,
  input: YouthProfileInput,
  analysis: ProfileAnalysis,
  location: LocationContext,
): { score: number; category: string } {
  const url = result.url.toLowerCase();
  const title = result.title.toLowerCase();
  const snippet = result.snippet.toLowerCase();
  const combined = `${title} ${snippet}`;

  let score = 60; // Base score
  let category = "interest-match";

  // Domain signals
  if (url.includes(".org")) {
    score += 10;
  }
  if (url.includes(".edu")) {
    score += 5;
  }
  if (url.includes(".com")) {
    score -= 5;
  }

  // Known good organizations
  for (const org of KNOWN_GOOD_ORGS) {
    if (combined.includes(org)) {
      score += 15;
      category = "known-org";
      break;
    }
  }

  // Foster-specific (but ACTUAL programs, not admin)
  if (
    (combined.includes("foster youth") || combined.includes("foster care")) &&
    (combined.includes("program") ||
      combined.includes("service") ||
      combined.includes("support"))
  ) {
    score += 15;
    category = "foster-specific";
  }

  // Interest match
  for (const interest of analysis.combined.searchInterests) {
    if (combined.includes(interest.toLowerCase())) {
      score += 10;
      break;
    }
  }

  // Location match
  const locationTerms = [
    location.neighborhood.toLowerCase(),
    location.city.toLowerCase(),
    input.zip,
  ];
  for (const term of locationTerms) {
    if (combined.includes(term)) {
      score += 5;
      if (category === "interest-match") {
        category = "location-match";
      }
      break;
    }
  }

  // Positive signals
  for (const keyword of POSITIVE_KEYWORDS) {
    if (combined.includes(keyword)) {
      score += 5;
      break;
    }
  }

  // Signup indicators
  if (
    url.includes("/apply") ||
    url.includes("/register") ||
    url.includes("/enroll") ||
    url.includes("/signup") ||
    url.includes("/sign-up")
  ) {
    score += 10;
  }

  // Cap score
  score = Math.min(100, Math.max(50, score));

  return { score, category };
}

// ============================================
// MAIN EXPORT FUNCTION
// ============================================

export async function coarseFilterResults(
  results: SearchResult[],
  input: YouthProfileInput,
  analysis: ProfileAnalysis,
  location: LocationContext,
  sessionId?: string,
  iteration?: number,
): Promise<CoarseFilterResult> {
  const apiKey = process.env.GEMINI_API_KEY;

  console.log(`\n========== COARSE FILTER START ==========`);
  console.log(
    `Session: ${sessionId || "no-session"}, Iteration: ${iteration || 1}`,
  );
  console.log(`Input: ${results.length} raw results to filter`);

  // PHASE 1: Code-based pre-filter (hard rules)
  console.log(`\n--- Phase 1: Code Pre-Filter ---`);
  const preFilterResult = codeBasedPreFilter(results);
  console.log(
    `Pre-filter: ${preFilterResult.passed.length} passed, ${preFilterResult.discarded.length} blocked`,
  );

  if (preFilterResult.discarded.length > 0) {
    const reasons: Record<string, number> = {};
    for (const d of preFilterResult.discarded) {
      const key = d.reason.split(":")[0];
      reasons[key] = (reasons[key] || 0) + 1;
    }
    console.log(`Block reasons: ${JSON.stringify(reasons)}`);
  }

  const allDiscarded: Array<{ url: string; reason: string }> = [
    ...preFilterResult.discarded,
  ];

  // PHASE 2: LLM filter (judgment calls)
  let keptResults: SearchResult[] = [];

  if (apiKey && preFilterResult.passed.length > 0) {
    console.log(`\n--- Phase 2: LLM Filter ---`);
    const llmResult = await llmFilter(
      preFilterResult.passed,
      input,
      analysis,
      location,
      apiKey,
      sessionId,
      iteration,
    );
    keptResults = llmResult.kept;
    allDiscarded.push(...llmResult.discarded);
    console.log(
      `LLM filter: ${keptResults.length} kept, ${llmResult.discarded.length} discarded`,
    );
  } else if (!apiKey) {
    console.error("GEMINI_API_KEY not found - skipping LLM filter");
    keptResults = preFilterResult.passed;
  } else {
    keptResults = [];
  }

  // PHASE 3: Code-based scoring
  console.log(`\n--- Phase 3: Scoring ---`);
  const candidates: CoarseFilteredCandidate[] = keptResults.map((r) => {
    const { score, category } = calculateScore(r, input, analysis, location);
    return {
      url: r.url,
      title: r.title,
      snippet: r.snippet,
      coarseScore: score,
      dominated: category,
    };
  });

  // Sort by score
  candidates.sort((a, b) => b.coarseScore - a.coarseScore);

  // Generate diagnosis
  const diagnosis = generateDiagnosis(candidates, allDiscarded, results.length);

  // Summary logging
  const categoryBreakdown: Record<string, number> = {};
  const scoreRanges = { high: 0, medium: 0, low: 0 };

  for (const c of candidates) {
    categoryBreakdown[c.dominated] = (categoryBreakdown[c.dominated] || 0) + 1;
    if (c.coarseScore >= 80) scoreRanges.high++;
    else if (c.coarseScore >= 65) scoreRanges.medium++;
    else scoreRanges.low++;
  }

  const discardRate =
    results.length > 0
      ? Math.round((allDiscarded.length / results.length) * 100)
      : 0;

  console.log(`\n========== COARSE FILTER SUMMARY ==========`);
  console.log(
    `Input: ${results.length} → Output: ${candidates.length} candidates (${discardRate}% discard rate)`,
  );
  console.log(
    `Score distribution: High(80+): ${scoreRanges.high}, Medium(65-79): ${scoreRanges.medium}, Low(<65): ${scoreRanges.low}`,
  );
  console.log(`Category breakdown: ${JSON.stringify(categoryBreakdown)}`);
  console.log(`============================================\n`);

  return {
    candidates,
    discarded: allDiscarded,
    candidateCount: candidates.length,
    diagnosis,
  };
}

function generateDiagnosis(
  candidates: CoarseFilteredCandidate[],
  discarded: Array<{ url: string; reason: string }>,
  totalInput: number,
): string | null {
  if (candidates.length >= 8) {
    return null;
  }

  const discardRate =
    totalInput > 0 ? Math.round((discarded.length / totalInput) * 100) : 0;

  if (candidates.length === 0) {
    return `All ${totalInput} results were filtered out (${discardRate}% discard rate). Try different search terms.`;
  }

  if (discardRate > 80) {
    return `High filter rate (${discardRate}%) - search results were mostly irrelevant. Try more specific queries.`;
  }

  if (candidates.length < 5) {
    return `Only ${candidates.length} potentially relevant programs found. Results may be limited for this search.`;
  }

  return null;
}

// ============================================
// HELPER EXPORTS
// ============================================

export function prioritizeCandidates(
  candidates: CoarseFilteredCandidate[],
): CoarseFilteredCandidate[] {
  return candidates.sort((a, b) => {
    // Priority: foster-specific > known-org > location-match > interest-match
    const priority: Record<string, number> = {
      "foster-specific": 4,
      "known-org": 3,
      "location-match": 2,
      "interest-match": 1,
    };

    const aPriority = priority[a.dominated] || 0;
    const bPriority = priority[b.dominated] || 0;

    if (aPriority !== bPriority) {
      return bPriority - aPriority;
    }

    return b.coarseScore - a.coarseScore;
  });
}

export function getTopCandidates(
  candidates: CoarseFilteredCandidate[],
  maxCount: number = 15,
): CoarseFilteredCandidate[] {
  const prioritized = prioritizeCandidates(candidates);
  return prioritized.slice(0, maxCount);
}

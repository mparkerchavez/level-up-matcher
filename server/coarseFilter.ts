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
 * NOTE: Government domains (lacounty.gov, lacity.gov) are NOT blocked here
 * because they contain legitimate program pages. They use path-based filtering instead.
 */
const BLOCKLIST_DOMAINS: string[] = [
  // Wrong services entirely
  "laanimalservices.com",
  "animalservices",

  // Directory sites (list programs, ARE NOT programs)
  "yelp.com",
  "greatnonprofits.org",
  "idealist.org",
  "guidestar.org",
  "charitynavigator.org",
  "volunteermatch.org",
  "findhelp.org",
  "211la.org",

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
  "imprintnews.org",
  "the74million.org",

  // Job boards
  "indeed.com",
  "glassdoor.com",
  "ziprecruiter.com",

  // Generic tourism/lifestyle
  "timeout.com",
  "tripadvisor.com",

  // Voting (not youth programs)
  "lavote.gov",
];

/**
 * Government domains that need PATH-BASED filtering
 * These domains have BOTH admin pages (block) AND program pages (allow)
 */
const GOVERNMENT_DOMAINS: string[] = [
  "lacounty.gov",
  "lacity.gov",
  "lacity.org",
  "dcfs.lacounty.gov",
  "parks.lacounty.gov",
  "dpss.lacounty.gov",
  "dmh.lacounty.gov",
  "lacoe.edu",
];

/**
 * URL paths on government sites that indicate PROGRAM PAGES (allow these)
 */
const GOVERNMENT_PROGRAM_PATHS: string[] = [
  "/youth",
  "/kids",
  "/children",
  "/teens",
  "/programs",
  "/summer",
  "/sports",
  "/activities",
  "/classes",
  "/camps",
  "/free-",
  "/lakids",
  "/reccenter",
  "/recreation",
  "/family",
];

/**
 * URL paths on government sites that indicate ADMIN PAGES (block these)
 */
const GOVERNMENT_ADMIN_PATHS: string[] = [
  "/become-a-foster",
  "/caregivers",
  "/resource-family",
  "/policies",
  "/regulations",
  "/forms",
  "/reports",
  "/statistics",
  "/data",
  "/budget",
  "/board",
  "/commission",
  "/employment",
  "/careers",
  "/rfp",
  "/bid",
  "/contract",
];

/**
 * Smart filtering for government URLs
 * Returns: { allowed: true } for program pages, { allowed: false, reason: string } for admin pages
 */
function filterGovernmentUrl(url: string): { allowed: boolean; reason: string | null } {
  const urlLower = url.toLowerCase();
  
  // Check if this is a government domain
  const isGovernmentSite = GOVERNMENT_DOMAINS.some(domain => urlLower.includes(domain));
  
  if (!isGovernmentSite) {
    return { allowed: true, reason: null }; // Not a government site, don't filter here
  }
  
  // Check for program paths (ALLOW)
  for (const programPath of GOVERNMENT_PROGRAM_PATHS) {
    if (urlLower.includes(programPath)) {
      return { allowed: true, reason: null };
    }
  }
  
  // Check for admin paths (BLOCK)
  for (const adminPath of GOVERNMENT_ADMIN_PATHS) {
    if (urlLower.includes(adminPath)) {
      return { allowed: false, reason: `Government admin page: ${adminPath}` };
    }
  }
  
  // For government sites without clear signals, check the path depth
  // Root pages and shallow paths are usually admin/landing pages
  try {
    const parsed = new URL(url);
    const pathSegments = parsed.pathname.split('/').filter(Boolean);
    
    // Root page or single segment (e.g., /about) - likely admin
    if (pathSegments.length <= 1) {
      return { allowed: false, reason: "Government landing/admin page (shallow path)" };
    }
    
    // Deeper paths might be programs - allow but note uncertainty
    return { allowed: true, reason: null };
  } catch {
    return { allowed: false, reason: "Government page (could not parse URL)" };
  }
}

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
  "ymca",
  "boys & girls club",
  "big brothers big sisters",
];

/**
 * Interest keywords that indicate youth wants ACTIVITIES (sports, arts, classes, etc.)
 * When these are present, we should deprioritize non-activity programs
 */
const ACTIVITY_INTERESTS: string[] = [
  "sports",
  "gymnastics",
  "football",
  "basketball",
  "soccer",
  "baseball",
  "track",
  "volleyball",
  "swimming",
  "dance",
  "art",
  "music",
  "singing",
  "guitar",
  "piano",
  "theater",
  "drama",
  "cooking",
  "culinary",
  "fashion",
  "photography",
  "coding",
  "robotics",
  "gaming",
  "film",
  "writing",
  "drawing",
  "painting",
];

/**
 * Keywords in title/snippet that indicate NON-ACTIVITY programs
 * These serve foster youth but aren't the activities youth are looking for
 */
const NON_ACTIVITY_PROGRAM_SIGNALS: string[] = [
  // Legal services
  "legal services",
  "legal aid",
  "legal advocacy",
  "attorney",
  "lawyer",
  "court",
  "rights advocacy",
  "policy advocacy",
  
  // Housing
  "housing",
  "transitional living",
  "apartment",
  "independent living program",
  "ilp",
  "aging out",
  "aged out",
  "furniture",
  "furnish",
  
  // Pure advocacy (not direct services)
  "advocacy organization",
  "policy change",
  "legislative",
  "systemic change",
  
  // Adult-focused
  "resource family",
  "foster parent",
  "caregiver support",
];

/**
 * Determines if a youth's profile is primarily activity-focused
 * (looking for sports, arts, classes) vs. support-focused (housing, legal, general mentorship)
 */
function isActivityFocusedProfile(searchInterests: string[]): boolean {
  const activityCount = searchInterests.filter(interest =>
    ACTIVITY_INTERESTS.some(activity => 
      interest.toLowerCase().includes(activity)
    )
  ).length;
  
  // If more than half of interests are activity-related, it's activity-focused
  return activityCount >= Math.ceil(searchInterests.length / 2);
}

/**
 * Detects if a search result appears to be a non-activity program
 * (legal services, housing, pure advocacy)
 */
function isNonActivityProgram(title: string, snippet: string, url: string): { isNonActivity: boolean; reason: string | null } {
  const combined = `${title} ${snippet}`.toLowerCase();
  
  for (const signal of NON_ACTIVITY_PROGRAM_SIGNALS) {
    if (combined.includes(signal)) {
      return { isNonActivity: true, reason: signal };
    }
  }
  
  return { isNonActivity: false, reason: null };
}

// ============================================
// DOMAIN DEDUPLICATION HELPERS
// ============================================

/**
 * Extracts the organization domain from a URL for grouping purposes.
 * Strips www. and handles subdomains intelligently.
 * Examples:
 *   https://www.ymcala.org/programs/fyi → ymcala.org
 *   https://www.bgcmla.org/challengers → bgcmla.org
 *   https://youth.ymca.org/programs → ymca.org
 */
function extractOrgDomain(url: string): string {
  try {
    const parsed = new URL(url);
    let hostname = parsed.hostname.toLowerCase();
    
    // Remove www. prefix
    if (hostname.startsWith("www.")) {
      hostname = hostname.substring(4);
    }
    
    // For subdomains, extract the main org domain (last two parts)
    // e.g., youth.ymca.org → ymca.org
    const parts = hostname.split(".");
    if (parts.length > 2) {
      // Keep last two parts (domain + TLD)
      hostname = parts.slice(-2).join(".");
    }
    
    return hostname;
  } catch {
    // If URL parsing fails, return the original URL as-is
    return url.toLowerCase();
  }
}

/**
 * Scores a URL path to determine which page is most relevant for a given domain.
 * Higher score = better choice for inspection.
 */
function scoreUrlPath(
  url: string,
  profileInterests: string[]
): number {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname.toLowerCase();
    let score = 0;
    
    // Prefer program-specific paths over homepages
    const goodPathPatterns = [
      "/programs",
      "/youth",
      "/services",
      "/teens",
      "/kids",
      "/children",
      "/foster",
      "/mentorship",
      "/classes",
      "/activities",
    ];
    
    for (const pattern of goodPathPatterns) {
      if (path.includes(pattern)) {
        score += 20;
        break; // Only count once
      }
    }
    
    // Bonus for paths containing profile interests
    for (const interest of profileInterests) {
      if (path.includes(interest.toLowerCase())) {
        score += 30; // Strong signal - path matches youth's interest
        break;
      }
    }
    
    // Penalize generic pages
    const genericPatterns = ["/locations", "/about", "/contact", "/get-involved"];
    for (const pattern of genericPatterns) {
      if (path.includes(pattern)) {
        score -= 15;
        break;
      }
    }
    
    // Slight preference for moderate path depth
    // Root "/" is too generic, but very deep paths are often location-specific
    const pathDepth = path.split("/").filter(Boolean).length;
    if (pathDepth === 0) {
      score -= 10; // Root path - likely homepage
    } else if (pathDepth === 1 || pathDepth === 2) {
      score += 10; // Good depth - likely a main section
    } else if (pathDepth > 3) {
      score -= 5; // Very deep - might be too specific/location page
    }
    
    return score;
  } catch {
    return 0;
  }
}

/**
 * Deduplicates candidates by domain, keeping only the best URL per organization.
 * "Best" is determined by URL path quality and coarse score.
 */
function deduplicateByDomain(
  candidates: CoarseFilteredCandidate[],
  profileInterests: string[]
): CoarseFilteredCandidate[] {
  // Group candidates by organization domain
  const domainGroups = new Map<string, CoarseFilteredCandidate[]>();
  
  for (const candidate of candidates) {
    const domain = extractOrgDomain(candidate.url);
    const existing = domainGroups.get(domain) || [];
    existing.push(candidate);
    domainGroups.set(domain, existing);
  }
  
  // For each domain, pick the best candidate
  const deduplicated: CoarseFilteredCandidate[] = [];
  const duplicatesRemoved: Array<{ domain: string; kept: string; removed: string[] }> = [];
  
  const entries = Array.from(domainGroups.entries());
  for (const [domain, group] of entries) {
    if (group.length === 1) {
      // No duplicates for this domain
      deduplicated.push(group[0]);
    } else {
      // Score each candidate and pick the best
      const scored = group.map((candidate: CoarseFilteredCandidate) => ({
        candidate,
        pathScore: scoreUrlPath(candidate.url, profileInterests),
        totalScore: scoreUrlPath(candidate.url, profileInterests) + candidate.coarseScore,
      }));
      
      // Sort by total score descending
      scored.sort((a: { candidate: CoarseFilteredCandidate; pathScore: number; totalScore: number }, b: { candidate: CoarseFilteredCandidate; pathScore: number; totalScore: number }) => b.totalScore - a.totalScore);
      
      // Keep the best one
      const best = scored[0].candidate;
      deduplicated.push(best);
      
      // Track what was removed (for logging)
      const removed = scored.slice(1).map((s: { candidate: CoarseFilteredCandidate; pathScore: number; totalScore: number }) => s.candidate.url);
      if (removed.length > 0) {
        duplicatesRemoved.push({
          domain,
          kept: best.url,
          removed,
        });
      }
    }
  }
  
  // Log deduplication results
  if (duplicatesRemoved.length > 0) {
    console.log(`\n--- Domain Deduplication ---`);
    console.log(`Deduplicated ${duplicatesRemoved.reduce((sum, d) => sum + d.removed.length, 0)} URLs from ${duplicatesRemoved.length} domains:`);
    for (const dup of duplicatesRemoved) {
      console.log(`  ${dup.domain}: kept "${dup.kept.substring(0, 60)}...", removed ${dup.removed.length} others`);
    }
  }
  
  return deduplicated;
}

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

    // Smart government URL filtering
    if (!shouldDiscard) {
      const govFilter = filterGovernmentUrl(result.url);
      if (!govFilter.allowed) {
        shouldDiscard = true;
        discardReason = govFilter.reason || "Blocked government page";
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

const SIMPLE_LLM_PROMPT = `You are filtering search results to find pages about youth programs.

TASK: For each result, decide KEEP or DISCARD.

KEEP if the page appears to be about:
- A specific program, class, lesson, workshop, or service for youth
- An organization that offers programs for youth (even if it's their homepage)
- A signup, enrollment, or registration page
- A nonprofit or community organization serving youth
- Any page describing activities youth can participate in

DISCARD only if the page is clearly:
- A news article ABOUT programs (journalism, not the program itself)
- A directory/list of many programs (Yelp, GreatNonprofits)
- About foster PARENTS, not foster YOUTH
- A job posting or career page
- Fundraising, donation, or volunteer recruitment (for adults)
- Completely unrelated to youth programs

IMPORTANT: When in doubt, KEEP. It's better to inspect a borderline page than miss a good program.

OUTPUT FORMAT:
Respond with ONLY a valid JSON array:
[
  {"index": 1, "decision": "keep", "reason": "Nonprofit with youth music programs"},
  {"index": 2, "decision": "discard", "reason": "News article about programs"}
]`;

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
  let category = "general"; // Start with general, will be set based on actual matches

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

  // ===== INTEREST MATCHING (check first, track strength) =====
  let interestMatchStrength = 0;
  const matchedInterests: string[] = [];
  
  for (const interest of analysis.combined.searchInterests) {
    const interestLower = interest.toLowerCase();
    
    // Title match is strongest signal
    if (title.includes(interestLower)) {
      interestMatchStrength += 20;
      matchedInterests.push(interest);
    }
    // URL match is also strong
    else if (url.includes(interestLower)) {
      interestMatchStrength += 15;
      matchedInterests.push(interest);
    }
    // Snippet match is weaker
    else if (snippet.includes(interestLower)) {
      interestMatchStrength += 10;
      matchedInterests.push(interest);
    }
  }
  
  // Cap interest bonus at 45 and add to score
  interestMatchStrength = Math.min(45, interestMatchStrength);
  score += interestMatchStrength;
  
  // Set interest-match category if we found actual matches
  const hasStrongInterestMatch = interestMatchStrength >= 20;
  if (hasStrongInterestMatch) {
    category = "interest-match";
  }

  // ===== KNOWN GOOD ORGANIZATIONS =====
  let isKnownOrg = false;
  for (const org of KNOWN_GOOD_ORGS) {
    if (combined.includes(org)) {
      score += 15;
      isKnownOrg = true;
      // Only set known-org category if NOT already interest-match
      if (!hasStrongInterestMatch) {
        category = "known-org";
      }
      break;
    }
  }

  // ===== FOSTER-SPECIFIC PROGRAMS =====
  if (
    (combined.includes("foster youth") || combined.includes("foster care")) &&
    (combined.includes("program") ||
      combined.includes("service") ||
      combined.includes("support"))
  ) {
    score += 15;
    // Only set foster-specific if NOT already interest-match
    if (!hasStrongInterestMatch) {
      category = "foster-specific";
    }
  }

  // ===== LOCATION MATCH =====
  const locationTerms = [
    location.neighborhood.toLowerCase(),
    location.city.toLowerCase(),
    input.zip,
  ];
  for (const term of locationTerms) {
    if (combined.includes(term)) {
      score += 5;
      // Only set location-match if still "general" (lowest priority)
      if (category === "general") {
        category = "location-match";
      }
      break;
    }
  }

  // ===== POSITIVE SIGNALS =====
  for (const keyword of POSITIVE_KEYWORDS) {
    if (combined.includes(keyword)) {
      score += 5;
      break;
    }
  }

  // ===== SIGNUP INDICATORS =====
  if (
    url.includes("/apply") ||
    url.includes("/register") ||
    url.includes("/enroll") ||
    url.includes("/signup") ||
    url.includes("/sign-up")
  ) {
    score += 10;
  }

  // ===== CATEGORY MISMATCH PENALTY =====
  // If youth wants activities but this is a legal/housing/advocacy program, deprioritize
  const isActivityProfile = isActivityFocusedProfile(analysis.combined.searchInterests);
  const nonActivityCheck = isNonActivityProgram(title, snippet, url);
  
  if (isActivityProfile && nonActivityCheck.isNonActivity) {
    score -= 25;
    category = "category-mismatch";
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
    let govProgramsAllowed = 0;
    let govAdminBlocked = 0;
    
    for (const d of preFilterResult.discarded) {
      const key = d.reason.split(":")[0];
      reasons[key] = (reasons[key] || 0) + 1;
      
      if (d.reason.includes("Government admin")) {
        govAdminBlocked++;
      }
    }
    
    // Count government programs that passed
    for (const p of preFilterResult.passed) {
      if (GOVERNMENT_DOMAINS.some(domain => p.url.toLowerCase().includes(domain))) {
        govProgramsAllowed++;
      }
    }
    
    console.log(`Block reasons: ${JSON.stringify(reasons)}`);
    if (govProgramsAllowed > 0 || govAdminBlocked > 0) {
      console.log(`Government filtering: ${govProgramsAllowed} program pages allowed, ${govAdminBlocked} admin pages blocked`);
    }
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
  const interestMatchCount = { strong: 0, moderate: 0, weak: 0, none: 0 };
  let categoryMismatchCount = 0;

  for (const c of candidates) {
    categoryBreakdown[c.dominated] = (categoryBreakdown[c.dominated] || 0) + 1;
    if (c.coarseScore >= 80) scoreRanges.high++;
    else if (c.coarseScore >= 65) scoreRanges.medium++;
    else scoreRanges.low++;
    
    // Track interest matching strength
    if (c.dominated === "interest-match") {
      if (c.coarseScore >= 85) interestMatchCount.strong++;
      else if (c.coarseScore >= 70) interestMatchCount.moderate++;
      else interestMatchCount.weak++;
    } else if (c.dominated === "category-mismatch") {
      categoryMismatchCount++;
    } else {
      interestMatchCount.none++;
    }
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
  console.log(`Interest matches: Strong(85+): ${interestMatchCount.strong}, Moderate(70-84): ${interestMatchCount.moderate}, Weak(<70): ${interestMatchCount.weak}`);
  if (categoryMismatchCount > 0) {
    console.log(`Category mismatches (legal/housing for activity-focused youth): ${categoryMismatchCount} programs deprioritized`);
  }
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

/**
 * Select top candidates for deep inspection using hybrid approach:
 * - Primary slots: Top candidates by score
 * - Reserved slots: Interest-match candidates that didn't make the top
 * 
 * This ensures interest-specific programs get inspected even if general
 * orgs score higher.
 */
export function getTopCandidates(
  candidates: CoarseFilteredCandidate[],
  profileInterests: string[],
  maxCandidates: number = 15
): CoarseFilteredCandidate[] {
  if (candidates.length === 0) return [];
  
  // Apply domain deduplication first
  const deduplicated = deduplicateByDomain(candidates, profileInterests);
  
  // Calculate slot allocation
  // Reserve ~30% of slots for interest-match programs (minimum 3, maximum 5)
  const reservedSlots = Math.min(5, Math.max(3, Math.floor(maxCandidates * 0.3)));
  const primarySlots = maxCandidates - reservedSlots;
  
  // Sort all candidates by score
  const sortedByScore = [...deduplicated].sort(
    (a, b) => (b.coarseScore || 0) - (a.coarseScore || 0)
  );
  
  // Identify interest-match candidates
  const interestMatchCandidates = deduplicated.filter(
    c => c.dominated === "interest-match"
  );
  
  // Select primary candidates (top N by score)
  const primaryCandidates = sortedByScore.slice(0, primarySlots);
  const primaryUrls = new Set(primaryCandidates.map(c => c.url));
  
  // Select reserved candidates (interest-match that didn't make primary)
  const reservedCandidates = interestMatchCandidates
    .filter(c => !primaryUrls.has(c.url))
    .sort((a, b) => (b.coarseScore || 0) - (a.coarseScore || 0))
    .slice(0, reservedSlots);
  
  // Combine and deduplicate (in case of overlap)
  const combined = [...primaryCandidates, ...reservedCandidates];
  const seen = new Set<string>();
  const final = combined.filter(c => {
    if (seen.has(c.url)) return false;
    seen.add(c.url);
    return true;
  });
  
  // If we still have room and more candidates, fill remaining slots
  const finalUrls = new Set(final.map(c => c.url));
  const remaining = sortedByScore
    .filter(c => !finalUrls.has(c.url))
    .slice(0, maxCandidates - final.length);
  
  const result = [...final, ...remaining].slice(0, maxCandidates);
  
  // Logging
  const interestMatchInFinal = result.filter(c => c.dominated === "interest-match").length;
  const primaryInFinal = result.filter(c => primaryUrls.has(c.url)).length;
  const reservedInFinal = result.filter(c => 
    reservedCandidates.some(rc => rc.url === c.url)
  ).length;
  
  console.log(`Candidate selection: ${result.length} total (${primaryInFinal} by score, ${reservedInFinal} reserved interest-match)`);
  console.log(`Interest-match programs in final selection: ${interestMatchInFinal}`);
  
  return result;
}

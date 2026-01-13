import type {
  SearchResult,
  CoarseFilteredCandidate,
  CoarseFilterResult,
  YouthProfileInput,
  ProfileAnalysis,
  LocationContext,
} from "./types";

const COARSE_FILTER_PROMPT = `You are filtering Google search results to find legitimate programs for foster youth.

TASK: For each search result, decide KEEP or DISCARD, assign a score (1-100) and category for keeps.

=== DISCARD CRITERIA (filter these OUT) ===

Immediately DISCARD if the result is:
- DIRECTORY DOMAIN: yelp.com, youtube.com, greatnonprofits.org, idealist.org, guidestar.org, charitynavigator.org, volunteermatch.org (these list programs, they ARE NOT programs)
- NEWS ARTICLE: Headlines like "Local nonprofit helps...", news site domains (latimes.com, abc7.com)
- LISTICLE: "Top 10 programs...", "Best programs for...", "X programs you should know"
- PAID SERVICE: Tutoring companies, for-profit camps, subscription services, "$" in snippet
- WRONG AGE: "early childhood", "seniors", "adults only", "ages 0-5", "21+"
- WRONG LOCATION: Different state with no virtual option, clearly inaccessible
- PDF/DOCUMENT: URLs ending in .pdf, "download", "printable resource"
- SOCIAL MEDIA: facebook.com, instagram.com, twitter.com, tiktok.com posts
- PAST EVENT: "was held", "took place in 2023", clearly expired
- JOB POSTING: "now hiring", "job opening", "careers at"

=== KEEP CRITERIA (these pass to deep inspection) ===

KEEP if the result appears to be:
- A nonprofit organization's program page (.org domain)
- A government program or resource (.gov domain, county/city sites)
- A direct program/application page (not about page or news)
- Age-appropriate based on snippet
- Location-relevant OR offers online/virtual option
- Free or scholarship-based (not primarily paid)

=== SCORING RUBRIC ===

Start at BASE SCORE of 65, then adjust:

DOMAIN SIGNALS (add or subtract):
+15: .gov domain (government program)
+10: .org domain (likely nonprofit)
+10: Known org (YMCA, Boys & Girls Club, Big Brothers Big Sisters, 4-H, United Way)
 +5: .edu domain (school/university program)
 -5: .com domain (needs stronger content signals to keep)
-10: Suspicious domain (unfamiliar, generic)

CONTENT SIGNALS (add or subtract):
+15: Foster-specific language ("foster youth", "foster care", "child welfare", "DCFS")
+10: Exact interest match (snippet mentions youth's specific interest)
+10: Free explicitly stated ("free", "no cost", "at no charge")
 +5: Age range matches ("teens", "youth", "ages 14-18", "high school")
 +5: Location match (neighborhood or city mentioned)
 +5: Program-type language ("enroll", "register", "apply", "sign up", "join")
 -5: Vague snippet (can't tell what program offers)
-10: Mixed signals (might be paid, might be wrong age)
-15: Likely promotional (marketing language, "best", "top rated")

SCORE RANGES:
85-100: Strong candidate — clear nonprofit, foster-specific or exact match, right location
70-84: Good candidate — relevant nonprofit, partial match, worth inspecting
50-69: Weak candidate — possibly relevant but unclear, inspect if slots available
Below 50: Should be DISCARD, not KEEP

=== CATEGORY ASSIGNMENT ===

Assign ONE category based on the PRIMARY reason it passed:
- "foster-specific": Contains foster/child welfare language (highest priority)
- "government": .gov domain or government agency program
- "known-org": YMCA, Boys & Girls Club, Big Brothers Big Sisters, etc.
- "interest-match": Matches youth's stated interests
- "location-match": Strong location relevance (neighborhood-level match)

Priority order: foster-specific > government > known-org > interest-match > location-match

=== OUTPUT FORMAT ===

Respond with ONLY a valid JSON array:
[
  {"index": 1, "decision": "keep", "reason": "YMCA youth program page", "score": 82, "category": "known-org"},
  {"index": 2, "decision": "discard", "reason": "news article about programs"},
  {"index": 3, "decision": "keep", "reason": ".org with free coding program for teens", "score": 71, "category": "interest-match"}
]

IMPORTANT:
- Every result must have a decision
- "keep" results must have score (50-100) and category
- "discard" results need only decision and reason
- Reason should be brief (under 10 words)
- Index corresponds to the result number provided`;

interface BatchResult {
  candidates: CoarseFilteredCandidate[];
  discarded: Array<{ url: string; reason: string }>;
  parseStatus: "success" | "fallback_api_error" | "fallback_parse_error" | "fallback_exception";
  batchIndex: number;
  batchSize: number;
}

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
  console.log(`Session: ${sessionId || 'no-session'}, Iteration: ${iteration || 1}`);
  console.log(`Input: ${results.length} raw results to filter`);

  if (!apiKey) {
    console.error("GEMINI_API_KEY not found - FALLBACK: keeping all results with score 50");
    return {
      candidates: results.map((r) => ({
        url: r.url,
        title: r.title,
        snippet: r.snippet,
        coarseScore: 50,
        dominated: "interest-match",
      })),
      discarded: [],
      candidateCount: results.length,
      diagnosis: null,
    };
  }

  const BATCH_SIZE = 15;
  const allCandidates: CoarseFilteredCandidate[] = [];
  const allDiscarded: Array<{ url: string; reason: string }> = [];
  const batchResults: BatchResult[] = [];

  const totalBatches = Math.ceil(results.length / BATCH_SIZE);
  console.log(`Processing ${totalBatches} batches of up to ${BATCH_SIZE} results each`);

  for (let i = 0; i < results.length; i += BATCH_SIZE) {
    const batchIndex = Math.floor(i / BATCH_SIZE) + 1;
    const batch = results.slice(i, i + BATCH_SIZE);
    
    console.log(`\n--- Batch ${batchIndex}/${totalBatches} (${batch.length} results) ---`);
    
    const batchResult = await filterBatch(
      batch,
      input,
      analysis,
      location,
      apiKey,
      sessionId,
      iteration,
      batchIndex,
    );

    batchResults.push(batchResult);
    allCandidates.push(...batchResult.candidates);
    allDiscarded.push(...batchResult.discarded);
    
    console.log(`Batch ${batchIndex} result: ${batchResult.candidates.length} kept, ${batchResult.discarded.length} discarded [${batchResult.parseStatus}]`);
  }

  allCandidates.sort((a, b) => b.coarseScore - a.coarseScore);

  const diagnosis = generateDiagnosis(allCandidates, allDiscarded);

  const categoryBreakdown: Record<string, number> = {};
  const scoreRanges = { high: 0, medium: 0, low: 0 };
  
  for (const c of allCandidates) {
    categoryBreakdown[c.dominated] = (categoryBreakdown[c.dominated] || 0) + 1;
    if (c.coarseScore >= 80) scoreRanges.high++;
    else if (c.coarseScore >= 60) scoreRanges.medium++;
    else scoreRanges.low++;
  }

  const fallbackBatches = batchResults.filter(b => b.parseStatus !== "success");
  
  console.log(`\n========== COARSE FILTER SUMMARY ==========`);
  console.log(`Total: ${allCandidates.length} candidates, ${allDiscarded.length} discarded`);
  console.log(`Batches with fallback: ${fallbackBatches.length}/${totalBatches}`);
  if (fallbackBatches.length > 0) {
    console.log(`  Fallback reasons: ${fallbackBatches.map(b => `Batch ${b.batchIndex}: ${b.parseStatus}`).join(", ")}`);
  }
  console.log(`Score distribution: High(80+): ${scoreRanges.high}, Medium(60-79): ${scoreRanges.medium}, Low(<60): ${scoreRanges.low}`);
  console.log(`Category breakdown: ${JSON.stringify(categoryBreakdown)}`);
  
  if (allDiscarded.length > 0) {
    const discardReasons: Record<string, number> = {};
    for (const d of allDiscarded) {
      const reason = categorizeDiscardReason(d.reason);
      discardReasons[reason] = (discardReasons[reason] || 0) + 1;
    }
    console.log(`Discard reasons: ${JSON.stringify(discardReasons)}`);
  }
  console.log(`============================================\n`);

  return {
    candidates: allCandidates,
    discarded: allDiscarded,
    candidateCount: allCandidates.length,
    diagnosis,
  };
}

async function filterBatch(
  batch: SearchResult[],
  input: YouthProfileInput,
  analysis: ProfileAnalysis,
  location: LocationContext,
  apiKey: string,
  sessionId?: string,
  iteration?: number,
  batchIndex: number = 1,
): Promise<BatchResult> {
  const resultsText = batch
    .map(
      (r, i) =>
        `[${i + 1}] Title: ${r.title}\n    URL: ${r.url}\n    Snippet: ${r.snippet}`,
    )
    .join("\n\n");

  const prompt = `${COARSE_FILTER_PROMPT}

Youth Profile:
- Age: ${input.age}
- Location: ${location.neighborhood}, ${location.city}, ${location.state}
- Interests: ${analysis.combined.searchInterests.join(", ")}
- Format preference: ${analysis.combined.formatPreference}

Search Results to Filter:
${resultsText}

Respond with a JSON array where each element corresponds to a result:
[
  {"index": 1, "decision": "keep", "reason": "...", "score": 85, "category": "interest-match"},
  {"index": 2, "decision": "discard", "reason": "news article about programs"},
  ...
]`;

  const endpoint =
    "https://generativelanguage.googleapis.com/v1alpha/models/gemini-3-flash-preview:generateContent";
  const startTime = Date.now();

  try {
    const response = await fetch(`${endpoint}?key=${apiKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 2048,
        },
      }),
    });

    const durationMs = Date.now() - startTime;

    if (!response.ok) {
      console.error(`Gemini coarse filter error: ${response.status} - FALLBACK: keeping all ${batch.length} results`);
      if (sessionId) {
        const { logApiCall } = await import("./searchStorage");
        await logApiCall(sessionId, "gemini", endpoint, false, {
          statusCode: response.status,
          errorMessage: `HTTP ${response.status}`,
          durationMs,
          iteration,
          metadata: { purpose: "coarse_filter", batchSize: batch.length, fallbackReason: "api_error" },
        });
      }
      return {
        candidates: batch.map((r) => ({
          url: r.url,
          title: r.title,
          snippet: r.snippet,
          coarseScore: 50,
          dominated: "interest-match",
        })),
        discarded: [],
        parseStatus: "fallback_api_error",
        batchIndex,
        batchSize: batch.length,
      };
    }

    const data = await response.json();
    const textResponse = data.candidates?.[0]?.content?.parts?.[0]?.text || "";

    if (sessionId) {
      const { logApiCall } = await import("./searchStorage");
      await logApiCall(sessionId, "gemini", endpoint, true, {
        statusCode: response.status,
        durationMs,
        iteration,
        metadata: { purpose: "coarse_filter", batchSize: batch.length },
      });
    }

    const jsonMatch = textResponse.match(/\[[\s\S]*\]/);
    if (!jsonMatch) {
      console.error(`Could not parse coarse filter response - FALLBACK: keeping all ${batch.length} results`);
      console.error(`Raw response (first 500 chars): ${textResponse.substring(0, 500)}`);
      return {
        candidates: batch.map((r) => ({
          url: r.url,
          title: r.title,
          snippet: r.snippet,
          coarseScore: 50,
          dominated: "interest-match",
        })),
        discarded: [],
        parseStatus: "fallback_parse_error",
        batchIndex,
        batchSize: batch.length,
      };
    }

    const decisions = JSON.parse(jsonMatch[0]);
    const candidates: CoarseFilteredCandidate[] = [];
    const discarded: Array<{ url: string; reason: string }> = [];

    for (const decision of decisions) {
      const resultIndex = decision.index - 1;
      if (resultIndex < 0 || resultIndex >= batch.length) continue;

      const result = batch[resultIndex];

      if (decision.decision === "keep") {
        candidates.push({
          url: result.url,
          title: result.title,
          snippet: result.snippet,
          coarseScore: decision.score || 50,
          dominated: decision.category || "interest-match",
        });
      } else {
        discarded.push({
          url: result.url,
          reason: decision.reason || "Unknown reason",
        });
      }
    }

    console.log(`  Gemini decisions: ${candidates.length} keep, ${discarded.length} discard`);
    if (discarded.length > 0) {
      console.log(`  Discarded URLs: ${discarded.slice(0, 3).map(d => `${d.url.substring(0, 50)}... (${d.reason})`).join(", ")}${discarded.length > 3 ? ` +${discarded.length - 3} more` : ""}`);
    }

    return { candidates, discarded, parseStatus: "success", batchIndex, batchSize: batch.length };
  } catch (error) {
    const durationMs = Date.now() - startTime;
    console.error(`Error in coarse filter batch - FALLBACK: keeping all ${batch.length} results`, error);
    if (sessionId) {
      const { logApiCall } = await import("./searchStorage");
      await logApiCall(sessionId, "gemini", endpoint, false, {
        errorMessage: error instanceof Error ? error.message : String(error),
        durationMs,
        iteration,
        metadata: { purpose: "coarse_filter", batchSize: batch.length, fallbackReason: "exception" },
      });
    }
    return {
      candidates: batch.map((r) => ({
        url: r.url,
        title: r.title,
        snippet: r.snippet,
        coarseScore: 50,
        dominated: "interest-match",
      })),
      discarded: [],
      parseStatus: "fallback_exception",
      batchIndex,
      batchSize: batch.length,
    };
  }
}

function generateDiagnosis(
  candidates: CoarseFilteredCandidate[],
  discarded: Array<{ url: string; reason: string }>,
): string | null {
  if (candidates.length >= 8) {
    return null;
  }

  const reasonCounts: Record<string, number> = {};
  for (const d of discarded) {
    const reason = categorizeDiscardReason(d.reason);
    reasonCounts[reason] = (reasonCounts[reason] || 0) + 1;
  }

  const sortedReasons = Object.entries(reasonCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);

  if (sortedReasons.length === 0) {
    return "Few results returned from search queries";
  }

  const topReason = sortedReasons[0][0];
  const topCount = sortedReasons[0][1];
  const totalDiscarded = discarded.length;

  if (topCount > totalDiscarded * 0.4) {
    return `Most results (${topCount}/${totalDiscarded}) were ${topReason}`;
  }

  return `Results filtered out due to: ${sortedReasons.map(([r, c]) => `${r} (${c})`).join(", ")}`;
}

function categorizeDiscardReason(reason: string): string {
  const r = reason.toLowerCase();

  if (r.includes("news") || r.includes("article") || r.includes("blog")) {
    return "news articles";
  }
  if (r.includes("listicle") || r.includes("top 10") || r.includes("best")) {
    return "listicles";
  }
  if (
    r.includes("paid") ||
    r.includes("commercial") ||
    r.includes("for-profit")
  ) {
    return "paid services";
  }
  if (
    r.includes("age") ||
    r.includes("adult") ||
    r.includes("senior") ||
    r.includes("child")
  ) {
    return "wrong age group";
  }
  if (
    r.includes("location") ||
    r.includes("wrong state") ||
    r.includes("different city")
  ) {
    return "wrong location";
  }
  if (r.includes("pdf") || r.includes("download") || r.includes("document")) {
    return "documents/PDFs";
  }
  if (
    r.includes("social media") ||
    r.includes("facebook") ||
    r.includes("instagram")
  ) {
    return "social media posts";
  }
  if (r.includes("past") || r.includes("expired") || r.includes("ended")) {
    return "past events";
  }

  return "not relevant";
}

export function prioritizeCandidates(
  candidates: CoarseFilteredCandidate[],
): CoarseFilteredCandidate[] {
  return candidates.sort((a, b) => {
    if (a.dominated === "foster-specific" && b.dominated !== "foster-specific")
      return -1;
    if (b.dominated === "foster-specific" && a.dominated !== "foster-specific")
      return 1;

    if (a.dominated === "government" && b.dominated !== "government") return -1;
    if (b.dominated === "government" && a.dominated !== "government") return 1;

    if (a.dominated === "known-org" && b.dominated !== "known-org") return -1;
    if (b.dominated === "known-org" && a.dominated !== "known-org") return 1;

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

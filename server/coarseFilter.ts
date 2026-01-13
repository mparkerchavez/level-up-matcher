import type {
  SearchResult,
  CoarseFilteredCandidate,
  CoarseFilterResult,
  YouthProfileInput,
  ProfileAnalysis,
  LocationContext,
} from "./types";

const COARSE_FILTER_PROMPT = `You are filtering Google search results to find FREE, LOCAL, COMMUNITY-BASED ORGANIZATION programs for foster youth.

CRITICAL: You MUST discard 30-50% of results. Most results are not what we need.

=== GOLD STANDARD RESULTS ===

We are looking for organizations like:
- Peace4Kids (peace4kids.org) - Youth mentorship CBO
- Seen & Heard (seenandheard.org) - Foster youth support CBO
- 826LA, Para Los Niños, Homeboy Industries, WriteGirl
- Local chapters: YMCA of Metro LA, Boys & Girls Clubs of LA County

These are SPECIFIC, LOCAL, NONPROFIT organizations with DIRECT PROGRAMS.

=== WHAT TO DISCARD (aim for 30-50% discard rate) ===

ALWAYS DISCARD these types of results:

**1. GOVERNMENT ADMINISTRATIVE PAGES (highest priority to discard)**
- DCFS, LACOE, LA County Department pages (unless they list specific CBOs)
- Government resource directories, foster parent recruitment
- Keywords: "Department of", "County of", "services", "resources", "become a foster parent"
- Exception: LA County Parks & Rec program pages (not homepage)

**2. WRONG ORGANIZATION TYPE**
- Animal services, libraries (unless specific program), voting centers
- Government departments: DPSS, DCFS, DMH (mental health)
- Wrong focus: "foster parent" recruitment, adoption services, professional development

**3. PAID PROGRAMS / MARKETPLACES**
- Sites charging per class: Outschool, Coursera, Udemy, TakeLessons
- Private studios with tuition
- Keywords: "$", "tuition", "cost per session", "enrollment fee"

**4. WRONG LOCATION**
- Programs clearly in other states (Durham NC, Seattle WA, Austin TX)
- Programs >100 miles from Los Angeles County
- National organization homepages (not local chapters)

**5. LIST SITES / TOURISM SITES**
- "Things to do with teens in LA" - TripSavvy, LA Traveler blogs
- "Top 10 programs" listicles
- Yelp, directory listings

**6. NEWS / INFORMATIONAL**
- News articles, press releases, "how to" guides
- "What is foster care", "Learn about programs"

**7. ADMINISTRATIVE / NON-PROGRAM PAGES**
- Job postings, donation pages, volunteer recruitment
- "About us", "Our staff", "Contact us" pages

=== WHAT TO KEEP ===

KEEP results that appear to be:
- **Nonprofit/CBO websites**: .org domains, nonprofit mentioned in snippet
- **Specific program pages**: "[Program name] at [CBO name]"
- **Local chapters**: YMCA of Metro LA, BGC of LA County (not national)
- **Community centers**: Neighborhood centers with youth programs
- **Interest match**: Mentions the youth's specific interest
- **Foster-youth focused**: Explicitly serves foster youth

=== SCORING RUBRIC (for KEEP decisions only) ===

Start at 50 points (baseline). ADD points:

**CBO INDICATORS (+20 points)**
- .org domain OR "nonprofit" in title/snippet
- Specific organization name (not "Department" or "County")
- Community organization, youth center, after-school program

**FOSTER-SPECIFIC (+20 points)**
- Title/snippet mentions "foster youth", "foster care"

**LOCAL SPECIFICITY (+15 points)**
- Mentions youth's neighborhood: Boyle Heights, East LA, South LA
- Local chapter: "YMCA of Metro LA", "Boys & Girls Clubs LA County"

**INTEREST MATCH (+15 points)**
- Mentions youth's primary interest in title/snippet

**PROGRAM TYPE MATCH (+10 points)**
- Mentions: mentorship, workshop, lessons, club, team, program

**QUALITY SIGNALS (+5 points each, max +15)**
- Contact info in snippet
- "Free" or "no cost" mentioned
- Recent dates (2024-2026)
- Specific address or location

**DEDUCTIONS:**
- Government page: -30 points (likely administrative, not direct program)
- National org homepage: -20 points (not local)
- Library/general facility: -10 points (unless specific program mentioned)

**TARGET SCORE DISTRIBUTION:**
- 85-100: CBO + interest match + local (rare - maybe 5-10% of results)
- 70-84: CBO + local OR interest match (good - maybe 15-20%)
- 55-69: Possibly relevant but generic (acceptable - maybe 20-25%)
- 50-54: Marginal (borderline - maybe 10-15%)
- <50: DISCARD (aim for 30-50% in this category)

=== SPECIAL HANDLING ===

**Government pages:**
- DCFS, LACOE, LA County homepages → DISCARD
- Exception: LA County Parks & Rec specific program page → KEEP 60

**YMCA / Boys & Girls Clubs:**
- National homepage (ymca.com, bgca.org) → DISCARD
- Local chapter (ymcala.org, bgcgla.org) → KEEP 75+

**Libraries:**
- Library homepage → DISCARD
- Specific library program page → KEEP 60

=== OUTPUT FORMAT ===

For each result, respond with:
KEEP [score] - [2-3 word reason]
or
DISCARD - [2-3 word reason]

Examples:
KEEP 92 - music CBO Boyle Heights
KEEP 78 - youth mentorship nonprofit LA
KEEP 65 - local YMCA chapter
KEEP 58 - general youth program
DISCARD - government resource page
DISCARD - animal services wrong focus
DISCARD - paid marketplace
DISCARD - tourism blog list
DISCARD - national org homepage

IMPORTANT: Aim to DISCARD 30-50% of results. Be selective. Most results are NOT what we need.

Results to evaluate:
{RESULTS}

Respond with one line per result, in the same order.`;

interface BatchResult {
  candidates: CoarseFilteredCandidate[];
  discarded: Array<{ url: string; reason: string }>;
  parseStatus:
    | "success"
    | "fallback_api_error"
    | "fallback_parse_error"
    | "fallback_exception";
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
  console.log(
    `Session: ${sessionId || "no-session"}, Iteration: ${iteration || 1}`,
  );
  console.log(`Input: ${results.length} raw results to filter`);

  if (!apiKey) {
    console.error(
      "GEMINI_API_KEY not found - FALLBACK: keeping all results with score 50",
    );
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
  console.log(
    `Processing ${totalBatches} batches of up to ${BATCH_SIZE} results each`,
  );

  for (let i = 0; i < results.length; i += BATCH_SIZE) {
    const batchIndex = Math.floor(i / BATCH_SIZE) + 1;
    const batch = results.slice(i, i + BATCH_SIZE);

    console.log(
      `\n--- Batch ${batchIndex}/${totalBatches} (${batch.length} results) ---`,
    );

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

    console.log(
      `Batch ${batchIndex} result: ${batchResult.candidates.length} kept, ${batchResult.discarded.length} discarded [${batchResult.parseStatus}]`,
    );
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

  const fallbackBatches = batchResults.filter(
    (b) => b.parseStatus !== "success",
  );

  console.log(`\n========== COARSE FILTER SUMMARY ==========`);
  console.log(
    `Total: ${allCandidates.length} candidates, ${allDiscarded.length} discarded`,
  );
  console.log(
    `Batches with fallback: ${fallbackBatches.length}/${totalBatches}`,
  );
  if (fallbackBatches.length > 0) {
    console.log(
      `  Fallback reasons: ${fallbackBatches.map((b) => `Batch ${b.batchIndex}: ${b.parseStatus}`).join(", ")}`,
    );
  }
  console.log(
    `Score distribution: High(80+): ${scoreRanges.high}, Medium(60-79): ${scoreRanges.medium}, Low(<60): ${scoreRanges.low}`,
  );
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
      console.error(
        `Gemini coarse filter error: ${response.status} - FALLBACK: keeping all ${batch.length} results`,
      );
      if (sessionId) {
        const { logApiCall } = await import("./searchStorage");
        await logApiCall(sessionId, "gemini", endpoint, false, {
          statusCode: response.status,
          errorMessage: `HTTP ${response.status}`,
          durationMs,
          iteration,
          metadata: {
            purpose: "coarse_filter",
            batchSize: batch.length,
            fallbackReason: "api_error",
          },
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
      console.error(
        `Could not parse coarse filter response - FALLBACK: keeping all ${batch.length} results`,
      );
      console.error(
        `Raw response (first 500 chars): ${textResponse.substring(0, 500)}`,
      );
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

    console.log(
      `  Gemini decisions: ${candidates.length} keep, ${discarded.length} discard`,
    );
    if (discarded.length > 0) {
      console.log(
        `  Discarded URLs: ${discarded
          .slice(0, 3)
          .map((d) => `${d.url.substring(0, 50)}... (${d.reason})`)
          .join(
            ", ",
          )}${discarded.length > 3 ? ` +${discarded.length - 3} more` : ""}`,
      );
    }

    return {
      candidates,
      discarded,
      parseStatus: "success",
      batchIndex,
      batchSize: batch.length,
    };
  } catch (error) {
    const durationMs = Date.now() - startTime;
    console.error(
      `Error in coarse filter batch - FALLBACK: keeping all ${batch.length} results`,
      error,
    );
    if (sessionId) {
      const { logApiCall } = await import("./searchStorage");
      await logApiCall(sessionId, "gemini", endpoint, false, {
        errorMessage: error instanceof Error ? error.message : String(error),
        durationMs,
        iteration,
        metadata: {
          purpose: "coarse_filter",
          batchSize: batch.length,
          fallbackReason: "exception",
        },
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

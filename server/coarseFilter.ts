import type { 
  SearchResult, 
  CoarseFilteredCandidate, 
  CoarseFilterResult,
  YouthProfileInput,
  ProfileAnalysis,
  LocationContext
} from "./types";

const COARSE_FILTER_PROMPT = `PLACEHOLDER: This prompt will be provided separately.

You are filtering search results to find programs for foster youth.
Review each result and decide: KEEP or DISCARD.

KEEP if the result appears to be:
- A nonprofit organization page (.org, known orgs)
- A government program page (.gov, county sites)
- A program/application page for youth
- Age-appropriate based on title/snippet
- Location-relevant or offers online/virtual options
- Free or scholarship-based programs

DISCARD if the result appears to be:
- A news article ABOUT programs (not the program itself)
- A listicle ("Top 10 programs...", "Best programs...")
- A commercial/paid service (tutoring companies, for-profit camps)
- Clearly wrong age group (early childhood, seniors, adult-only)
- Clearly wrong location with no virtual option
- A PDF document or downloadable file
- A social media post
- An event that has clearly passed

For each result, respond with:
- decision: "keep" or "discard"
- reason: brief explanation
- score: 1-100 confidence this is a real, relevant program (only for "keep")
- category: why it passed - "foster-specific", "interest-match", "known-org", "government", "location-match" (only for "keep")`;

export async function coarseFilterResults(
  results: SearchResult[],
  input: YouthProfileInput,
  analysis: ProfileAnalysis,
  location: LocationContext
): Promise<CoarseFilterResult> {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    console.error("GEMINI_API_KEY not found");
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

  for (let i = 0; i < results.length; i += BATCH_SIZE) {
    const batch = results.slice(i, i + BATCH_SIZE);
    const batchResult = await filterBatch(batch, input, analysis, location, apiKey);
    
    allCandidates.push(...batchResult.candidates);
    allDiscarded.push(...batchResult.discarded);
  }

  allCandidates.sort((a, b) => b.coarseScore - a.coarseScore);

  const diagnosis = generateDiagnosis(allCandidates, allDiscarded);

  console.log(`Coarse filter: ${allCandidates.length} candidates, ${allDiscarded.length} discarded`);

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
  apiKey: string
): Promise<{ candidates: CoarseFilteredCandidate[]; discarded: Array<{ url: string; reason: string }> }> {
  const resultsText = batch
    .map((r, i) => `[${i + 1}] Title: ${r.title}\n    URL: ${r.url}\n    Snippet: ${r.snippet}`)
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

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1alpha/models/gemini-3-flash-preview:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 2048,
          },
        }),
      }
    );

    if (!response.ok) {
      console.error(`Gemini coarse filter error: ${response.status}`);
      return {
        candidates: batch.map(r => ({
          url: r.url,
          title: r.title,
          snippet: r.snippet,
          coarseScore: 50,
          dominated: "interest-match",
        })),
        discarded: [],
      };
    }

    const data = await response.json();
    const textResponse = data.candidates?.[0]?.content?.parts?.[0]?.text || "";

    const jsonMatch = textResponse.match(/\[[\s\S]*\]/);
    if (!jsonMatch) {
      console.error("Could not parse coarse filter response");
      return {
        candidates: batch.map(r => ({
          url: r.url,
          title: r.title,
          snippet: r.snippet,
          coarseScore: 50,
          dominated: "interest-match",
        })),
        discarded: [],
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

    return { candidates, discarded };
  } catch (error) {
    console.error("Error in coarse filter batch:", error);
    return {
      candidates: batch.map(r => ({
        url: r.url,
        title: r.title,
        snippet: r.snippet,
        coarseScore: 50,
        dominated: "interest-match",
      })),
      discarded: [],
    };
  }
}

function generateDiagnosis(
  candidates: CoarseFilteredCandidate[],
  discarded: Array<{ url: string; reason: string }>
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
  if (r.includes("paid") || r.includes("commercial") || r.includes("for-profit")) {
    return "paid services";
  }
  if (r.includes("age") || r.includes("adult") || r.includes("senior") || r.includes("child")) {
    return "wrong age group";
  }
  if (r.includes("location") || r.includes("wrong state") || r.includes("different city")) {
    return "wrong location";
  }
  if (r.includes("pdf") || r.includes("download") || r.includes("document")) {
    return "documents/PDFs";
  }
  if (r.includes("social media") || r.includes("facebook") || r.includes("instagram")) {
    return "social media posts";
  }
  if (r.includes("past") || r.includes("expired") || r.includes("ended")) {
    return "past events";
  }
  
  return "not relevant";
}

export function prioritizeCandidates(
  candidates: CoarseFilteredCandidate[]
): CoarseFilteredCandidate[] {
  return candidates.sort((a, b) => {
    if (a.dominated === "foster-specific" && b.dominated !== "foster-specific") return -1;
    if (b.dominated === "foster-specific" && a.dominated !== "foster-specific") return 1;
    
    if (a.dominated === "government" && b.dominated !== "government") return -1;
    if (b.dominated === "government" && a.dominated !== "government") return 1;
    
    if (a.dominated === "known-org" && b.dominated !== "known-org") return -1;
    if (b.dominated === "known-org" && a.dominated !== "known-org") return 1;
    
    return b.coarseScore - a.coarseScore;
  });
}

export function getTopCandidates(
  candidates: CoarseFilteredCandidate[],
  maxCount: number = 15
): CoarseFilteredCandidate[] {
  const prioritized = prioritizeCandidates(candidates);
  return prioritized.slice(0, maxCount);
}

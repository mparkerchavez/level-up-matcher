import type {
  YouthProfileInput,
  ProfileAnalysis,
  LocationContext,
  GeneratedQueries,
} from "./types";
import { getPrimaryInterest, isOnlineAcceptable } from "./profileAnalyzer";
import { saveGeneratedQueries } from "./searchStorage";

// ============================================
// TEMPLATE QUERY BUILDER
// ============================================

export function buildTemplateQueries(
  input: YouthProfileInput,
  analysis: ProfileAnalysis,
  location: LocationContext,
): string[] {
  const queries: string[] = [];
  const primaryInterest = getPrimaryInterest(analysis);
  const { neighborhood, city, county, state } = location;

  // Foster-specific queries (always include)
  queries.push(`foster youth programs ${county} county`);
  queries.push(`foster care resources ${neighborhood} ${city}`);
  queries.push(`foster youth services ${city} ${state}`);

  // Interest + location queries
  queries.push(`free ${primaryInterest} programs for teens ${neighborhood}`);
  queries.push(`free ${primaryInterest} programs youth ${city}`);

  // Age-appropriate query
  const ageRange = getAgeRange(input.age);
  queries.push(`free ${primaryInterest} programs ${ageRange}`);

  // Gender-specific query (if specified)
  if (input.gender && input.gender !== "Not specified") {
    const genderTerm = getGenderSearchTerm(input.gender);
    if (genderTerm) {
      queries.push(`programs for ${genderTerm} ${city} free`);
    }
  }

  // Ethnicity-specific queries (if specified)
  if (input.ethnicity && input.ethnicity !== "Not specified") {
    const ethnicityTerm = getEthnicitySearchTerm(input.ethnicity);
    if (ethnicityTerm) {
      queries.push(`${ethnicityTerm} youth programs ${city}`);
      queries.push(`${ethnicityTerm} ${primaryInterest} programs youth`);
    }
  }

  // National org queries
  queries.push(`YMCA youth programs ${neighborhood} ${city}`);
  queries.push(`Boys and Girls Club ${city}`);

  // Format-specific query (if online is preferred/acceptable)
  if (isOnlineAcceptable(analysis)) {
    queries.push(`free online ${primaryInterest} programs for teens`);
  }

  return queries;
}

function getAgeRange(age: number): string {
  if (age <= 13) return "ages 10-14";
  if (age <= 15) return "ages 13-17";
  if (age <= 17) return "ages 14-18";
  if (age <= 19) return "ages 16-21";
  return "ages 18-24";
}

function getGenderSearchTerm(gender: string): string | null {
  const g = gender.toLowerCase();
  if (g.includes("female") || g.includes("woman") || g.includes("girl")) {
    return "young women";
  }
  if (g.includes("male") || g.includes("man") || g.includes("boy")) {
    return "young men";
  }
  return null;
}

function getEthnicitySearchTerm(ethnicity: string): string | null {
  const e = ethnicity.toLowerCase();

  if (e.includes("hispanic") || e.includes("latino") || e.includes("latina")) {
    return "Latino";
  }
  if (e.includes("black") || e.includes("african american")) {
    return "Black";
  }
  if (e.includes("asian") || e.includes("pacific islander")) {
    return "Asian";
  }
  if (
    e.includes("native") ||
    e.includes("indigenous") ||
    e.includes("american indian")
  ) {
    return "Native American";
  }
  return null;
}

// ============================================
// AI QUERY GENERATOR
// ============================================

const AI_QUERY_PROMPT = `You are generating Google search queries to find FREE, COMMUNITY-BASED ORGANIZATION (CBO) programs for foster youth.

GOAL: Find nonprofit organizations, youth development centers, and community programs - NOT government resource pages, administrative sites, or national org homepages.

=== GOLD STANDARD ORGANIZATIONS ===

Examples of what we're looking for:
- Peace4Kids (peace4kids.org) - Youth mentorship nonprofit
- Seen & Heard (seenandheard.org) - Foster youth support CBO
- 826LA - Writing/tutoring nonprofit
- Para Los Niños - Latino youth development
- Homeboy Industries - Youth workforce development
- WriteGirl - Creative writing mentorship for girls

These are LOCAL nonprofits with SPECIFIC PROGRAMS, not government agencies or national organizations.

=== QUERY STRATEGY ===

Your job is to generate 3-6 word queries that will find organizations like the gold standards above.

PRIORITIZE:
1. **CBO-specific queries** - Include "nonprofit", "community", "organization"
2. **Program-specific queries** - Include "mentorship", "program", "workshop", "lessons"
3. **Interest-specific queries** - Match the youth's actual interest
4. **Location-specific queries** - Use neighborhood or city, not just "Los Angeles"

AVOID:
- Generic queries that return government sites
- Queries with just "programs" (too generic, returns resource pages)
- Queries without "free" or "nonprofit" (returns paid services)

=== QUERY RULES ===

LENGTH: Each query MUST be exactly 3-6 words.

VOCABULARY: Use these program-type words that surface CBOs:
- nonprofit, community, organization, center, collective
- mentorship, program, workshop, lessons, club, team
- youth development, after-school, enrichment

DO NOT USE: "services", "resources", "department" (returns government pages)

=== QUERY TEMPLATES TO GENERATE ===

Generate queries following these patterns:

**Pattern 1: Interest + CBO + Location** (2 queries)
- "[interest] nonprofit youth [neighborhood/city]"
- "community [interest] program [neighborhood]"

Examples:
- "music nonprofit youth East LA"
- "community guitar program Boyle Heights"

**Pattern 2: Interest + Program Type** (1-2 queries)
- "[interest] mentorship program [city]"
- "free [interest] workshop teens [city]"

Examples:
- "singing mentorship program LA"
- "free guitar workshop teens LA"

**Pattern 3: Adjacent Interests** (1-2 queries only if profile is SPARSE)
- "[related interest] youth program [city]"

Examples:
- "performing arts youth program LA"
- "songwriting workshop teens LA"

=== LOCATION HANDLING ===

- IN-PERSON preference: ALWAYS include city or neighborhood
- ONLINE preference: Omit location OR add "California" (not "online")
- Use specific neighborhoods when available: "Boyle Heights", "East LA", "South LA"

=== QUERY COUNT ===

Based on profile completeness:
- SPARSE profile: Generate exactly 6 queries
- MODERATE profile: Generate exactly 4 queries  
- DETAILED profile: Generate exactly 3 queries

=== AVOIDING TEMPLATE DUPLICATES ===

The template queries already search for:
- "foster youth programs [location]"
- "free [primary interest] programs teens [location]"
- "[ethnicity] youth programs [city]"
- "YMCA youth programs" and "Boys and Girls Club"

DO NOT generate queries that are too similar. Instead, use:
- "nonprofit" instead of "programs"
- "community organization" instead of "programs"
- "mentorship" or "workshop" instead of "programs"
- Specific program types from the bio

=== OUTPUT FORMAT ===

Respond with ONLY a valid JSON array of strings:
["query one here", "query two here", "query three here"]

CRITICAL CHECKS before outputting each query:
1. Is it 3-6 words? (count them)
2. Does it include "nonprofit", "community", "mentorship", or similar CBO indicators?
3. Does it include the youth's interest or adjacent interest?
4. Does it include location (if in-person preference)?
5. Is it different enough from template queries?

Do NOT generate queries that duplicate these existing template queries:
{TEMPLATE_QUERIES}`;

export async function generateAIQueries(
  input: YouthProfileInput,
  analysis: ProfileAnalysis,
  location: LocationContext,
  templateQueries: string[],
  sessionId?: string,
): Promise<string[]> {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    console.error("GEMINI_API_KEY not found");
    return getDefaultAIQueries(analysis, location);
  }

  const prompt = buildAIQueryPrompt(input, analysis, location, templateQueries);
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
          temperature: 0.5,
          maxOutputTokens: 1024,
        },
      }),
    });

    const durationMs = Date.now() - startTime;

    if (!response.ok) {
      console.error(`Gemini query generation error: ${response.status}`);
      if (sessionId) {
        const { logApiCall } = await import("./searchStorage");
        await logApiCall(sessionId, "gemini", endpoint, false, {
          statusCode: response.status,
          errorMessage: `HTTP ${response.status}`,
          durationMs,
          metadata: { purpose: "query_generation" },
        });
      }
      return getDefaultAIQueries(analysis, location);
    }

    const data = await response.json();
    const textResponse = data.candidates?.[0]?.content?.parts?.[0]?.text || "";

    if (sessionId) {
      const { logApiCall } = await import("./searchStorage");
      await logApiCall(sessionId, "gemini", endpoint, true, {
        statusCode: response.status,
        durationMs,
        metadata: { purpose: "query_generation" },
      });
    }

    const jsonMatch = textResponse.match(/\[[\s\S]*\]/);
    if (!jsonMatch) {
      console.error("Could not parse AI query response:", textResponse);
      return getDefaultAIQueries(analysis, location);
    }

    const queries = JSON.parse(jsonMatch[0]);

    if (!Array.isArray(queries)) {
      return getDefaultAIQueries(analysis, location);
    }

    return deduplicateQueries(queries, templateQueries);
  } catch (error) {
    const durationMs = Date.now() - startTime;
    console.error("Error generating AI queries:", error);
    if (sessionId) {
      const { logApiCall } = await import("./searchStorage");
      await logApiCall(sessionId, "gemini", endpoint, false, {
        errorMessage: error instanceof Error ? error.message : String(error),
        durationMs,
        metadata: { purpose: "query_generation" },
      });
    }
    return getDefaultAIQueries(analysis, location);
  }
}

function buildAIQueryPrompt(
  input: YouthProfileInput,
  analysis: ProfileAnalysis,
  location: LocationContext,
  templateQueries: string[],
): string {
  const targetCount = getTargetAIQueryCount(analysis.profileCompleteness);

  return `${AI_QUERY_PROMPT.replace("{TEMPLATE_QUERIES}", templateQueries.join("\n"))}

Youth Profile:
- Age: ${input.age}
- Location: ${location.neighborhood}, ${location.city} (ZIP: ${input.zip})
- Adjacent neighborhoods: ${location.adjacentNeighborhoods.join(", ") || "None"}
- Ethnicity: ${input.ethnicity}
- Gender: ${input.gender}
- Bio: "${input.bio}"

Profile Analysis:
- Interests: ${analysis.combined.searchInterests.join(", ")}
- Format preference: ${analysis.combined.formatPreference}
- Program types: ${analysis.combined.programTypes.join(", ")}
- Goals: ${analysis.combined.goals.join(", ")}
- Profile completeness: ${analysis.profileCompleteness}

Generate exactly ${targetCount} search queries. Respond with ONLY a JSON array of strings.`;
}

function getTargetAIQueryCount(completeness: string): number {
  switch (completeness) {
    case "sparse":
      return 6;
    case "moderate":
      return 4;
    case "detailed":
      return 3;
    default:
      return 4;
  }
}

function getDefaultAIQueries(
  analysis: ProfileAnalysis,
  location: LocationContext,
): string[] {
  const queries: string[] = [];
  const { city } = location;

  const interests = analysis.combined.searchInterests.slice(1, 3);
  for (const interest of interests) {
    queries.push(`free ${interest} programs teens ${city}`);
  }

  if (analysis.combined.goals.length > 0) {
    queries.push(`youth ${analysis.combined.goals[0]} programs ${city}`);
  }

  queries.push(`foster youth mentorship ${city}`);

  return queries;
}

// ============================================
// DEDUPLICATION
// ============================================

function deduplicateQueries(
  aiQueries: string[],
  templateQueries: string[],
): string[] {
  const templateLower = templateQueries.map((q) => normalizeQuery(q));

  return aiQueries.filter((query) => {
    const normalized = normalizeQuery(query);

    for (const template of templateLower) {
      if (normalized === template) return false;
      if (similarityScore(normalized, template) > 0.8) return false;
    }

    return true;
  });
}

function normalizeQuery(query: string): string {
  return query
    .toLowerCase()
    .replace(/[^\w\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function similarityScore(a: string, b: string): number {
  const wordsA = a.split(" ");
  const wordsB = new Set(b.split(" "));

  const intersection = wordsA.filter((w) => wordsB.has(w)).length;
  const uniqueWords = new Set(wordsA.concat(Array.from(wordsB)));

  return intersection / uniqueWords.size;
}

// ============================================
// MAIN EXPORT
// ============================================

export async function generateAllQueries(
  input: YouthProfileInput,
  analysis: ProfileAnalysis,
  location: LocationContext,
  sessionId?: string,
): Promise<GeneratedQueries> {
  const templateQueries = buildTemplateQueries(input, analysis, location);
  console.log(`Generated ${templateQueries.length} template queries`);

  const aiQueries = await generateAIQueries(
    input,
    analysis,
    location,
    templateQueries,
    sessionId,
  );
  console.log(`Generated ${aiQueries.length} AI queries`);

  if (sessionId) {
    const queriesToSave = [
      ...templateQueries.map((q) => ({
        sessionId,
        queryText: q,
        queryType: "template",
        iteration: 1,
        resultsCount: null,
      })),
      ...aiQueries.map((q) => ({
        sessionId,
        queryText: q,
        queryType: "ai-generated",
        iteration: 1,
        resultsCount: null,
      })),
    ];
    await saveGeneratedQueries(queriesToSave);
  }

  return {
    templateQueries,
    aiGeneratedQueries: aiQueries,
    totalQueries: templateQueries.length + aiQueries.length,
  };
}

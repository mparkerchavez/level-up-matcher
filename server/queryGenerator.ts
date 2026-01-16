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
  const allInterests = analysis.combined.searchInterests;
  const { neighborhood, city, county } = location;
  const ageRange = getAgeRange(input.age);

  // ===== INTEREST-BASED QUERIES (distributed evenly) =====
  // Generate 2-3 queries per interest, using varied templates
  
  const interestQueryTemplates = [
    (interest: string) => `${interest} nonprofit youth ${city}`,
    (interest: string) => `${interest} program ${ageRange} ${city} free`,
    (interest: string) => `free ${interest} classes youth ${neighborhood}`,
  ];

  // Determine queries per interest based on total interest count
  // Goal: ~15-20 total interest-based queries, distributed evenly
  const queriesPerInterest = allInterests.length <= 3 ? 3 : 
                             allInterests.length <= 5 ? 2 : 
                             Math.max(1, Math.floor(15 / allInterests.length));

  console.log(`Generating ${queriesPerInterest} queries per interest for ${allInterests.length} interests`);

  for (const interest of allInterests) {
    const templatesToUse = interestQueryTemplates.slice(0, queriesPerInterest);
    for (const template of templatesToUse) {
      queries.push(template(interest));
    }
  }

  // ===== KNOWN GOOD ORGANIZATIONS =====
  // These orgs serve LA County youth - search with primary interest for relevance
  const primaryInterest = getPrimaryInterest(analysis);
  queries.push(`YMCA ${primaryInterest} youth ${neighborhood}`);
  queries.push(`Boys Girls Club ${city} programs`);

  // ===== FOSTER-SPECIFIC CBOs (not government) =====
  queries.push(`foster youth nonprofit programs ${city}`);
  queries.push(`foster youth organization ${county} county`);

  // ===== DEMOGRAPHIC-SPECIFIC (if specified) =====
  if (input.gender && input.gender !== "Not specified") {
    const genderTerm = getGenderSearchTerm(input.gender);
    if (genderTerm) {
      queries.push(`${primaryInterest} programs ${genderTerm} ${city}`);
    }
  }

  if (input.ethnicity && input.ethnicity !== "Not specified") {
    const ethnicityTerm = getEthnicitySearchTerm(input.ethnicity);
    if (ethnicityTerm) {
      queries.push(`${ethnicityTerm} youth ${primaryInterest} ${city}`);
    }
  }

  // ===== FORMAT-SPECIFIC =====
  if (isOnlineAcceptable(analysis)) {
    queries.push(`online ${primaryInterest} program teens free`);
  }

  // Log distribution for debugging
  console.log(`Template queries generated: ${queries.length} total`);
  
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

const AI_QUERY_PROMPT = `You are generating Google search queries to find free programs for foster youth.

TASK: Generate search queries that COMPLEMENT the template queries (not duplicate them). Focus on specific program types, adjacent interests, and goal-oriented searches.

=== QUERY RULES ===

LENGTH: Each query MUST be exactly 3-6 words. Count the words before including each query.

GOOD EXAMPLES (3-6 words):
- "guitar lessons teens Los Angeles" (5 words) ✓
- "youth esports league Inglewood" (4 words) ✓
- "coding bootcamp teens free" (4 words) ✓
- "automotive apprenticeship youth LA" (4 words) ✓
- "teen choir Los Angeles" (4 words) ✓
- "robotics club high school" (4 words) ✓

BAD EXAMPLES (too long):
- "free guitar and music theory classes for teens Los Angeles" (10 words) ✗
- "youth music mentorship programs for performance confidence" (7 words) ✗
- "technology mentorship programs for youth Los Angeles" (7 words) ✗

HOW TO SHORTEN:
- Remove "for" — "programs for youth" → "youth programs"
- Remove "and" — "guitar and music" → pick one: "guitar lessons" OR "music theory class"
- Remove "free" — templates already include it
- Abbreviate — "Los Angeles" → "LA" if needed to fit
- One concept per query — don't combine "guitar + music theory + performance confidence"

VOCABULARY: Vary program-type words to surface different results:
- Types: lessons, class, workshop, club, team, camp, bootcamp, apprenticeship, internship, mentorship, academy, league
- Each word finds different programs — "guitar lessons" ≠ "music program"

DO NOT DUPLICATE: The template queries already search for:
- "foster youth programs [location]"
- "[interest] nonprofit youth [city]" for EACH interest
- "[interest] program [age range] [city] free" for EACH interest
- "free [interest] classes youth [neighborhood]" for EACH interest
- "[ethnicity] youth programs [city]"
- "YMCA youth programs" and "Boys and Girls Club"

YOUR QUERIES SHOULD FOCUS ON:
- Adjacent interests not explicitly stated (if youth likes "track," also search "cross country," "running club")
- Specific program types from the bio (if they mention "team" or "lessons" or "mentorship")
- Goal-oriented searches (if they mention career, college, confidence, etc.)

YOUR QUERIES SHOULD ADD:
1. PROGRAM TYPE SPECIFICITY — Use specific program words from the bio
   - Bio says "apprenticeship" → search "automotive apprenticeship youth [city]"
   - Bio says "team to join" → search "youth track team [city]"
   - Bio says "lessons" → search "guitar lessons teens free"
   - Bio says "workshop" → search "poetry workshop youth [city]"

2. ADJACENT INTERESTS — Related interests the youth might enjoy (moderate expansion)
   - Coding → game development, robotics, web design
   - Track and field → cross country, fitness, sports nutrition
   - Automotive → welding, construction trades, maker spaces
   - Creative writing → spoken word, journalism, theater
   - Music → choir, songwriting, performing arts
   - Art → animation, graphic design, digital art
   - Video games → esports, game design, coding

3. GOAL-ORIENTED — Only if goals are explicitly stated in bio
   - "career path" → search "[interest] career program youth"
   - "build confidence" → search "youth leadership program [city]"
   - "connect with peers" → search "teen social [interest] club"
   - "college prep" → search "college prep program teens free"

=== LOCATION HANDLING ===

- IN-PERSON preference: Include city or neighborhood in query
- ONLINE preference: Omit location OR add "online" to query
- HYBRID/FLEXIBLE: Mix of both — some with location, some without

=== QUERY COUNT ===

Based on profile completeness:
- SPARSE profile: Generate exactly 6 queries (templates have little to work with, you must fill gaps)
- MODERATE profile: Generate exactly 4 queries
- DETAILED profile: Generate exactly 3 queries

For SPARSE profiles specifically:
- Translate vague interests into searchable terms:
  - "hanging out with friends" → social programs, recreation centers, teen clubs
  - "video games" → esports, gaming, game design, coding
  - "sports" → specific sports like basketball, soccer, or general athletics
  - "art" → drawing, painting, digital art, animation
  - "music" → specific instruments, choir, band
- Generate MORE adjacent interest queries since primary interest is vague
- Include both interest-based AND social/recreational queries

=== TRANSLATING VAGUE INTERESTS ===

Do NOT use vague phrases verbatim in queries. Translate them:

BAD: "hanging out with friends programs" ✗
GOOD: "teen recreation center Inglewood" ✓
GOOD: "youth social club LA" ✓

BAD: "doing stuff with computers programs" ✗
GOOD: "coding class teens free" ✓
GOOD: "tech workshop youth LA" ✓

=== OUTPUT FORMAT ===

Respond with ONLY a valid JSON array of strings:
["query one here", "query two here", "query three here"]

IMPORTANT:
- No explanations, just the JSON array
- Each query must be 3-6 words
- No quotes around phrases within queries
- Do not include "free" in every query (templates cover this)
- Do not repeat the same query with minor word variations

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

  // Log interest distribution for debugging
  const interestCoverage: Record<string, number> = {};
  const allQueries = [...templateQueries, ...aiQueries];
  for (const interest of analysis.combined.searchInterests) {
    const interestLower = interest.toLowerCase();
    interestCoverage[interest] = allQueries.filter(q => 
      q.toLowerCase().includes(interestLower)
    ).length;
  }
  console.log(`Interest coverage: ${JSON.stringify(interestCoverage)}`);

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

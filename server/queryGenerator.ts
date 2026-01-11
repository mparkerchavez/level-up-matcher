import type { 
  YouthProfileInput, 
  ProfileAnalysis, 
  LocationContext, 
  GeneratedQueries 
} from "./types";
import { getPrimaryInterest, isOnlineAcceptable } from "./profileAnalyzer";

// ============================================
// TEMPLATE QUERY BUILDER
// ============================================

export function buildTemplateQueries(
  input: YouthProfileInput,
  analysis: ProfileAnalysis,
  location: LocationContext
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
  if (e.includes("native") || e.includes("indigenous") || e.includes("american indian")) {
    return "Native American";
  }
  return null;
}

// ============================================
// AI QUERY GENERATOR
// ============================================

const AI_QUERY_PROMPT = `PLACEHOLDER: This prompt will be provided separately.

Generate additional search queries to find free programs for this foster youth.
Focus on:
- Secondary interests not covered by template queries
- Goal-specific programs (career, education, skill-building)
- Program type specific searches (apprenticeship, workshop, mentorship, club, team)
- Mentor-type searches if mentor needs are specified
- Adjacent neighborhood searches if location is important

Do NOT generate queries that duplicate these existing template queries:
{TEMPLATE_QUERIES}

Return a JSON array of search query strings. Number of queries:
- Sparse profile: generate 5-6 queries
- Moderate profile: generate 3-4 queries
- Detailed profile: generate 2-3 queries`;

export async function generateAIQueries(
  input: YouthProfileInput,
  analysis: ProfileAnalysis,
  location: LocationContext,
  templateQueries: string[]
): Promise<string[]> {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    console.error("GEMINI_API_KEY not found");
    return getDefaultAIQueries(analysis, location);
  }

  const prompt = buildAIQueryPrompt(input, analysis, location, templateQueries);

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1alpha/models/gemini-3-flash-preview:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.5,
            maxOutputTokens: 1024,
          },
        }),
      }
    );

    if (!response.ok) {
      console.error(`Gemini query generation error: ${response.status}`);
      return getDefaultAIQueries(analysis, location);
    }

    const data = await response.json();
    const textResponse = data.candidates?.[0]?.content?.parts?.[0]?.text || "";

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
    console.error("Error generating AI queries:", error);
    return getDefaultAIQueries(analysis, location);
  }
}

function buildAIQueryPrompt(
  input: YouthProfileInput,
  analysis: ProfileAnalysis,
  location: LocationContext,
  templateQueries: string[]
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
    case "sparse": return 6;
    case "moderate": return 4;
    case "detailed": return 3;
    default: return 4;
  }
}

function getDefaultAIQueries(
  analysis: ProfileAnalysis,
  location: LocationContext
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

function deduplicateQueries(aiQueries: string[], templateQueries: string[]): string[] {
  const templateLower = templateQueries.map(q => normalizeQuery(q));
  
  return aiQueries.filter(query => {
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
  
  const intersection = wordsA.filter(w => wordsB.has(w)).length;
  const uniqueWords = new Set(wordsA.concat(Array.from(wordsB)));
  
  return intersection / uniqueWords.size;
}

// ============================================
// MAIN EXPORT
// ============================================

export async function generateAllQueries(
  input: YouthProfileInput,
  analysis: ProfileAnalysis,
  location: LocationContext
): Promise<GeneratedQueries> {
  const templateQueries = buildTemplateQueries(input, analysis, location);
  console.log(`Generated ${templateQueries.length} template queries`);

  const aiQueries = await generateAIQueries(input, analysis, location, templateQueries);
  console.log(`Generated ${aiQueries.length} AI queries`);

  return {
    templateQueries,
    aiGeneratedQueries: aiQueries,
    totalQueries: templateQueries.length + aiQueries.length,
  };
}

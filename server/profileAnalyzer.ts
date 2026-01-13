import type { YouthProfileInput, ProfileAnalysis } from "./types";

const PROFILE_ANALYSIS_PROMPT = `You are analyzing a foster youth's profile to extract structured information for program matching.

TASK: Extract what is EXPLICITLY stated versus what can be REASONABLY INFERRED, then classify profile completeness.

=== EXTRACTION RULES ===

EXPLICIT (only what the bio clearly states):
- interests: Activities, hobbies, or subjects directly mentioned (e.g., "coding", "track and field", "drawing")
- formatPreference: Only if explicitly stated. Look for phrases like:
  - "in-person" / "local" / "needs to be nearby" → "in-person"
  - "online" / "virtual" / "remote" / "flexible schedule" → "online"  
  - "hybrid" / "mix of both" → "hybrid"
  - If not mentioned → null
- goals: Specific outcomes mentioned (e.g., "turn tech skills into career", "build confidence", "join a team")
- mentorNeeds: Specific mentor traits requested (e.g., "background in engineering", "positive and encouraging", "consistent presence")

INFERRED (reasonable assumptions based on what's stated):
- interests: Related interests not explicitly stated (e.g., if they like "coding", infer "technology", "problem-solving")
- formatPreference: Default to "flexible" unless bio suggests otherwise. Consider:
  - Mentions of social anxiety, shyness → may prefer smaller groups but not necessarily online
  - Mentions of wanting to "connect with peers" → suggests in-person preference
  - Mentions of "self-directed" or "flexible schedule" → may prefer online/hybrid
- programTypes: What kind of programs fit (e.g., "workshop", "team", "apprenticeship", "club", "mentorship", "lessons")
- goals: Implied goals (e.g., interest in automotive repair implies "skill-building", "career exploration")
- vibe: 2-4 word personality summary based on descriptors in bio (e.g., "creative and sensitive", "energetic team-player", "quiet problem-solver")

COMBINED (merge explicit + inferred, explicit takes priority):
- searchInterests: All interests for search queries, explicit first, then inferred. Aim for 3-6 terms.
- formatPreference: Use explicit if stated, otherwise use inferred
- programTypes: From inferred
- goals: Explicit goals first, then inferred
- vibe: From inferred

=== COMPLETENESS CLASSIFICATION ===

Evaluate these RICHNESS SIGNALS (not just word count):
1. Specific interests with context (not just "likes art" but "anime-style drawing" or "JavaScript coding")
2. Format preference explicitly stated
3. Goals explicitly stated (what they want to achieve)
4. Mentor needs explicitly stated (what kind of mentor/coach they need)
5. Personality described with detail

CLASSIFICATION RULES:
- SPARSE: Bio has 0-1 richness signals, OR only lists 1-2 generic interests with no other detail
  Examples: "Likes video games", "Interested in art. Quiet kid."
  
- MODERATE: Bio has 2 richness signals, OR has some specificity but missing key actionable info (format, goals, or mentor needs)
  Examples: "Enjoys drawing anime characters, looking for art program, shy but opens up"
  
- DETAILED: Bio has 3+ richness signals, OR provides enough specificity that program matching is straightforward
  Examples: Bios that specify interest area + format preference + goals OR mentor needs

Word count is a secondary signal:
- Under 20 words is almost always sparse
- Over 75 words with specificity is usually detailed
- But a 50-word bio with clear format, goals, and mentor needs = DETAILED
- And a 100-word bio that only describes personality without actionable info = MODERATE

=== OUTPUT FORMAT ===

Respond with ONLY a valid JSON object:
{
  "explicit": {
    "interests": [],
    "formatPreference": null,
    "goals": [],
    "mentorNeeds": null
  },
  "inferred": {
    "interests": [],
    "formatPreference": "flexible",
    "programTypes": [],
    "goals": [],
    "vibe": ""
  },
  "combined": {
    "searchInterests": [],
    "formatPreference": "",
    "programTypes": [],
    "goals": [],
    "vibe": ""
  },
  "profileCompleteness": "sparse"
}

IMPORTANT:
- For formatPreference in explicit: use exactly "in-person", "online", "hybrid", or null
- For formatPreference in inferred: use exactly "in-person", "online", "hybrid", or "flexible"
- For profileCompleteness: use exactly "sparse", "moderate", or "detailed"
- Arrays should never be null, use empty array [] if nothing found
- mentorNeeds is a string or null, not an array`;

export async function analyzeProfile(
  input: YouthProfileInput,
  sessionId?: string
): Promise<ProfileAnalysis> {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    console.error("GEMINI_API_KEY not found");
    return getDefaultProfileAnalysis(input);
  }

  const prompt = buildAnalysisPrompt(input);
  const endpoint = "https://generativelanguage.googleapis.com/v1alpha/models/gemini-3-flash-preview:generateContent";
  const startTime = Date.now();

  try {
    const response = await fetch(
      `${endpoint}?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.3,
            maxOutputTokens: 2048,
          },
        }),
      }
    );

    const durationMs = Date.now() - startTime;

    if (!response.ok) {
      console.error(`Gemini profile analysis error: ${response.status}`);
      if (sessionId) {
        const { logApiCall } = await import("./searchStorage");
        await logApiCall(sessionId, "gemini", endpoint, false, {
          statusCode: response.status,
          errorMessage: `HTTP ${response.status}`,
          durationMs,
        });
      }
      return getDefaultProfileAnalysis(input);
    }

    const data = await response.json();
    const textResponse = data.candidates?.[0]?.content?.parts?.[0]?.text || "";

    if (sessionId) {
      const { logApiCall } = await import("./searchStorage");
      await logApiCall(sessionId, "gemini", endpoint, true, {
        statusCode: response.status,
        durationMs,
        metadata: { purpose: "profile_analysis" },
      });
    }

    const jsonMatch = textResponse.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      console.error("Could not parse profile analysis response:", textResponse);
      return getDefaultProfileAnalysis(input);
    }

    const parsed = JSON.parse(jsonMatch[0]);
    return validateAndNormalizeAnalysis(parsed, input);
  } catch (error) {
    const durationMs = Date.now() - startTime;
    console.error("Error in analyzeProfile:", error);
    if (sessionId) {
      const { logApiCall } = await import("./searchStorage");
      await logApiCall(sessionId, "gemini", endpoint, false, {
        errorMessage: error instanceof Error ? error.message : String(error),
        durationMs,
      });
    }
    return getDefaultProfileAnalysis(input);
  }
}

function buildAnalysisPrompt(input: YouthProfileInput): string {
  return `${PROFILE_ANALYSIS_PROMPT}

Youth Profile to Analyze:
- Age: ${input.age}
- ZIP Code: ${input.zip}
- Ethnicity: ${input.ethnicity}
- Gender: ${input.gender}
- Bio: "${input.bio}"

Respond with ONLY a valid JSON object matching the structure above.`;
}

interface RichnessSignals {
  interestCount: number;
  hasFormatPreference: boolean;
  hasGoals: boolean;
  hasMentorNeeds: boolean;
  hasVibe: boolean;
}

function calculateCompleteness(
  bioWords: number,
  signals: RichnessSignals
): "sparse" | "moderate" | "detailed" {
  let richSignalCount = 0;
  if (signals.interestCount >= 3) richSignalCount++;
  if (signals.hasFormatPreference) richSignalCount++;
  if (signals.hasGoals) richSignalCount++;
  if (signals.hasMentorNeeds) richSignalCount++;
  if (signals.hasVibe) richSignalCount++;

  if (bioWords >= 75 || richSignalCount >= 3) {
    return "detailed";
  }
  if (bioWords < 30 || (signals.interestCount <= 2 && richSignalCount === 0)) {
    return "sparse";
  }
  return "moderate";
}

function getDefaultProfileAnalysis(input: YouthProfileInput): ProfileAnalysis {
  const bioWords = input.bio.trim().split(/\s+/).filter(w => w.length > 0).length;
  const defaultSignals: RichnessSignals = {
    interestCount: 0,
    hasFormatPreference: false,
    hasGoals: false,
    hasMentorNeeds: false,
    hasVibe: false,
  };
  const completeness = calculateCompleteness(bioWords, defaultSignals);

  return {
    explicit: {
      interests: [],
      formatPreference: null,
      goals: [],
      mentorNeeds: null,
    },
    inferred: {
      interests: [],
      formatPreference: "flexible",
      programTypes: ["mentorship", "workshop", "program"],
      goals: ["skill building", "personal growth"],
      vibe: "Unknown",
    },
    combined: {
      searchInterests: [],
      formatPreference: "flexible",
      programTypes: ["mentorship", "workshop", "program"],
      goals: ["skill building", "personal growth"],
      vibe: "Unknown",
    },
    profileCompleteness: completeness,
  };
}

function validateAndNormalizeAnalysis(
  parsed: any,
  input: YouthProfileInput
): ProfileAnalysis {
  const bioWords = input.bio.trim().split(/\s+/).filter(w => w.length > 0).length;

  const explicit = {
    interests: Array.isArray(parsed.explicit?.interests) ? parsed.explicit.interests : [],
    formatPreference: parsed.explicit?.formatPreference || null,
    goals: Array.isArray(parsed.explicit?.goals) ? parsed.explicit.goals : [],
    mentorNeeds: parsed.explicit?.mentorNeeds || null,
  };

  const inferred = {
    interests: Array.isArray(parsed.inferred?.interests) ? parsed.inferred.interests : [],
    formatPreference: (parsed.inferred?.formatPreference || "flexible") as "in-person" | "online" | "hybrid" | "flexible",
    programTypes: Array.isArray(parsed.inferred?.programTypes) ? parsed.inferred.programTypes : [],
    goals: Array.isArray(parsed.inferred?.goals) ? parsed.inferred.goals : [],
    vibe: parsed.inferred?.vibe || "Unknown",
  };

  const hasCombined = parsed.combined && 
    (Array.isArray(parsed.combined.searchInterests) || parsed.combined.formatPreference);

  const combined = hasCombined ? {
    searchInterests: Array.isArray(parsed.combined?.searchInterests) ? parsed.combined.searchInterests : [...explicit.interests, ...inferred.interests],
    formatPreference: parsed.combined?.formatPreference || explicit.formatPreference || inferred.formatPreference,
    programTypes: Array.isArray(parsed.combined?.programTypes) ? parsed.combined.programTypes : inferred.programTypes,
    goals: Array.isArray(parsed.combined?.goals) ? parsed.combined.goals : [...explicit.goals, ...inferred.goals],
    vibe: parsed.combined?.vibe || inferred.vibe,
  } : {
    searchInterests: Array.from(new Set([...explicit.interests, ...inferred.interests])),
    formatPreference: explicit.formatPreference || inferred.formatPreference,
    programTypes: inferred.programTypes,
    goals: Array.from(new Set([...explicit.goals, ...inferred.goals])),
    vibe: inferred.vibe,
  };

  const signals: RichnessSignals = {
    interestCount: explicit.interests.length,
    hasFormatPreference: explicit.formatPreference !== null,
    hasGoals: explicit.goals.length > 0,
    hasMentorNeeds: explicit.mentorNeeds !== null,
    hasVibe: inferred.vibe !== "Unknown" && inferred.vibe.length > 0,
  };
  const defaultCompleteness = calculateCompleteness(bioWords, signals);

  return {
    explicit,
    inferred,
    combined,
    profileCompleteness: parsed.profileCompleteness || defaultCompleteness,
  };
}

export function getPrimaryInterest(analysis: ProfileAnalysis): string {
  return analysis.combined.searchInterests[0] || "youth development";
}

export function isOnlineAcceptable(analysis: ProfileAnalysis): boolean {
  const format = analysis.combined.formatPreference;
  return format === "online" || format === "hybrid" || format === "flexible";
}

export function isInPersonAcceptable(analysis: ProfileAnalysis): boolean {
  const format = analysis.combined.formatPreference;
  return format === "in-person" || format === "hybrid" || format === "flexible";
}

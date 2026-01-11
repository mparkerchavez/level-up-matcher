import type { YouthProfileInput, ProfileAnalysis } from "./types";

const PROFILE_ANALYSIS_PROMPT = `PLACEHOLDER: This prompt will be provided separately.

For now, analyze the youth profile and return a JSON object with this structure:
{
  "explicit": {
    "interests": [],
    "formatPreference": null or "in-person" or "online" or "hybrid",
    "goals": [],
    "mentorNeeds": null or string
  },
  "inferred": {
    "interests": [],
    "formatPreference": "in-person" or "online" or "hybrid" or "flexible",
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
  "profileCompleteness": "sparse" or "moderate" or "detailed"
}

Rules:
- "explicit" contains ONLY what is clearly stated in the bio
- "inferred" contains reasonable assumptions based on what's stated
- "combined" merges explicit (priority) with inferred (fills gaps)
- Profile is "sparse" if bio is under 30 words OR only mentions 1-2 basic interests with no other detail
- Profile is "moderate" if bio is 30-75 words with some detail
- Profile is "detailed" if bio is 75+ words OR has 3+ of these richness signals: specific interests (3+), format preference stated, goals stated, mentor needs stated, personality described
- Consider age when inferring appropriate program types
- Consider ethnicity and gender only for finding culturally relevant programs`;

export async function analyzeProfile(
  input: YouthProfileInput
): Promise<ProfileAnalysis> {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    console.error("GEMINI_API_KEY not found");
    return getDefaultProfileAnalysis(input);
  }

  const prompt = buildAnalysisPrompt(input);

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1alpha/models/gemini-3-flash-preview:generateContent?key=${apiKey}`,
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

    if (!response.ok) {
      console.error(`Gemini profile analysis error: ${response.status}`);
      return getDefaultProfileAnalysis(input);
    }

    const data = await response.json();
    const textResponse = data.candidates?.[0]?.content?.parts?.[0]?.text || "";

    const jsonMatch = textResponse.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      console.error("Could not parse profile analysis response:", textResponse);
      return getDefaultProfileAnalysis(input);
    }

    const parsed = JSON.parse(jsonMatch[0]);
    return validateAndNormalizeAnalysis(parsed, input);
  } catch (error) {
    console.error("Error in analyzeProfile:", error);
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

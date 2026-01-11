import type {
  CoarseFilteredCandidate,
  FetchedPage,
  Program,
  YouthProfileInput,
  ProfileAnalysis,
  LocationContext,
} from "./types";
import { fetchPages, truncateContent } from "./firecrawlClient";

const DEEP_INSPECTION_PROMPT = `You are extracting detailed program information from a web page for foster youth.
Analyze the page content and extract the following information.

IMPORTANT RULES:
1. Only extract information that is ACTUALLY on the page - do not invent or assume
2. If information is not found, use null
3. For signupUrl, look for: "Apply Now" links, "Register" buttons, Google Forms, Typeform, "Sign Up" links
4. For freshness, look for: dates, "applications open", "registration closes", copyright years, "Class of 202X"
5. For ages, extract as [min, max] array if mentioned, otherwise null

Extract this information:
- programName: Official name of the program
- organization: Organization running it
- description: 2-3 sentence summary of what the program offers
- category: One of (Education, Arts, Sports, Technology, Career, Leadership, Mental Health, Housing, General Support)
- eligibility: Who can apply (age, location, other requirements)
- ages: [min, max] as numbers if age range is mentioned, otherwise null
- cost: "free", "sliding-scale", "scholarship-available", or "paid"
- format: "in-person", "online", or "hybrid"
- location: Physical address or "Online" if virtual only
- signupUrl: Direct URL to application/registration page if found on page
- signupMethod: "online-form", "email", "phone", "in-person", "contact-required", or "unknown"
- contactEmail: Program contact email if found
- contactPhone: Program contact phone if found
- nextSteps: Array of 1-3 clear action steps for youth to take
- freshnessStatus: "active", "likely-active", or "uncertain"
- freshnessEvidence: What signals indicate freshness status
- applicationDeadline: Specific deadline if mentioned
- programDates: Upcoming session/program dates if mentioned`;

export async function deepInspectCandidates(
  candidates: CoarseFilteredCandidate[],
  input: YouthProfileInput,
  analysis: ProfileAnalysis,
  location: LocationContext
): Promise<Program[]> {
  const urls = candidates.map(c => c.url);
  console.log(`Deep inspecting ${urls.length} candidates...`);
  
  const fetchedPages = await fetchPages(urls, 3, 500);

  const programs: Program[] = [];

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    const fetchedPage = fetchedPages[i];

    if (fetchedPage.status !== "success" || !fetchedPage.content) {
      console.log(`Skipping ${candidate.url} - fetch ${fetchedPage.status}`);
      continue;
    }

    try {
      const program = await extractProgramDetails(
        candidate,
        fetchedPage,
        input,
        analysis,
        location
      );

      if (program) {
        programs.push(program);
      }
    } catch (error) {
      console.error(`Error extracting program from ${candidate.url}:`, error);
    }
  }

  console.log(`Deep inspection complete: ${programs.length} programs extracted`);
  return programs;
}

async function extractProgramDetails(
  candidate: CoarseFilteredCandidate,
  fetchedPage: FetchedPage,
  input: YouthProfileInput,
  analysis: ProfileAnalysis,
  location: LocationContext
): Promise<Program | null> {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    console.error("GEMINI_API_KEY not found");
    return null;
  }

  const truncatedContent = truncateContent(fetchedPage.content || "", 12000);

  const prompt = buildExtractionPrompt(
    candidate,
    truncatedContent,
    input,
    analysis,
    location
  );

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
      console.error(`Gemini extraction error: ${response.status}`);
      return null;
    }

    const data = await response.json();
    const textResponse = data.candidates?.[0]?.content?.parts?.[0]?.text || "";

    const jsonMatch = textResponse.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      console.error("Could not parse extraction response");
      return null;
    }

    const extracted = JSON.parse(jsonMatch[0]);
    
    return buildProgramObject(extracted, candidate, input, analysis, location);
  } catch (error) {
    console.error(`Error in extractProgramDetails:`, error);
    return null;
  }
}

function buildExtractionPrompt(
  candidate: CoarseFilteredCandidate,
  content: string,
  input: YouthProfileInput,
  analysis: ProfileAnalysis,
  location: LocationContext
): string {
  return `${DEEP_INSPECTION_PROMPT}

PAGE INFORMATION:
URL: ${candidate.url}
Title: ${candidate.title}

PAGE CONTENT:
${content}

YOUTH PROFILE (for match scoring):
- Age: ${input.age}
- Location: ${location.neighborhood}, ${location.city}
- Interests: ${analysis.combined.searchInterests.join(", ")}
- Format preference: ${analysis.combined.formatPreference}
- Goals: ${analysis.combined.goals.join(", ")}

Also calculate:
- matchScore: 1-100 based on how well this program fits the youth profile
- matchReasons: Array of specific reasons why this is a good match
- concerns: Array of potential issues (transportation, competitive application, etc.)

Respond with ONLY a valid JSON object.`;
}

function buildProgramObject(
  extracted: any,
  candidate: CoarseFilteredCandidate,
  input: YouthProfileInput,
  analysis: ProfileAnalysis,
  location: LocationContext
): Program {
  const cost = normalizeCost(extracted.cost);
  const isFree = cost === "free";

  const tier = determineTier(
    extracted.matchScore || 50,
    extracted.freshnessStatus || "uncertain",
    extracted.signupUrl
  );

  const tierReasons = getTierReasons(
    extracted.matchScore || 50,
    extracted.freshnessStatus || "uncertain",
    extracted.signupUrl,
    tier
  );

  return {
    id: `prog-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`,
    programName: extracted.programName || candidate.title || "Unknown Program",
    organization: extracted.organization || "Unknown Organization",
    description: extracted.description || candidate.snippet || "No description available",
    category: normalizeCategory(extracted.category),
    eligibility: extracted.eligibility || "Contact program for eligibility requirements",
    ages: normalizeAges(extracted.ages),
    cost: cost,
    isFree: isFree,
    format: normalizeFormat(extracted.format),
    location: extracted.location || null,
    distanceEstimate: null,
    signupUrl: extracted.signupUrl || null,
    sourceUrl: candidate.url,
    signupMethod: normalizeSignupMethod(extracted.signupMethod),
    contactEmail: extracted.contactEmail || null,
    contactPhone: extracted.contactPhone || null,
    nextSteps: Array.isArray(extracted.nextSteps) ? extracted.nextSteps : ["Visit the program website for more information"],
    freshnessStatus: normalizeFreshnessStatus(extracted.freshnessStatus),
    freshnessEvidence: extracted.freshnessEvidence || "No freshness signals found",
    applicationDeadline: extracted.applicationDeadline || null,
    programDates: extracted.programDates || null,
    matchScore: Math.min(100, Math.max(1, extracted.matchScore || 50)),
    matchReasons: Array.isArray(extracted.matchReasons) ? extracted.matchReasons : [],
    concerns: Array.isArray(extracted.concerns) ? extracted.concerns : [],
    tier: tier,
    tierReasons: tierReasons,
    inspectedAt: new Date().toISOString(),
  };
}

function normalizeCost(cost: string | null): "free" | "sliding-scale" | "scholarship-available" | "paid" {
  if (!cost) return "free";
  const c = cost.toLowerCase();
  if (c.includes("free") || c.includes("no cost")) return "free";
  if (c.includes("sliding") || c.includes("income-based")) return "sliding-scale";
  if (c.includes("scholarship")) return "scholarship-available";
  if (c.includes("paid") || c.includes("fee") || c.includes("$")) return "paid";
  return "free";
}

function normalizeCategory(category: string | null): string {
  const validCategories = [
    "Education", "Arts", "Sports", "Technology", "Career",
    "Leadership", "Mental Health", "Housing", "General Support"
  ];
  
  if (!category) return "General Support";
  
  const normalized = category.charAt(0).toUpperCase() + category.slice(1).toLowerCase();
  
  for (const valid of validCategories) {
    if (normalized.toLowerCase().includes(valid.toLowerCase())) {
      return valid;
    }
  }
  
  return "General Support";
}

function normalizeFormat(format: string | null): "in-person" | "online" | "hybrid" {
  if (!format) return "in-person";
  const f = format.toLowerCase();
  if (f.includes("online") || f.includes("virtual") || f.includes("remote")) {
    if (f.includes("hybrid") || f.includes("both") || f.includes("in-person")) {
      return "hybrid";
    }
    return "online";
  }
  if (f.includes("hybrid")) return "hybrid";
  return "in-person";
}

function normalizeAges(ages: any): [number, number] | null {
  if (!ages) return null;
  if (Array.isArray(ages) && ages.length === 2) {
    const min = parseInt(ages[0]);
    const max = parseInt(ages[1]);
    if (!isNaN(min) && !isNaN(max) && min > 0 && max > 0 && min <= max) {
      return [min, max];
    }
  }
  return null;
}

function normalizeSignupMethod(method: string | null): "online-form" | "email" | "phone" | "in-person" | "contact-required" | "unknown" {
  if (!method) return "unknown";
  const m = method.toLowerCase();
  if (m.includes("online") || m.includes("form") || m.includes("website")) return "online-form";
  if (m.includes("email")) return "email";
  if (m.includes("phone") || m.includes("call")) return "phone";
  if (m.includes("in-person") || m.includes("visit")) return "in-person";
  if (m.includes("contact")) return "contact-required";
  return "unknown";
}

function normalizeFreshnessStatus(status: string | null): "active" | "likely-active" | "uncertain" {
  if (!status) return "uncertain";
  const s = status.toLowerCase();
  if (s.includes("active") && !s.includes("likely")) return "active";
  if (s.includes("likely")) return "likely-active";
  return "uncertain";
}

function determineTier(
  matchScore: number,
  freshnessStatus: string,
  signupUrl: string | null
): "best-bet" | "good-option" | "worth-exploring" {
  const isActive = freshnessStatus === "active" || freshnessStatus === "likely-active";
  const hasSignup = !!signupUrl;

  if (matchScore >= 70 && isActive && hasSignup) {
    return "best-bet";
  }
  
  if (matchScore >= 50 && isActive) {
    return "good-option";
  }
  
  if (matchScore >= 60 && hasSignup) {
    return "good-option";
  }
  
  if (matchScore < 40 && !isActive) {
    return "worth-exploring";
  }
  
  return "good-option";
}

function getTierReasons(
  matchScore: number,
  freshnessStatus: string,
  signupUrl: string | null,
  tier: string
): string[] {
  const reasons: string[] = [];
  
  if (matchScore >= 70) {
    reasons.push("High match score");
  } else if (matchScore >= 50) {
    reasons.push("Good match score");
  } else {
    reasons.push("Lower match score");
  }
  
  if (freshnessStatus === "active") {
    reasons.push("Confirmed active program");
  } else if (freshnessStatus === "likely-active") {
    reasons.push("Likely active program");
  } else {
    reasons.push("Freshness uncertain");
  }
  
  if (signupUrl) {
    reasons.push("Direct signup link available");
  } else {
    reasons.push("No direct signup link found");
  }
  
  return reasons;
}

export function organizeByTier(programs: Program[]): {
  bestBets: Program[];
  goodOptions: Program[];
  worthExploring: Program[];
} {
  const bestBets = programs.filter(p => p.tier === "best-bet");
  const goodOptions = programs.filter(p => p.tier === "good-option");
  const worthExploring = programs.filter(p => p.tier === "worth-exploring");

  bestBets.sort((a, b) => b.matchScore - a.matchScore);
  goodOptions.sort((a, b) => b.matchScore - a.matchScore);
  worthExploring.sort((a, b) => b.matchScore - a.matchScore);

  return { bestBets, goodOptions, worthExploring };
}

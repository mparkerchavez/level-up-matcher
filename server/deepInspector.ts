import type {
  CoarseFilteredCandidate,
  FetchedPage,
  Program,
  YouthProfileInput,
  ProfileAnalysis,
  LocationContext,
} from "./types";
import { fetchPages, truncateContent } from "./firecrawlClient";

const DEEP_INSPECTION_PROMPT = `You are extracting detailed information from a program webpage to help foster youth find actionable mentorship opportunities.

TASK: Extract 25+ fields with high accuracy. Pay special attention to cost, location, signup URLs, and freshness.

=== CRITICAL EVALUATION CRITERIA ===

Before extracting any fields, evaluate these DISQUALIFIERS:

1. **PAID PROGRAM CHECK**
   - If page mentions: "tuition", "cost per session", "$X per class", "pricing", "payment plans", "enrollment fee"
   - AND no mention of "free", "scholarship available", "no cost", "fully funded"
   - → Set cost="paid", isFree=false, add concern about cost

2. **LOCATION CHECK** (Youth is in {YOUTH_CITY}, {YOUTH_STATE})
   - If program has a physical location MORE THAN 50 miles from youth
   - AND no online option mentioned
   - → Add "transportation distance" to concerns, reduce match score by -20

3. **FORMAT MISMATCH CHECK**
   - If youth wants "in-person" but program is "online-only"
   - OR youth wants "online" but program is "in-person-only"
   - → Reduce match score by -15, add format mismatch to concerns

=== FIELD EXTRACTION INSTRUCTIONS ===

Extract these fields from the page content:

**BASIC INFO:**
- programName: Full official name of the specific program
- organization: Parent organization name
- description: 2-3 sentences about what the program does
- category: One of [Arts, STEM, Sports, Mentorship, Vocational, Academic, Recreation, Leadership]

**COST & ACCESSIBILITY:**
- cost: "free", "paid", or "scholarship-based"
- isFree: true/false (true ONLY if explicitly stated as free or no-cost)
- eligibility: Who can join (age, location, skill level requirements)
- ages: [min, max] array of numbers

**LOCATION & FORMAT:**
- location: Full address or "City, State" or "Online"
- format: "in-person", "online", or "hybrid"
- distanceEstimate: If physical location given, estimate miles from {YOUTH_CITY} (null if online or unknown)

**SIGNUP INFORMATION:**
- signupUrl: **Most specific actionable URL** (see priority ladder below)
- signupMethod: "online-form", "email", "phone", "in-person", or "unclear"
- contactEmail: Program contact email (null if not found)
- contactPhone: Program contact phone (null if not found)
- nextSteps: Array of 2-4 clear action items for youth to take

**SIGNUP URL PRIORITY LADDER** (choose highest available):
1. Direct application/registration form URL
2. "Apply Now" or "Sign Up" page URL  
3. "Programs" page listing this specific program
4. Contact form specifically for program inquiries
5. General contact page
6. Homepage (LAST RESORT - flag this in concerns)

**TIMING & FRESHNESS:**
- freshnessStatus: "active", "likely-active", or "uncertain"
- freshnessEvidence: Quote 1-2 specific pieces of evidence (dates, "currently accepting", etc.)
- programDates: When program runs (e.g., "Year-round", "Summer 2025", "Fall and Spring semesters")
- applicationDeadline: Specific date or "Rolling admissions" or null

**MATCH QUALITY:**
- matchScore: 0-100 (see rubric below)
- matchReasons: Array of 2-4 specific reasons why this fits the youth
- concerns: Array of issues (cost, distance, format mismatch, no signup URL, competitive admission, unclear eligibility)

=== MATCH SCORING RUBRIC ===

Start at 50 points (baseline for any reasonable program). ADD/SUBTRACT:

**INTEREST ALIGNMENT**
- Perfect match (exact interest): +20
- Good match (related interest): +15
- Moderate match (adjacent interest): +10
- Generic match (broad category): +5

**LOCATION & ACCESSIBILITY**
- In youth's neighborhood: +15
- In youth's city, <10 miles: +10
- In county, 10-30 miles: +5
- In county, 30-50 miles: 0
- >50 miles away, no online option: -20 (likely disqualifier)

**FORMAT MATCH**
- Matches youth's stated preference: +10
- Hybrid (works for any preference): +5
- Conflicts with youth preference: -15

**COST**
- Explicitly free: +15
- Scholarship available: +10
- Cost unclear: 0
- Paid with no scholarship mention: -25 (likely disqualifier)

**SIGNUP CLARITY**
- Direct application form: +10
- Clear registration page: +8
- Contact form: +5
- Email/phone only: +3
- No clear signup path: -5

**PROGRAM TYPE MATCH**
- Matches youth's stated program type need (team, mentorship, workshop): +10
- Related program type: +5

**DEMOGRAPHIC MATCH**
- Serves youth's specific ethnicity/gender: +10
- Mentions foster youth support: +15

**FRESHNESS**
- Active with recent evidence: +10
- Likely active: +5
- Uncertain: -5

**ORGANIZATION TYPE**
- Community-based organization (CBO) / nonprofit: +15
- Local youth center or after-school program: +12
- Government program (Parks & Rec, Library): +5
- Government administrative page (DCFS, LACOE): -30 (should be discarded)

**QUALITY INDICATORS**
- Established CBO with track record: +8
- Clear program structure/curriculum: +5
- Mentions mentorship/support: +5
- Direct program page (not homepage): +5

**CONCERNS PENALTIES**
- Each concern: -5
- Major concern (cost barrier, wrong location): additional -10

**FINAL SCORE TARGETS:**
- 85-100: Excellent match (free, local, interest match, clear signup)
- 70-84: Good match (free/scholarship, accessible, relevant)
- 55-69: Acceptable match (some barriers but potentially valuable)
- 40-54: Marginal match (multiple concerns)
- Below 40: Poor match (should rarely occur in vetted results)

=== FRESHNESS ASSESSMENT RULES ===

**ACTIVE** - Use when you find:
- Dates in 2025 or 2026 mentioned on page
- "Currently accepting applications" or "Now enrolling"
- Recent blog posts, news, or updates (last 6 months)
- Active application deadlines in the future
- Must cite specific evidence in freshnessEvidence

**LIKELY-ACTIVE** - Use when you find:
- Website appears maintained (modern design, working links)
- Contact info provided
- No closing/sunset announcement
- General year-round language ("ongoing", "rolling admissions")
- But no recent specific dates

**UNCERTAIN** - Use when:
- No dates found anywhere on page
- Last update was 2023 or earlier
- Broken links or outdated design
- No clear evidence of current operations

=== NEXT STEPS GUIDELINES ===

Write 2-4 clear action items for a 16-year-old to follow:
- Start with the MOST DIRECT action (click signup URL, call phone, send email)
- Be specific: "Click the 'Apply Now' button at the top of the homepage"
- Not generic: "Visit the website to learn more"
- Include backup actions if primary path requires follow-up

Good examples:
- "Complete the online application form (takes 10-15 minutes)"
- "Call (555) 123-4567 and ask to speak with the Youth Programs Coordinator"
- "Email programs@org.com with your name, age, and interest in the guitar program"
- "Visit the center at 123 Main St on Tuesdays 3-5pm for walk-in enrollment"

Bad examples:
- "Check out the website" (too vague)
- "Learn more about the program" (not actionable)
- "Contact them for details" (missing how to contact)

=== OUTPUT FORMAT ===

Respond with ONLY a valid JSON object:
{
  "programName": "string",
  "organization": "string",
  "description": "string",
  "category": "string",
  "cost": "free|paid|scholarship-based",
  "isFree": boolean,
  "eligibility": "string",
  "ages": [number, number],
  "location": "string",
  "format": "in-person|online|hybrid",
  "distanceEstimate": number or null,
  "signupUrl": "string or null",
  "signupMethod": "string",
  "contactEmail": "string or null",
  "contactPhone": "string or null",
  "nextSteps": ["string"],
  "freshnessStatus": "active|likely-active|uncertain",
  "freshnessEvidence": "string",
  "programDates": "string",
  "applicationDeadline": "string or null",
  "matchScore": number,
  "matchReasons": ["string"],
  "concerns": ["string"]
}

Page URL: {PAGE_URL}
Youth Profile: {YOUTH_PROFILE}
Page Content: {PAGE_CONTENT}`;

export async function deepInspectCandidates(
  candidates: CoarseFilteredCandidate[],
  input: YouthProfileInput,
  analysis: ProfileAnalysis,
  location: LocationContext,
  sessionId?: string,
  iteration?: number,
): Promise<Program[]> {
  const urls = candidates.map((c) => c.url);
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
        location,
        sessionId,
        iteration,
      );

      if (program) {
        programs.push(program);
      }
    } catch (error) {
      console.error(`Error extracting program from ${candidate.url}:`, error);
    }
  }

  console.log(
    `Deep inspection complete: ${programs.length} programs extracted`,
  );
  return programs;
}

async function extractProgramDetails(
  candidate: CoarseFilteredCandidate,
  fetchedPage: FetchedPage,
  input: YouthProfileInput,
  analysis: ProfileAnalysis,
  location: LocationContext,
  sessionId?: string,
  iteration?: number,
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
    location,
  );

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
      console.error(`Gemini extraction error: ${response.status}`);
      if (sessionId) {
        const { logApiCall } = await import("./searchStorage");
        await logApiCall(sessionId, "gemini", endpoint, false, {
          statusCode: response.status,
          errorMessage: `HTTP ${response.status}`,
          durationMs,
          iteration,
          metadata: { purpose: "deep_inspection", url: candidate.url },
        });
      }
      return null;
    }

    const data = await response.json();
    const textResponse = data.candidates?.[0]?.content?.parts?.[0]?.text || "";

    if (sessionId) {
      const { logApiCall } = await import("./searchStorage");
      await logApiCall(sessionId, "gemini", endpoint, true, {
        statusCode: response.status,
        durationMs,
        iteration,
        metadata: { purpose: "deep_inspection", url: candidate.url },
      });
    }

    const jsonMatch = textResponse.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      console.error("Could not parse extraction response");
      return null;
    }

    const extracted = JSON.parse(jsonMatch[0]);

    return buildProgramObject(extracted, candidate, input, analysis, location);
  } catch (error) {
    const durationMs = Date.now() - startTime;
    console.error(`Error in extractProgramDetails:`, error);
    if (sessionId) {
      const { logApiCall } = await import("./searchStorage");
      await logApiCall(sessionId, "gemini", endpoint, false, {
        errorMessage: error instanceof Error ? error.message : String(error),
        durationMs,
        iteration,
        metadata: { purpose: "deep_inspection", url: candidate.url },
      });
    }
    return null;
  }
}

function buildExtractionPrompt(
  candidate: CoarseFilteredCandidate,
  content: string,
  input: YouthProfileInput,
  analysis: ProfileAnalysis,
  location: LocationContext,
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
  location: LocationContext,
): Program {
  const cost = normalizeCost(extracted.cost);
  const isFree = cost === "free";

  const tier = determineTier(
    extracted.matchScore || 50,
    extracted.freshnessStatus || "uncertain",
    extracted.signupUrl,
  );

  const tierReasons = getTierReasons(
    extracted.matchScore || 50,
    extracted.freshnessStatus || "uncertain",
    extracted.signupUrl,
    tier,
  );

  return {
    id: `prog-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`,
    programName: extracted.programName || candidate.title || "Unknown Program",
    organization: extracted.organization || "Unknown Organization",
    description:
      extracted.description || candidate.snippet || "No description available",
    category: normalizeCategory(extracted.category),
    eligibility:
      extracted.eligibility || "Contact program for eligibility requirements",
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
    nextSteps: Array.isArray(extracted.nextSteps)
      ? extracted.nextSteps
      : ["Visit the program website for more information"],
    freshnessStatus: normalizeFreshnessStatus(extracted.freshnessStatus),
    freshnessEvidence:
      extracted.freshnessEvidence || "No freshness signals found",
    applicationDeadline: extracted.applicationDeadline || null,
    programDates: extracted.programDates || null,
    matchScore: Math.min(100, Math.max(1, extracted.matchScore || 50)),
    matchReasons: Array.isArray(extracted.matchReasons)
      ? extracted.matchReasons
      : [],
    concerns: Array.isArray(extracted.concerns) ? extracted.concerns : [],
    tier: tier,
    tierReasons: tierReasons,
    inspectedAt: new Date().toISOString(),
  };
}

function normalizeCost(
  cost: string | null,
): "free" | "sliding-scale" | "scholarship-available" | "paid" {
  if (!cost) return "free";
  const c = cost.toLowerCase();
  if (c.includes("free") || c.includes("no cost")) return "free";
  if (c.includes("sliding") || c.includes("income-based"))
    return "sliding-scale";
  if (c.includes("scholarship")) return "scholarship-available";
  if (c.includes("paid") || c.includes("fee") || c.includes("$")) return "paid";
  return "free";
}

function normalizeCategory(category: string | null): string {
  const validCategories = [
    "Education",
    "Arts",
    "Sports",
    "Technology",
    "Career",
    "Leadership",
    "Mental Health",
    "Housing",
    "General Support",
  ];

  if (!category) return "General Support";

  const normalized =
    category.charAt(0).toUpperCase() + category.slice(1).toLowerCase();

  for (const valid of validCategories) {
    if (normalized.toLowerCase().includes(valid.toLowerCase())) {
      return valid;
    }
  }

  return "General Support";
}

function normalizeFormat(
  format: string | null,
): "in-person" | "online" | "hybrid" {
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

function normalizeSignupMethod(
  method: string | null,
):
  | "online-form"
  | "email"
  | "phone"
  | "in-person"
  | "contact-required"
  | "unknown" {
  if (!method) return "unknown";
  const m = method.toLowerCase();
  if (m.includes("online") || m.includes("form") || m.includes("website"))
    return "online-form";
  if (m.includes("email")) return "email";
  if (m.includes("phone") || m.includes("call")) return "phone";
  if (m.includes("in-person") || m.includes("visit")) return "in-person";
  if (m.includes("contact")) return "contact-required";
  return "unknown";
}

function normalizeFreshnessStatus(
  status: string | null,
): "active" | "likely-active" | "uncertain" {
  if (!status) return "uncertain";
  const s = status.toLowerCase();
  if (s.includes("active") && !s.includes("likely")) return "active";
  if (s.includes("likely")) return "likely-active";
  return "uncertain";
}

function determineTier(
  matchScore: number,
  freshnessStatus: string,
  signupUrl: string | null,
): "best-bet" | "good-option" | "worth-exploring" {
  const isActive =
    freshnessStatus === "active" || freshnessStatus === "likely-active";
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
  tier: string,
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
  const bestBets = programs.filter((p) => p.tier === "best-bet");
  const goodOptions = programs.filter((p) => p.tier === "good-option");
  const worthExploring = programs.filter((p) => p.tier === "worth-exploring");

  bestBets.sort((a, b) => b.matchScore - a.matchScore);
  goodOptions.sort((a, b) => b.matchScore - a.matchScore);
  worthExploring.sort((a, b) => b.matchScore - a.matchScore);

  return { bestBets, goodOptions, worthExploring };
}

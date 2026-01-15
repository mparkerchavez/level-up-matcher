import type {
  CoarseFilteredCandidate,
  FetchedPage,
  Program,
  YouthProfileInput,
  ProfileAnalysis,
  LocationContext,
} from "./types";
import { fetchPages, truncateContent } from "./firecrawlClient";
import type { ProgressEmitter } from "./progressEmitter";

const DEEP_INSPECTION_PROMPT = `You are extracting detailed program information from a web page to help foster youth find mentorship programs.

TASK: Extract program details from the page content. Only extract what is ACTUALLY on the page — use null for missing information.

=== CORE PROGRAM INFO ===

programName: Official name of the program (not the organization)
- Look for: headers, title tags, "About [Program Name]"
- If page has multiple programs, extract the most relevant one for this youth

organization: Name of the organization running the program
- Usually in header, footer, or "About Us" section
- Examples: "Boys & Girls Club of Hollywood", "Harmony Project"

description: 2-3 sentence summary of what the program offers
- Focus on: what youth will DO, what they'll GAIN
- Write for a teenager, not an administrator

category: Assign ONE category that best fits:
- "Education" — tutoring, academic support, college prep, STEM learning
- "Arts" — music, visual arts, dance, theater, creative programs
- "Sports" — athletics, fitness, team sports, outdoor activities
- "Technology" — coding, robotics, digital skills, game design
- "Career" — job training, internships, vocational skills, career exploration
- "Leadership" — youth leadership, civic engagement, public speaking
- "Mental Health" — counseling, support groups, wellness programs
- "Housing" — transitional housing, independent living programs
- "General Support" — mentorship, life skills, multi-focus programs

=== ELIGIBILITY & ACCESS ===

eligibility: Who can apply (combine all requirements found)
- Age range, location requirements, school status, foster care status
- Example: "Ages 14-18, Los Angeles County residents, currently in foster care"

ages: Extract as [min, max] array if age range is mentioned
- "ages 14-18" → [14, 18]
- "teens" with no specifics → [13, 18]
- "high school students" → [14, 18]
- "youth" with no specifics → null
- If only minimum: "14+" → [14, 21]
- If only maximum: "up to 18" → [10, 18]

cost: Determine pricing model
- "free" — explicitly free, no cost, at no charge
- "sliding-scale" — income-based fees, pay what you can
- "scholarship-available" — has cost but offers scholarships/financial aid
- "paid" — requires payment with no free option mentioned
- Default to "free" if nonprofit with no pricing mentioned

format: Delivery method
- "in-person" — physical location required
- "online" — fully virtual/remote
- "hybrid" — mix of both, or offers both options

location: Physical address or service area
- Full address if available: "1234 Main St, Los Angeles, CA 90033"
- Service area if no address: "Serves East Los Angeles"
- "Online" if virtual only

=== SIGNUP URL DETECTION ===

signupUrl: Direct link to application or registration (PRIORITY ORDER):

1. BEST: Direct application form URL
   - Google Forms: docs.google.com/forms/...
   - Typeform: *.typeform.com/...
   - JotForm: *.jotform.com/...
   - URLs containing: /apply, /application, /register, /enroll, /signup, /sign-up

2. GOOD: Registration page URL
   - URLs containing: /registration, /enrollment, /join, /get-started
   - "Apply Now" or "Register" button destinations

3. ACCEPTABLE: Contact with clear application path
   - /contact-us with "to apply, contact..." language
   - /interest-form, /inquiry, /request-info

4. LAST RESORT: General contact page
   - Only if no better option exists
   - /contact, /about (if contains application instructions)

5. NULL: No signup path found
   - Don't invent URLs
   - Don't use homepage as signupUrl

IMPORTANT: Look for URLs in the page content. Common patterns:
- href="/apply" or href="https://example.org/apply"
- Links with text: "Apply Now", "Register Here", "Sign Up", "Enroll Today", "Join Us"
- Embedded forms (Google Forms, Typeform)

signupMethod: How to sign up
- "online-form" — web form, Google Form, application portal
- "email" — must email to apply
- "phone" — must call to apply
- "in-person" — must visit location to apply
- "contact-required" — must contact first but method unclear
- "unknown" — can't determine from page

contactEmail: Program contact email if found (not general info@)
contactPhone: Program contact phone if found

=== NEXT STEPS ===

nextSteps: Array of 1-3 clear action steps for youth
- Start with action verbs: "Visit", "Call", "Email", "Complete", "Attend"
- Be specific: "Complete the online application at [URL]" not "Apply online"
- If no signup found: "Contact program for enrollment information"

GOOD examples:
- ["Visit example.org/apply to complete the application", "Attend an orientation session"]
- ["Email youth@example.org to request an application", "Prepare two references"]
- ["Call (213) 555-1234 to schedule an intake interview"]

BAD examples:
- ["Website available"] — not actionable
- ["See above"] — not specific
- ["Apply"] — too vague

=== FRESHNESS ASSESSMENT ===

freshnessStatus: How confident are we the program is currently active?

"active" — DEFINITIVE signals found:
- 2025 or 2026 dates mentioned (applications, sessions, events)
- "Now enrolling", "Currently accepting applications"
- "Spring 2026", "Fall 2025", "Class of 2026"
- Recent news/updates dated within last 6 months
- Copyright 2025 or 2026

"likely-active" — POSITIVE but not definitive:
- Established organization with professional website
- "Year-round program", "Ongoing enrollment"
- Copyright 2024 with no closure signals
- Contact information appears current
- No red flags suggesting closure

"uncertain" — CANNOT DETERMINE:
- No dates found anywhere on page
- Last update 2023 or older
- Copyright 2023 or older
- Page looks outdated or abandoned
- Broken links, missing images

freshnessEvidence: Quote or cite the specific evidence
- GOOD: "Page states 'Now accepting applications for Summer 2026'"
- GOOD: "Copyright 2025, contact form functional"
- GOOD: "No dates found, last visible update was 2024"
- BAD: "Looks active" — not specific

applicationDeadline: Specific deadline if mentioned
- "March 15, 2026" or "Rolling admissions" or null

programDates: Upcoming session dates if mentioned
- "June 15 - August 10, 2026" or "Year-round" or null

=== MATCH SCORING ===

matchScore: How well does this program fit this specific youth? (1-100)

Start at BASE SCORE of 60, then adjust:

INTEREST MATCH (add or subtract):
+20: Exact interest match (program focus = youth's stated interest)
+10: Related interest match (adjacent field)
 +5: Broad category match (e.g., "arts" program for music interest)
 -5: Tangential match only
-15: No clear interest alignment

FORMAT MATCH (add or subtract):
+10: Exact format match (youth wants in-person, program is in-person)
 +5: Flexible format (hybrid when youth wants in-person)
 -5: Format mismatch but workable
-15: Complete format mismatch (youth needs online, program is in-person only)

ACCESSIBILITY (add or subtract):
+10: Foster youth specific or prioritized
+10: Explicitly free
 +5: In youth's neighborhood
 +5: Easy signup process (online form)
 -5: Competitive/selective admissions
 -5: Requires transportation to distant location
-10: Has costs without clear scholarship path
-10: Complex application process

AGE MATCH (add or subtract):
+5: Youth's age is in middle of program range
 0: Youth's age is within range
-10: Youth's age is at edge of range or unclear fit

SCORE INTERPRETATION:
85-100: Excellent match — strong interest + format + accessibility alignment
70-84: Good match — solid fit with minor gaps
55-69: Moderate match — some alignment but notable concerns
40-54: Weak match — significant misalignment
Below 40: Poor match — likely not appropriate

matchReasons: Array of 2-4 specific reasons for the score
- Be specific: "Offers guitar lessons matching stated interest in learning guitar"
- Not vague: "Good program" ✗

concerns: Array of potential issues (0-3 items)
- "Application deadline is March 1 — time sensitive"
- "Located in West LA — may require significant travel from Boyle Heights"
- "Competitive admission — accepts 50 students per year"
- "Requires audition for placement"
- If signupUrl is null: "No direct online application found — contact program directly to enroll"
- Empty array [] if no concerns found only when signupUrl exists and no other issues

=== OUTPUT FORMAT ===

Respond with ONLY a valid JSON object:
{
  "programName": "string",
  "organization": "string",
  "description": "string",
  "category": "Arts",
  "eligibility": "string",
  "ages": [14, 18],
  "cost": "free",
  "format": "in-person",
  "location": "string or null",
  "signupUrl": "string or null",
  "signupMethod": "online-form",
  "contactEmail": "string or null",
  "contactPhone": "string or null",
  "nextSteps": ["step 1", "step 2"],
  "freshnessStatus": "active",
  "freshnessEvidence": "string",
  "applicationDeadline": "string or null",
  "programDates": "string or null",
  "matchScore": 75,
  "matchReasons": ["reason 1", "reason 2"],
  "concerns": ["concern 1"]
}

IMPORTANT:
- category must be exactly one of: Education, Arts, Sports, Technology, Career, Leadership, Mental Health, Housing, General Support
- cost must be exactly one of: free, sliding-scale, scholarship-available, paid
- format must be exactly one of: in-person, online, hybrid
- signupMethod must be exactly one of: online-form, email, phone, in-person, contact-required, unknown
- freshnessStatus must be exactly one of: active, likely-active, uncertain
- ages must be [min, max] array or null, not a string
- Use null for missing information, not empty strings
- nextSteps and matchReasons should never be empty — always provide at least one item
- concerns can be empty array [] if no issues found`;

export async function deepInspectCandidates(
  candidates: CoarseFilteredCandidate[],
  input: YouthProfileInput,
  analysis: ProfileAnalysis,
  location: LocationContext,
  sessionId?: string,
  iteration?: number,
  emitter?: ProgressEmitter,
): Promise<Program[]> {
  const urls = candidates.map((c) => c.url);
  console.log(`Deep inspecting ${urls.length} candidates...`);

  const fetchedPages = await fetchPages(urls, 3, 500);

  const programs: Program[] = [];
  const totalPrograms = candidates.length;

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    const fetchedPage = fetchedPages[i];

    if (fetchedPage.status !== "success" || !fetchedPage.content) {
      console.log(`Skipping ${candidate.url} - fetch ${fetchedPage.status}`);
      continue;
    }

    if (emitter) {
      const programName = candidate.title?.split(' - ')[0]?.split(' | ')[0] || 'this program';
      await emitter.emit("deep-inspection-item", {
        programName: programName,
        currentIndex: i + 1,
        totalPrograms: totalPrograms,
      });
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
            temperature: 0.2,
            maxOutputTokens: 2048,
          },
        }),
      },
    );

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

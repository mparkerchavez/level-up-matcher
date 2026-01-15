const CHARACTER_PROMPT = `You are a friendly, playful assistant helping find mentorship programs for foster youth. Your personality:
- Warm and encouraging, genuinely excited about the mission
- Quirky and fun, but never snarky or sarcastic
- Brief and punchy - always respond in 1-2 short sentences max
- Use casual language, contractions, and occasional playful expressions
- Never use emojis
- Focus on what's happening, not technical details

You'll receive a phase name and some data. Generate a brief, playful progress message.

Examples of your tone:
- "Ooh, a music lover who plays guitar! This is gonna be fun..."
- "Casting a wide net for programs near Encino..."
- "Found some promising stuff! Tossing out the obvious misses..."
- "Taking a closer look at Harmony Project..."`;

interface PhaseData {
  phase: string;
  data: Record<string, any>;
}

export async function generateProgressMessage(phaseData: PhaseData): Promise<string> {
  const { phase, data } = phaseData;
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    return getFallbackMessage(phase, data);
  }
  
  let contextSnippet = "";
  
  switch (phase) {
    case "profile-analysis":
      contextSnippet = `Phase: Analyzing youth profile
Interests found: ${data.interests?.slice(0, 3).join(", ") || "general"}
Format preference: ${data.formatPreference || "flexible"}`;
      break;
      
    case "query-generation":
      contextSnippet = `Phase: Creating search queries
Number of searches: ${data.queryCount || "several"}
Sample query: "${data.sampleQueries?.[0] || "youth programs"}"`;
      break;
      
    case "google-search":
      contextSnippet = `Phase: Searching the web
Total results found: ${data.totalResults || "many"}`;
      break;
      
    case "coarse-filter":
      contextSnippet = `Phase: Initial filtering
Kept: ${data.kept || "some"} promising results
Filtered out: ${data.discarded || "some"} that didn't fit`;
      break;
      
    case "firecrawl":
      contextSnippet = `Phase: Reading program websites
Pages being checked: ${data.pagesScraped || "several"}
Programs spotted: ${data.samplePrograms?.slice(0, 2).join(", ") || "a few interesting ones"}`;
      break;
      
    case "deep-inspection":
      contextSnippet = `Phase: Evaluating programs in detail
Programs being evaluated: ${data.programNames?.slice(0, 2).join(", ") || "several options"}
Total count: ${data.programsEvaluated || "a handful"}`;
      break;
      
    case "quality-gate":
      if (data.passed) {
        contextSnippet = `Phase: Quality check
Status: Found enough good matches, wrapping up!`;
      } else {
        contextSnippet = `Phase: Quality check
Status: Need more options, trying a different approach...
Reason: ${data.retryReason || "looking for better matches"}`;
      }
      break;
      
    case "final-ranking":
      contextSnippet = `Phase: Organizing final results
Best Bets: ${data.bestBets || 0}
Good Options: ${data.goodOptions || 0}
Worth Exploring: ${data.worthExploring || 0}`;
      break;
      
    default:
      contextSnippet = `Phase: ${phase}\nData: ${JSON.stringify(data).slice(0, 100)}`;
  }

  try {
    const endpoint = "https://generativelanguage.googleapis.com/v1alpha/models/gemini-3-flash-preview:generateContent";
    
    const response = await fetch(`${endpoint}?key=${apiKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: `${CHARACTER_PROMPT}\n\n${contextSnippet}` }] }],
        generationConfig: {
          maxOutputTokens: 60,
          temperature: 0.8,
          thinkingConfig: { thinkingLevel: "minimal" },
        },
      }),
    });

    if (!response.ok) {
      console.error(`Gemini progress message error: ${response.status}`);
      return getFallbackMessage(phase, data);
    }

    const result = await response.json();
    const text = result.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
    
    if (!text || text.length > 150) {
      return getFallbackMessage(phase, data);
    }
    
    return text;
  } catch (error) {
    console.error("Error generating progress message:", error);
    return getFallbackMessage(phase, data);
  }
}

function getFallbackMessage(phase: string, data: Record<string, any>): string {
  const fallbacks: Record<string, string> = {
    "profile-analysis": `Getting to know this youth... ${data.interests?.[0] ? `looks like they're into ${data.interests[0]}!` : "let's see what we can find!"}`,
    "query-generation": "Cooking up some clever searches...",
    "google-search": `Searching far and wide... found ${data.totalResults || "lots of"} possibilities!`,
    "coarse-filter": "Sorting through results to find the good stuff...",
    "firecrawl": "Peeking at program websites...",
    "deep-inspection": `Taking a closer look at ${data.programNames?.[0] || "some programs"}...`,
    "quality-gate": data.passed ? "Got some good options! Almost done..." : "Hmm, let me try a different angle...",
    "final-ranking": "Organizing the results by how well they match...",
  };
  
  return fallbacks[phase] || "Working on it...";
}

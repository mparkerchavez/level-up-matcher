import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { analyzeProfile } from "./profileAnalyzer";
import { generateAllQueries } from "./queryGenerator";
import { getLocationFromZip } from "./locationLookup";
import { executeSearchQueries } from "./searchExecutor";
import { coarseFilterResults, getTopCandidates } from "./coarseFilter";
import { fetchPage, fetchPages, isFirecrawlConfigured, findSignupUrls } from "./firecrawlClient";
import { deepInspectCandidates, organizeByTier } from "./deepInspector";
import { orchestrateSearch } from "./iterationOrchestrator";
import { findMatches, transformResultsForFrontend } from "./matchService";
import { getFallbackResources } from "./fallbackResources";
import { createProgressEmitter } from "./progressEmitter";
import type { YouthProfileInput } from "./types";

interface SearchResult {
  title: string;
  link: string;
  snippet: string;
}

interface VettedProgram {
  id: string;
  programName: string;
  organization: string;
  category: string;
  description: string;
  eligibility: string;
  location: string;
  link: string;
  matchScore: number;
  matchReasons: string[];
}

// Helper to add delay between API calls
function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Phase 1: Generate search queries and search Google
async function performAgentSearch(
  age: number,
  zip: string,
  bio: string
): Promise<SearchResult[]> {
  const apiKey = process.env.GEMINI_API_KEY;
  const googleApiKey = process.env.GOOGLE_CUSTOM_SEARCH_API_KEY;
  const cx = process.env.GOOGLE_CUSTOM_SEARCH_CX;

  if (!apiKey) {
    console.error("GEMINI_API_KEY not found");
    throw new Error("Gemini API not configured");
  }

  if (!googleApiKey || !cx) {
    console.error("Google Custom Search credentials not found");
    throw new Error("Google Custom Search not configured");
  }

  // Step 1: Ask Gemini to generate 5 specific search queries
  const queryGenerationPrompt = `You are helping find free programs for foster youth.

Youth Profile:
- Age: ${age}
- ZIP Code: ${zip}
- Bio: "${bio}"

Generate exactly 5 specific Google search queries to find free programs, resources, or services for this foster youth. Focus on:
1. Their specific interests mentioned in the bio
2. Their age-appropriate programs
3. Their location (ZIP: ${zip})
4. Free and non-profit resources
5. Foster youth specific programs

Respond ONLY with a valid JSON array of 5 search query strings, no additional text:
["query 1", "query 2", "query 3", "query 4", "query 5"]`;

  try {
    const geminiResponse = await fetch(
      `https://generativelanguage.googleapis.com/v1alpha/models/gemini-3-flash-preview:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: queryGenerationPrompt }] }],
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: 1024,
            thinkingConfig: {
              thinkingLevel: "minimal"
            }
          }
        })
      }
    );

    if (!geminiResponse.ok) {
      const errorText = await geminiResponse.text();
      console.error(`Gemini query generation error: ${geminiResponse.status} - ${errorText}`);
      throw new Error("Failed to generate search queries");
    }

    const geminiData = await geminiResponse.json();
    let textResponse = geminiData.candidates?.[0]?.content?.parts?.[0]?.text || "";
    
    // Remove markdown code blocks if present
    textResponse = textResponse.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
    
    // Parse the JSON array of queries
    const jsonMatch = textResponse.match(/\[[\s\S]*\]/);
    if (!jsonMatch) {
      console.error("Could not parse Gemini query response:", textResponse);
      throw new Error("Failed to parse search queries");
    }

    let queries: string[];
    try {
      queries = JSON.parse(jsonMatch[0]);
    } catch (parseError) {
      console.error("JSON parse error for queries:", parseError, "Raw:", jsonMatch[0]);
      throw new Error("Failed to parse search queries JSON");
    }
    console.log("Generated search queries:", queries);

    // Step 2: Loop through queries and call Google Custom Search
    const allResults: SearchResult[] = [];

    for (let i = 0; i < queries.length; i++) {
      const query = queries[i];
      
      // Add delay between requests (except for the first one)
      if (i > 0) {
        await delay(500);
      }

      const searchUrl = new URL("https://www.googleapis.com/customsearch/v1");
      searchUrl.searchParams.set("key", googleApiKey);
      searchUrl.searchParams.set("cx", cx);
      searchUrl.searchParams.set("q", query);
      searchUrl.searchParams.set("num", "5");

      console.log(`Searching (${i + 1}/5): ${query}`);

      try {
        const searchResponse = await fetch(searchUrl.toString());

        if (!searchResponse.ok) {
          const errorText = await searchResponse.text();
          console.error(`Google search error for query "${query}": ${searchResponse.status} - ${errorText}`);
          continue;
        }

        const searchData = await searchResponse.json();
        console.log(`Google search for query ${i + 1} returned ${searchData.items?.length || 0} items. Total: ${searchData.searchInformation?.totalResults || 0}`);
        if (!searchData.items && searchData.error) {
          console.error(`Google search error details:`, searchData.error);
        }
        const items = searchData.items || [];

        for (const item of items) {
          allResults.push({
            title: item.title || "Unknown",
            link: item.link || "",
            snippet: item.snippet || ""
          });
        }
      } catch (searchError) {
        console.error(`Error searching for "${query}":`, searchError);
      }
    }

    console.log(`Total search results collected: ${allResults.length}`);
    return allResults;

  } catch (error) {
    console.error("Error in performAgentSearch:", error);
    throw error;
  }
}

// Helper function to analyze bio for interests and personality
async function analyzeBioForProfile(bio: string): Promise<{ interests: string[]; vibe: string }> {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    console.log("GEMINI_API_KEY not found, using default analysis");
    return { interests: [], vibe: "Neutral" };
  }

  const prompt = `Analyze the following bio of a youth and extract two things:
1. "interests" - an array of keywords representing their hobbies, activities, and interests (e.g., ["Gaming", "Art", "Sports"])
2. "vibe" - a short string describing their personality traits (e.g., "Shy, creative, independent" or "Active, team-player, energetic")

Bio: "${bio}"

Respond ONLY with a valid JSON object in this exact format, no additional text:
{"interests": ["interest1", "interest2"], "vibe": "personality description"}`;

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
            maxOutputTokens: 512,
            thinkingConfig: { thinkingLevel: "minimal" }
          }
        })
      }
    );

    if (!response.ok) {
      console.error(`Gemini bio analysis error: ${response.status}`);
      return { interests: [], vibe: "Neutral" };
    }

    const data = await response.json();
    const textResponse = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
    
    const jsonMatch = textResponse.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      return {
        interests: Array.isArray(parsed.interests) ? parsed.interests : [],
        vibe: typeof parsed.vibe === "string" ? parsed.vibe : "Neutral"
      };
    }
    
    return { interests: [], vibe: "Neutral" };
  } catch (error) {
    console.error("Error analyzing bio:", error);
    return { interests: [], vibe: "Neutral" };
  }
}

// Phase 2: Vet results with Gemini for Free, Non-profit, and Local programs
async function vetResultsWithGemini(
  results: SearchResult[],
  age: number,
  zip: string
): Promise<VettedProgram[]> {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    throw new Error("Gemini API not configured");
  }

  if (results.length === 0) {
    return [];
  }

  const resultsText = results
    .map((r, i) => `${i + 1}. Title: ${r.title}\n   Link: ${r.link}\n   Description: ${r.snippet}`)
    .join("\n\n");

  const vettingPrompt = `You are a program matcher for foster youth. Review these search results and filter for programs that meet ALL of these criteria:

1. FREE - The program must be free or no-cost to participants
2. NON-PROFIT - Run by non-profit organizations, government agencies, or charitable foundations
3. LOCAL or ACCESSIBLE - Either local to ZIP code ${zip}, available online/remotely, or available nationwide

Youth Profile:
- Age: ${age}
- Location: ZIP ${zip}

Search Results to Review:
${resultsText}

From these results, identify legitimate programs that meet the criteria. For each qualifying program, extract:
- programName: The name of the program
- organization: The organization running it
- category: One of (Education, Arts, Sports, Technology, Leadership, Mental Health, Career, Housing, General Support)
- description: Brief description of what the program offers
- eligibility: Who can apply
- location: Where it's available
- link: The URL
- matchScore: 1-100 based on how well it fits the youth's profile
- matchReasons: Array of reasons why this is a good match

Respond ONLY with a valid JSON array of program objects. If no programs qualify, respond with an empty array [].
Example format:
[{"programName": "Example Program", "organization": "Example Org", "category": "Education", "description": "Description here", "eligibility": "Ages 14-21", "location": "Los Angeles, CA", "link": "https://example.com", "matchScore": 85, "matchReasons": ["Age appropriate", "Location match"]}]`;

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1alpha/models/gemini-3-flash-preview:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: vettingPrompt }] }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 4096,
            thinkingConfig: {
              thinkingLevel: "minimal"
            }
          }
        })
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      console.error(`Gemini vetting error: ${response.status} - ${errorText}`);
      throw new Error("Failed to vet results");
    }

    const data = await response.json();
    let vettingTextResponse = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
    
    // Remove markdown code blocks if present
    vettingTextResponse = vettingTextResponse.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();

    const jsonMatch = vettingTextResponse.match(/\[[\s\S]*\]/);
    if (!jsonMatch) {
      console.error("Could not parse Gemini vetting response:", vettingTextResponse);
      return [];
    }

    const vettedPrograms: VettedProgram[] = JSON.parse(jsonMatch[0]);
    
    // Add IDs to each program
    const programsWithIds = vettedPrograms.map((program, index) => ({
      ...program,
      id: `vetted-${Date.now()}-${index}`
    }));

    // Sort by match score descending
    programsWithIds.sort((a, b) => b.matchScore - a.matchScore);

    console.log(`Vetted programs: ${programsWithIds.length} qualified`);
    return programsWithIds;

  } catch (error) {
    console.error("Error in vetResultsWithGemini:", error);
    throw error;
  }
}

export async function registerRoutes(
  httpServer: Server,
  app: Express,
): Promise<Server> {
  // Gemini API endpoint for bio analysis
  app.post("/api/analyze-bio", async (req, res) => {
    const { bio } = req.body;

    if (!bio || typeof bio !== "string") {
      return res.status(400).json({ error: "Bio text is required" });
    }

    try {
      const result = await analyzeBioForProfile(bio);
      return res.json(result);
    } catch (error) {
      console.error("Error in analyze-bio endpoint:", error);
      return res.json({ interests: [], vibe: "Neutral" });
    }
  });

  // Agent matching endpoint - matches youth profile to programs (DEPRECATED)
  app.post("/api/match", async (req, res) => {
    res.setHeader("X-Deprecated", "true");
    res.setHeader("X-Deprecated-Message", "Use /api/match-v2 instead. This endpoint will be removed in a future version.");
    
    const { age, zip, bio } = req.body;

    if (!age || !zip || !bio) {
      return res.status(400).json({ 
        error: "Youth profile requires age, zip, and bio fields" 
      });
    }

    try {
      console.log(`Match request for youth age ${age} in ${zip}`);
      console.log("Starting agent search workflow...");

      // Phase 0: Analyze bio for interests and personality (run in parallel with search)
      const [aiAnalysis, searchResults] = await Promise.all([
        analyzeBioForProfile(bio),
        performAgentSearch(age, zip, bio)
      ]);
      console.log(`AI Analysis complete:`, aiAnalysis);
      console.log(`Search phase complete: ${searchResults.length} results found`);

      // Phase 2: Vet - Filter results with Gemini
      const vettedMatches = await vetResultsWithGemini(searchResults, age, zip);
      console.log(`Vetting phase complete: ${vettedMatches.length} programs qualified`);

      return res.json({
        youthProfile: { age, zip, bio },
        aiAnalysis,
        matches: vettedMatches,
        searchResultsCount: searchResults.length,
        timestamp: new Date().toISOString(),
        status: "success"
      });
    } catch (error) {
      console.error("Error in match endpoint:", error);
      return res.status(500).json({ 
        error: "Failed to process match request",
        details: error instanceof Error ? error.message : "Unknown error"
      });
    }
  });

  // Google Custom Search API endpoint for finding programs
  app.post("/api/search-programs", async (req, res) => {
    const { query, interests, location } = req.body;

    if (!query || typeof query !== "string") {
      return res.status(400).json({ error: "Search query is required" });
    }

    const apiKey = process.env.GOOGLE_CUSTOM_SEARCH_API_KEY;
    const cx = process.env.GOOGLE_CUSTOM_SEARCH_CX;

    if (!apiKey || !cx) {
      console.error("Google Custom Search API credentials not found");
      return res.status(500).json({ 
        error: "Search service not configured",
        results: [] 
      });
    }

    try {
      // Build search query - combine user query with interests and location context
      let searchQuery = `${query} free programs for foster youth`;
      
      if (interests && Array.isArray(interests) && interests.length > 0) {
        searchQuery += ` ${interests.slice(0, 3).join(" ")}`;
      }
      
      if (location) {
        searchQuery += ` ${location}`;
      }

      const searchUrl = new URL("https://www.googleapis.com/customsearch/v1");
      searchUrl.searchParams.set("key", apiKey);
      searchUrl.searchParams.set("cx", cx);
      searchUrl.searchParams.set("q", searchQuery);
      searchUrl.searchParams.set("num", "10");

      console.log("Searching Google Custom Search:", searchQuery);

      const response = await fetch(searchUrl.toString());

      if (!response.ok) {
        const errorText = await response.text();
        console.error(`Google Custom Search error: ${response.status} - ${errorText}`);
        throw new Error(`Search API request failed: ${response.status}`);
      }

      const data = await response.json();
      
      // Transform Google search results into a structured format
      const results = (data.items || []).map((item: any, index: number) => ({
        id: `search-${index}`,
        title: item.title || "Unknown Program",
        description: item.snippet || "",
        link: item.link || "",
        displayLink: item.displayLink || "",
        source: "web_search"
      }));

      console.log(`Found ${results.length} search results`);

      return res.json({ 
        results,
        query: searchQuery,
        totalResults: data.searchInformation?.totalResults || "0"
      });

    } catch (error) {
      console.error("Error calling Google Custom Search API:", error);
      return res.status(500).json({ 
        error: "Search failed",
        results: [] 
      });
    }
  });

  // Phase 2: Enhanced profile analysis endpoint (v2)
  app.post("/api/analyze-profile-v2", async (req, res) => {
    const { age, zip, ethnicity, gender, bio } = req.body;

    const parsedAge = Number(age);
    const parsedBio = typeof bio === "string" ? bio.trim() : "";

    if (!Number.isFinite(parsedAge) || parsedAge <= 0) {
      return res.status(400).json({ 
        error: "Profile requires a valid numeric age" 
      });
    }

    if (!zip) {
      return res.status(400).json({ 
        error: "Profile requires a zip code" 
      });
    }

    if (!parsedBio || parsedBio.length === 0) {
      return res.status(400).json({ 
        error: "Profile requires a non-empty bio" 
      });
    }

    const input: YouthProfileInput = {
      age: parsedAge,
      zip: String(zip),
      ethnicity: ethnicity || "Not specified",
      gender: gender || "Not specified",
      bio: parsedBio,
    };

    try {
      const analysis = await analyzeProfile(input);
      return res.json({
        input,
        analysis,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      console.error("Error in analyze-profile-v2:", error);
      return res.status(500).json({
        error: "Failed to analyze profile",
        details: error instanceof Error ? error.message : "Unknown error",
      });
    }
  });

  // Phase 3: Query generation endpoint (v2)
  app.post("/api/generate-queries-v2", async (req, res) => {
    const { age, zip, ethnicity, gender, bio } = req.body;

    if (!age || !zip || !bio) {
      return res.status(400).json({
        error: "Profile requires age, zip, and bio fields",
      });
    }

    const input: YouthProfileInput = {
      age: Number(age),
      zip: String(zip),
      ethnicity: ethnicity || "Not specified",
      gender: gender || "Not specified",
      bio: String(bio),
    };

    try {
      const location = getLocationFromZip(input.zip);
      const analysis = await analyzeProfile(input);
      const queries = await generateAllQueries(input, analysis, location);

      return res.json({
        input,
        location,
        profileCompleteness: analysis.profileCompleteness,
        queries,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      console.error("Error in generate-queries-v2:", error);
      return res.status(500).json({
        error: "Failed to generate queries",
        details: error instanceof Error ? error.message : "Unknown error",
      });
    }
  });

  app.post("/api/search-and-filter-v2", async (req, res) => {
    const { age, zip, ethnicity, gender, bio } = req.body;

    if (!age || !zip || !bio) {
      return res.status(400).json({
        error: "Profile requires age, zip, and bio fields",
      });
    }

    const input: YouthProfileInput = {
      age: Number(age),
      zip: String(zip),
      ethnicity: ethnicity || "Not specified",
      gender: gender || "Not specified",
      bio: String(bio),
    };

    try {
      const location = getLocationFromZip(input.zip);
      const analysis = await analyzeProfile(input);
      const queries = await generateAllQueries(input, analysis, location);
      const searchResults = await executeSearchQueries(queries);
      const filterResult = await coarseFilterResults(
        searchResults.results,
        input,
        analysis,
        location
      );
      const topCandidates = getTopCandidates(
        filterResult.candidates,
        analysis.combined.searchInterests,
        15
      );

      return res.json({
        input,
        location,
        profileCompleteness: analysis.profileCompleteness,
        queries: {
          templateCount: queries.templateQueries.length,
          aiGeneratedCount: queries.aiGeneratedQueries.length,
          total: queries.totalQueries,
        },
        search: {
          totalResults: searchResults.results.length,
          queriesRun: searchResults.queriesRun,
        },
        filter: {
          candidatesCount: filterResult.candidateCount,
          discardedCount: filterResult.discarded.length,
          diagnosis: filterResult.diagnosis,
          topCandidatesCount: topCandidates.length,
        },
        topCandidates: topCandidates,
        discardedSample: filterResult.discarded.slice(0, 10),
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      console.error("Error in search-and-filter-v2:", error);
      return res.status(500).json({
        error: "Failed to search and filter",
        details: error instanceof Error ? error.message : "Unknown error",
      });
    }
  });

  app.post("/api/test-firecrawl", async (req, res) => {
    const { url, urls } = req.body;

    if (!isFirecrawlConfigured()) {
      return res.status(500).json({
        error: "Firecrawl not configured",
        message: "Please add FIRECRAWL_API_KEY to environment variables",
      });
    }

    try {
      if (url && typeof url === "string") {
        console.log(`Testing Firecrawl with single URL: ${url}`);
        const result = await fetchPage(url);
        
        const signupUrls = result.links ? findSignupUrls(result.links, url) : [];

        return res.json({
          result: {
            url: result.url,
            status: result.status,
            contentLength: result.content?.length || 0,
            contentPreview: result.content?.substring(0, 500) || null,
            linksCount: result.links?.length || 0,
            signupUrls: signupUrls,
            fetchedAt: result.fetchedAt,
          },
          timestamp: new Date().toISOString(),
        });
      }

      if (urls && Array.isArray(urls)) {
        console.log(`Testing Firecrawl with ${urls.length} URLs`);
        const results = await fetchPages(urls, 2, 500);

        return res.json({
          results: results.map(r => ({
            url: r.url,
            status: r.status,
            contentLength: r.content?.length || 0,
            linksCount: r.links?.length || 0,
            fetchedAt: r.fetchedAt,
          })),
          summary: {
            total: results.length,
            success: results.filter(r => r.status === "success").length,
            blocked: results.filter(r => r.status === "blocked").length,
            failed: results.filter(r => r.status === "failed").length,
          },
          timestamp: new Date().toISOString(),
        });
      }

      return res.status(400).json({
        error: "Please provide 'url' (string) or 'urls' (array)",
      });
    } catch (error) {
      console.error("Error in test-firecrawl:", error);
      return res.status(500).json({
        error: "Firecrawl test failed",
        details: error instanceof Error ? error.message : "Unknown error",
      });
    }
  });

  app.get("/api/firecrawl-status", (req, res) => {
    res.json({
      configured: isFirecrawlConfigured(),
      message: isFirecrawlConfigured() 
        ? "Firecrawl is configured and ready" 
        : "FIRECRAWL_API_KEY environment variable not set",
    });
  });

  app.post("/api/deep-inspect-v2", async (req, res) => {
    const { age, zip, ethnicity, gender, bio, maxCandidates } = req.body;

    if (!age || !zip || !bio) {
      return res.status(400).json({
        error: "Profile requires age, zip, and bio fields",
      });
    }

    const input: YouthProfileInput = {
      age: Number(age),
      zip: String(zip),
      ethnicity: ethnicity || "Not specified",
      gender: gender || "Not specified",
      bio: String(bio),
    };

    const candidateLimit = Math.min(maxCandidates || 10, 15);

    try {
      const location = getLocationFromZip(input.zip);
      const analysis = await analyzeProfile(input);
      const queries = await generateAllQueries(input, analysis, location);
      const searchResults = await executeSearchQueries(queries);
      const filterResult = await coarseFilterResults(
        searchResults.results,
        input,
        analysis,
        location
      );
      const topCandidates = getTopCandidates(
        filterResult.candidates,
        analysis.combined.searchInterests,
        candidateLimit
      );

      const programs = await deepInspectCandidates(
        topCandidates,
        input,
        analysis,
        location
      );

      const organized = organizeByTier(programs);

      return res.json({
        input,
        location,
        profileAnalysis: {
          completeness: analysis.profileCompleteness,
          interests: analysis.combined.searchInterests,
          formatPreference: analysis.combined.formatPreference,
        },
        pipeline: {
          queriesRun: queries.totalQueries,
          searchResults: searchResults.results.length,
          coarseFiltered: filterResult.candidateCount,
          deepInspected: topCandidates.length,
          programsExtracted: programs.length,
        },
        results: {
          bestBets: organized.bestBets,
          goodOptions: organized.goodOptions,
          worthExploring: organized.worthExploring,
          counts: {
            bestBets: organized.bestBets.length,
            goodOptions: organized.goodOptions.length,
            worthExploring: organized.worthExploring.length,
            total: programs.length,
          },
        },
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      console.error("Error in deep-inspect-v2:", error);
      return res.status(500).json({
        error: "Failed to deep inspect",
        details: error instanceof Error ? error.message : "Unknown error",
      });
    }
  });

  app.post("/api/orchestrated-search-v2", async (req, res) => {
    const { age, zip, ethnicity, gender, bio, maxCandidatesPerIteration, maxIterations } = req.body;

    if (!age || !zip || !bio) {
      return res.status(400).json({
        error: "Profile requires age, zip, and bio fields",
      });
    }

    const input: YouthProfileInput = {
      age: Number(age),
      zip: String(zip),
      ethnicity: ethnicity || "Not specified",
      gender: gender || "Not specified",
      bio: String(bio),
    };

    try {
      const location = getLocationFromZip(input.zip);
      const analysis = await analyzeProfile(input);
      const queries = await generateAllQueries(input, analysis, location);

      const result = await orchestrateSearch(
        input,
        analysis,
        location,
        queries,
        maxCandidatesPerIteration || 10,
        maxIterations || 3
      );

      return res.json({
        input,
        location,
        profileAnalysis: {
          completeness: analysis.profileCompleteness,
          interests: analysis.combined.searchInterests,
          formatPreference: analysis.combined.formatPreference,
          vibe: analysis.combined.vibe,
        },
        results: result.results,
        status: result.status,
        fallbackResources: result.fallbackResources,
        metadata: result.metadata,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      console.error("Error in orchestrated-search-v2:", error);
      return res.status(500).json({
        error: "Failed to execute orchestrated search",
        details: error instanceof Error ? error.message : "Unknown error",
      });
    }
  });

  app.post("/api/match-v2", async (req, res) => {
    const { age, zip, ethnicity, gender, bio } = req.body;

    if (!age || !zip || !bio) {
      return res.status(400).json({
        error: "Missing required fields",
        message: "Profile requires age, zip, and bio fields",
        requiredFields: ["age", "zip", "bio"],
        optionalFields: ["ethnicity", "gender"],
      });
    }

    const ageNum = Number(age);
    if (isNaN(ageNum) || ageNum < 10 || ageNum > 26) {
      return res.status(400).json({
        error: "Invalid age",
        message: "Age must be between 10 and 26",
      });
    }

    const zipStr = String(zip).trim();
    if (!/^\d{5}$/.test(zipStr)) {
      return res.status(400).json({
        error: "Invalid ZIP code",
        message: "ZIP code must be 5 digits",
      });
    }

    const input: YouthProfileInput = {
      age: ageNum,
      zip: zipStr,
      ethnicity: ethnicity || "Not specified",
      gender: gender || "Not specified",
      bio: String(bio).trim(),
    };

    try {
      console.log(`\n========================================`);
      console.log(`Match request: age=${input.age}, zip=${input.zip}`);
      console.log(`Bio: "${input.bio.substring(0, 100)}${input.bio.length > 100 ? '...' : ''}"`);
      console.log(`========================================\n`);

      const result = await findMatches(input);

      const transformedResults = transformResultsForFrontend(result.results);

      const response = {
        input: result.input,
        location: result.location,
        profileAnalysis: {
          interests: result.profileAnalysis.combined.searchInterests,
          vibe: result.profileAnalysis.combined.vibe,
          formatPreference: result.profileAnalysis.combined.formatPreference,
          goals: result.profileAnalysis.combined.goals,
          profileCompleteness: result.profileAnalysis.profileCompleteness,
        },
        results: transformedResults,
        status: result.status,
        fallbackResources: result.fallbackResources,
        metadata: result.metadata,
      };

      console.log(`\n========================================`);
      console.log(`Match complete: ${response.results.counts.total} programs found`);
      console.log(`Best bets: ${response.results.counts.bestBets}, Good options: ${response.results.counts.goodOptions}`);
      console.log(`Processing time: ${response.metadata.processingTimeMs}ms`);
      console.log(`========================================\n`);

      return res.json(response);
    } catch (error) {
      console.error("Error in match-v2:", error);
      
      return res.status(500).json({
        error: "Search failed",
        message: error instanceof Error ? error.message : "An unexpected error occurred",
        fallbackResources: getFallbackResources(),
        suggestion: "Please try again or use the resources below to find programs directly",
      });
    }
  });

  // SSE endpoint for real-time search progress
  // Usage: POST /api/match-v2/stream with JSON body { age, zip, bio, ethnicity?, gender? }
  // Returns Server-Sent Events with progress updates, final event contains complete results
  app.post("/api/match-v2/stream", async (req, res) => {
    const { age, zip, ethnicity, gender, bio } = req.body;

    if (!age || !zip || !bio) {
      return res.status(400).json({
        error: "Missing required fields",
        message: "Profile requires age, zip, and bio fields",
        requiredFields: ["age", "zip", "bio"],
        optionalFields: ["ethnicity", "gender"],
      });
    }

    const ageNum = Number(age);
    if (isNaN(ageNum) || ageNum < 10 || ageNum > 26) {
      return res.status(400).json({
        error: "Invalid age",
        message: "Age must be between 10 and 26",
      });
    }

    const zipStr = String(zip).trim();
    if (!/^\d{5}$/.test(zipStr)) {
      return res.status(400).json({
        error: "Invalid ZIP code",
        message: "ZIP code must be 5 digits",
      });
    }

    // Set SSE headers with anti-buffering to work in iframes/proxies
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();
    
    // Send initial comment to establish connection and flush proxy buffers
    res.write(": SSE connection established\n\n");

    // Track if client disconnected
    let clientDisconnected = false;
    req.on("close", () => {
      clientDisconnected = true;
      console.log("SSE client disconnected");
    });

    const emitter = createProgressEmitter(res);

    const input: YouthProfileInput = {
      age: ageNum,
      zip: zipStr,
      ethnicity: ethnicity || "Not specified",
      gender: gender || "Not specified",
      bio: String(bio).trim(),
    };

    try {
      console.log(`\n========================================`);
      console.log(`SSE Match request: age=${input.age}, zip=${input.zip}`);
      console.log(`Bio: "${input.bio.substring(0, 100)}${input.bio.length > 100 ? "..." : ""}"`);
      console.log(`========================================\n`);

      const result = await findMatches(input, { emitter });

      const transformedResults = transformResultsForFrontend(result.results);

      const response = {
        input: result.input,
        location: result.location,
        profileAnalysis: {
          interests: result.profileAnalysis.combined.searchInterests,
          vibe: result.profileAnalysis.combined.vibe,
          formatPreference: result.profileAnalysis.combined.formatPreference,
          goals: result.profileAnalysis.combined.goals,
          profileCompleteness: result.profileAnalysis.profileCompleteness,
        },
        results: transformedResults,
        status: result.status,
        fallbackResources: result.fallbackResources,
        metadata: result.metadata,
      };

      console.log(`\n========================================`);
      console.log(`SSE Match complete: ${response.results.counts.total} programs found`);
      console.log(`Best bets: ${response.results.counts.bestBets}, Good options: ${response.results.counts.goodOptions}`);
      console.log(`Processing time: ${response.metadata.processingTimeMs}ms`);
      console.log(`========================================\n`);

      emitter.complete(response);
    } catch (error) {
      console.error("Error in match-v2/stream:", error);
      emitter.error(error instanceof Error ? error.message : "An unexpected error occurred");
    }
  });

  const checkDevApiKey = (req: any, res: any): boolean => {
    const devKey = process.env.DEV_API_KEY;
    if (!devKey) {
      return true;
    }
    const providedKey = req.headers["x-dev-api-key"] || req.query.key;
    if (providedKey !== devKey) {
      res.status(401).json({ error: "Unauthorized - invalid or missing dev API key" });
      return false;
    }
    return true;
  };

  app.get("/api/search-sessions/:id/export", async (req, res) => {
    if (!checkDevApiKey(req, res)) return;

    const { getSearchSessionExport } = await import("./searchStorage");
    const { id } = req.params;

    if (!id) {
      return res.status(400).json({ error: "Session ID is required" });
    }

    try {
      const exportData = await getSearchSessionExport(id);

      if (!exportData) {
        return res.status(404).json({ error: "Search session not found" });
      }

      res.setHeader("Content-Type", "application/json");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="search-session-${id}.json"`
      );

      return res.json(exportData);
    } catch (error) {
      console.error("Error exporting search session:", error);
      return res.status(500).json({
        error: "Failed to export search session",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  });

  // Dev endpoint to get phase progress for debugging the progress UI
  // Protected by DEV_API_KEY since it exposes session data
  app.get("/api/search-sessions/:id/progress", async (req, res) => {
    if (!checkDevApiKey(req, res)) return;

    const { getSearchSessionExport } = await import("./searchStorage");
    const { id } = req.params;

    if (!id) {
      return res.status(400).json({ error: "Session ID is required" });
    }

    try {
      const exportData = await getSearchSessionExport(id);

      if (!exportData) {
        return res.status(404).json({ error: "Search session not found" });
      }

      // Map phase names from database (snake_case) to frontend (kebab-case)
      const phaseNameMap: Record<string, string> = {
        'profile_analysis': 'profile-analysis',
        'query_generation': 'query-generation',
        'search_execution': 'google-search',
        'google_search': 'google-search',
        'coarse_filter': 'coarse-filter',
        'firecrawl': 'firecrawl',
        'deep_inspection': 'deep-inspection',
        'quality_gate': 'quality-gate',
        'final_ranking': 'final-ranking'
      };

      const phaseDisplayNames: Record<string, string> = {
        'profile-analysis': 'Profile Analysis',
        'query-generation': 'Building Search Strategy',
        'google-search': 'Searching the Web',
        'coarse-filter': 'Filtering Results',
        'firecrawl': 'Reading Websites',
        'deep-inspection': 'Evaluating Programs',
        'quality-gate': 'Quality Check',
        'final-ranking': 'Organizing Results'
      };

      // Transform phase timings into the frontend PhaseProgress format
      const phases = (exportData.phaseTimings || []).map((timing) => {
        const normalizedPhase = phaseNameMap[timing.phaseName] || timing.phaseName;
        return {
          phase: normalizedPhase,
          displayName: phaseDisplayNames[normalizedPhase] || normalizedPhase,
          status: 'complete' as const,
          messages: [
            `Completed in ${timing.durationMs ? Math.round(timing.durationMs / 1000) + 's' : 'N/A'}`
          ],
          summary: `Completed in ${timing.durationMs ? Math.round(timing.durationMs / 1000) + 's' : 'N/A'}`
        };
      });

      // Only return non-sensitive session metadata
      return res.json({
        sessionId: id,
        phases,
        session: {
          status: exportData.session.status,
          totalDurationMs: exportData.session.totalDurationMs
        }
      });
    } catch (error) {
      console.error("Error fetching phase progress:", error);
      return res.status(500).json({
        error: "Failed to fetch phase progress",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  });

  // Public endpoint to load past search results for display in the UI
  app.get("/api/search-sessions/:id/results", async (req, res) => {
    const { getSearchSessionExport } = await import("./searchStorage");
    const { transformResultsForFrontend } = await import("./matchService");
    const { id } = req.params;

    if (!id) {
      return res.status(400).json({ error: "Session ID is required" });
    }

    try {
      const exportData = await getSearchSessionExport(id);

      if (!exportData) {
        return res.status(404).json({ error: "Search session not found" });
      }

      // Transform final programs into tiered results for frontend display
      // Merge DB columns with programDetails to ensure all required fields are present
      const programs = exportData.finalPrograms || [];
      
      const transformProgram = (p: typeof programs[0]) => {
        const details = (p.programDetails || {}) as Record<string, unknown>;
        
        // Start with DB row fallbacks, then spread programDetails to preserve all original fields
        const baseFields = {
          id: p.id,
          programName: p.programName,
          organization: p.organizationName,
          category: p.programType || p.focusArea,
          eligibility: p.ageRange || '',
          cost: p.cost || 'free',
          isFree: p.cost === 'free',
          format: p.format || 'in-person',
          location: p.location,
          signupUrl: p.signupUrl,
          sourceUrl: p.url,
          tier: p.tier,
        };
        
        // Spread programDetails last to preserve its complete structure (name, matchReasons, matchScore, etc.)
        return {
          ...baseFields,
          ...details,
        };
      };
      
      const bestBets = programs
        .filter(p => p.tier === "best-bet")
        .map(transformProgram);
      const goodOptions = programs
        .filter(p => p.tier === "good-option")
        .map(transformProgram);
      const worthExploring = programs
        .filter(p => p.tier === "worth-exploring")
        .map(transformProgram);

      // Parse profile analysis from session
      const session = exportData.session;
      const profileAnalysis = session.profileAnalysis || {};

      return res.json({
        sessionId: id,
        profileAnalysis,
        results: {
          bestBets,
          goodOptions,
          worthExploring,
          counts: {
            bestBets: bestBets.length,
            goodOptions: goodOptions.length,
            worthExploring: worthExploring.length,
            total: programs.length,
          },
        },
        metadata: {
          createdAt: session.createdAt,
          status: session.status,
          userAge: session.inputAge,
          userZip: session.inputZip,
        },
      });
    } catch (error) {
      console.error("Error loading search session results:", error);
      return res.status(500).json({
        error: "Failed to load search session",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  });

  app.get("/api/search-sessions", async (req, res) => {
    if (!checkDevApiKey(req, res)) return;

    const { getRecentSearchSessions } = await import("./searchStorage");
    const requestedLimit = parseInt(req.query.limit as string) || 20;
    const limit = Math.min(requestedLimit, 100);

    try {
      const sessions = await getRecentSearchSessions(limit);
      return res.json({ sessions, limit });
    } catch (error) {
      console.error("Error fetching search sessions:", error);
      return res.status(500).json({
        error: "Failed to fetch search sessions",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  });

  app.get("/api/health", (req, res) => {
    res.json({
      status: "healthy",
      timestamp: new Date().toISOString(),
      endpoints: {
        production: "/api/match-v2",
        legacy: "/api/match",
        export: "/api/search-sessions/:id/export",
        listSessions: "/api/search-sessions",
        test: [
          "/api/analyze-profile-v2",
          "/api/generate-queries-v2",
          "/api/search-and-filter-v2",
          "/api/deep-inspect-v2",
          "/api/orchestrated-search-v2",
        ],
      },
    });
  });

  return httpServer;
}

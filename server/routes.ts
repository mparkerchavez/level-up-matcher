import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";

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

    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      console.error("GEMINI_API_KEY not found in environment");
      return res.json({ interests: [], vibe: "Neutral" });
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
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            contents: [
              {
                parts: [{ text: prompt }],
              },
            ],
            generationConfig: {
              temperature: 0.3,
              maxOutputTokens: 512,
              thinkingConfig: {
                thinkingLevel: "minimal",
              },
            },
          }),
        },
      );

      if (!response.ok) {
        const errorText = await response.text();
        console.error(`Gemini API error: ${response.status} - ${errorText}`);
        throw new Error(`API request failed: ${response.status}`);
      }

      const data = await response.json();
      console.log("Gemini response:", JSON.stringify(data, null, 2));
      const textResponse =
        data.candidates?.[0]?.content?.parts?.[0]?.text || "";

      const jsonMatch = textResponse.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        return res.json({
          interests: Array.isArray(parsed.interests) ? parsed.interests : [],
          vibe: typeof parsed.vibe === "string" ? parsed.vibe : "Neutral",
        });
      }

      return res.json({ interests: [], vibe: "Neutral" });
    } catch (error) {
      console.error("Error calling Gemini API:", error);
      return res.json({ interests: [], vibe: "Neutral" });
    }
  });

  // Agent matching endpoint - matches youth profile to programs
  app.post("/api/match", async (req, res) => {
    const { age, zip, bio } = req.body;

    if (!age || !zip || !bio) {
      return res.status(400).json({ 
        error: "Youth profile requires age, zip, and bio fields" 
      });
    }

    // Mock function returning hardcoded Gold Standard data for testing
    const getGoldStandardMatches = (youthProfile: { age: number; zip: string; bio: string }) => {
      return {
        youthProfile,
        matches: [
          {
            id: "gs-001",
            programName: "Youth Leadership Academy",
            organization: "Foster Youth Foundation",
            category: "Leadership & Development",
            description: "A comprehensive leadership program designed specifically for foster youth ages 14-21. Includes mentorship, skill-building workshops, and college prep support.",
            eligibility: "Foster youth ages 14-21",
            location: "Los Angeles, CA",
            contact: "info@fosteryouthfoundation.org",
            matchScore: 95,
            matchReasons: ["Age appropriate", "Location match", "Interest alignment"]
          },
          {
            id: "gs-002",
            programName: "Creative Arts Initiative",
            organization: "Arts for All",
            category: "Arts & Culture",
            description: "Free art classes and creative expression workshops for underserved youth. Includes visual arts, music, and digital media.",
            eligibility: "Youth ages 12-18 from foster care or low-income backgrounds",
            location: "Various locations",
            contact: "programs@artsforall.org",
            matchScore: 88,
            matchReasons: ["Creative interests detected", "Age appropriate"]
          },
          {
            id: "gs-003",
            programName: "Tech Futures Program",
            organization: "Code for Youth",
            category: "Technology & STEM",
            description: "Learn coding, web development, and digital skills. Includes internship placement and job readiness training.",
            eligibility: "Foster youth ages 16-24",
            location: "Online + In-person (Multiple cities)",
            contact: "apply@codeforyouth.org",
            matchScore: 82,
            matchReasons: ["Technology interest", "Career preparation"]
          }
        ],
        timestamp: new Date().toISOString(),
        status: "success"
      };
    };

    try {
      const result = getGoldStandardMatches({ age, zip, bio });
      console.log(`Match request for youth age ${age} in ${zip}`);
      return res.json(result);
    } catch (error) {
      console.error("Error in match endpoint:", error);
      return res.status(500).json({ error: "Failed to process match request" });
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

  return httpServer;
}

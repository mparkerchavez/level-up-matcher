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

  return httpServer;
}

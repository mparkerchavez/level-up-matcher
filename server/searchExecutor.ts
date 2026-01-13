import type { SearchResult, GeneratedQueries } from "./types";

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export async function executeSearchQueries(
  queries: GeneratedQueries,
  sessionId?: string,
  iteration?: number
): Promise<{ results: SearchResult[]; queriesRun: number }> {
  const googleApiKey = process.env.GOOGLE_CUSTOM_SEARCH_API_KEY;
  const cx = process.env.GOOGLE_CUSTOM_SEARCH_CX;

  if (!googleApiKey || !cx) {
    console.error("Google Custom Search credentials not found");
    throw new Error("Google Custom Search not configured");
  }

  const allQueries = [
    ...queries.templateQueries,
    ...queries.aiGeneratedQueries,
  ];

  const allResults: SearchResult[] = [];
  const seenUrls = new Set<string>();
  const endpoint = "https://www.googleapis.com/customsearch/v1";

  for (let i = 0; i < allQueries.length; i++) {
    const query = allQueries[i];

    if (i > 0) {
      await delay(300);
    }

    const searchUrl = new URL(endpoint);
    searchUrl.searchParams.set("key", googleApiKey);
    searchUrl.searchParams.set("cx", cx);
    searchUrl.searchParams.set("q", query);
    searchUrl.searchParams.set("num", "7");

    console.log(`Searching (${i + 1}/${allQueries.length}): ${query}`);
    const startTime = Date.now();

    try {
      const response = await fetch(searchUrl.toString());
      const durationMs = Date.now() - startTime;

      if (!response.ok) {
        const errorText = await response.text();
        console.error(`Google search error for query "${query}": ${response.status} - ${errorText}`);
        if (sessionId) {
          const { logApiCall } = await import("./searchStorage");
          await logApiCall(sessionId, "google_search", endpoint, false, {
            statusCode: response.status,
            errorMessage: errorText,
            durationMs,
            iteration,
            metadata: { query },
          });
        }
        continue;
      }

      const data = await response.json();
      const items = data.items || [];

      if (sessionId) {
        const { logApiCall } = await import("./searchStorage");
        await logApiCall(sessionId, "google_search", endpoint, true, {
          statusCode: response.status,
          durationMs,
          iteration,
          metadata: { query, resultsCount: items.length },
        });
      }

      for (const item of items) {
        const url = item.link || "";
        
        if (url && !seenUrls.has(url)) {
          seenUrls.add(url);
          allResults.push({
            title: item.title || "Unknown",
            url: url,
            snippet: item.snippet || "",
            querySource: query,
          });
        }
      }
    } catch (error) {
      const durationMs = Date.now() - startTime;
      console.error(`Error searching for "${query}":`, error);
      if (sessionId) {
        const { logApiCall } = await import("./searchStorage");
        await logApiCall(sessionId, "google_search", endpoint, false, {
          errorMessage: error instanceof Error ? error.message : String(error),
          durationMs,
          iteration,
          metadata: { query },
        });
      }
    }
  }

  console.log(`Search complete: ${allResults.length} unique results from ${allQueries.length} queries`);
  
  return {
    results: allResults,
    queriesRun: allQueries.length,
  };
}

import type { FetchedPage } from "./types";

const FIRECRAWL_API_URL = "https://api.firecrawl.dev/v1/scrape";

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export async function fetchPage(url: string): Promise<FetchedPage> {
  const apiKey = process.env.FIRECRAWL_API_KEY;
  const startTime = Date.now();

  console.log(`\n[Firecrawl] Fetching: ${url}`);

  if (!apiKey) {
    console.error("[Firecrawl] FIRECRAWL_API_KEY not found");
    return {
      url,
      status: "failed",
      content: null,
      links: [],
      fetchedAt: new Date().toISOString(),
    };
  }

  const requestBody = {
    url: url,
    formats: ["markdown"],
    onlyMainContent: true,
    waitFor: 2000,
    timeout: 30000,
  };

  console.log(`[Firecrawl] Request: ${JSON.stringify(requestBody)}`);

  try {
    const response = await fetch(FIRECRAWL_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`,
      },
      body: JSON.stringify(requestBody),
    });

    const durationMs = Date.now() - startTime;

    if (!response.ok) {
      const errorText = await response.text();
      console.error(`[Firecrawl] HTTP Error for ${url}: ${response.status} - ${errorText} (${durationMs}ms)`);
      return {
        url,
        status: "failed",
        content: null,
        links: [],
        fetchedAt: new Date().toISOString(),
      };
    }

    const data = await response.json();

    if (!data.success) {
      console.error(`[Firecrawl] API Error for ${url}: ${data.error} (${durationMs}ms)`);
      return {
        url,
        status: "failed",
        content: null,
        links: [],
        fetchedAt: new Date().toISOString(),
      };
    }

    const markdown = data.data?.markdown || "";
    const links = data.data?.links || [];

    console.log(`[Firecrawl] Response for ${url}:`);
    console.log(`  Status: success, Duration: ${durationMs}ms`);
    console.log(`  Markdown length: ${markdown.length} chars`);
    console.log(`  Links found: ${links.length}`);
    
    if (markdown.length > 0) {
      const preview = markdown.substring(0, 500).replace(/\n/g, " ").trim();
      console.log(`  Content preview: ${preview}${markdown.length > 500 ? "..." : ""}`);
    }

    if (markdown.length < 100) {
      console.warn(`[Firecrawl] Minimal content (${markdown.length} chars) - marking as blocked`);
      return {
        url,
        status: "blocked",
        content: markdown || null,
        links: links,
        fetchedAt: new Date().toISOString(),
      };
    }

    return {
      url,
      status: "success",
      content: markdown,
      links: links,
      fetchedAt: new Date().toISOString(),
    };
  } catch (error) {
    const durationMs = Date.now() - startTime;
    console.error(`[Firecrawl] Exception for ${url} (${durationMs}ms):`, error);
    return {
      url,
      status: "failed",
      content: null,
      links: [],
      fetchedAt: new Date().toISOString(),
    };
  }
}

export async function fetchPages(
  urls: string[],
  maxConcurrent: number = 3,
  delayMs: number = 500
): Promise<FetchedPage[]> {
  const results: FetchedPage[] = [];
  const totalBatches = Math.ceil(urls.length / maxConcurrent);

  console.log(`\n========== FIRECRAWL BATCH FETCH START ==========`);
  console.log(`URLs to fetch: ${urls.length}`);
  console.log(`Batch size: ${maxConcurrent}, Total batches: ${totalBatches}`);
  console.log(`URLs: ${urls.map(u => u.substring(0, 60) + (u.length > 60 ? "..." : "")).join("\n       ")}`);

  for (let i = 0; i < urls.length; i += maxConcurrent) {
    const batch = urls.slice(i, i + maxConcurrent);
    const batchNum = Math.floor(i / maxConcurrent) + 1;
    
    console.log(`\n--- Firecrawl Batch ${batchNum}/${totalBatches} ---`);

    const batchPromises = batch.map(url => fetchPage(url));
    const batchResults = await Promise.all(batchPromises);
    
    results.push(...batchResults);

    if (i + maxConcurrent < urls.length) {
      await delay(delayMs);
    }
  }

  const successful = results.filter(r => r.status === "success").length;
  const failed = results.filter(r => r.status === "failed").length;
  const blocked = results.filter(r => r.status === "blocked").length;

  const totalContentLength = results
    .filter(r => r.content)
    .reduce((sum, r) => sum + (r.content?.length || 0), 0);

  console.log(`\n========== FIRECRAWL BATCH FETCH SUMMARY ==========`);
  console.log(`Results: ${successful} success, ${blocked} blocked, ${failed} failed out of ${urls.length} total`);
  console.log(`Total content scraped: ${(totalContentLength / 1024).toFixed(1)} KB`);
  
  for (const result of results) {
    const status = result.status === "success" ? "OK" : result.status === "blocked" ? "BLOCKED" : "FAILED";
    const contentLen = result.content?.length || 0;
    console.log(`  [${status}] ${result.url.substring(0, 70)}${result.url.length > 70 ? "..." : ""} (${contentLen} chars)`);
  }
  console.log(`===================================================\n`);

  return results;
}

export function isFirecrawlConfigured(): boolean {
  return !!process.env.FIRECRAWL_API_KEY;
}

export function findSignupUrls(links: string[], baseUrl: string): string[] {
  const signupPatterns = [
    /apply/i,
    /register/i,
    /signup/i,
    /sign-up/i,
    /enroll/i,
    /enrollment/i,
    /join/i,
    /application/i,
    /get-started/i,
    /getstarted/i,
  ];

  const formPatterns = [
    /forms\.google\.com/i,
    /typeform\.com/i,
    /jotform\.com/i,
    /surveymonkey\.com/i,
    /airtable\.com\/shr/i,
  ];

  const potentialUrls: string[] = [];

  for (const link of links) {
    for (const pattern of formPatterns) {
      if (pattern.test(link)) {
        potentialUrls.push(link);
        break;
      }
    }

    for (const pattern of signupPatterns) {
      if (pattern.test(link)) {
        potentialUrls.push(link);
        break;
      }
    }
  }

  return [...new Set(potentialUrls)];
}

export function truncateContent(content: string, maxLength: number = 15000): string {
  if (content.length <= maxLength) {
    return content;
  }

  const truncated = content.substring(0, maxLength);
  const lastParagraph = truncated.lastIndexOf("\n\n");
  
  if (lastParagraph > maxLength * 0.8) {
    return truncated.substring(0, lastParagraph) + "\n\n[Content truncated...]";
  }

  return truncated + "\n\n[Content truncated...]";
}

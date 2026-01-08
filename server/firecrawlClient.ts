import type { FetchedPage } from "./types";

const FIRECRAWL_API_URL = "https://api.firecrawl.dev/v1/scrape";

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export async function fetchPage(url: string): Promise<FetchedPage> {
  const apiKey = process.env.FIRECRAWL_API_KEY;

  if (!apiKey) {
    console.error("FIRECRAWL_API_KEY not found");
    return {
      url,
      status: "failed",
      content: null,
      links: [],
      fetchedAt: new Date().toISOString(),
    };
  }

  try {
    const response = await fetch(FIRECRAWL_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        url: url,
        formats: ["markdown"],
        onlyMainContent: true,
        waitFor: 2000,
        timeout: 30000,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error(`Firecrawl error for ${url}: ${response.status} - ${errorText}`);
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
      console.error(`Firecrawl failed for ${url}:`, data.error);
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

    if (markdown.length < 100) {
      console.warn(`Firecrawl returned minimal content for ${url}`);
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
    console.error(`Error fetching ${url}:`, error);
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

  for (let i = 0; i < urls.length; i += maxConcurrent) {
    const batch = urls.slice(i, i + maxConcurrent);
    
    console.log(`Fetching batch ${Math.floor(i / maxConcurrent) + 1}/${Math.ceil(urls.length / maxConcurrent)}: ${batch.length} pages`);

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

  console.log(`Fetch complete: ${successful} success, ${blocked} blocked, ${failed} failed out of ${urls.length} total`);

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

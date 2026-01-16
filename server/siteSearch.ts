import type { CoarseFilteredCandidate, ProfileAnalysis } from "./types";

/**
 * URL path patterns that indicate a GENERIC page (not program-specific)
 * These pages rarely have the program details we need for extraction
 */
const GENERIC_PATH_PATTERNS: RegExp[] = [
  // Root/homepage
  /^\/$/,
  /^\/index/,
  /^\/home/,
  
  // Location/branch pages
  /^\/locations?\b/,
  /^\/branches?\b/,
  /^\/centers?\b/,
  /^\/facilities/,
  
  // About/info pages
  /^\/about/,
  /^\/contact/,
  /^\/our-story/,
  /^\/mission/,
  /^\/team/,
  /^\/staff/,
  
  // Membership/donation pages
  /^\/join/,
  /^\/membership/,
  /^\/donate/,
  /^\/support/,
  /^\/give/,
  
  // News/blog
  /^\/news/,
  /^\/blog/,
  /^\/press/,
  /^\/events$/,
];

/**
 * URL path patterns that indicate a PROGRAM page (good for extraction)
 * If a URL matches these, we don't need to do a site search
 */
const PROGRAM_PATH_PATTERNS: RegExp[] = [
  /\/programs?\b/,
  /\/youth/,
  /\/teens?/,
  /\/kids/,
  /\/children/,
  /\/services/,
  /\/classes/,
  /\/activities/,
  /\/sports/,
  /\/arts?/,
  /\/music/,
  /\/education/,
  /\/mentorship/,
  /\/foster/,
  /\/summer/,
  /\/after-?school/,
];

/**
 * Check if a URL appears to be a generic page that needs site-specific search
 */
export function isGenericUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname.toLowerCase();
    
    // If it matches a program pattern, it's NOT generic
    for (const pattern of PROGRAM_PATH_PATTERNS) {
      if (pattern.test(path)) {
        return false;
      }
    }
    
    // If it matches a generic pattern, it IS generic
    for (const pattern of GENERIC_PATH_PATTERNS) {
      if (pattern.test(path)) {
        return true;
      }
    }
    
    // Short paths (1 segment or less) are usually generic
    const segments = path.split('/').filter(Boolean);
    if (segments.length <= 1) {
      return true;
    }
    
    return false;
  } catch {
    return false;
  }
}

/**
 * Extract the base domain from a URL for site: search
 */
export function extractDomain(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

/**
 * Build a site-specific search query to find program pages
 */
export function buildSiteSearchQuery(
  domain: string,
  interests: string[],
  age: number,
): string {
  // Take top 2-3 interests to keep query focused
  const topInterests = interests.slice(0, 3).join(' ');
  
  // Add age-appropriate term
  const ageTerm = age <= 12 ? 'kids' : age <= 17 ? 'youth teens' : 'young adults';
  
  // Build query: site:domain.com [interests] [age term] programs
  return `site:${domain} ${topInterests} ${ageTerm} programs`;
}

/**
 * Run a site-specific Google search and return the best URL
 */
export async function findProgramPageOnSite(
  domain: string,
  interests: string[],
  age: number,
  sessionId?: string,
): Promise<string | null> {
  const query = buildSiteSearchQuery(domain, interests, age);
  
  console.log(`Site search: "${query}"`);
  
  const apiKey = process.env.GOOGLE_API_KEY;
  const searchEngineId = process.env.GOOGLE_SEARCH_ENGINE_ID;
  
  if (!apiKey || !searchEngineId) {
    console.error("Google Search API credentials not configured");
    return null;
  }
  
  try {
    const url = new URL("https://www.googleapis.com/customsearch/v1");
    url.searchParams.set("key", apiKey);
    url.searchParams.set("cx", searchEngineId);
    url.searchParams.set("q", query);
    url.searchParams.set("num", "5"); // Get top 5 results
    
    const response = await fetch(url.toString());
    
    if (!response.ok) {
      console.error(`Site search failed: ${response.status}`);
      return null;
    }
    
    const data = await response.json();
    const items = data.items || [];
    
    if (items.length === 0) {
      console.log(`Site search: No results for ${domain}`);
      return null;
    }
    
    // Return the first result's URL
    const bestUrl = items[0].link;
    console.log(`Site search: Found ${bestUrl}`);
    
    return bestUrl;
  } catch (error) {
    console.error(`Site search error for ${domain}:`, error);
    return null;
  }
}

/**
 * Process candidates and replace generic URLs with better program page URLs
 * Returns updated candidates with improved URLs where possible
 */
export async function improveGenericUrls(
  candidates: CoarseFilteredCandidate[],
  analysis: ProfileAnalysis,
  age: number,
  sessionId?: string,
): Promise<CoarseFilteredCandidate[]> {
  const interests = analysis.combined.searchInterests;
  const improvedCandidates: CoarseFilteredCandidate[] = [];
  
  // Track domains we've already searched to avoid duplicate API calls
  const searchedDomains = new Set<string>();
  
  let replacedCount = 0;
  let skippedCount = 0;
  
  for (const candidate of candidates) {
    const domain = extractDomain(candidate.url);
    
    // Skip if we can't extract domain
    if (!domain) {
      improvedCandidates.push(candidate);
      continue;
    }
    
    // Skip if URL already looks like a program page
    if (!isGenericUrl(candidate.url)) {
      improvedCandidates.push(candidate);
      skippedCount++;
      continue;
    }
    
    // Skip if we've already searched this domain
    if (searchedDomains.has(domain)) {
      improvedCandidates.push(candidate);
      continue;
    }
    
    searchedDomains.add(domain);
    
    // Try to find a better URL
    const betterUrl = await findProgramPageOnSite(domain, interests, age, sessionId);
    
    if (betterUrl && betterUrl !== candidate.url) {
      // Replace with the better URL
      improvedCandidates.push({
        ...candidate,
        url: betterUrl,
        // Keep original URL in case we need it
        originalUrl: candidate.url,
      });
      replacedCount++;
      console.log(`Replaced: ${candidate.url} → ${betterUrl}`);
    } else {
      // Keep original
      improvedCandidates.push(candidate);
    }
  }
  
  console.log(`Site search summary: ${replacedCount} URLs replaced, ${skippedCount} already specific, ${candidates.length - replacedCount - skippedCount} unchanged`);
  
  return improvedCandidates;
}

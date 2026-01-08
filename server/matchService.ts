import type {
  YouthProfileInput,
  ProfileAnalysis,
  LocationContext,
  MatchResponse,
  Program,
  ResultsTiered,
} from "./types";
import { getLocationFromZip } from "./locationLookup";
import { analyzeProfile } from "./profileAnalyzer";
import { generateAllQueries } from "./queryGenerator";
import { orchestrateSearch } from "./iterationOrchestrator";

export interface MatchOptions {
  maxCandidatesPerIteration?: number;
  maxIterations?: number;
}

const DEFAULT_OPTIONS: MatchOptions = {
  maxCandidatesPerIteration: 10,
  maxIterations: 3,
};

export async function findMatches(
  input: YouthProfileInput,
  options: MatchOptions = {}
): Promise<MatchResponse> {
  const opts = { ...DEFAULT_OPTIONS, ...options };

  const location = getLocationFromZip(input.zip);

  const profileAnalysis = await analyzeProfile(input);

  const queries = await generateAllQueries(input, profileAnalysis, location);

  const searchResult = await orchestrateSearch(
    input,
    profileAnalysis,
    location,
    queries,
    opts.maxCandidatesPerIteration,
    opts.maxIterations
  );

  return {
    input,
    location,
    profileAnalysis,
    results: searchResult.results,
    status: searchResult.status,
    fallbackResources: searchResult.fallbackResources,
    metadata: searchResult.metadata,
  };
}

export function transformProgramForFrontend(program: Program): Program & { link: string } {
  return {
    ...program,
    link: program.signupUrl || program.sourceUrl,
  };
}

export function transformResultsForFrontend(results: ResultsTiered): ResultsTiered & {
  bestBets: (Program & { link: string })[];
  goodOptions: (Program & { link: string })[];
  worthExploring: (Program & { link: string })[];
} {
  return {
    bestBets: results.bestBets.map(transformProgramForFrontend),
    goodOptions: results.goodOptions.map(transformProgramForFrontend),
    worthExploring: results.worthExploring.map(transformProgramForFrontend),
    counts: results.counts,
  };
}

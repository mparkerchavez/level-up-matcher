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
import {
  createSearchSession,
  completeSearchSession,
  updateSearchSession,
  PhaseTimer,
  logApiCall,
} from "./searchStorage";
import { ProgressEmitter, createNoOpEmitter } from "./progressEmitter";

export interface MatchOptions {
  maxCandidatesPerIteration?: number;
  maxIterations?: number;
  emitter?: ProgressEmitter;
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
  const emitter = opts.emitter || createNoOpEmitter();
  const startTime = Date.now();

  const location = getLocationFromZip(input.zip);

  const session = await createSearchSession({
    inputAge: input.age,
    inputZip: input.zip,
    inputEthnicity: input.ethnicity || null,
    inputGender: input.gender || null,
    inputBio: input.bio,
    locationCity: location.city || null,
    locationState: location.state || null,
    locationCounty: location.county || null,
    status: "in_progress",
    profileAnalysis: null,
  });

  const sessionId = session.id;

  try {
    const profileTimer = new PhaseTimer(sessionId, "profile_analysis");
    const profileAnalysis = await analyzeProfile(input, sessionId);
    await profileTimer.complete({ interestsCount: profileAnalysis.combined?.searchInterests?.length || 0 });

    const extractedInterests = profileAnalysis.combined?.searchInterests || [];
    emitter.setUserInterests(extractedInterests);

    await emitter.emit("profile-analysis", {
      interests: extractedInterests,
      formatPreference: profileAnalysis.combined?.formatPreference || "any",
      completeness: profileAnalysis.profileCompleteness || "basic",
    });

    await updateSearchSession(sessionId, {
      profileAnalysis: JSON.parse(JSON.stringify(profileAnalysis)),
    });

    const queryTimer = new PhaseTimer(sessionId, "query_generation");
    const queries = await generateAllQueries(input, profileAnalysis, location, sessionId);
    await queryTimer.complete({
      templateCount: queries.templateQueries.length,
      aiCount: queries.aiGeneratedQueries.length,
    });

    const allQueries = [...queries.templateQueries, ...queries.aiGeneratedQueries];
    await emitter.emit("query-generation", {
      queryCount: allQueries.length,
      sampleQueries: allQueries.slice(0, 3),
    });

    const searchResult = await orchestrateSearch(
      input,
      profileAnalysis,
      location,
      queries,
      opts.maxCandidatesPerIteration,
      opts.maxIterations,
      sessionId,
      emitter
    );

    const totalDurationMs = Date.now() - startTime;

    await completeSearchSession(sessionId, searchResult.status.outcome, {
      rawResultsCount: searchResult.metadata.totalRawResults || 0,
      filteredCandidatesCount: searchResult.metadata.totalCandidates || 0,
      discardedCount: searchResult.metadata.totalDiscarded || 0,
      finalProgramsCount: searchResult.results.counts.total,
      iterationCount: searchResult.metadata.iterations || 1,
      totalDurationMs,
    });

    await emitter.emit("final-ranking", {
      bestBets: searchResult.results.counts.bestBets,
      goodOptions: searchResult.results.counts.goodOptions,
      worthExploring: searchResult.results.counts.worthExploring,
    });

    return {
      input,
      location,
      profileAnalysis,
      results: searchResult.results,
      status: searchResult.status,
      fallbackResources: searchResult.fallbackResources,
      metadata: searchResult.metadata,
    };
  } catch (error) {
    const totalDurationMs = Date.now() - startTime;
    await completeSearchSession(sessionId, "error", {
      rawResultsCount: 0,
      filteredCandidatesCount: 0,
      discardedCount: 0,
      finalProgramsCount: 0,
      iterationCount: 0,
      totalDurationMs,
    });
    throw error;
  }
}

export function transformProgramForFrontend(program: Program): Program & { link: string } {
  return {
    ...program,
    link: program.sourceUrl, // Always use source URL for "Learn More" - signupUrl is separate for "Apply"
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

import type {
  YouthProfileInput,
  ProfileAnalysis,
  LocationContext,
  Program,
  CoarseFilterResult,
  ResultsTiered,
  SearchStatus,
  SearchMetadata,
  FallbackResource,
  GeneratedQueries,
} from "./types";
import { executeSearchQueries } from "./searchExecutor";
import { coarseFilterResults, getTopCandidates } from "./coarseFilter";
import { deepInspectCandidates, organizeByTier } from "./deepInspector";
import {
  assessQuality,
  makeQualityDecision,
  diagnoseQualityIssues,
  generateRetryQueries,
  buildLimitedResultsMessage,
  QualityDiagnosis,
} from "./qualityGate";
import { getFallbackResources } from "./fallbackResources";

export interface OrchestrationResult {
  results: ResultsTiered;
  status: SearchStatus;
  fallbackResources: FallbackResource[];
  metadata: SearchMetadata;
}

export async function orchestrateSearch(
  input: YouthProfileInput,
  analysis: ProfileAnalysis,
  location: LocationContext,
  initialQueries: GeneratedQueries,
  maxCandidatesPerIteration: number = 10,
  maxIterations: number = 3
): Promise<OrchestrationResult> {
  const startTime = Date.now();
  const searchId = `search-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;

  let allPrograms: Program[] = [];
  let allQueriesRun: string[] = [];
  let totalPagesInspected = 0;
  let iterationCount = 0;
  let lastCoarseFilterResult: CoarseFilterResult | null = null;
  let lastDiagnosis: QualityDiagnosis | null = null;

  const templateQueries = [...initialQueries.templateQueries];
  const aiQueries = [...initialQueries.aiGeneratedQueries];
  let retryQueries: string[] = [];

  while (iterationCount < maxIterations) {
    iterationCount++;
    console.log(`\n=== Iteration ${iterationCount}/${maxIterations} ===`);

    let queriesToRun: string[];
    if (iterationCount === 1) {
      queriesToRun = [...templateQueries, ...aiQueries];
    } else {
      queriesToRun = retryQueries;
    }

    if (queriesToRun.length === 0) {
      console.log("No queries to run, ending iteration");
      break;
    }

    allQueriesRun.push(...queriesToRun);

    const searchResults = await executeSearchQueries({
      templateQueries: iterationCount === 1 ? templateQueries : [],
      aiGeneratedQueries: iterationCount === 1 ? aiQueries : queriesToRun,
      totalQueries: queriesToRun.length,
    });

    lastCoarseFilterResult = await coarseFilterResults(
      searchResults.results,
      input,
      analysis,
      location
    );

    const inspectedUrls = new Set(allPrograms.map(p => p.sourceUrl));
    const newCandidates = lastCoarseFilterResult.candidates.filter(
      c => !inspectedUrls.has(c.url)
    );
    const topCandidates = getTopCandidates(newCandidates, maxCandidatesPerIteration);

    console.log(`New candidates to inspect: ${topCandidates.length}`);

    if (topCandidates.length === 0) {
      console.log("No new candidates, checking if we should retry");
    } else {
      const newPrograms = await deepInspectCandidates(
        topCandidates,
        input,
        analysis,
        location
      );

      totalPagesInspected += topCandidates.length;
      allPrograms.push(...newPrograms);
      console.log(`Programs extracted this iteration: ${newPrograms.length}`);
    }

    const assessment = assessQuality(allPrograms);
    const decision = makeQualityDecision(assessment, iterationCount, maxIterations);

    console.log(`Quality decision: ${decision} (bestBets: ${assessment.bestBetsCount}, goodOptions: ${assessment.goodOptionsCount})`);

    if (decision === "proceed") {
      break;
    }

    if (decision === "limited-results") {
      lastDiagnosis = diagnoseQualityIssues(
        assessment,
        lastCoarseFilterResult,
        allPrograms,
        location
      );
      break;
    }

    lastDiagnosis = diagnoseQualityIssues(
      assessment,
      lastCoarseFilterResult,
      allPrograms,
      location
    );

    retryQueries = await generateRetryQueries(
      lastDiagnosis,
      input,
      analysis,
      location,
      allQueriesRun
    );

    console.log(`Generated ${retryQueries.length} retry queries for next iteration`);
  }

  const organized = organizeByTier(allPrograms);

  const finalAssessment = assessQuality(allPrograms);
  const hasGoodResults = finalAssessment.bestBetsCount >= 1 || finalAssessment.goodOptionsCount >= 2;

  let status: SearchStatus;
  if (allPrograms.length === 0) {
    status = {
      outcome: "no-results",
      limitedResultsMessage: lastDiagnosis
        ? buildLimitedResultsMessage(lastDiagnosis, finalAssessment, location, analysis)
        : {
            headline: "No programs found",
            diagnosis: "We couldn't find any programs matching this profile",
            suggestions: ["Try broadening the interests", "Consider online programs"],
            showEditPrompt: true,
          },
    };
  } else if (!hasGoodResults) {
    status = {
      outcome: "limited-results",
      limitedResultsMessage: lastDiagnosis
        ? buildLimitedResultsMessage(lastDiagnosis, finalAssessment, location, analysis)
        : undefined,
    };
  } else {
    status = { outcome: "success" };
  }

  const metadata: SearchMetadata = {
    searchId,
    timestamp: new Date().toISOString(),
    processingTimeMs: Date.now() - startTime,
    iterationCount,
    totalQueriesRun: allQueriesRun.length,
    totalPagesInspected,
    queryBreakdown: {
      templateQueries: templateQueries.length,
      aiGeneratedQueries: aiQueries.length,
      retryQueries: allQueriesRun.length - templateQueries.length - aiQueries.length,
    },
  };

  return {
    results: {
      bestBets: organized.bestBets,
      goodOptions: organized.goodOptions,
      worthExploring: organized.worthExploring,
      counts: {
        bestBets: organized.bestBets.length,
        goodOptions: organized.goodOptions.length,
        worthExploring: organized.worthExploring.length,
        total: allPrograms.length,
      },
    },
    status,
    fallbackResources: getFallbackResources(),
    metadata,
  };
}

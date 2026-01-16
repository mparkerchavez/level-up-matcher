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
import {
  saveRawSearchResults,
  saveFilteredCandidates,
  saveDiscardedResults,
  saveFinalPrograms,
  saveGeneratedQueries,
  PhaseTimer,
} from "./searchStorage";
import { ProgressEmitter, createNoOpEmitter } from "./progressEmitter";
import { improveGenericUrls } from "./siteSearch";

export interface OrchestrationResult {
  results: ResultsTiered;
  status: SearchStatus;
  fallbackResources: FallbackResource[];
  metadata: SearchMetadata & {
    totalRawResults?: number;
    totalCandidates?: number;
    totalDiscarded?: number;
    iterations?: number;
  };
}

export async function orchestrateSearch(
  input: YouthProfileInput,
  analysis: ProfileAnalysis,
  location: LocationContext,
  initialQueries: GeneratedQueries,
  maxCandidatesPerIteration: number = 10,
  maxIterations: number = 3,
  sessionId?: string,
  emitter?: ProgressEmitter
): Promise<OrchestrationResult> {
  const progressEmitter = emitter || createNoOpEmitter();
  const startTime = Date.now();
  const searchId = `search-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;

  let allPrograms: Program[] = [];
  let allQueriesRun: string[] = [];
  let totalPagesInspected = 0;
  let iterationCount = 0;
  let lastCoarseFilterResult: CoarseFilterResult | null = null;
  let lastDiagnosis: QualityDiagnosis | null = null;
  let totalRetryQueriesRun = 0;
  let totalRawResults = 0;
  let totalFilteredCandidates = 0;
  let totalDiscarded = 0;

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
      if (lastCoarseFilterResult) {
        const assessment = assessQuality(allPrograms);
        lastDiagnosis = diagnoseQualityIssues(
          assessment,
          lastCoarseFilterResult,
          allPrograms,
          location
        );
      } else {
        lastDiagnosis = {
          primaryIssue: "No new search angles available",
          details: "Unable to generate additional unique search queries",
          retryStrategy: "broaden-search",
        };
      }
      break;
    }

    allQueriesRun.push(...queriesToRun);
    
    if (iterationCount > 1) {
      totalRetryQueriesRun += queriesToRun.length;
      
      if (sessionId) {
        await saveGeneratedQueries(
          queriesToRun.map((q) => ({
            sessionId,
            queryText: q,
            queryType: "retry",
            iteration: iterationCount,
            resultsCount: null,
          }))
        );
      }
    }

    const searchTimer = sessionId ? new PhaseTimer(sessionId, "search_execution", iterationCount) : null;
    const searchResults = await executeSearchQueries({
      templateQueries: iterationCount === 1 ? templateQueries : [],
      aiGeneratedQueries: iterationCount === 1 ? aiQueries : queriesToRun,
      totalQueries: queriesToRun.length,
    }, sessionId, iterationCount);
    if (searchTimer) {
      await searchTimer.complete({ resultsCount: searchResults.results.length });
    }

    totalRawResults += searchResults.results.length;

    await progressEmitter.emit("google-search", {
      totalResults: searchResults.results.length,
      iteration: iterationCount,
    });

    if (sessionId && searchResults.results.length > 0) {
      await saveRawSearchResults(
        searchResults.results.map((r, idx) => ({
          sessionId,
          queryId: null,
          url: r.url,
          title: r.title || null,
          snippet: r.snippet || null,
          searchPosition: idx + 1,
        }))
      );
    }

    const filterTimer = sessionId ? new PhaseTimer(sessionId, "coarse_filter", iterationCount) : null;
    lastCoarseFilterResult = await coarseFilterResults(
      searchResults.results,
      input,
      analysis,
      location,
      sessionId,
      iterationCount
    );
    if (filterTimer) {
      await filterTimer.complete({
        candidatesCount: lastCoarseFilterResult.candidateCount,
        discardedCount: lastCoarseFilterResult.discarded.length,
      });
    }

    totalFilteredCandidates += lastCoarseFilterResult.candidateCount;
    totalDiscarded += lastCoarseFilterResult.discarded.length;

    await progressEmitter.emit("coarse-filter", {
      kept: lastCoarseFilterResult.candidateCount,
      discarded: lastCoarseFilterResult.discarded.length,
      iteration: iterationCount,
    });

    if (sessionId) {
      if (lastCoarseFilterResult.candidates.length > 0) {
        await saveFilteredCandidates(
          lastCoarseFilterResult.candidates.map((c) => ({
            sessionId,
            url: c.url,
            title: c.title || null,
            snippet: c.snippet || null,
            coarseScore: c.coarseScore ?? null,
            dominatedCategory: c.dominated || null,
            iteration: iterationCount,
          }))
        );
      }

      if (lastCoarseFilterResult.discarded.length > 0) {
        await saveDiscardedResults(
          lastCoarseFilterResult.discarded.map((d) => ({
            sessionId,
            url: d.url,
            title: null,
            snippet: null,
            discardReason: d.reason,
            iteration: iterationCount,
          }))
        );
      }
    }

    const inspectedUrls = new Set(allPrograms.map(p => p.sourceUrl));
    const newCandidates = lastCoarseFilterResult.candidates.filter(
      c => !inspectedUrls.has(c.url)
    );
    const topCandidates = getTopCandidates(
      newCandidates,
      analysis.combined.searchInterests,
      maxCandidatesPerIteration
    );

    console.log(`New candidates to inspect: ${topCandidates.length}`);

    if (topCandidates.length === 0) {
      console.log("No new candidates, checking if we should retry");
    } else {
      // Improve generic URLs before sending to Firecrawl
      await progressEmitter.emit("site-search", {
        candidatesChecked: topCandidates.length,
        iteration: iterationCount,
      });
      
      const improvedCandidates = await improveGenericUrls(
        topCandidates,
        analysis,
        input.age,
        sessionId
      );

      await progressEmitter.emit("firecrawl", {
        pagesScraped: improvedCandidates.length,
        iteration: iterationCount,
      });

      const inspectTimer = sessionId ? new PhaseTimer(sessionId, "deep_inspection", iterationCount) : null;
      const newPrograms = await deepInspectCandidates(
        improvedCandidates,
        input,
        analysis,
        location,
        sessionId,
        iterationCount,
        progressEmitter
      );
      if (inspectTimer) {
        await inspectTimer.complete({
          candidatesInspected: improvedCandidates.length,
          programsExtracted: newPrograms.length,
        });
      }

      totalPagesInspected += improvedCandidates.length;
      allPrograms.push(...newPrograms);
      console.log(`Programs extracted this iteration: ${newPrograms.length}`);

      await progressEmitter.emit("deep-inspection", {
        programsEvaluated: newPrograms.length,
        programNames: newPrograms.slice(0, 5).map(p => p.programName),
        iteration: iterationCount,
      });
    }

    const assessment = assessQuality(allPrograms);
    const decision = makeQualityDecision(assessment, iterationCount, maxIterations);

    console.log(`Quality decision: ${decision} (bestBets: ${assessment.bestBetsCount}, goodOptions: ${assessment.goodOptionsCount})`);

    await progressEmitter.emit("quality-gate", {
      passed: decision === "proceed",
      retryReason: decision === "iterate" ? "Looking for more high-quality matches" : null,
      bestBetsCount: assessment.bestBetsCount,
      goodOptionsCount: assessment.goodOptionsCount,
      iteration: iterationCount,
    });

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

  if (sessionId && allPrograms.length > 0) {
    await saveFinalPrograms(
      allPrograms.map((p) => ({
        sessionId,
        programName: p.programName,
        organizationName: p.organization || null,
        url: p.sourceUrl,
        signupUrl: p.signupUrl || null,
        tier: p.tier || "worth-exploring",
        programType: p.category || null,
        focusArea: p.category || null,
        ageRange: p.eligibility || null,
        cost: p.cost || null,
        location: p.location || null,
        format: p.format || null,
        whyGoodFit: p.matchReasons?.join(", ") || null,
        programDetails: JSON.parse(JSON.stringify(p)),
      }))
    );
  }

  const finalAssessment = assessQuality(allPrograms);
  const totalGood = finalAssessment.bestBetsCount + finalAssessment.goodOptionsCount;
  const hasGoodResults = totalGood >= 3;

  if (!lastDiagnosis && !hasGoodResults) {
    lastDiagnosis = {
      primaryIssue: "Limited programs found matching this profile",
      details: `Found ${totalGood} quality matches out of ${allPrograms.length} total programs`,
      retryStrategy: "broaden-search",
    };
  }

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
        : {
            headline: "We found fewer matches than expected",
            diagnosis: "The combination of interests, age, and location has few matching programs",
            suggestions: ["Add more details about their interests", "Consider online programs"],
            showEditPrompt: true,
          },
    };
  } else {
    status = { outcome: "success" };
  }

  const metadata: SearchMetadata & {
    totalRawResults?: number;
    totalCandidates?: number;
    totalDiscarded?: number;
    iterations?: number;
  } = {
    searchId,
    timestamp: new Date().toISOString(),
    processingTimeMs: Date.now() - startTime,
    iterationCount,
    totalQueriesRun: allQueriesRun.length,
    totalPagesInspected,
    queryBreakdown: {
      templateQueries: templateQueries.length,
      aiGeneratedQueries: aiQueries.length,
      retryQueries: totalRetryQueriesRun,
    },
    totalRawResults,
    totalCandidates: totalFilteredCandidates,
    totalDiscarded,
    iterations: iterationCount,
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

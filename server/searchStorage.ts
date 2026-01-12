import { db } from "./db";
import { eq } from "drizzle-orm";
import {
  searchSessions,
  generatedQueries,
  rawSearchResults,
  filteredCandidates,
  discardedResults,
  finalPrograms,
  phaseTimings,
  apiCallLogs,
  type InsertSearchSession,
  type InsertGeneratedQuery,
  type InsertRawSearchResult,
  type InsertFilteredCandidate,
  type InsertDiscardedResult,
  type InsertFinalProgram,
  type InsertPhaseTiming,
  type InsertApiCallLog,
  type SearchSession,
} from "@shared/schema";

export async function createSearchSession(
  input: InsertSearchSession
): Promise<SearchSession> {
  const [session] = await db.insert(searchSessions).values(input).returning();
  return session;
}

export async function updateSearchSession(
  sessionId: string,
  updates: Partial<InsertSearchSession>
): Promise<void> {
  await db
    .update(searchSessions)
    .set(updates)
    .where(eq(searchSessions.id, sessionId));
}

export async function completeSearchSession(
  sessionId: string,
  status: string,
  metrics: {
    rawResultsCount: number;
    filteredCandidatesCount: number;
    discardedCount: number;
    finalProgramsCount: number;
    iterationCount: number;
    totalDurationMs: number;
  }
): Promise<void> {
  await db
    .update(searchSessions)
    .set({
      completedAt: new Date(),
      status,
      ...metrics,
    })
    .where(eq(searchSessions.id, sessionId));
}

export async function saveGeneratedQueries(
  queries: InsertGeneratedQuery[]
): Promise<string[]> {
  if (queries.length === 0) return [];
  const inserted = await db.insert(generatedQueries).values(queries).returning({ id: generatedQueries.id });
  return inserted.map((q) => q.id);
}

export async function saveRawSearchResults(
  results: InsertRawSearchResult[]
): Promise<void> {
  if (results.length === 0) return;
  await db.insert(rawSearchResults).values(results);
}

export async function saveFilteredCandidates(
  candidates: InsertFilteredCandidate[]
): Promise<void> {
  if (candidates.length === 0) return;
  await db.insert(filteredCandidates).values(candidates);
}

export async function saveDiscardedResults(
  discarded: InsertDiscardedResult[]
): Promise<void> {
  if (discarded.length === 0) return;
  await db.insert(discardedResults).values(discarded);
}

export async function saveFinalPrograms(
  programs: InsertFinalProgram[]
): Promise<void> {
  if (programs.length === 0) return;
  await db.insert(finalPrograms).values(programs);
}

export async function savePhaseTiming(
  timing: InsertPhaseTiming
): Promise<void> {
  await db.insert(phaseTimings).values(timing);
}

export async function saveApiCallLog(
  log: InsertApiCallLog
): Promise<void> {
  await db.insert(apiCallLogs).values(log);
}

export async function getSearchSession(
  sessionId: string
): Promise<SearchSession | undefined> {
  const [session] = await db
    .select()
    .from(searchSessions)
    .where(eq(searchSessions.id, sessionId));
  return session;
}

export async function getRecentSearchSessions(
  limit: number = 20
): Promise<SearchSession[]> {
  return db
    .select()
    .from(searchSessions)
    .orderBy(searchSessions.createdAt)
    .limit(limit);
}

export class PhaseTimer {
  private sessionId: string;
  private phaseName: string;
  private startTime: Date;
  private iteration: number;

  constructor(sessionId: string, phaseName: string, iteration: number = 1) {
    this.sessionId = sessionId;
    this.phaseName = phaseName;
    this.startTime = new Date();
    this.iteration = iteration;
  }

  async complete(metadata?: Record<string, unknown>): Promise<void> {
    const completedAt = new Date();
    const durationMs = completedAt.getTime() - this.startTime.getTime();

    await savePhaseTiming({
      sessionId: this.sessionId,
      phaseName: this.phaseName,
      startedAt: this.startTime,
      completedAt,
      durationMs,
      iteration: this.iteration,
      metadata: metadata ?? null,
    });
  }
}

export async function logApiCall(
  sessionId: string,
  apiName: string,
  endpoint: string | null,
  success: boolean,
  options: {
    statusCode?: number;
    errorMessage?: string;
    durationMs?: number;
    iteration?: number;
    metadata?: Record<string, unknown>;
  } = {}
): Promise<void> {
  await saveApiCallLog({
    sessionId,
    apiName,
    endpoint,
    success: success ? "true" : "false",
    statusCode: options.statusCode ?? null,
    errorMessage: options.errorMessage ?? null,
    durationMs: options.durationMs ?? null,
    iteration: options.iteration ?? 1,
    metadata: options.metadata ?? null,
  });
}

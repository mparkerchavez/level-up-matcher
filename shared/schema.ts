import { sql, relations } from "drizzle-orm";
import { pgTable, text, varchar, integer, timestamp, jsonb, real } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  username: text("username").notNull().unique(),
  password: text("password").notNull(),
});

export const insertUserSchema = createInsertSchema(users).pick({
  username: true,
  password: true,
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;

export const searchSessions = pgTable("search_sessions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
  
  inputAge: integer("input_age").notNull(),
  inputZip: varchar("input_zip", { length: 10 }).notNull(),
  inputEthnicity: text("input_ethnicity"),
  inputGender: text("input_gender"),
  inputBio: text("input_bio").notNull(),
  
  locationCity: text("location_city"),
  locationState: text("location_state"),
  locationCounty: text("location_county"),
  
  status: text("status").notNull().default("in_progress"),
  
  rawResultsCount: integer("raw_results_count").default(0),
  filteredCandidatesCount: integer("filtered_candidates_count").default(0),
  discardedCount: integer("discarded_count").default(0),
  finalProgramsCount: integer("final_programs_count").default(0),
  
  iterationCount: integer("iteration_count").default(0),
  totalDurationMs: integer("total_duration_ms"),
  
  profileAnalysis: jsonb("profile_analysis"),
});

export const searchSessionsRelations = relations(searchSessions, ({ many }) => ({
  generatedQueries: many(generatedQueries),
  rawSearchResults: many(rawSearchResults),
  filteredCandidates: many(filteredCandidates),
  discardedResults: many(discardedResults),
  finalPrograms: many(finalPrograms),
  phaseTimings: many(phaseTimings),
  apiCallLogs: many(apiCallLogs),
}));

export const generatedQueries = pgTable("generated_queries", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: varchar("session_id").notNull().references(() => searchSessions.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  
  queryText: text("query_text").notNull(),
  queryType: text("query_type").notNull(),
  iteration: integer("iteration").default(1),
  
  resultsCount: integer("results_count").default(0),
});

export const generatedQueriesRelations = relations(generatedQueries, ({ one }) => ({
  session: one(searchSessions, {
    fields: [generatedQueries.sessionId],
    references: [searchSessions.id],
  }),
}));

export const rawSearchResults = pgTable("raw_search_results", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: varchar("session_id").notNull().references(() => searchSessions.id, { onDelete: "cascade" }),
  queryId: varchar("query_id").references(() => generatedQueries.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  
  url: text("url").notNull(),
  title: text("title"),
  snippet: text("snippet"),
  
  searchPosition: integer("search_position"),
});

export const rawSearchResultsRelations = relations(rawSearchResults, ({ one }) => ({
  session: one(searchSessions, {
    fields: [rawSearchResults.sessionId],
    references: [searchSessions.id],
  }),
  query: one(generatedQueries, {
    fields: [rawSearchResults.queryId],
    references: [generatedQueries.id],
  }),
}));

export const filteredCandidates = pgTable("filtered_candidates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: varchar("session_id").notNull().references(() => searchSessions.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  
  url: text("url").notNull(),
  title: text("title"),
  snippet: text("snippet"),
  
  coarseScore: real("coarse_score"),
  dominatedCategory: text("dominated_category"),
  
  iteration: integer("iteration").default(1),
});

export const filteredCandidatesRelations = relations(filteredCandidates, ({ one }) => ({
  session: one(searchSessions, {
    fields: [filteredCandidates.sessionId],
    references: [searchSessions.id],
  }),
}));

export const discardedResults = pgTable("discarded_results", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: varchar("session_id").notNull().references(() => searchSessions.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  
  url: text("url").notNull(),
  title: text("title"),
  snippet: text("snippet"),
  
  discardReason: text("discard_reason").notNull(),
  
  iteration: integer("iteration").default(1),
});

export const discardedResultsRelations = relations(discardedResults, ({ one }) => ({
  session: one(searchSessions, {
    fields: [discardedResults.sessionId],
    references: [searchSessions.id],
  }),
}));

export const finalPrograms = pgTable("final_programs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: varchar("session_id").notNull().references(() => searchSessions.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  
  programName: text("program_name").notNull(),
  organizationName: text("organization_name"),
  url: text("url").notNull(),
  signupUrl: text("signup_url"),
  
  tier: text("tier").notNull(),
  
  programType: text("program_type"),
  focusArea: text("focus_area"),
  ageRange: text("age_range"),
  cost: text("cost"),
  location: text("location"),
  format: text("format"),
  
  whyGoodFit: text("why_good_fit"),
  
  programDetails: jsonb("program_details"),
});

export const finalProgramsRelations = relations(finalPrograms, ({ one }) => ({
  session: one(searchSessions, {
    fields: [finalPrograms.sessionId],
    references: [searchSessions.id],
  }),
}));

export const phaseTimings = pgTable("phase_timings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: varchar("session_id").notNull().references(() => searchSessions.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  
  phaseName: text("phase_name").notNull(),
  startedAt: timestamp("started_at").notNull(),
  completedAt: timestamp("completed_at"),
  durationMs: integer("duration_ms"),
  
  iteration: integer("iteration").default(1),
  metadata: jsonb("metadata"),
});

export const phaseTimingsRelations = relations(phaseTimings, ({ one }) => ({
  session: one(searchSessions, {
    fields: [phaseTimings.sessionId],
    references: [searchSessions.id],
  }),
}));

export const apiCallLogs = pgTable("api_call_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: varchar("session_id").notNull().references(() => searchSessions.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  
  apiName: text("api_name").notNull(),
  endpoint: text("endpoint"),
  
  success: text("success").notNull(),
  statusCode: integer("status_code"),
  errorMessage: text("error_message"),
  
  durationMs: integer("duration_ms"),
  
  iteration: integer("iteration").default(1),
  metadata: jsonb("metadata"),
});

export const apiCallLogsRelations = relations(apiCallLogs, ({ one }) => ({
  session: one(searchSessions, {
    fields: [apiCallLogs.sessionId],
    references: [searchSessions.id],
  }),
}));

export const insertSearchSessionSchema = createInsertSchema(searchSessions).omit({
  id: true,
  createdAt: true,
});
export type InsertSearchSession = z.infer<typeof insertSearchSessionSchema>;
export type SearchSession = typeof searchSessions.$inferSelect;

export const insertGeneratedQuerySchema = createInsertSchema(generatedQueries).omit({
  id: true,
  createdAt: true,
});
export type InsertGeneratedQuery = z.infer<typeof insertGeneratedQuerySchema>;
export type GeneratedQuery = typeof generatedQueries.$inferSelect;

export const insertRawSearchResultSchema = createInsertSchema(rawSearchResults).omit({
  id: true,
  createdAt: true,
});
export type InsertRawSearchResult = z.infer<typeof insertRawSearchResultSchema>;
export type RawSearchResult = typeof rawSearchResults.$inferSelect;

export const insertFilteredCandidateSchema = createInsertSchema(filteredCandidates).omit({
  id: true,
  createdAt: true,
});
export type InsertFilteredCandidate = z.infer<typeof insertFilteredCandidateSchema>;
export type FilteredCandidate = typeof filteredCandidates.$inferSelect;

export const insertDiscardedResultSchema = createInsertSchema(discardedResults).omit({
  id: true,
  createdAt: true,
});
export type InsertDiscardedResult = z.infer<typeof insertDiscardedResultSchema>;
export type DiscardedResult = typeof discardedResults.$inferSelect;

export const insertFinalProgramSchema = createInsertSchema(finalPrograms).omit({
  id: true,
  createdAt: true,
});
export type InsertFinalProgram = z.infer<typeof insertFinalProgramSchema>;
export type FinalProgram = typeof finalPrograms.$inferSelect;

export const insertPhaseTimingSchema = createInsertSchema(phaseTimings).omit({
  id: true,
  createdAt: true,
});
export type InsertPhaseTiming = z.infer<typeof insertPhaseTimingSchema>;
export type PhaseTiming = typeof phaseTimings.$inferSelect;

export const insertApiCallLogSchema = createInsertSchema(apiCallLogs).omit({
  id: true,
  createdAt: true,
});
export type InsertApiCallLog = z.infer<typeof insertApiCallLogSchema>;
export type ApiCallLog = typeof apiCallLogs.$inferSelect;

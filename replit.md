# replit.md

## Overview

This is a youth program finder application that helps connect young people with local community-based organizations (CBOs) and free programs. The app features an AI-powered bio analysis system using Google's Gemini API to extract interests and personality traits from user descriptions, then matches them with relevant programs in the Los Angeles area. Programs are categorized by type (Sports, Arts, Gaming/Tech), location zones, age ranges, and accessibility features like scholarships.

## User Preferences

Preferred communication style: Simple, everyday language.

## System Architecture

### Frontend Architecture
- **Framework**: React with TypeScript, built using Vite
- **Styling**: Tailwind CSS with shadcn/ui component library (New York style variant)
- **State Management**: TanStack React Query for server state
- **Component Structure**: Client code lives in `client/src/` with UI components in `client/src/components/ui/`
- **Path Aliases**: `@/` maps to `client/src/`, `@shared/` maps to `shared/`

### Backend Architecture
- **Framework**: Express.js with TypeScript
- **Server Entry**: `server/index.ts` initializes the HTTP server
- **API Routes**: Defined in `server/routes.ts`
- **Development**: Uses Vite middleware for HMR during development
- **Production**: Static files served from `dist/public`

### Build System
- **Development**: `tsx` for TypeScript execution with hot reloading
- **Production Build**: Custom build script using esbuild for server bundling and Vite for client
- **Output**: Server bundles to `dist/index.cjs`, client to `dist/public`

### Data Layer
- **ORM**: Drizzle ORM with PostgreSQL dialect
- **Schema Location**: `shared/schema.ts` contains database table definitions
- **Validation**: Zod schemas generated from Drizzle schemas via drizzle-zod
- **Migrations**: Output to `./migrations` directory
- **Database Connection**: `server/db.ts` - PostgreSQL connection pool and Drizzle instance
- **Storage**: `server/storage.ts` - DatabaseStorage for user management

### Search Data Storage
The application stores comprehensive search data for debugging and analytics in PostgreSQL:

- **search_sessions**: Main record for each search with user input, location, status, metrics, and profile analysis
- **generated_queries**: All template and AI-generated search queries used in each session
- **raw_search_results**: Every result from Google Custom Search with URL, title, snippet
- **filtered_candidates**: Results that passed coarse filter with scores and categories
- **discarded_results**: Results that were filtered out with discard reasons
- **final_programs**: Tiered results shown to users with full program details
- **phase_timings**: Duration of each processing phase (profile analysis, query generation, search, filter, deep inspection)
- **api_call_logs**: Success/failure of external API calls with error messages

Storage functions are in `server/searchStorage.ts` and are called during the search orchestration process.

### API Design
- REST endpoints under `/api` prefix
- **Production Endpoint**: `/api/match-v2` - POST endpoint for full youth program matching (uses matchService orchestration)
- **Legacy Endpoint**: `/api/match` - Deprecated, returns X-Deprecated header
- `/api/health` - GET endpoint for health check and available endpoints
- `/api/analyze-bio` - POST endpoint for Gemini AI bio analysis
- Test endpoints: `/api/analyze-profile-v2`, `/api/generate-queries-v2`, `/api/search-and-filter-v2`, `/api/deep-inspect-v2`, `/api/orchestrated-search-v2`
- Request/response logging middleware for debugging

### Match Service Architecture (server/matchService.ts)
- `findMatches(input, options)` - Main orchestration function that:
  1. Gets location context from ZIP code
  2. Analyzes profile with Gemini AI
  3. Generates search queries
  4. Runs orchestrated search with quality iterations
- `transformResultsForFrontend(results)` - Adds `link` field to all programs for frontend use

## External Dependencies

### AI Services
- **Google Gemini API**: Uses `gemini-3-flash-preview` model via v1alpha API for:
  - Bio analysis (extracting interests/personality traits)
  - Search query generation (5 tailored queries per match request)
  - Result vetting (filtering for Free, Non-profit, Local programs)
  - Progress message generation (playful SSE updates during search)
- Requires `GEMINI_API_KEY` environment variable.

### Progress Message Generator (server/progressMessageGenerator.ts)
- Generates playful, character-filled messages for SSE progress updates
- Personality: warm, encouraging, quirky but never snarky
- Called automatically by `progressEmitter.ts` for each phase
- Includes fallback messages if Gemini fails or is slow
- SSE events now include a `message` field with the playful text
- **Interest Threading**: After profile analysis, user interests are stored in the emitter and automatically included in all subsequent progress messages for personalized updates (e.g., "Searching for music programs...")
- **Deep Inspection Sub-Progress**: Emits `deep-inspection-item` events for each program being evaluated, filling the 2+ minute gap with individual program updates

### Search Services
- **Google Custom Search API**: Used to search for youth programs based on Gemini-generated queries.
- Requires `GOOGLE_CUSTOM_SEARCH_API_KEY` and `GOOGLE_CUSTOM_SEARCH_CX` environment variables.
- The Custom Search Engine must be configured to "Search the entire web" for results.

### Database
- **PostgreSQL**: Configured via `DATABASE_URL` environment variable. Drizzle ORM handles schema management and queries.

### UI Component Libraries
- **Radix UI**: Comprehensive set of accessible, unstyled primitives for dialogs, dropdowns, tabs, tooltips, etc.
- **shadcn/ui**: Pre-styled components built on Radix primitives

### Replit-Specific
- `@replit/vite-plugin-runtime-error-modal`: Error overlay for development
- `@replit/vite-plugin-cartographer`: Development tooling
- `@replit/vite-plugin-dev-banner`: Development banner (non-production only)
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
- **Current Storage**: In-memory storage implementation (`server/storage.ts`) with interface ready for database integration

### API Design
- REST endpoints under `/api` prefix
- `/api/analyze-bio` - POST endpoint for Gemini AI bio analysis
- Request/response logging middleware for debugging

## External Dependencies

### AI Services
- **Google Gemini API**: Used for natural language processing to analyze user bios and extract interests/personality traits. Requires `GEMINI_API_KEY` environment variable.

### Database
- **PostgreSQL**: Configured via `DATABASE_URL` environment variable. Drizzle ORM handles schema management and queries.

### UI Component Libraries
- **Radix UI**: Comprehensive set of accessible, unstyled primitives for dialogs, dropdowns, tabs, tooltips, etc.
- **shadcn/ui**: Pre-styled components built on Radix primitives

### Replit-Specific
- `@replit/vite-plugin-runtime-error-modal`: Error overlay for development
- `@replit/vite-plugin-cartographer`: Development tooling
- `@replit/vite-plugin-dev-banner`: Development banner (non-production only)
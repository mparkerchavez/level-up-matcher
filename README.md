# LA Youth Mentoring Nexus

A prototype that explored how AI could connect foster youth in Los Angeles with free, local mentoring and community programs — removing the search friction they face entirely.

---

## 01 /// The Problem

Foster youth in Los Angeles face a fragmented search experience when looking for support programs. Generic results surface paid services, outdated listings, and programs with eligibility requirements that quietly rule most youth out.

The question this prototype set out to answer: *can AI remove that friction entirely — turning a youth's own words into vetted, personalized program recommendations?*

---

## 02 /// The Approach

A youth enters their age, zip code, and a short bio. The system takes it from there.

**Profile Analysis**
Google Gemini extracts interests, goals, and personality traits from the bio — not keyword matching, but contextual understanding.

**Targeted Search**
Multiple tailored web searches are generated and run based on that profile.

**Deep Inspection**
Top candidates are scraped and reviewed by AI to confirm each program is free, non-profit, and currently active. No assumptions.

**Quality Gate**
If strong matches fall below threshold, the system loops back with new search angles automatically.

**Tiered Results**
Matches are delivered in three tiers: Perfect Match, Great Option, and Worth Exploring.

Real-time progress updates stream to the user throughout, so the experience stays alive while the engine works.

---

## 03 /// The Stack

| Layer | Technology |
|---|---|
| Frontend | React, TypeScript, Vite, Tailwind CSS, shadcn/ui |
| Backend | Express.js, Node.js, TypeScript |
| AI | Google Gemini API |
| Search | Google Custom Search API |
| Scraping | Firecrawl |
| Database | PostgreSQL, Drizzle ORM |

---

## 04 /// Running Locally

**Prerequisites**
Node.js 18+, PostgreSQL, and API keys for Google Gemini, Google Custom Search, and Firecrawl.

**Environment Variables**
```
GEMINI_API_KEY=
GOOGLE_SEARCH_API_KEY=
GOOGLE_SEARCH_ENGINE_ID=
FIRECRAWL_API_KEY=
DATABASE_URL=
```

**Setup**
```bash
npm install
npm run dev
```
App runs at `http://localhost:5000`.

---

## 05 /// Project Structure

```
client/         # React frontend
server/
  routes.ts                  # API endpoints (SSE stream included)
  iterationOrchestrator.ts   # Search loop and quality gate logic
  profileAnalyzer.ts         # AI profile extraction
  queryGenerator.ts          # Query generation
  deepInspector.ts           # AI-powered page vetting
shared/         # Shared types and Drizzle schema
```

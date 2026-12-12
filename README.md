# ScholarPilot

## Problem

Scholarship applications are spread across long requirement documents, personal records, and deadline calendars. ScholarPilot helps a student organize one application and see what still needs attention.

## Architecture

- Next.js App Router with TypeScript and Tailwind CSS; shadcn/ui primitives power the interface.
- Zod schemas define extracted requirements, student facts, deterministic checks, tasks, and drafts.
- The AI integration boundary is Vercel AI SDK with `@ai-sdk/google` and Gemini. AI modules are typed stubs for this hackathon scaffold.
- Neon Postgres is accessed through Drizzle ORM. Configure `DATABASE_URL` before running migrations.
- A single demo profile powers the placeholder dashboard; there is no authentication.

## LLM vs. deterministic split

Gemini may read scholarship and student documents, extract quoted requirements and sourced facts, and draft application text. It does not decide whether a requirement is satisfied, calculate deadlines, or submit an application. `src/lib/checker.ts` performs requirement checks in plain TypeScript, and the planner is reserved for deterministic date-based scheduling.

Every generated draft must be explicitly approved, edited, or rejected by the student. The product never submits an application.

## Limitations

- AI extraction, draft generation, planning, persistence actions, and review actions are intentionally unimplemented stubs.
- The dashboard uses placeholder scholarship, document, and progress data.
- The checker is a deterministic starting point, not legal or scholarship eligibility advice; ambiguous source documents still need human review.
- This demo has no authentication and must not be used for real student documents until access controls and data-retention policies are in place.

## Getting started

1. Copy `.env.example` to `.env.local` and set `GOOGLE_GENERATIVE_AI_API_KEY` and `DATABASE_URL`.
2. Install dependencies with `npm install`.
3. Generate/apply database migrations with `npm run db:generate` and `npm run db:migrate`.
4. Start the development server with `npm run dev`.
5. Run deterministic checker tests with `npm test`.

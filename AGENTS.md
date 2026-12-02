# Pin Carta — CLAUDE.md

See README.md for full setup instructions, API reference, and architecture overview.

## Stack

- Next.js 16 (App Router) + React 19 + TypeScript
- PostgreSQL 17 via postgres.js (`postgres`), server-side only; local DB in Docker, Supabase-ready
- zod for request validation in API routes
- Leaflet for map rendering (client-only, dynamic import required)
- NextAuth v5 with Google provider

## Commands

Always run `nvm use` before any `pnpm` command (in the same shell invocation, e.g. `nvm use && pnpm typecheck`). It picks Node 26 from `.nvmrc`; on older Node versions corepack cannot launch pnpm 12 (`Cannot find module …/pnpm.cjs`), which also breaks the pre-commit hook.

```bash
pnpm dev              # dev server (http://localhost:3000)
pnpm build            # production build
pnpm lint             # eslint
pnpm typecheck        # tsc --noEmit
pnpm db:up            # start local Postgres (docker compose, waits for healthy)
pnpm db:migrate       # apply db/migrations/*.sql (uses MIGRATION_DATABASE_URL)
pnpm db:import        # import data.csv → places
pnpm db:import-sqlite # one-shot copy of legacy src/database/*.sqlite into Postgres
pnpm db:down          # stop local Postgres (data kept in the pgdata volume)
```

## Key files

- `src/types.ts` — shared types (`RestaurantPin`, `SearchResult`, `PinStatus`, `LatLng`, `PinStatusLabel`)
- `src/auth.ts` — NextAuth config (upserts the user via `@/server/repositories/users`)
- `src/server/db/client.ts` — lazy postgres.js singleton (`getSql()`), `server-only`
- `src/server/db/errors.ts` — `DuplicateError`, `NotFoundError`, `isUniqueViolation`
- `src/server/repositories/` — all SQL: `places.ts`, `users.ts`, `userPins.ts`
- `src/server/validation/` — zod schemas for API request bodies
- `db/migrations/` — plain SQL migrations, applied in order by `scripts/migrate.mjs`
- `src/lib/userPins.ts` — client-side fetch wrappers for user pins
- `src/lib/storage.ts` — localStorage CRUD layer for client-side persistence
- `src/lib/id.ts` — unique ID generator for pins
- `src/app/page.tsx` — main page (map + search + pins)
- `src/app/api/search/route.ts` — read-only places search
- `src/app/api/user-pins/` — CRUD for user pins (auth-gated)
- `src/components/MapView.tsx` — Leaflet map (dynamic import)

## Conventions

- Absolute imports via `@/` prefix (tsconfig paths)
- Server routes export `export const runtime = "nodejs"` and named HTTP handlers
- New API routes go under `src/app/api/<route>/route.ts`
- Database connection comes from `DATABASE_URL` only (`DATABASE_PREPARE=false` behind a transaction pooler)
- SQL lives only in `src/server/repositories/**`, written as postgres.js tagged templates; routes call repositories and never import `postgres` or `@/server/db/*` (ESLint enforces this)
- Never use `sql.unsafe` (ESLint enforces this); dynamic identifiers go through `sql(identifier)`
- Repositories return domain types (`RestaurantPin`, `SearchResult`), not raw rows
- Validate request input with zod in routes before calling a repository
- Auth guard: `const session = await auth()` then check `session?.user?.email`; scope every pin query by `user_email`
- Tags are a native `text[]` column: pass and receive `string[]`, no JSON serialization
- Schema changes go in a new `db/migrations/NNN_*.sql` file; never edit an applied migration

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

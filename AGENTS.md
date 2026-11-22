# Pin Carta — CLAUDE.md

See README.md for full setup instructions, API reference, and architecture overview.

## Stack

- Next.js 16 (App Router) + React 19 + TypeScript
- better-sqlite3 for synchronous SQLite access (server-side only)
- Leaflet for map rendering (client-only, dynamic import required)
- NextAuth v5 with Google provider

## Commands

```bash
pnpm dev           # dev server (http://localhost:3000)
pnpm build         # production build
pnpm lint          # eslint
pnpm import:sqlite # import data.csv → src/database/places.sqlite
```

## Key files

- `src/types.ts` — shared types (`RestaurantPin`, `SearchResult`, `PinStatus`, `LatLng`, `PinStatusLabel`)
- `src/auth.ts` — NextAuth config
- `src/lib/userDb.ts` — user DB access helpers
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
- DB paths: `process.env.DB_PATH ?? "./src/database/places.sqlite"` for places, `process.env.USER_DB_PATH ?? "./src/database/user.sqlite"` for users
- Three storage paths: places (read-only), user (read-write server), and client-side localStorage
- Auth guard: `const session = await auth()` then check `session?.user?.email`
- Tags stored as JSON strings in SQLite; serialize/deserialize on read/write

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Pin Carta

Pin Carta is a Next.js 16 + React 19 app to explore places (restaurants, cafés, bars, …), search by name/brand/operator, and save personal pins with notes and tags. Data lives in PostgreSQL (local Docker container in dev, Supabase-compatible):

- `places`: read-only reference data imported from a CSV, queried for search and pin metadata
- `users` / `user_pins`: accounts and per-user pins

This README is for both human developers and AI agents. It explains how to run the project and how to implement new features following the existing patterns.

---

## Quick start

Prerequisites:

- Node.js 20+ (LTS recommended) and pnpm
- Docker (for the local Postgres container)
- A Google OAuth client (for sign-in)

Steps:

1. Install dependencies

```bash
pnpm install
```

2. Prepare environment

Copy `.env.example` to `.env.local` and fill in the Google/NextAuth values (see full list of vars below):

```ini
# App connection (least-privilege role pincarta_app: SELECT on places, CRUD on users/user_pins)
DATABASE_URL=postgres://pincarta_app:pincarta_app@127.0.0.1:5432/pincarta
# Owner connection, used only by migrations and import scripts
MIGRATION_DATABASE_URL=postgres://pincarta:pincarta@127.0.0.1:5432/pincarta

# NextAuth (Google) — needed to sign in from the UI
NEXTAUTH_SECRET=replace-with-a-random-long-string
GOOGLE_CLIENT_ID=your-google-oauth-client-id
GOOGLE_CLIENT_SECRET=your-google-oauth-client-secret
# NEXTAUTH_URL=http://localhost:3000
```

3. Start Postgres and create the schema

```bash
pnpm db:up       # docker compose up -d --wait (Postgres 17, bound to 127.0.0.1:5432, data in the pgdata volume)
pnpm db:migrate  # applies db/migrations/*.sql in order, tracked in schema_migrations
```

The container creates the `pincarta_app` role on first start (`db/init/00_roles.sql`).

4. Load the places data

The CSV data source is [BANCO](https://www.data.gouv.fr/datasets/base-nationale-des-commerces-ouverte/) and is not included in the repo.

You have two options:

- If you have the legacy SQLite files (`src/database/places.sqlite`, `src/database/user.sqlite`), copy them over once (places with postal codes, users, and pins; JSON tags become `text[]`):

```bash
pnpm db:import-sqlite
```

- Or import the CSV into `places` (see the header of `scripts/import_csv_to_pg.js` for options):

```bash
pnpm db:import
```

Notes about the CSV import:

- Only rows with `type` in {bar, cafe, fast_food, food_court, ice_cream, pub, restaurant} are imported
- CSV columns `X` / `Y` are stored as `lng` / `lat`
- Rows missing `osm_id`, `type`, or coordinates are skipped

5. Transform INSEE to postal code (only after a CSV import)

Download the CSV from [OpenData](https://public.opendatasoft.com/explore/assets/laposte_hexasmal/) and place it in `fixtures/laposte_hexasmal.csv`.

```bash
pnpm db:postal
```

This script updates `places.postal_code` in Postgres for each place.

⚠️ Unfortunately, the original file does not mention different INSEE codes for the big cities (Paris, Lyon, Marseille) "arrondissements". Hence they are all set to the city postal code (75000, 69000, 13000).

I had to manually add the following rows to the CSV:

```csv
69123;LYON;69000;;LYON;45.764043000000004, 4.8356590000000005
13055;MARSEILLE;13000;;MARSEILLE;43.296482000000004, 5.3697800000000005
75056;PARIS;75000;;PARIS;48.856614000000004, 2.3522219999999998
12218;CONQUES EN ROUERGUE;12320;ST CYPRIEN SUR DOURDOU;CONQUES EN ROUERGUE;44.584457836, 2.38991706
69114;PORTE DES PIERRES DOREES;69400;POUILLY LE MONIAL;PORTE DES PIERRES DOREES;45.964652572, 4.649093816
85212;SAINTE-FLORENCE;85140;;SAINTE-FLORENCE;
15047;CHAVAGNAC;15300;;CHAVAGNAC;
49126;OREE D ANJOU;49530;OREE D ANJOU;47.309539794, -1.201383399
15035;CHALINARGUES;15170;;CHALINARGUES;
85165;L OIE;85140;L OIE;;46.782884747, -1.210128642
```

6. Run the app in dev

```bash
pnpm dev
```

Open http://localhost:3000 and sign in with Google. You can then search places and create/update/delete your personal pins.

Build and run for production:

```bash
pnpm build
pnpm start
```

---

## Environment variables

- DATABASE_URL: Postgres connection string used by the app (required at runtime; not needed for `pnpm build`)
- MIGRATION_DATABASE_URL: owner connection used by `db:migrate` and the import scripts; required by them (no fallback to `DATABASE_URL`, whose role cannot write `places` or run DDL)
- DATABASE_PREPARE: set to `false` when connecting through a transaction pooler (e.g. Supabase on port 6543), which does not support prepared statements
- DATABASE_POOL_MAX: optional pool size (default 10)

TLS: the app and the scripts connect without TLS when the URL host is `127.0.0.1`, `localhost`, or `db`, and with `ssl: 'require'` for any other host. An explicit `sslmode=` in the URL (e.g. `?sslmode=verify-full`) takes precedence.

- NEXTAUTH_SECRET: any random long string used by NextAuth JWT. Required in production; set locally as well
- GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET: from your Google OAuth app
- NEXTAUTH_URL: usually `http://localhost:3000` in dev; set in production to your public URL

Switching to Supabase:

- Run the migrations against it: `MIGRATION_DATABASE_URL=<supabase direct connection URL> pnpm db:migrate` (and an import script to load `places`)
- Point `DATABASE_URL` at it; with the transaction pooler (port 6543) also set `DATABASE_PREPARE=false`
- `db/init/00_roles.sql` only runs in the Docker container; on Supabase create an equivalent least-privilege role or use a provided one

Google OAuth configuration:

- Authorized redirect URI in the Google Cloud Console must include: `http://localhost:3000/api/auth/callback/google`
- In the UI we call `signIn("google")` from next-auth; no extra config is needed client-side

---

## Project structure (high level)

- src/app: Next.js App Router
    - page.tsx: main UI (map + search + pins)
    - api/\*: server routes
        - api/search: read-only search of `places`
        - api/user-pins: CRUD for authenticated user pins
- src/server/db: postgres.js client (`getSql()`, lazy singleton) and domain errors
- src/server/repositories: the only place SQL lives (`places`, `users`, `userPins`)
- src/server/validation: zod schemas for request bodies
- src/components: React components (e.g., MapView, Panel, SearchBar)
- src/lib: client helpers (e.g., userPins fetch wrappers)
- src/types.ts: shared TypeScript types for pins and search results
- db/migrations: plain SQL migrations; db/init: container bootstrap (roles)
- scripts: migration runner and data import scripts
- docker-compose.yml: local Postgres 17

Notable dependencies:

- next 16 (App Router)
- next-auth 5 (Google provider)
- postgres (postgres.js: tagged-template queries, every value a bound parameter)
- zod (request validation)
- leaflet (map rendering on the client)

---

## How things work

- Request flow: route → `auth()` → zod validation → repository → domain errors mapped to HTTP (e.g. `DuplicateError` → 409). Routes contain no SQL.

- Places (read-only):
    - `GET /api/search` runs a case-insensitive `ILIKE` on `name`, `brand`, and `operator` (trigram-indexed). LIKE wildcards in the query are escaped, so searching `100%` matches literally. Returned fields: `osm_id`, `type`, `name`, `brand`, `operator`, `address`, `postal_code`, `com_nom`, `opening_hours`, `lat`, `lng`
    - The app role has `SELECT` only on `places`, `SELECT`/`INSERT`/`UPDATE` on `users` (no `DELETE`), and full CRUD on `user_pins`

- Users and pins:
    - `users` is upserted on Google sign-in; `user_pins.user_email` references it
    - `user_pins` uniqueness is per user (`UNIQUE (user_email, osm_id)`), so several users can save the same place
    - Custom (map-click) pins use `osm_id = 'custom_<id>'` and store their own name/coordinates/address in `custom_*` columns
    - Pins are hydrated with one `LEFT JOIN places` query; `tags` is a `text[]` column

- SQL-injection protection:
    - Only postgres.js tagged templates; ESLint bans `sql.unsafe(...)` in `src/**`
    - ESLint forbids importing `postgres` / `@/server/db/*` outside `src/server/repositories` and `src/server/db`
    - Inputs are validated with zod; the app connects with a least-privilege role that cannot run DDL

- Auth (NextAuth):
    - Google provider is configured in `src/auth.ts`
    - Session strategy is JWT; the server routes read the session with `auth()` and gate user-pins endpoints

- Frontend:
    - Map is rendered via Leaflet in `MapView` with dynamic import to avoid SSR issues
    - `page.tsx` handles search, selection, pin CRUD, filtering, and geolocation-based conveniences
    - Types are centralized in `src/types.ts` (e.g., `RestaurantPin`, `PinStatus`)

---

## API reference (local dev)

All routes are under the Next.js App Router.

- GET /api/search?q=<text>&limit=<n>
    - Query params: `q` (required), `limit` (optional, 1–100, default 20)
    - Response: `{ results: Array<{ osm_id, type, name, brand, operator, address, postal_code, com_nom, opening_hours, lat, lng }> }`
    - Errors: 500 if the database is unreachable or the query fails

- GET /api/user-pins
    - Auth required
    - Response: `{ pins: RestaurantPin[] }` with coordinates and address hydrated from `places`

- POST /api/user-pins
    - Auth required
    - Body JSON: `{ osm_id: string, status: "deja-essaye" | "a-essayer", notes?: string, tags?: string[], createdAt?: ISO, updatedAt?: ISO }`
    - Responses: 201 with `{ pin }` or 409 `{ error: "duplicate" }` if the current user already saved the same `osm_id`

- PUT /api/user-pins/[id]
    - Auth required
    - Body JSON: `{ status: ..., notes?: string, tags?: string[] }`

- DELETE /api/user-pins/[id]
    - Auth required

---

## Developing new features

Follow the existing patterns and keep logic split across components, server routes, and small helpers.

- UI components
    - Place reusable UI in `src/components`
    - Client components should start with `"use client"`
    - Keep props typed; reuse shared types from `src/types.ts`

- Server routes (API)
    - Put new endpoints under `src/app/api/<route>/route.ts`
    - Export `export const runtime = "nodejs"` and the HTTP handlers (`GET`, `POST`, etc.)
    - Do not write SQL in routes: validate the input with zod, then call a function from `src/server/repositories`

- Data access and types
    - Add queries as functions in `src/server/repositories/*`, using `getSql()` tagged templates (``sql`... ${value}` ``); never `sql.unsafe`
    - Repositories return domain types; any API that returns pin-like data should return types compatible with `RestaurantPin`
    - Arrays map to native Postgres arrays (`tags text[]`): pass a `string[]` and cast in SQL (`${tags}::text[]`)
    - Schema changes go in a new `db/migrations/NNN_*.sql` file, then `pnpm db:migrate`

- Auth
    - For routes that modify user data, call `const session = await auth()` and require `session.user.email`

- Conventions
    - Use absolute imports with `@/` (configured by Next.js tsconfig)
    - Keep functions small and pure when possible; prefer local helpers over large utilities
    - Add inline comments for non-obvious logic; follow existing code style

---

## Troubleshooting

- Error: "DATABASE_URL is not set"
    - Copy `.env.example` to `.env.local` (or export `DATABASE_URL`)

- `ECONNREFUSED 127.0.0.1:5432` / search returns 500
    - Start the database with `pnpm db:up`; check `docker compose ps` shows it healthy

- `relation "places" does not exist`
    - Run `pnpm db:migrate`, then load data with `pnpm db:import` or `pnpm db:import-sqlite`

- `prepared statement "..." does not exist` (Supabase pooler)
    - Set `DATABASE_PREPARE=false`

- 401 Unauthorized on user-pins routes
    - Ensure Google sign-in is configured and you are logged in

- Google OAuth errors
    - Double-check `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` and the authorized redirect URI

- Missing Leaflet marker icons
    - If default markers do not appear, copy the images into `public/`:
        - `public/marker-icon.png`, `public/marker-icon-2x.png`, `public/marker-shadow.png`
        - You can copy them from `node_modules/leaflet/dist/images/`

---

## Scripts

- Dev server: `pnpm dev`
- Lint: `pnpm lint`
- Build: `pnpm build`
- Start (production): `pnpm start`
- Typecheck: `pnpm typecheck`
- Start / stop Postgres: `pnpm db:up` / `pnpm db:down`
- Apply migrations: `pnpm db:migrate`
- Import CSV → places: `pnpm db:import`
- Copy legacy SQLite files → Postgres: `pnpm db:import-sqlite`
- INSEE → postal code: `pnpm db:postal`

---

## License

Proprietary or TBD. Update this section according to your project's licensing.

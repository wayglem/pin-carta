#!/usr/bin/env node

/*
  Apply db/migrations/*.sql in lexical order, skipping those already recorded in schema_migrations.
  Connects with MIGRATION_DATABASE_URL (required, TLS unless local; see scripts/lib/db.js).
*/

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import db from './lib/db.js';

const url = db.migrationUrl();
if (!url) process.exit(1);

const dir = fileURLToPath(new URL('../db/migrations/', import.meta.url));
const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

const sql = db.connect(url);
try {
    await sql`CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`;
    const applied = new Set((await sql`SELECT name FROM schema_migrations`).map((r) => r.name));

    for (const file of files) {
        if (applied.has(file)) continue;
        const contents = fs.readFileSync(path.join(dir, file), 'utf8');
        await sql.begin(async (tx) => {
            // eslint-disable-next-line no-restricted-syntax -- trusted version-controlled migration files
            await tx.unsafe(contents);
            await tx`INSERT INTO schema_migrations (name) VALUES (${file})`;
        });
        console.log(`applied ${file}`);
    }
    console.log('migrations up to date');
} catch (e) {
    console.error('Migration failed:', e.message || e);
    process.exitCode = 1;
} finally {
    await sql.end();
}

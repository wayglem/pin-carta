import 'server-only';

import postgres from 'postgres';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', 'db']);

// TLS is required off-box; an explicit sslmode= in the URL wins (undefined lets postgres.js read it).
function sslFor(url: string): 'require' | false | undefined {
    try {
        const parsed = new URL(url);
        if (parsed.searchParams.has('sslmode')) return undefined;
        return LOCAL_HOSTS.has(parsed.hostname) ? false : 'require';
    } catch {
        return 'require';
    }
}

const globalForDb = globalThis as typeof globalThis & { __pinCartaSql?: postgres.Sql };

// Created on first use so `next build` never needs a database; cached on globalThis so HMR reuses the pool.
export function getSql(): postgres.Sql {
    if (!globalForDb.__pinCartaSql) {
        const url = process.env.DATABASE_URL?.trim();
        if (!url) throw new Error('DATABASE_URL is not set. Copy .env.example to .env.local or point it at your Postgres instance.');
        globalForDb.__pinCartaSql = postgres(url, {
            max: Number(process.env.DATABASE_POOL_MAX) || 10,
            // Supabase's transaction pooler (port 6543) does not support named prepared statements.
            prepare: process.env.DATABASE_PREPARE !== 'false',
            idle_timeout: 20,
            ssl: sslFor(url),
        });
    }
    return globalForDb.__pinCartaSql;
}

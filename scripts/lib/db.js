/*
  Shared Postgres connection for the scripts. Uses MIGRATION_DATABASE_URL only (owner role, no fallback
  to the app's DATABASE_URL). TLS is required unless the host is local; an explicit sslmode= in the URL wins.
*/

const postgres = require('postgres').default;

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', 'db']);

function sslFor(url) {
    try {
        const parsed = new URL(url);
        if (parsed.searchParams.has('sslmode')) return undefined; // postgres.js reads sslmode from the URL
        return LOCAL_HOSTS.has(parsed.hostname) ? false : 'require';
    } catch {
        return 'require';
    }
}

/** Returns MIGRATION_DATABASE_URL, or null after printing an error when it is missing. */
function migrationUrl() {
    const url = process.env.MIGRATION_DATABASE_URL;
    if (!url) console.error('MIGRATION_DATABASE_URL is not set');
    return url || null;
}

function connect(url) {
    return postgres(url, { onnotice: () => {}, ssl: sslFor(url) });
}

module.exports = { connect, migrationUrl, sslFor };

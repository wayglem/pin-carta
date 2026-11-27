#!/usr/bin/env node

/*
  One-shot copy of the legacy SQLite databases into Postgres.
  - places.sqlite: places (X,Y -> lng,lat, includes postal_code)
  - user.sqlite: users, user_pins (JSON tags -> text[], ISO timestamps -> timestamptz)
  - Everything runs in one transaction; rows that already exist are kept (ON CONFLICT DO NOTHING)
  - Pins whose user_email has no users row get a users row with the email only
  - Connects with MIGRATION_DATABASE_URL (required, TLS unless local; see scripts/lib/db.js)
*/

const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { connect, migrationUrl } = require('./lib/db');
const yargs = require('yargs');
const { hideBin } = require('yargs/helpers');

const BATCH_SIZE = 1000;

const PLACE_COLUMNS = [
    'osm_id',
    'type',
    'lng',
    'lat',
    'name',
    'brand',
    'operator',
    'address',
    'postal_code',
    'com_insee',
    'com_nom',
    'opening_hours',
    'wheelchair',
    'level',
    'siret',
    'profession_ref',
    'wikidata',
    'website',
    'phone',
    'email',
    'facebook',
    'last_update',
];

const PIN_COLUMNS = [
    'id',
    'user_email',
    'osm_id',
    'status',
    'notes',
    'tags',
    'custom_name',
    'custom_lat',
    'custom_lng',
    'custom_address',
    'custom_com_nom',
    'custom_postal_code',
    'created_at',
    'updated_at',
];

function parseTags(raw) {
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
        return [];
    }
}

function* chunks(items, size) {
    for (let i = 0; i < items.length; i += size) yield items.slice(i, i + size);
}

async function main() {
    const argv = yargs(hideBin(process.argv))
        .option('places', {
            type: 'string',
            default: './src/database/places.sqlite',
            describe: 'Path to the places SQLite database',
        })
        .option('users', {
            type: 'string',
            default: './src/database/user.sqlite',
            describe: 'Path to the users SQLite database',
        })
        .help()
        .strict().argv;

    const placesPath = path.resolve(argv.places);
    const usersPath = path.resolve(argv.users);
    for (const p of [placesPath, usersPath]) {
        if (!fs.existsSync(p)) {
            console.error(`Database file not found: ${p}`);
            process.exitCode = 1;
            return;
        }
    }
    const url = migrationUrl();
    if (!url) {
        process.exitCode = 1;
        return;
    }

    const placesDb = new Database(placesPath, { readonly: true });
    const usersDb = new Database(usersPath, { readonly: true });
    const sql = connect(url);
    try {
        const places = placesDb.prepare(`SELECT ${PLACE_COLUMNS.map((c) => (c === 'lng' ? '"X" AS lng' : c === 'lat' ? '"Y" AS lat' : `"${c}"`)).join(', ')} FROM places`).all();
        const users = usersDb.prepare('SELECT email, name, image, created_at FROM users').all();
        const pins = usersDb
            .prepare(`SELECT ${PIN_COLUMNS.map((c) => `"${c}"`).join(', ')} FROM user_pins`)
            .all()
            .map((p) => ({ ...p, notes: p.notes ?? '', tags: parseTags(p.tags) }));

        const known = new Set(users.map((u) => u.email));
        for (const p of pins) {
            if (!known.has(p.user_email)) {
                known.add(p.user_email);
                users.push({ email: p.user_email, name: null, image: null, created_at: new Date().toISOString() });
            }
        }

        const counts = { places: 0, users: 0, user_pins: 0 };
        await sql.begin(async (tx) => {
            for (const batch of chunks(places, BATCH_SIZE)) {
                counts.places += (await tx`INSERT INTO places ${tx(batch, PLACE_COLUMNS)} ON CONFLICT (osm_id) DO NOTHING`).count;
            }
            for (const batch of chunks(users, BATCH_SIZE)) {
                counts.users += (await tx`INSERT INTO users ${tx(batch, 'email', 'name', 'image', 'created_at')} ON CONFLICT (email) DO NOTHING`).count;
            }
            for (const batch of chunks(pins, BATCH_SIZE)) {
                counts.user_pins += (await tx`INSERT INTO user_pins ${tx(batch, PIN_COLUMNS)} ON CONFLICT DO NOTHING`).count;
            }
        });
        console.log(`Done. Read: places ${places.length}, users ${users.length}, user_pins ${pins.length}`);
        console.log(`Inserted: places ${counts.places}, users ${counts.users}, user_pins ${counts.user_pins}`);
    } catch (e) {
        console.error('Failed to copy SQLite data:', e.message || e);
        process.exitCode = 1;
    } finally {
        placesDb.close();
        usersDb.close();
        await sql.end();
    }
}

main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});

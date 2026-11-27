#!/usr/bin/env node

/*
  Import a semicolon-delimited CSV (default: ./data.csv) into the Postgres `places` table.
  - X -> lng, Y -> lat
  - Skip rows with a disallowed type or missing osm_id / X / Y
  - Truncate by default unless --no-truncate is given; existing osm_id rows are kept (ON CONFLICT DO NOTHING)
  - Connects with MIGRATION_DATABASE_URL (required, TLS unless local; see scripts/lib/db.js)
  - Print total/inserted/skipped counts
*/

const fs = require('fs');
const path = require('path');
const { parse } = require('csv-parse');
const { connect, migrationUrl } = require('./lib/db');
const yargs = require('yargs');
const { hideBin } = require('yargs/helpers');

const COLUMNS = [
    'lng',
    'lat',
    'osm_id',
    'type',
    'name',
    'brand',
    'operator',
    'wheelchair',
    'opening_hours',
    'level',
    'siret',
    'profession_ref',
    'wikidata',
    'website',
    'phone',
    'email',
    'facebook',
    'address',
    'com_insee',
    'com_nom',
    'last_update',
];

// CSV header -> places column
const CSV_TO_COLUMN = { X: 'lng', Y: 'lat' };

// Only import rows whose `type` is in this allowlist
const ALLOWED_TYPES = new Set(['bar', 'cafe', 'fast_food', 'food_court', 'ice_cream', 'pub', 'restaurant']);

const BATCH_SIZE = 1000;

function coerceValue(column, raw) {
    if (raw == null) return null;
    const s = String(raw).trim();
    if (s === '') return null;
    if (column === 'lng' || column === 'lat') {
        const n = Number(s);
        return Number.isFinite(n) ? n : null;
    }
    return s;
}

function toRow(record) {
    const row = {};
    for (const column of COLUMNS) {
        const csvKey = Object.keys(CSV_TO_COLUMN).find((k) => CSV_TO_COLUMN[k] === column) ?? column;
        row[column] = coerceValue(column, record[csvKey]);
    }
    return row;
}

async function main() {
    const argv = yargs(hideBin(process.argv))
        .option('csv', {
            type: 'string',
            default: 'data.csv',
            describe: 'Path to input CSV file',
        })
        .option('delimiter', {
            type: 'string',
            default: ';',
            describe: 'CSV delimiter',
        })
        .option('truncate', {
            type: 'boolean',
            default: true,
            describe: 'Clear the table before import (use --no-truncate to keep existing rows)',
        })
        .help()
        .strict().argv;

    const csvPath = path.resolve(argv.csv);
    const delimiter = String(argv.delimiter || ';');
    const truncate = argv.truncate;

    if (!fs.existsSync(csvPath)) {
        console.error(`CSV file not found: ${csvPath}`);
        process.exitCode = 1;
        return;
    }
    const url = migrationUrl();
    if (!url) {
        process.exitCode = 1;
        return;
    }

    const parser = fs.createReadStream(csvPath, { encoding: 'utf8' }).pipe(
        parse({
            delimiter,
            columns: true, // produce objects keyed by header
            bom: true,
            relax_column_count: true,
            skip_empty_lines: true,
            trim: true,
        }),
    );

    let total = 0;
    let inserted = 0;
    let skipped = 0;
    let headerChecked = false;

    const sql = connect(url);
    try {
        await sql.begin(async (tx) => {
            if (truncate) {
                await tx`TRUNCATE places`;
            }

            const flush = async (rows) => {
                if (rows.length === 0) return;
                const result = await tx`INSERT INTO places ${tx(rows, COLUMNS)} ON CONFLICT (osm_id) DO NOTHING`;
                inserted += result.count;
            };

            let batch = [];
            for await (const record of parser) {
                if (!headerChecked) {
                    headerChecked = true;
                    for (const req of ['X', 'Y', 'osm_id', 'type']) {
                        if (!(req in record)) {
                            throw new Error(`Required column '${req}' not found in CSV header`);
                        }
                    }
                }

                total += 1;
                const row = toRow(record);
                if (row.type == null || !ALLOWED_TYPES.has(row.type) || row.lng == null || row.lat == null || row.osm_id == null) {
                    skipped += 1;
                    continue;
                }
                batch.push(row);
                if (batch.length >= BATCH_SIZE) {
                    await flush(batch);
                    batch = [];
                }
            }
            await flush(batch);
        });
        console.log(`Done. Total rows: ${total}, inserted: ${inserted}, skipped (missing required fields or disallowed type): ${skipped}`);
    } catch (e) {
        console.error('Failed to import CSV:', e.message || e);
        process.exitCode = 1;
    } finally {
        await sql.end();
    }
}

main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});

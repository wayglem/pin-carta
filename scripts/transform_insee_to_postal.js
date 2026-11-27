#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { parse } = require('csv-parse');
const { connect, migrationUrl } = require('./lib/db');
const yargs = require('yargs');
const { hideBin } = require('yargs/helpers');

/**
 * Load the INSEE to postal code mapping from a CSV file.
 * @param {string} filePath - Path to the INSEE to postal CSV file
 * @param {string} delimiter - CSV delimiter
 * @returns {Promise<Object>} - Object mapping INSEE codes to postal codes
 */
async function loadInseeToPostal(filePath, delimiter) {
    const mapping = {};

    const parser = fs.createReadStream(filePath, { encoding: 'utf8' }).pipe(
        parse({
            delimiter,
            columns: true,
            bom: true,
            relax_column_count: true,
            skip_empty_lines: true,
            trim: true,
        }),
    );

    for await (const record of parser) {
        const inseeCode = record['Code_commune_INSEE'];
        const postalCode = record['Code_postal'];

        if (inseeCode && postalCode) {
            // Some communes may have multiple postal codes; we keep the first one
            if (!mapping[inseeCode]) {
                mapping[inseeCode] = postalCode;
            }
        }
    }
    return mapping;
}

/**
 * Set postal_code on places that have none, batch by batch, one transaction overall.
 * @param {import('postgres').Sql} sql - postgres.js client
 * @param {Object} inseeToPostal - Mapping of INSEE codes to postal codes
 * @param {number} batchSize - Number of INSEE codes to process per batch
 */
async function updatePostalCodes(sql, inseeToPostal, batchSize) {
    const [{ count }] = await sql`SELECT COUNT(*)::int AS count FROM places WHERE postal_code IS NULL`;
    if (count === 0) {
        console.log('No rows need updating. All postal codes are already set.\n');
        return { totalProcessed: 0, totalUpdated: 0, totalNotFound: 0 };
    }
    console.log(`Found ${count} rows without postal codes.\n`);

    const entries = Object.entries(inseeToPostal);
    let totalUpdated = 0;

    await sql.begin(async (tx) => {
        for (let i = 0; i < entries.length; i += batchSize) {
            const batch = entries.slice(i, i + batchSize);
            console.log(`Processing batch ${Math.floor(i / batchSize) + 1}/${Math.ceil(entries.length / batchSize)} (${batch.length} communes)...`);
            const result = await tx`
                UPDATE places AS p
                SET postal_code = v.postal_code
                FROM (VALUES ${tx(batch)}) AS v (com_insee, postal_code)
                WHERE p.com_insee = v.com_insee AND p.postal_code IS NULL`;
            totalUpdated += result.count;
        }
    });

    return { totalProcessed: count, totalUpdated, totalNotFound: count - totalUpdated };
}

async function main() {
    const argv = yargs(hideBin(process.argv))
        .option('insee', {
            type: 'string',
            default: './fixtures/laposte_hexasmal.csv',
            describe: 'Path to INSEE to postal code CSV file',
        })
        .option('delimiter', {
            type: 'string',
            default: ';',
            describe: 'CSV delimiter',
        })
        .option('batch-size', {
            type: 'number',
            default: 500,
            describe: 'Number of communes to process per batch',
        })
        .help()
        .strict().argv;

    const inseePath = path.resolve(argv.insee);
    const delimiter = String(argv.delimiter || ';');
    const batchSize = argv['batch-size'] || 500;

    if (!fs.existsSync(inseePath)) {
        console.error(`INSEE to postal CSV file not found: ${inseePath}`);
        process.exitCode = 1;
        return;
    }
    const url = migrationUrl();
    if (!url) {
        process.exitCode = 1;
        return;
    }

    console.log('='.repeat(60));
    console.log('INSEE to Postal Code Transformation');
    console.log('='.repeat(60));
    console.log(`Batch size: ${batchSize}`);
    console.log('='.repeat(60) + '\n');

    console.log('Step 1: Loading INSEE to postal code mapping...');
    const inseeToPostal = await loadInseeToPostal(inseePath, delimiter);
    console.log(`Loaded ${Object.keys(inseeToPostal).length} INSEE to postal mappings.\n`);

    const sql = connect(url);
    try {
        console.log('Step 2: Updating postal codes...\n');
        const { totalProcessed, totalUpdated, totalNotFound } = await updatePostalCodes(sql, inseeToPostal, batchSize);

        console.log('\n' + '='.repeat(60));
        console.log('Summary');
        console.log('='.repeat(60));
        console.log(`Total rows processed: ${totalProcessed}`);
        console.log(`Successfully updated: ${totalUpdated}`);
        console.log(`Skipped (no postal code found): ${totalNotFound}`);
        console.log('='.repeat(60));
    } catch (e) {
        console.error('Failed to update postal codes:', e.message || e);
        process.exitCode = 1;
    } finally {
        await sql.end();
    }
}

main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});

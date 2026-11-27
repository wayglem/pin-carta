import 'server-only';

import { getSql } from '@/server/db/client';
import type { SearchResult } from '@/types';

/** Escapes LIKE wildcards so they match literally (used with `ESCAPE '\'`). */
export function escapeLike(value: string): string {
    return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export async function searchPlaces(q: string, limit: number): Promise<SearchResult[]> {
    const sql = getSql();
    const pattern = `%${escapeLike(q)}%`;
    const rows = await sql<SearchResult[]>`
        SELECT osm_id, type, name, brand, operator, address, postal_code, com_nom, opening_hours, lng, lat
        FROM places
        WHERE name ILIKE ${pattern} ESCAPE '\\'
           OR brand ILIKE ${pattern} ESCAPE '\\'
           OR operator ILIKE ${pattern} ESCAPE '\\'
        LIMIT ${limit}
    `;
    return [...rows];
}

export async function placeExists(osmId: string): Promise<boolean> {
    const sql = getSql();
    const rows = await sql`SELECT 1 FROM places WHERE osm_id = ${osmId} LIMIT 1`;
    return rows.length > 0;
}

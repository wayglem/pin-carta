import 'server-only';

import type postgres from 'postgres';

import { getSql } from '@/server/db/client';
import { DuplicateError, isUniqueViolation } from '@/server/db/errors';
import type { PinStatus, RestaurantPin } from '@/types';

export { DuplicateError };

export interface CustomPlaceInput {
    name: string;
    lat: number;
    lng: number;
    address: string | null;
    comNom: string | null;
    postalCode: string | null;
}

export interface NewPinInput {
    id: string;
    osmId: string | null;
    status: PinStatus;
    notes: string;
    tags: string[];
    createdAt?: string;
    updatedAt?: string;
    custom: CustomPlaceInput | null;
}

export interface PinPatch {
    status: PinStatus;
    notes: string;
    tags: string[];
}

interface PinRow {
    id: string;
    osm_id: string;
    status: PinStatus;
    notes: string | null;
    tags: string[] | null;
    created_at: Date;
    updated_at: Date;
    custom_name: string | null;
    custom_lat: number | null;
    custom_lng: number | null;
    custom_address: string | null;
    custom_com_nom: string | null;
    custom_postal_code: string | null;
    place_osm_id: string | null;
    place_name: string | null;
    place_address: string | null;
    place_postal_code: string | null;
    place_com_nom: string | null;
    place_opening_hours: string | null;
    place_lat: number | null;
    place_lng: number | null;
}

function toIso(value: Date | string): string {
    return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toPin(r: PinRow): RestaurantPin {
    const isCustom = r.osm_id.startsWith('custom_');
    const hasPlace = !isCustom && r.place_osm_id != null;
    const position = hasPlace
        ? { lat: r.place_lat as number, lng: r.place_lng as number }
        : isCustom && r.custom_lat != null
          ? { lat: r.custom_lat, lng: r.custom_lng as number }
          : { lat: 0, lng: 0 };
    return {
        id: r.id,
        osm_id: r.osm_id,
        name: (hasPlace ? r.place_name : null) || r.custom_name || '(sans nom)',
        status: r.status,
        notes: r.notes || '',
        tags: r.tags ?? [],
        position,
        address: (hasPlace ? r.place_address : null) ?? r.custom_address ?? null,
        postal_code: (hasPlace ? r.place_postal_code : null) ?? r.custom_postal_code ?? null,
        com_nom: (hasPlace ? r.place_com_nom : null) ?? r.custom_com_nom ?? null,
        opening_hours: (hasPlace ? r.place_opening_hours : null) ?? null,
        createdAt: toIso(r.created_at),
        updatedAt: toIso(r.updated_at),
    };
}

// Custom pins use osm_id 'custom_<id>', which never matches a place, so the LEFT JOIN leaves place_* null for them.
function selectPins(sql: postgres.Sql | postgres.TransactionSql, where: postgres.PendingQuery<postgres.Row[]>) {
    return sql<PinRow[]>`
        SELECT up.id, up.osm_id, up.status, up.notes, up.tags, up.created_at, up.updated_at,
               up.custom_name, up.custom_lat, up.custom_lng, up.custom_address, up.custom_com_nom, up.custom_postal_code,
               p.osm_id AS place_osm_id, p.name AS place_name, p.address AS place_address, p.postal_code AS place_postal_code,
               p.com_nom AS place_com_nom, p.opening_hours AS place_opening_hours, p.lat AS place_lat, p.lng AS place_lng
        FROM user_pins up
        LEFT JOIN places p ON p.osm_id = up.osm_id
        WHERE ${where}
    `;
}

export async function listPinsByUser(email: string): Promise<RestaurantPin[]> {
    const sql = getSql();
    const rows = await selectPins(sql, sql`up.user_email = ${email} ORDER BY up.created_at`);
    return rows.map(toPin);
}

export async function createPin(email: string, input: NewPinInput): Promise<RestaurantPin> {
    const sql = getSql();
    const custom = input.osmId ? null : input.custom;
    const osmId = input.osmId ?? `custom_${input.id}`;
    try {
        return await sql.begin(async (tx) => {
            // Sessions may predate the users row (FK target); create it if missing.
            await tx`INSERT INTO users (email) VALUES (${email}) ON CONFLICT DO NOTHING`;
            await tx`
                INSERT INTO user_pins (id, user_email, osm_id, status, notes, tags, created_at, updated_at,
                                       custom_name, custom_lat, custom_lng, custom_address, custom_com_nom, custom_postal_code)
                VALUES (${input.id}, ${email}, ${osmId}, ${input.status}, ${input.notes}, ${input.tags}::text[],
                        COALESCE(${input.createdAt ?? null}::timestamptz, now()), COALESCE(${input.updatedAt ?? null}::timestamptz, now()),
                        ${custom?.name ?? null}, ${custom?.lat ?? null}, ${custom?.lng ?? null},
                        ${custom?.address ?? null}, ${custom?.comNom ?? null}, ${custom?.postalCode ?? null})
            `;
            const [row] = await selectPins(tx, tx`up.id = ${input.id} AND up.user_email = ${email}`);
            return toPin(row);
        });
    } catch (err) {
        // Only the per-user place constraint is a client-facing duplicate; anything else (e.g. a pkey collision) stays a 500.
        if (isUniqueViolation(err) && (err as { constraint_name?: string }).constraint_name === 'user_pins_user_email_osm_id_key') {
            throw new DuplicateError('osm_id already saved');
        }
        throw err;
    }
}

/** Returns the new updatedAt (ISO) or null when the pin does not exist for this user. */
export async function updatePin(email: string, id: string, patch: PinPatch): Promise<string | null> {
    const sql = getSql();
    const rows = await sql<{ updated_at: Date }[]>`
        UPDATE user_pins
        SET status = ${patch.status}, notes = ${patch.notes}, tags = ${patch.tags}::text[], updated_at = now()
        WHERE id = ${id} AND user_email = ${email}
        RETURNING updated_at
    `;
    return rows.length ? toIso(rows[0].updated_at) : null;
}

export async function deletePin(email: string, id: string): Promise<boolean> {
    const sql = getSql();
    const rows = await sql`DELETE FROM user_pins WHERE id = ${id} AND user_email = ${email} RETURNING id`;
    return rows.length > 0;
}

import 'server-only';

import { getSql } from '@/server/db/client';

export async function upsertUser(user: { email: string; name: string | null; image: string | null }): Promise<void> {
    const sql = getSql();
    await sql`
        INSERT INTO users (email, name, image)
        VALUES (${user.email}, ${user.name}, ${user.image})
        ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, image = EXCLUDED.image
    `;
}

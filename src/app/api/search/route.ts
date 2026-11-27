import { NextRequest } from 'next/server';

import { searchPlaces } from '@/server/repositories/places';
import { searchQuerySchema, validationErrorResponse } from '@/server/validation/pins';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
    const { searchParams } = new URL(req.url);
    const parsed = searchQuerySchema.safeParse({
        q: searchParams.get('q') ?? '',
        limit: searchParams.get('limit') ?? '',
    });
    if (!parsed.success) return validationErrorResponse(parsed.error);
    const { q, limit } = parsed.data;

    if (!q) return Response.json({ results: [] });

    try {
        const results = await searchPlaces(q, limit);
        return Response.json({ results }, { headers: { 'Cache-Control': 'no-store' } });
    } catch (err: unknown) {
        console.error('/api/search error', err);
        return Response.json({ error: 'Search failed' }, { status: 500 });
    }
}

import { NextRequest } from 'next/server';

import { auth } from '@/auth';
import { uid } from '@/lib/id';
import { placeExists } from '@/server/repositories/places';
import { createPin, DuplicateError, listPinsByUser } from '@/server/repositories/userPins';
import { createPinSchema, validationErrorResponse } from '@/server/validation/pins';

export const runtime = 'nodejs';

export async function GET() {
    try {
        const session = await auth();
        if (!session?.user?.email) return new Response('Unauthorized', { status: 401 });

        const pins = await listPinsByUser(session.user.email);
        return Response.json({ pins }, { headers: { 'Cache-Control': 'no-store' } });
    } catch (e: unknown) {
        console.error('/api/user-pins GET error', e);
        return Response.json({ error: 'Failed to load user pins' }, { status: 500 });
    }
}

export async function POST(req: NextRequest) {
    try {
        const session = await auth();
        if (!session?.user?.email) return new Response('Unauthorized', { status: 401 });

        let json: unknown;
        try {
            json = await req.json();
        } catch {
            return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
        }
        const parsed = createPinSchema.safeParse(json);
        if (!parsed.success) return validationErrorResponse(parsed.error);
        const b = parsed.data;

        if (b.osm_id && !(await placeExists(b.osm_id))) {
            return Response.json({ error: 'Unknown osm_id' }, { status: 400 });
        }

        try {
            const pin = await createPin(session.user.email, {
                id: b.id ?? uid(),
                osmId: b.osm_id ?? null,
                status: b.status,
                notes: b.notes,
                tags: b.tags,
                createdAt: b.createdAt,
                updatedAt: b.updatedAt,
                custom: b.osm_id
                    ? null
                    : {
                          name: b.name!,
                          lat: b.lat!,
                          lng: b.lng!,
                          address: b.address ?? null,
                          comNom: b.com_nom ?? null,
                          postalCode: b.postal_code ?? null,
                      },
            });
            return Response.json({ pin }, { status: 201 });
        } catch (err: unknown) {
            if (err instanceof DuplicateError) {
                return Response.json({ error: 'duplicate', reason: err.message }, { status: 409 });
            }
            throw err;
        }
    } catch (e: unknown) {
        console.error('/api/user-pins POST error', e);
        return Response.json({ error: 'Failed to create pin' }, { status: 500 });
    }
}

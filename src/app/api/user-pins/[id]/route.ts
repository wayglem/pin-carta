import { NextRequest } from 'next/server';

import { auth } from '@/auth';
import { deletePin, updatePin } from '@/server/repositories/userPins';
import { updatePinSchema, validationErrorResponse } from '@/server/validation/pins';

export const runtime = 'nodejs';

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
        const session = await auth();
        if (!session?.user?.email) return new Response('Unauthorized', { status: 401 });
        const { id } = await params;

        let json: unknown;
        try {
            json = await req.json();
        } catch {
            return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
        }
        const parsed = updatePinSchema.safeParse(json);
        if (!parsed.success) return validationErrorResponse(parsed.error);

        const updatedAt = await updatePin(session.user.email, id, parsed.data);
        if (updatedAt === null) return Response.json({ error: 'Not found' }, { status: 404 });
        return Response.json({ ok: true, updatedAt });
    } catch (e: unknown) {
        console.error('/api/user-pins/[id] PUT error', e);
        return Response.json({ error: 'Failed to update pin' }, { status: 500 });
    }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
        const session = await auth();
        if (!session?.user?.email) return new Response('Unauthorized', { status: 401 });
        const { id } = await params;
        const deleted = await deletePin(session.user.email, id);
        if (!deleted) return Response.json({ error: 'Not found' }, { status: 404 });
        return Response.json({ ok: true });
    } catch (e: unknown) {
        console.error('/api/user-pins/[id] DELETE error', e);
        return Response.json({ error: 'Failed to delete pin' }, { status: 500 });
    }
}

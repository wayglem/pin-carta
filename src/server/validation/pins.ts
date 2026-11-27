import { z } from 'zod';

const statusSchema = z.enum(['deja-essaye', 'a-essayer']);
const notesSchema = z.string().max(5000);
const tagsSchema = z.array(z.string().trim().min(1).max(50)).max(30);
const optionalText = z.string().max(300).nullish();

export const createPinSchema = z
    .object({
        id: z
            .string()
            .max(64)
            .regex(/^[A-Za-z0-9_-]+$/)
            .optional(),
        osm_id: z.string().max(64).optional(),
        status: statusSchema,
        notes: notesSchema.default(''),
        tags: tagsSchema.default([]),
        createdAt: z.iso.datetime({ offset: true }).optional(),
        updatedAt: z.iso.datetime({ offset: true }).optional(),
        name: z.string().max(200).optional(),
        lat: z.number().min(-90).max(90).optional(),
        lng: z.number().min(-180).max(180).optional(),
        address: optionalText,
        com_nom: optionalText,
        postal_code: optionalText,
    })
    .refine((b) => b.osm_id || (b.name && b.lat != null && b.lng != null), {
        message: 'Provide osm_id or name+lat+lng',
    });

export const updatePinSchema = z.object({
    status: statusSchema,
    notes: notesSchema.default(''),
    tags: tagsSchema.default([]),
});

export const searchQuerySchema = z.object({
    q: z.string().trim().max(200),
    limit: z.string().transform((v) => {
        const n = Number(v || '20');
        return Number.isFinite(n) ? Math.max(1, Math.min(100, Math.trunc(n))) : 20;
    }),
});

export function validationErrorResponse(err: z.ZodError): Response {
    return Response.json({ error: err.issues[0]?.message ?? 'Invalid request', issues: err.issues.map((i) => ({ path: i.path, message: i.message })) }, { status: 400 });
}

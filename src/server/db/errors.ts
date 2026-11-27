import 'server-only';

export class DuplicateError extends Error {
    constructor(message = 'Duplicate') {
        super(message);
        this.name = 'DuplicateError';
    }
}

export class NotFoundError extends Error {
    constructor(message = 'Not found') {
        super(message);
        this.name = 'NotFoundError';
    }
}

/** postgres.js error code 23505 = unique_violation. */
export function isUniqueViolation(err: unknown): boolean {
    return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === '23505';
}

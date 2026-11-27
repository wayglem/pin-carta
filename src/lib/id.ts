export function uid(prefix = 'pin'): string {
    return `${prefix}_${crypto.randomUUID()}`;
}

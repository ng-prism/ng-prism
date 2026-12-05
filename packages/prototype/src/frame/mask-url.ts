/** A segment of a path that names one record rather than a page: a number, a UUID, or a hex string of 16 digits and more. */
const ID_SEGMENT = /^(?:\d+|[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}|[\da-f]{16,})$/i;

/**
 * The address of a page of the app without what identifies a record or a person in it: the origin (without user and
 * password) and the path, each segment that is an id (a number, a UUID, a hex string of 16 digits and more) as `:id`,
 * no query and no hash. `https://staging.example.com/candidates/12345/profile?tab=cv#x` is
 * `https://staging.example.com/candidates/:id/profile`. The model may see it; the page's own address it must not.
 *
 * A string that is no URL gives an empty string: nothing of it is kept.
 */
export function maskUrl(url: string): string {
    let parsed: URL;

    try {
        parsed = new URL(url);
    } catch {
        return '';
    }

    const origin = parsed.origin === 'null' ? `${parsed.protocol}//${parsed.host}` : parsed.origin;
    const path = parsed.pathname
        .split('/')
        .map((segment) => (ID_SEGMENT.test(segment) ? ':id' : segment))
        .join('/');

    return origin + path;
}

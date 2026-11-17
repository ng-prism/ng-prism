import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/** A new, empty folder in the temp directory, for a test to build the app or workspace it runs on in. */
export function makeTempDir(prefix: string): string {
    return mkdtempSync(join(tmpdir(), `ng-prism-prototype-${prefix}-`));
}

/** Writes a file with the folders above it; an object is written as JSON, a string as it is. */
export function write(path: string, content: unknown): void {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
}

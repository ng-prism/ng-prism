import type { CatalogSetup } from '../../catalog/index.js';

/**
 * Check `catalog.setup` against what the library's entry points export. A provider or an argument that is not there
 * would break every prototype that follows the setup, so each is an error: one message per problem, naming the entry of
 * `catalog.setup` it belongs to.
 *
 * @param exportNames The names each entry point exports, by import path: `ScanResult.exportNames`.
 */
export function checkSetup(setup: readonly CatalogSetup[], exportNames: Readonly<Record<string, readonly string[]>>): string[] {
    const entryPoints = Object.keys(exportNames);
    const messages: string[] = [];

    setup.forEach(({ provider, from, args = [] }, index) => {
        for (const reference of [{ name: provider, from }, ...args]) {
            const exported = Object.hasOwn(exportNames, reference.from) ? exportNames[reference.from] : undefined;

            if (exported === undefined) {
                messages.push(`catalog.setup[${index}]: ${reference.from} is no entry point of the library (${entryPoints.join(', ') || 'there is none'}).`);
            } else if (!exported.includes(reference.name)) {
                messages.push(`catalog.setup[${index}]: ${reference.name} is not exported from ${reference.from}.`);
            }
        }
    });
    return messages;
}

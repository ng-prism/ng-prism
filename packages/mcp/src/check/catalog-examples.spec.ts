import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CatalogComponent, CatalogExample, PrismCatalog } from '@ng-prism/core/catalog';
import { checkTemplate } from './check-template.js';
import { checkViewFromCatalogs } from './check-view.js';

const FIXTURES = join(__dirname, '..', '__fixtures__');

/** Every catalog among the fixtures: each is a library whose examples are templates that its own check must pass. */
const catalogs = readdirSync(FIXTURES)
    .filter((file) => file.endsWith('.catalog.json'))
    .map((file) => ({ file, catalog: JSON.parse(readFileSync(join(FIXTURES, file), 'utf-8')) as PrismCatalog }));

/** The examples of every component and directive of the catalog, those of the parts included, with the entry they are of. */
function allExamples(catalog: PrismCatalog): { entry: CatalogComponent; example: CatalogExample }[] {
    return catalog.components.flatMap((component) => [component, ...(component.parts ?? [])]).flatMap((entry) => entry.examples.map((example) => ({ entry, example })));
}

// An example is the markup of a variant, written for a component that imports what the example lists. A finding on it,
// a hint included, is a false one that the agent would meet on every render of the library's own pattern.
describe('checkTemplate on the examples of the fixture catalogs', () => {
    it('has catalogs, and examples to check', () => {
        expect(catalogs.map(({ file }) => file)).toEqual(expect.arrayContaining(['menu.catalog.json', 'test-lib.catalog.json']));
        expect(catalogs.flatMap(({ catalog }) => allExamples(catalog)).length).toBeGreaterThan(100);
    });

    it.each(catalogs.map(({ file, catalog }) => [file, catalog] as const))('passes every example of %s without findings', (_file, catalog) => {
        const view = checkViewFromCatalogs([catalog]);

        for (const { entry, example } of allExamples(catalog)) {
            const findings = checkTemplate(example.template, view, { imports: example.imports.map((imported) => imported.name) });

            expect({ entry: entry.className, example: example.name, findings }).toEqual({ entry: entry.className, example: example.name, findings: [] });
        }
    });
});

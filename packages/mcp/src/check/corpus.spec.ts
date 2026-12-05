import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CatalogExample, PrismCatalog } from '@ng-prism/core/catalog';
import { checkTemplate } from './check-template.js';
import { checkViewFromCatalogs } from './check-view.js';

// The catalog of test-lib, the demo library of the test workspace: its examples are valid templates.
const fixture = JSON.parse(readFileSync(join(__dirname, '..', '__fixtures__', 'test-lib.catalog.json'), 'utf-8')) as PrismCatalog;

/** The examples of every component and directive of the catalog, those of the parts included. */
function allExamples(catalog: PrismCatalog): CatalogExample[] {
    return catalog.components.flatMap((component) => [component, ...(component.parts ?? [])]).flatMap((component) => component.examples);
}

describe('checkTemplate on the examples of test-lib', () => {
    it('has examples to check', () => {
        expect(allExamples(fixture).length).toBeGreaterThan(100);
    });

    it('reports no error for any example of test-lib', () => {
        const view = checkViewFromCatalogs([fixture]);
        const errors = allExamples(fixture)
            .flatMap((example) => checkTemplate(example.template, view, { imports: example.imports.map((imported) => imported.name) }))
            .filter((finding) => finding.severity === 'error');

        expect(errors).toEqual([]);
    });

    it('reports no error for any example of test-lib without its imports either', () => {
        const view = checkViewFromCatalogs([fixture]);
        const errors = allExamples(fixture)
            .flatMap((example) => checkTemplate(example.template, view))
            .filter((finding) => finding.severity === 'error');

        expect(errors).toEqual([]);
    });
});

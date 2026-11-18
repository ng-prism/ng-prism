import type { CatalogLocalInfo, CatalogToken, CatalogTokenKind, PrismCatalog } from './index.js';

describe('the @ng-prism/core/catalog entry point', () => {
    it('describes a catalog as types alone, so a consumer needs no runtime from core', async () => {
        // A package that reads the catalog (`@ng-prism/mcp`) only `import type`s from here. A runtime export would
        // make this entry point something it has to depend on.
        expect(Object.keys(await import('./index.js'))).toEqual([]);
    });

    it('accepts a minimal catalog', () => {
        const catalog = {
            formatVersion: 1,
            generator: { name: '@ng-prism/core', version: '22.10.0' },
            library: { name: 'my-lib' },
            entryPoints: [{ importPath: 'my-lib', primary: true, exports: ['MyButton'] }],
            guides: [{ id: 'overview', title: 'Overview', file: 'guides/overview.md' }],
            rules: [{ id: 'button-needs-label', text: 'A button has a label.', source: 'derived' }],
            components: [
                {
                    className: 'MyButton',
                    kind: 'component',
                    selector: 'my-button',
                    standalone: true,
                    title: 'Button',
                    inputs: [{ name: 'label', type: 'string', required: true, transform: 'other', typeRef: { text: 'string' } }],
                    outputs: [{ name: 'pressed', payload: { text: 'void' } }],
                    forms: { valueAccessor: true, unreadable: true },
                    examples: [{ name: 'Default', template: '<my-button label="Ok" />', imports: [{ name: 'MyButton', from: 'my-lib' }] }]
                }
            ],
            services: [],
            pipes: [],
            types: []
        } satisfies PrismCatalog;

        expect(catalog.formatVersion).toBe(1);
    });

    it('accepts the styles and the setup of a library', () => {
        const catalog = {
            formatVersion: 1,
            generator: { name: '@ng-prism/core', version: '22.10.0' },
            library: { name: 'my-lib' },
            entryPoints: [],
            guides: [],
            styles: ['assets/fonts-bundled.css'],
            setup: [{ provider: 'provideIcons', from: 'my-lib/icon', args: [{ name: 'ALL_ICONS', from: 'my-lib/icon-data' }] }],
            rules: [],
            components: [],
            services: [],
            pipes: [],
            types: []
        } satisfies PrismCatalog;

        expect(catalog.setup).toHaveLength(1);
    });

    it('accepts the design tokens of a library, in SCSS and in CSS', () => {
        const tokens = [
            {
                name: '$mpg-spacing-small',
                value: '16px',
                kind: 'size',
                usage: 'tokens.$mpg-spacing-small',
                use: "@use '@acme/ui/assets/tokens';",
                description: 'The small space.',
                file: 'assets/_tokens.scss'
            },
            { name: '--surface', value: '#fff', kind: 'color', usage: 'var(--surface)', selector: ':root', file: 'assets/theme.css' }
        ] satisfies CatalogToken[];
        const catalog = {
            formatVersion: 1,
            generator: { name: '@ng-prism/core', version: '22.10.0' },
            library: { name: 'my-lib' },
            entryPoints: [],
            guides: [],
            tokens,
            rules: [],
            components: [],
            services: [],
            pipes: [],
            types: []
        } satisfies PrismCatalog;
        const kinds: CatalogTokenKind[] = ['color', 'size', 'font', 'shadow', 'other'];

        expect(catalog.tokens).toHaveLength(2);
        expect(kinds).toContain(tokens[0].kind);
    });

    it('accepts the local info next to catalog.json', () => {
        const local = {
            sourceRoot: '/work/my-lib/src',
            generatedAt: '2026-11-16T09:00:00.000Z',
            project: 'my-lib',
            target: 'prism-catalog'
        } satisfies CatalogLocalInfo;

        expect(local.project).toBe('my-lib');
    });
});

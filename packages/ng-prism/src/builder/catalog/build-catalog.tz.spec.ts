import type { ScannedComponent } from '../../plugin/plugin.types.js';
import { StaticDate } from '../scanner/static-date.js';
import { buildCatalog } from './build-catalog.js';

// Runs once per time zone project of jest.config.cjs. A catalog is committed and compared on machines in other zones, so
// a date in it names no instant: it is the `new Date(…)` the source wrote, whose instant depends on the zone it runs in.

const OFFSETS: Record<string, number> = { 'America/New_York': 300, 'Europe/Berlin': -60 };

const DATE_FIELD: ScannedComponent = {
    className: 'DateFieldComponent',
    filePath: 'src/lib/date-field/date-field.component.ts',
    importPath: 'my-lib/date-field',
    showcaseConfig: {
        title: 'Date field',
        variants: [{ name: 'Dated', inputs: { value: new StaticDate([2026, 3, 28]), range: { from: new StaticDate(['2026-04-28T00:00']) } } }]
    },
    inputs: [
        { name: 'value', type: 'date', required: false, defaultValue: new StaticDate([2026, 3, 28]) },
        { name: 'range', type: 'object', required: false, defaultValue: { from: new StaticDate(['2026-04-28T00:00']), to: new StaticDate([2026, 3, 30]) } },
        { name: 'min', type: 'date', required: false, defaultValue: new Date(Date.UTC(2026, 0, 1)) }
    ],
    outputs: [],
    componentMeta: { selector: 'lib-date-field', standalone: true, isDirective: false }
};

const catalog = () =>
    buildCatalog({
        manifest: { components: [DATE_FIELD] },
        library: { name: 'my-lib' },
        entryPoints: [{ importPath: 'my-lib/date-field', primary: false }],
        guides: [],
        generatorVersion: '22.10.0'
    });

describe('Dates in the catalog across time zones', () => {
    it('runs in the zone of its project', () => {
        const zone = (globalThis as { __PRISM_TIMEZONE__?: string }).__PRISM_TIMEZONE__!;

        expect(new Date(2026, 0, 1).getTimezoneOffset()).toBe(OFFSETS[zone]);
    });

    it('writes the same defaults and examples in every zone', () => {
        const { inputs, examples } = catalog().components[0];

        // The same literals in both zone projects, so the catalog of one equals the catalog of the other.
        expect(inputs.map(({ name, defaultValue, defaultUnreadable }) => ({ name, defaultValue, defaultUnreadable }))).toEqual([
            { name: 'value', defaultValue: 'new Date(2026, 3, 28)' },
            { name: 'range', defaultValue: { from: 'new Date("2026-04-28T00:00")', to: 'new Date(2026, 3, 30)' } },
            { name: 'min', defaultUnreadable: true }
        ]);
        expect(examples).toEqual([
            {
                name: 'Dated',
                template: '<lib-date-field [value]="yourData" [range]="yourData" />',
                imports: [{ name: 'DateFieldComponent', from: 'my-lib/date-field' }]
            }
        ]);
    });

    it('names no instant: no time since the epoch and no UTC timestamp reaches the JSON', () => {
        const json = JSON.stringify(catalog());

        expect(json).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/);
        expect(json).not.toContain(String(new Date(2026, 3, 28).getTime()));
        expect(json).not.toContain(String(Date.UTC(2026, 0, 1)));
    });
});

import { discovered, emptyCatalog, testLibCatalog } from '../__test-utils__/catalogs.js';
import { checkTemplateTool } from './check-template.js';

const testLib = [discovered(testLibCatalog())];

describe('checkTemplateTool', () => {
    it('reports a value that the union of an input does not have as an error', () => {
        const { findings } = checkTemplateTool(testLib, { template: '<lib-button variant="nope" />' });

        expect(findings).toEqual([expect.objectContaining({ rule: 'unknown-value', severity: 'error', line: 1 })]);
    });

    it('reports nothing for a template that fits the catalog', () => {
        expect(checkTemplateTool(testLib, { template: '<lib-button label="Save" variant="filled" />', imports: ['ButtonComponent'] })).toEqual({ findings: [] });
    });

    it('takes the imports of the component: a class of the catalog that they leave out is a missing import', () => {
        const template = '<lib-button label="Save" />';

        expect(checkTemplateTool(testLib, { template, imports: [] }).findings).toEqual([expect.objectContaining({ rule: 'missing-import', severity: 'error' })]);
        expect(checkTemplateTool(testLib, { template }).findings.map(({ severity }) => severity)).not.toContain('error');
    });

    it('checks against the catalogs of all libraries', () => {
        const other = emptyCatalog('other', {
            components: [
                {
                    className: 'GaugeComponent',
                    kind: 'component',
                    selector: 'o-gauge',
                    standalone: true,
                    title: 'Gauge',
                    inputs: [{ name: 'level', type: 'union', values: ['low', 'high'], required: false }],
                    outputs: [],
                    examples: []
                }
            ]
        });
        const { findings } = checkTemplateTool([...testLib, discovered(other)], { template: '<lib-button variant="nope" /><o-gauge level="mid" />' });

        expect(findings.map(({ rule, severity }) => [rule, severity])).toEqual([
            ['unknown-value', 'error'],
            ['unknown-value', 'error']
        ]);
    });

    it('says that nothing was checked when there are no catalogs', () => {
        expect(checkTemplateTool([], { template: '<lib-button variant="nope" />' })).toEqual({ findings: [], note: expect.stringContaining('No catalogs') });
    });

    it('returns the parse error of a template Angular cannot read as a finding', () => {
        const { findings } = checkTemplateTool(testLib, { template: '<lib-button' });

        expect(findings).toEqual([expect.objectContaining({ rule: 'parse-error', severity: 'hint' })]);
    });
});

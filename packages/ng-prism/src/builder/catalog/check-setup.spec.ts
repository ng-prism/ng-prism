import { checkSetup } from './check-setup.js';

describe('checkSetup', () => {
    it('accepts a provider and arguments that the named entry points export', () => {
        expect(
            checkSetup([{ provider: 'provideIcons', from: 'lib/icons', args: [{ name: 'ALL_ICONS', from: 'lib/icons' }] }], {
                'lib/icons': ['provideIcons', 'ALL_ICONS']
            })
        ).toEqual([]);
    });

    it('accepts an argument from another entry point than the provider', () => {
        expect(
            checkSetup([{ provider: 'provideIcons', from: 'lib/icons', args: [{ name: 'ALL_ICONS', from: 'lib/icons/data' }] }], {
                'lib/icons': ['provideIcons'],
                'lib/icons/data': ['ALL_ICONS']
            })
        ).toEqual([]);
    });

    it('accepts an empty setup', () => {
        expect(checkSetup([], { lib: [] })).toEqual([]);
    });

    it('names the entry points there are when from is none of them', () => {
        expect(checkSetup([{ provider: 'provideIcons', from: 'lib/nope' }], { lib: [], 'lib/icons': [] })).toEqual([
            expect.stringContaining('lib/nope is no entry point of the library (lib, lib/icons)')
        ]);
    });

    it('reports a provider that the entry point does not export', () => {
        expect(checkSetup([{ provider: 'provideIcons', from: 'lib/icons' }], { 'lib/icons': ['provideOther'] })).toEqual([
            expect.stringContaining('provideIcons is not exported from lib/icons')
        ]);
    });

    it('reports an argument the entry point does not export', () => {
        expect(
            checkSetup([{ provider: 'provideIcons', from: 'lib/icons', args: [{ name: 'ALL_ICONS', from: 'lib/icons' }] }], { 'lib/icons': ['provideIcons'] })
        ).toEqual([expect.stringContaining('ALL_ICONS is not exported from lib/icons')]);
    });

    it('reports an argument whose entry point is none of them', () => {
        expect(checkSetup([{ provider: 'provideIcons', from: 'lib/icons', args: [{ name: 'ALL_ICONS', from: 'lib/data' }] }], { 'lib/icons': ['provideIcons'] })).toEqual(
            [expect.stringContaining('lib/data is no entry point of the library (lib/icons)')]
        );
    });

    it('reports every problem of every entry, each naming the entry it belongs to', () => {
        const messages = checkSetup(
            [
                { provider: 'provideA', from: 'lib' },
                { provider: 'provideB', from: 'lib', args: [{ name: 'B', from: 'lib' }] }
            ],
            { lib: [] }
        );

        expect(messages).toHaveLength(3);
        expect(messages[0]).toContain('catalog.setup[0]');
        expect(messages[1]).toContain('catalog.setup[1]');
        expect(messages[2]).toContain('catalog.setup[1]');
    });

    it('says so when the library has no entry point at all', () => {
        expect(checkSetup([{ provider: 'provideIcons', from: 'lib' }], {})).toEqual([expect.stringContaining('lib is no entry point of the library (there is none)')]);
    });
});

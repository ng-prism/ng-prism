import { importSpecifier } from './import-specifier.js';

const APP = '/work/app';
const IMPORT_FROM = `${APP}/.ng-prism/prototype`;

describe('importSpecifier', () => {
    it('takes the shortest paths alias that points to the file', () => {
        const paths = { '@app/*': ['src/app/*'], '@shared/*': ['src/app/shared/*'] };

        expect(importSpecifier(`${APP}/src/app/shared/shared.module.ts`, { importFrom: IMPORT_FROM, paths, baseUrl: APP })).toBe('@shared/shared.module');
    });

    it('drops /index, also from an alias that names the file itself', () => {
        expect(importSpecifier(`${APP}/src/app/forms/index.ts`, { importFrom: IMPORT_FROM, paths: { '@app/*': ['src/app/*'] }, baseUrl: APP })).toBe('@app/forms');
        expect(importSpecifier(`${APP}/src/app/forms/index.ts`, { importFrom: IMPORT_FROM, paths: { '@forms': ['src/app/forms/index.ts'] }, baseUrl: APP })).toBe(
            '@forms'
        );
    });

    it('resolves the targets of paths against the folder TypeScript does without a baseUrl', () => {
        expect(
            importSpecifier(`${APP}/src/app/shared/badge.component.ts`, { importFrom: IMPORT_FROM, paths: { '@shared/*': ['./src/app/shared/*'] }, pathsBasePath: APP })
        ).toBe('@shared/badge.component');
    });

    it('falls back to the path below baseUrl when no alias matches', () => {
        expect(importSpecifier(`${APP}/src/app/ui/ui.module.ts`, { importFrom: IMPORT_FROM, paths: { '@shared/*': ['src/app/shared/*'] }, baseUrl: APP })).toBe(
            'src/app/ui/ui.module'
        );
        expect(importSpecifier(`${APP}/src/app/ui/index.ts`, { importFrom: IMPORT_FROM, baseUrl: APP })).toBe('src/app/ui');
    });

    it('falls back to a path relative to importFrom without baseUrl', () => {
        expect(importSpecifier(`${APP}/src/app/ui/ui.module.ts`, { importFrom: IMPORT_FROM })).toBe('../../src/app/ui/ui.module');
        expect(importSpecifier(`${APP}/src/app/ui/index.ts`, { importFrom: IMPORT_FROM })).toBe('../../src/app/ui');
    });

    it('starts a path relative to importFrom with ./ inside it', () => {
        expect(importSpecifier(`${IMPORT_FROM}/mock/card.ts`, { importFrom: IMPORT_FROM })).toBe('./mock/card');
    });

    it('goes relative for a file outside baseUrl', () => {
        expect(importSpecifier('/work/libs/shared/button.ts', { importFrom: IMPORT_FROM, baseUrl: `${APP}/src` })).toBe('../../../libs/shared/button');
    });
});

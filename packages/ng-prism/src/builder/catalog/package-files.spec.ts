import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { checkPackageFiles } from './package-files.js';

describe('checkPackageFiles', () => {
    let dir: string;

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'ng-prism-package-files-'));
        mkdirSync(join(dir, 'assets'));
        writeFileSync(join(dir, 'assets', 'fonts.css'), 'body {}', 'utf-8');
    });

    afterEach(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    it('keeps a file that is in the package and leaves out a missing one with a warning', () => {
        const { kept, warnings } = checkPackageFiles(['assets/fonts.css', 'assets/missing.css'], dir, 'catalog.styles');

        expect(kept).toEqual(['assets/fonts.css']);
        expect(warnings).toEqual([`catalog.styles: assets/missing.css is not in the package at ${dir}, so apps cannot load it; it is left out.`]);
    });

    it('leaves every file out with a warning each when there is no package folder', () => {
        const { kept, warnings } = checkPackageFiles(['assets/fonts.css'], undefined, 'catalog.styles');

        expect(kept).toEqual([]);
        expect(warnings).toEqual([expect.stringContaining('catalog.styles: assets/fonts.css is not in the package')]);
        expect(warnings[0]).toContain('no package folder');
    });

    it('leaves a path out that names a folder, not a file', () => {
        const { kept, warnings } = checkPackageFiles(['assets'], dir, 'catalog.styles');

        expect(kept).toEqual([]);
        expect(warnings).toHaveLength(1);
    });

    it('keeps the order of the paths it keeps', () => {
        writeFileSync(join(dir, 'a.css'), '', 'utf-8');

        expect(checkPackageFiles(['assets/fonts.css', 'a.css'], dir, 'catalog.styles').kept).toEqual(['assets/fonts.css', 'a.css']);
    });

    it('rejects a path that leaves the package', () => {
        expect(() => checkPackageFiles(['../x.css'], dir, 'catalog.styles')).toThrow('catalog.styles');
        expect(() => checkPackageFiles(['assets/../../x.css'], dir, 'catalog.styles')).toThrow('catalog.styles');
    });

    it('rejects an absolute path, with a slash or a drive letter', () => {
        expect(() => checkPackageFiles(['/x.css'], dir, 'catalog.styles')).toThrow('catalog.styles');
        expect(() => checkPackageFiles(['C:/x.css'], dir, 'catalog.styles')).toThrow('catalog.styles');
        expect(() => checkPackageFiles(['\\x.css'], dir, 'catalog.styles')).toThrow('catalog.styles');
    });

    it('rejects a bad path even when there is no package folder to look in', () => {
        expect(() => checkPackageFiles(['../x.css'], undefined, 'catalog.styles')).toThrow('catalog.styles');
    });

    it('names the option it was called for', () => {
        expect(() => checkPackageFiles(['../x.css'], dir, 'catalog.tokens')).toThrow('catalog.tokens');
    });
});

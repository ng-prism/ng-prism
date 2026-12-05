import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { readGuides } from './read-guides.js';

describe('readGuides', () => {
    let dir: string;

    function write(path: string, content: string): void {
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        writeFileSync(join(dir, path), content, 'utf-8');
    }

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'ng-prism-guides-'));
    });

    afterEach(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    it('takes the title from the first # heading and the id from the file name', () => {
        write('docs/conventions.md', '# Conventions\n\nName things well.\n');

        expect(readGuides(['docs/conventions.md'], dir).guides).toEqual([{ id: 'conventions', title: 'Conventions', file: 'guides/conventions.md' }]);
    });

    it('hands back the content of each guide under its id, in the order of the paths', () => {
        write('b.md', '# B\n');
        write('a.md', '# A\n\nText.\n');

        expect(readGuides(['b.md', 'a.md'], dir).files).toEqual([
            { id: 'b', content: '# B\n' },
            { id: 'a', content: '# A\n\nText.\n' }
        ]);
    });

    it('resolves the paths against the config directory, and takes an absolute path as it is', () => {
        write('nested/guide.md', '# Nested\n');

        expect(readGuides(['nested/guide.md'], dir).guides[0].title).toBe('Nested');
        expect(readGuides([join(dir, 'nested', 'guide.md')], join(dir, 'elsewhere')).guides[0].title).toBe('Nested');
    });

    it('skips a heading level 2 and a # inside a code fence on the way to the first # heading', () => {
        write('guide.md', 'Intro.\n\n## Not it\n\n```sh\n# a comment\n```\n\n# The title #\n');

        expect(readGuides(['guide.md'], dir).guides[0].title).toBe('The title');
    });

    it('takes the id as the title for a guide without a # heading', () => {
        write('no-heading.md', 'Just text.\n');

        expect(readGuides(['no-heading.md'], dir).guides).toEqual([{ id: 'no-heading', title: 'no-heading', file: 'guides/no-heading.md' }]);
    });

    it('reads a heading in a file with Windows line endings', () => {
        write('crlf.md', '# Windows\r\n\r\nText.\r\n');

        expect(readGuides(['crlf.md'], dir).guides[0].title).toBe('Windows');
    });

    it('returns nothing for no guides', () => {
        expect(readGuides([], dir)).toEqual({ guides: [], files: [] });
    });

    it('throws on two guides with the same file name', () => {
        write('a/x.md', '# A\n');
        write('b/x.md', '# B\n');

        expect(() => readGuides(['a/x.md', 'b/x.md'], dir)).toThrow('x.md');
    });

    it('throws on a missing guide, naming the path', () => {
        expect(() => readGuides(['nope.md'], dir)).toThrow('nope.md');
    });

    it('throws on a file that is not Markdown, naming the path', () => {
        write('notes.txt', '# Notes\n');

        expect(() => readGuides(['notes.txt'], dir)).toThrow('notes.txt');
    });
});

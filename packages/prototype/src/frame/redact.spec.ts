import { redactText } from './redact.js';

describe('redactText', () => {
    it('replaces every match of a pattern, not only the first', () => {
        expect(redactText('Max Mustermann wrote to Max Meier', [{ pattern: 'Max \\w+', replacement: 'Name' }])).toBe('Name wrote to Name');
    });

    it('takes the flags of a rule and adds the global one only once', () => {
        const rules = [
            { pattern: 'max', flags: 'i', replacement: 'Name' },
            { pattern: '\\d{5}', flags: 'g', replacement: '00000' }
        ];

        expect(redactText('MAX and max, id 12345 and 67890', rules)).toBe('Name and Name, id 00000 and 00000');
    });

    it('applies the rules in order, each to what the one before left', () => {
        const rules = [
            { pattern: '[\\w.]+@[\\w.]+', replacement: 'mail@example.com' },
            { pattern: 'example', replacement: 'sample' }
        ];

        expect(redactText('max@softgarden.de', rules)).toBe('mail@sample.com');
    });

    it('leaves the text to selector rules, which need the page', () => {
        expect(redactText('Max Mustermann', [{ selector: '.name', replacement: 'Name' }])).toBe('Max Mustermann');
    });

    it('can be sent into a page as source: it uses nothing outside itself', () => {
        // The lift hands the function to the page as text (`redactText.toString()`), so it must not reach a module scope.
        const inPage = new Function(`return (${redactText.toString()})`)() as typeof redactText;

        expect(inPage('Max Mustermann', [{ pattern: 'Max \\w+', replacement: 'Name' }])).toBe('Name');
    });
});

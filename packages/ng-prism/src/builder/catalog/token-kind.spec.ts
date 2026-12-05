import { tokenKind } from './token-kind.js';

describe('tokenKind', () => {
    it.each([
        ['$c', '#091e42', 'color'],
        ['$r', '24px 24px 0 0', 'size'],
        ['$s', '0 2px 4px rgba(0, 0, 0, 0.2)', 'shadow'],
        ['$f', "'Inter', sans-serif", 'font'],
        ['$e', 'ease-in-out', 'other'],
        ['--elevation-shadow', 'none', 'shadow']
    ])('%s: %s is a %s', (name, value, kind) => {
        expect(tokenKind(name, value)).toBe(kind);
    });

    it.each(['#fff', '#FFFA', '#0055ff', '#0055ff80'])('takes %s for a color', (value) => {
        expect(tokenKind('--x', value)).toBe('color');
    });

    it.each([
        'rgb(0, 85, 255)',
        'rgba(0, 85, 255, 0.5)',
        'hsl(220 100% 50%)',
        'hsla(220, 100%, 50%, 0.5)',
        'hwb(220 0% 0%)',
        'lab(50% 40 59.5)',
        'lch(50% 80 30)',
        'oklab(59% 0.1 0.1)',
        'oklch(60% 0.15 50)',
        'color(display-p3 0.9 0.2 0.2)',
        'transparent',
        'currentColor',
        'CURRENTCOLOR'
    ])('takes %s for a color', (value) => {
        expect(tokenKind('--x', value)).toBe('color');
    });

    it.each(['#ff', '#fffff', '#fffffffff', 'rgb', 'colorful', 'red'])('does not take %s for a color', (value) => {
        expect(tokenKind('--x', value)).toBe('other');
    });

    it.each(['16px', '1.5rem', '.5em', '-4px', '100%', '50vw', '50vh', '10vmin', '10vmax', '2ch', '1ex', '12pt', '0', '8px 16px', '1px 2px 3px 4px', '0 8px 0 0'])(
        'takes %s for a size',
        (value) => {
            expect(tokenKind('--x', value)).toBe('size');
        }
    );

    it.each(['1px 2px 3px 4px 5px', '16', '1fr', 'calc(100% - 16px)', 'var(--space)', 'auto', '8px, 16px'])('does not take %s for a size', (value) => {
        expect(tokenKind('--x', value)).toBe('other');
    });

    it('takes a shadow by its name, whatever its value, but a color or a size by its value first', () => {
        expect(tokenKind('--shadow-md', '0 4px 8px #0003')).toBe('shadow');
        expect(tokenKind('$Elevation-Shadow', '0')).toBe('shadow');
        expect(tokenKind('--shadow-color', '#000')).toBe('color');
    });

    it('takes a value for a shadow when it has a length and a color', () => {
        expect(tokenKind('--x', '0 2px 4px rgba(0, 0, 0, 0.2)')).toBe('shadow');
        expect(tokenKind('--x', 'inset 0 1px 0 #fff, 0 2px 4px #0003')).toBe('shadow');
        expect(tokenKind('--x', '0 2px 4px')).toBe('size');
        expect(tokenKind('--x', '2px #fff')).toBe('shadow');
    });

    it('does not take a border for a shadow: a shadow is made of lengths, colors and inset only', () => {
        expect(tokenKind('--border', '1px solid #ccc')).toBe('other');
        expect(tokenKind('--x', '0 2px 4px var(--c)')).toBe('other');
    });

    it.each([
        ['--font-family-base', 'Inter'],
        ['$font-family', 'system-ui'],
        ['--x', 'sans-serif'],
        ['--x', 'monospace'],
        ['--x', '"Roboto Mono", monospace'],
        ['--x', "'Inter', 'Helvetica Neue', Arial"],
        ['--x', 'Inter, sans-serif'],
        ['--x', 'ui-monospace, SFMono-Regular, Menlo']
    ])('%s: %s is a font', (name, value) => {
        expect(tokenKind(name, value)).toBe('font');
    });

    it.each([
        ['--x', 'Inter'],
        ['--x', '"Save"'],
        ['--x', 'ease-in-out'],
        ['--x', 'cubic-bezier(0.4, 0, 0.2, 1)'],
        ['--x', '(small: 600px, large: 1200px)'],
        ['--x', '200ms'],
        ['--x', '1.5'],
        ['--x', '']
    ])('%s: %s is neither of them', (name, value) => {
        expect(tokenKind(name, value)).toBe('other');
    });

    it('ignores whitespace around the value', () => {
        expect(tokenKind('--x', '  #fff \n')).toBe('color');
        expect(tokenKind('--x', ' 8px   16px ')).toBe('size');
    });
});

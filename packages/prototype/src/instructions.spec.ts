import { prototypeInstructions } from './instructions.js';

describe('prototypeInstructions', () => {
    it('names the app as the library its catalog is listed as', () => {
        expect(prototypeInstructions({ name: 'shop', inlineStyleLanguage: 'scss', prototypeStyleLanguage: 'scss' })).toContain('the library `shop`');
        expect(prototypeInstructions(undefined)).toContain('the library named after the Angular project of the app');
    });

    it('asks for SCSS styles in an app whose inline styles are SCSS', () => {
        const instructions = prototypeInstructions({ name: 'shop', inlineStyleLanguage: 'scss', prototypeStyleLanguage: 'scss' });

        expect(instructions).toContain('Write `styles` in SCSS');
        expect(instructions).not.toContain('plain CSS');
    });

    it("asks for SCSS styles like the app's stylesheets, and says where they go, when only its inline styles are CSS", () => {
        const instructions = prototypeInstructions({ name: 'shop', inlineStyleLanguage: 'css', prototypeStyleLanguage: 'scss' });

        expect(instructions).toContain("Write `styles` in SCSS, like this app's component stylesheets");
        expect(instructions).toMatch(/component's `\.scss` file \(`styleUrl`\), because the inline styles of this app are plain CSS/);
    });

    it('asks for plain CSS in a CSS app, with an SCSS token as its value and the token in a comment', () => {
        const instructions = prototypeInstructions({ name: 'shop', inlineStyleLanguage: 'css', prototypeStyleLanguage: 'css' });

        expect(instructions).toContain('Write `styles` in plain CSS');
        expect(instructions).toContain('`var(--…)`');
        expect(instructions).toContain('`16px /* tokens.$spacing */`');
        expect(instructions).not.toContain('Write `styles` in SCSS');
    });

    it('says nothing about the language when it does not know the app', () => {
        expect(prototypeInstructions(undefined)).not.toMatch(/Write `styles` in/);
    });
});

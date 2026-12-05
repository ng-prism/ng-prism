import { DESIGN_GUIDANCE, prototypeInstructions } from './instructions.js';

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

    it('keeps the guidance in the instructions, with the preview in the flow', () => {
        const text = prototypeInstructions({ name: 'shop', inlineStyleLanguage: 'css', prototypeStyleLanguage: 'css' });

        expect(text).toContain(DESIGN_GUIDANCE);
        expect(text.indexOf('preview_prototype')).toBeLessThan(text.lastIndexOf('render_prototype'));
        expect(prototypeInstructions(undefined)).toContain(DESIGN_GUIDANCE);
    });
});

describe('DESIGN_GUIDANCE', () => {
    it('names the lessons of the spike', () => {
        for (const phrase of [/at most three previews/i, /no token/i, /no component/i, /real text length/i, /language of the designer/i, /mocked/i]) {
            expect(DESIGN_GUIDANCE).toMatch(phrase);
        }
    });

    it('previews before it shows, once, and shows directly without a browser', () => {
        const flow = DESIGN_GUIDANCE.slice(0, DESIGN_GUIDANCE.indexOf('\n\n'));

        expect(flow).toContain('`preview_prototype`');
        expect(flow.indexOf('preview_prototype')).toBeLessThan(flow.indexOf('render_prototype'));
        expect(flow).toMatch(/`render_prototype` once/);
        expect(flow).toMatch(/Without a browser.*`render_prototype` directly/);
    });

    it('keeps an icon as the library draws it, and finds the icon of a state with input and match', () => {
        const line = DESIGN_GUIDANCE.split('\n').find((text) => /^- An icon has its own shape/.test(text)) ?? '';

        expect(line).toMatch(/never fill or recolor parts of it with CSS \(no styling of its inner `svg` or `path`\)/);
        expect(line).toMatch(/icon of that state \(such as a `_full` variant\), found with `get_component` with `input` and `match`/);
        expect(line).toMatch(/preview one small sheet of them/);
    });

    it('keeps the icon rule next to the library-first rule, as a general rule, and says a sheet of icons is no preview of the three', () => {
        const lines = DESIGN_GUIDANCE.split('\n');
        const library = lines.findIndex((text) => /^- Library first/.test(text));
        const icon = lines.findIndex((text) => /^- An icon has its own shape/.test(text));

        expect(icon).toBe(library + 1);
        expect(icon).toBeLessThan(lines.indexOf('Where the library falls short:'));
        expect(lines[icon]).toMatch(/preview one small sheet of them[^.]*lookup[^.]*does not count toward the three previews/);
    });

    it('counts the preview of a state toward the three previews', () => {
        expect(DESIGN_GUIDANCE).toMatch(/starting in that state[^.]*counts toward the three/);
    });

    it('keeps the prototype from taking the height of the viewport, where the picture stops', () => {
        expect(DESIGN_GUIDANCE).toMatch(/Do not give the prototype the height of the viewport \(`100vh`\)[^.]*picture stops at the screen/);
    });
});

import type { AngularProject } from './app/angular-project.js';

/**
 * What the prototype server tells the agent after the instructions of the catalog tools: the app as a source of
 * components, how a prototype is made and in which language its styles are written, and how it is shown inside a page
 * of the app (a frame).
 *
 * The catalog tools build their part once, at the start, from the catalogs found then; the app is scanned in the
 * background and comes later, so that part may say no catalog was found. This part therefore describes the app as a
 * source on its own. `project` is the app's Angular project: its name is the library the app's catalog is listed as.
 * `undefined` when angular.json cannot be read, and then the language of the styles is not said either.
 */
export function prototypeInstructions(project: Pick<AngularProject, 'name' | 'inlineStyleLanguage' | 'prototypeStyleLanguage'> | undefined): string {
    const app = project?.name;
    const library = app === undefined ? 'the library named after the Angular project of the app' : `the library \`${app}\``;

    return [
        `ng-prism prototype server: it also compiles prototypes of screens with the Angular compiler of the app${app === undefined ? '' : ` ${app}`} and shows them live in the chat with \`render_prototype\`, for a designer.`,
        '',
        `The app's own components, directives and pipes are a source of their own, next to the libraries: the catalog tools list them as ${library}, with source \`app\`, once the app is scanned shortly after the start (until then they may say that no catalog was found for it). An entry of the app has its \`file\` and an \`importPath\`, which is relative to the folder of the prototypes: import it with exactly that path. An entry with \`ngModules\` is not standalone: import the first module listed, with its \`importPath\`, not the class. An entry marked \`private\` cannot be imported at all: rebuild what it shows as a mock, plain elements whose root element has \`data-prism-mock="<ClassName>"\`.`,
        '',
        'How to make a prototype:',
        '1. Look up what you use: `search` and `get_component` find the components of the libraries and of the app, `get_tokens` the design tokens (colors, spacing, fonts) to use instead of hard values.',
        `2. Write one TypeScript file: a standalone component exported as default (\`export default class …\`), with \`template\` and \`styles\` written inline, so that the server can check them.${project === undefined ? '' : ` ${styleLanguageLine(project)}`} Import library components from the import path their catalog gives, app components by their \`importPath\`. Keep state local: signals, a form, setTimeout for a request.`,
        "3. Mocks of services for this one prototype go into `export const providers = [...]` in the same file; the app's global setup (ng-prism.prototype.ts) and the setup of the libraries come by themselves.",
        '4. Call `render_prototype` with the file as `source` and a short `title`; give a new version of the same screen the same title.',
        '5. When it does not compile, the result lists the errors with their lines: fix them and call again. When it renders, apply the hints that fit (a design token instead of a hard value, a finding of the template check) and tell the designer which parts are mocks.',
        '',
        'A prototype can also be shown inside a page of the running app, a frame, in place of an area of it (the content of the route, say):',
        '1. `open_frame_browser` opens Chrome at the app (`frame.url` of ng-prism.prototype.ts, or a `url` you pass). The designer logs in, opens the page, sets it up and clicks "Take this page"; once they say so, `list_frames` lists the frame by name.',
        '2. `show_frame` shows the frame in the chat with the suggested area outlined. The designer picks another area there, or tells you which one: find it in `get_frame_structure` and save it with `select_frame_area`.',
        '3. `render_prototype` with `frame` set to the name shows the prototype in place of that area. A component tag in the structure (`app-candidate-card`) is a component of the app, which the catalog tools find.',
        'You never see the page itself: no text, no images, no address, only its structure (tags, landmarks, headings, classes, sizes). Ask the designer when you need to know what the page shows.'
    ].join('\n');
}

/**
 * The language to write the `styles` of a prototype in (see `AngularProject.prototypeStyleLanguage`), and where they go
 * when that is not the language of the app's inline styles. Less is not compiled for a prototype, so a Less app gets
 * plain CSS, which Less takes as it is.
 */
export function styleLanguageLine({ inlineStyleLanguage, prototypeStyleLanguage }: Pick<AngularProject, 'inlineStyleLanguage' | 'prototypeStyleLanguage'>): string {
    if (prototypeStyleLanguage === 'scss' || prototypeStyleLanguage === 'sass') {
        const name = prototypeStyleLanguage === 'scss' ? 'SCSS' : 'Sass (indented syntax)';

        return inlineStyleLanguage === prototypeStyleLanguage
            ? `Write \`styles\` in ${name}, the language of this app's inline styles; an SCSS token needs the \`use\` line its catalog gives.`
            : `Write \`styles\` in ${name}, like this app's component stylesheets; an SCSS token needs the \`use\` line its catalog gives. ${movedStyles(prototypeStyleLanguage)}`;
    }
    return 'Write `styles` in plain CSS, as the inline styles of this app are: SCSS (`@use`, `$variables`) fails the compile. Use a token whose `usage` is `var(--…)`; for an SCSS token, write its value with the token in a comment (`16px /* tokens.$spacing */`).';
}

/** Where the SCSS styles of a prototype go in an app whose inline styles are plain CSS. */
export function movedStyles(language: 'scss' | 'sass'): string {
    return `When the code moves into the app, the styles go into the component's \`.${language}\` file (\`styleUrl\`), because the inline styles of this app are plain CSS.`;
}

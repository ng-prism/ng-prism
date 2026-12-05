import type { AngularProject } from './app/angular-project.js';

/**
 * How the model makes a prototype that looks finished in its first version: the flow with previews, what the design
 * needs, and what to do where the library falls short. It is general, for any library. Guidance and previews work
 * together: guidance alone brings hierarchy and ideas of the model's own, but a label cut off shows only in a picture.
 *
 * It stands in full in the description of `preview_prototype`, because not every client passes a server's instructions
 * to the model while every one sends the tool descriptions, and in the instructions; `render_prototype` points to it.
 * The model reads it on every turn, so it stays short.
 */
export const DESIGN_GUIDANCE = [
    'How to make a prototype:',
    '1. Look up what you use: components with `search` and `get_component`, design tokens with `get_tokens`.',
    '2. Write the prototype file.',
    '3. Call `preview_prototype` and check the picture: Is there one focal point? Does what needs attention stand out? Is anything cramped, misaligned, truncated, overflowing or oddly empty? Does it look like a finished screen of a product built with this library, not like a form or a wireframe?',
    '4. Fix what you see, the errors in the stage (for a refused request, fake its data) and the hints that fit, and preview again: at most three previews per version.',
    '5. Show the version you are happy with: call `render_prototype` once.',
    'Without a browser, `preview_prototype` says so: show the prototype with `render_prototype` directly, and apply the hints of `render_prototype` with the next change the designer asks for.',
    'The picture shows the prototype alone, as it starts, before a request faked with a timer answers: unless the loading state is what you check, start with the data or fake the request with a delay of 0. Do not give the prototype the height of the viewport (`100vh`), or the picture stops at the screen. For a frame, preview at the width of its area from `get_frame_structure` (320 px or wider). When a state that matters is not in the picture, such as the empty or the filtered list, preview the prototype starting in that state; that preview counts toward the three.',
    '',
    'Design: the designer judges your first version as a finished design, not as a wireframe.',
    '- Before you write, decide who uses the screen and the one or two questions it answers for them. Order and weight everything by that.',
    '- Hierarchy: one focal point, at most three levels of emphasis. What matters most is large or bold, metadata small and muted. Do not give every item and every number the same weight.',
    '- Attention: what needs action (new, overdue, unpublished, a problem) stands out at a glance, through order, a highlight, a badge or a summary at the top. Collapse what is empty or does not apply instead of repeating zeros or blank fields.',
    "- Rhythm: spacing from the library's scale, related things grouped, everything on a grid. Whitespace separates groups; not everything needs a border or a card.",
    '- Actions: one primary action per screen. Actions on each item are quiet (tertiary, an overflow menu); destructive ones go into a menu.',
    '- Content: realistic, varied data with the edge cases the screen must survive (a long title, nothing yet, very many). Short, concrete labels. Write UI texts in the language of the designer.',
    '- States: empty and no-results states where they can occur; hover and focus visible.',
    '- Library first: its components for everything they cover; style only layout and composition. Colors, spacing, radii and type come from its tokens.',
    "- An icon has its own shape: never fill or recolor parts of it with CSS (no styling of its inner `svg` or `path`). For a state, use the library's icon of that state (such as a `_full` variant), found with `get_component` with `input` and `match`; when unsure how candidates look, preview one small sheet of them: that preview is a lookup and does not count toward the three previews.",
    '- Ideas: add one or two improvements the designer did not ask for but would likely want, such as a summary of what needs attention, quick filters or an inline action.',
    '- Reply: after `render_prototype`, say briefly what you built, each idea you added (so that the designer can keep or drop it), and what is mocked or approximated: sample data, actions that do nothing, rebuilt components, values without a token, parts without a component. `data-prism-mock` marks rebuilt components only.',
    '',
    'Where the library falls short:',
    '- No token for a value (a heading size, a font weight): write the value.',
    '- No component for a part (a table): build plain, semantic markup styled with tokens. Take an app component only when it clearly fits.',
    '- Check that a component carries its role at real text length: an uppercase label that truncates is no filter chip.'
].join('\n');

/**
 * What the prototype server tells the agent after the instructions of the catalog tools: the app as a source of
 * components, what a prototype file is and in which language its styles are written, how a prototype is made (the
 * {@link DESIGN_GUIDANCE}), and how it is shown inside a page of the app (a frame).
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
        'The prototype file:',
        `- One TypeScript file: a standalone component exported as default (\`export default class …\`), with \`template\` and \`styles\` written inline, so that the server can check them.${project === undefined ? '' : ` ${styleLanguageLine(project)}`} Import library components from the import path their catalog gives, app components by their \`importPath\`. Keep state local: signals, a form, setTimeout for a request.`,
        "- Mocks of services for this one prototype go into `export const providers = [...]` in the same file; the app's global setup (ng-prism.prototype.ts) and the setup of the libraries come by themselves.",
        '- `preview_prototype` and `render_prototype` take the file as `source`. Give `render_prototype` a short `title`, and a new version of the same screen the same title.',
        '- When the file does not compile, the result lists the errors with their lines: fix them and call again.',
        '',
        DESIGN_GUIDANCE,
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

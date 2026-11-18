// scripts/build-view.mjs loads the view's stylesheets as text: `import css from './view.css'` is the CSS as a string.
declare module '*.css' {
    const css: string;

    export default css;
}

// scripts/build-view.mjs bundles a module imported with `?script` on its own, for a document other than the view's, and
// hands it over as text: `import runner from './stage-runner.js?script'` is the bundled script as a string.
declare module '*?script' {
    const script: string;

    export default script;
}

// scripts/build-view.mjs loads the view's stylesheets as text: `import css from './view.css'` is the CSS as a string.
declare module '*.css' {
    const css: string;

    export default css;
}

import { applyHostFonts, applyHostStyleVariables, type McpUiHostContext } from '@modelcontextprotocol/ext-apps';

const DARK_SCHEME = '(prefers-color-scheme: dark)';

/**
 * Themes the view's chrome after the host: its theme (`light` or `dark`), else the system's `prefers-color-scheme`, as
 * `data-theme` and `color-scheme` on `host`, the element whose shadow root holds the chrome; its style variables
 * (`--color-background-primary`, `--font-sans`, …) on `host` too, from where view.css takes them, with its own values
 * where the host gives none; its fonts in the page. The stage is not themed: the prototype looks as the app does.
 */
export function applyTheme(host: HTMLElement, context: McpUiHostContext | undefined): void {
    const theme = context?.theme ?? (matchMedia(DARK_SCHEME).matches ? 'dark' : 'light');
    const variables = context?.styles?.variables;
    const fonts = context?.styles?.css?.fonts;

    host.dataset['theme'] = theme;
    host.style.colorScheme = theme;
    if (variables !== undefined) applyHostStyleVariables(variables, host);
    if (fonts !== undefined) applyHostFonts(fonts);
}

/** Calls `onChange` when the system's color scheme changes, which counts while the host names no theme. */
export function watchSystemTheme(onChange: () => void): void {
    matchMedia(DARK_SCHEME).addEventListener('change', onChange);
}

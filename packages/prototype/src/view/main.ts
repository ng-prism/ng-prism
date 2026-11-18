/**
 * The view of the prototypes in the chat, an MCP App: it connects to the host and shows what `render_prototype`
 * answered. For now it shows the title of the prototype and whether its bundle came; the stage, the toolbar and the
 * panels follow.
 *
 * It runs in the browser only (see the ESLint rules of this folder) and is bundled by scripts/build-view.mjs.
 */
import { App } from '@modelcontextprotocol/ext-apps';
import type { PrototypeBundle, PrototypeView } from '../shared/view-protocol.js';
import css from './view.css';

const style = document.createElement('style');

style.textContent = css;
document.head.append(style);

const heading = document.createElement('p');

heading.className = 'prism-view-title';
heading.textContent = 'ng-prism';
document.body.append(heading);

const app = new App({ name: 'ng-prism prototype', version: '1.0.0' });

app.ontoolresult = ({ structuredContent }) => {
    const view = structuredContent as Partial<PrototypeView> | undefined;

    if (view?.mode !== 'prototype') return;
    heading.textContent = `ng-prism · ${view.title} · v${view.version}`;
    void showBundle(view.id ?? '', view.session ?? '');
};

/** Asks for the bundle of the prototype by its id and the session it is from, and says whether it came. */
async function showBundle(id: string, session: string): Promise<void> {
    const result = await app.callServerTool({ name: 'get_prototype_bundle', arguments: { id, session } });
    const bundle = result.structuredContent as Partial<PrototypeBundle> | undefined;
    const text = result.content.find((content) => content.type === 'text');

    heading.dataset['bundle'] = result.isError === true || bundle?.js === undefined ? 'missing' : 'ready';
    heading.title = result.isError === true && text?.type === 'text' ? text.text : '';
}

void app.connect();

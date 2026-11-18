/**
 * The view of the prototypes in the chat, an MCP App: it connects to the host and shows what `render_prototype`
 * answered. For now it shows the title of the prototype; the stage, the toolbar and the panels follow.
 *
 * It runs in the browser only (see the ESLint rules of this folder) and is bundled by scripts/build-view.mjs.
 */
import { App } from '@modelcontextprotocol/ext-apps';
import type { PrototypeView } from '../shared/view-protocol.js';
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

    if (view?.mode === 'prototype') heading.textContent = `ng-prism · ${view.title} · v${view.version}`;
};

void app.connect();

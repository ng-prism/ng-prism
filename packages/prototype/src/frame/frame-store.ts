import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { humanizeTag } from '../shared/humanize-tag.js';
import type { LiftedFrame } from './lift.js';
import { maskUrl } from './mask-url.js';
import type { FrameNode } from './structure.js';
import { findArea, suggestArea } from './suggest-area.js';

/**
 * What the model may know of a stored frame: its name, when it was taken, and its chosen area. Not its address: even
 * masked, a path can hold a name or an id (`/candidates/max-mustermann`, `/candidates/cand_8f3K2xQ`).
 */
export interface FrameSummary {
    name: string;
    takenAt: string;
    /** The area a prototype replaces, if one was chosen: a node of the structure. */
    area?: { id: string; tag: string; size: FrameNode['size'] };
}

/** The frames the designer took, on disk, by name. */
export interface FrameStore {
    /** Stores a frame and returns the name it got. */
    save(frame: LiftedFrame): string;
    /** The stored frames, the latest first. */
    list(): FrameSummary[];
    /** The frame `name` with its HTML and its masked address, which only the view may get; `undefined` when there is none. */
    read(name: string): (LiftedFrame & { name: string; area?: string }) | undefined;
    /**
     * Stores the area of the frame `name` that a prototype replaces: the id of a node of its structure.
     *
     * @throws Error when there is no such frame, or the structure has no such node.
     */
    saveArea(name: string, area: string): void;
}

/** `frame.json`: everything of a frame but the HTML and CSS of its widths, which are files of their own. */
interface StoredFrame {
    name: string;
    url: string;
    takenAt: string;
    widths: { width: number; bytes: number }[];
    structure: LiftedFrame['structure'];
    dropped: LiftedFrame['dropped'];
    area?: string;
}

/**
 * The frames in `dir` (`.ng-prism/prototype/frames/`), a folder for each: `<slug>/frame.json`, and `<width>.html` and
 * `<width>.css` for each width. `frame.json` is written last, so a folder without it (a save that broke off) is no frame.
 *
 * A frame is named after the component of its route, the area `suggestArea` picks: its tag without the prefix, as words
 * (`app-candidate-detail-page` → `Candidate Detail Page`, see `humanizeTag`), else `Page`. Never after the page's title
 * or its address, which are page data and would reach the model in a list of the frames: a path can name a person
 * (`/candidates/max-mustermann`) or hold an id that `maskUrl` does not know as one (`/candidates/cand_8f3K2xQ`). A name
 * that is taken gets ` 2`, ` 3`, ….
 */
export function createFrameStore(dir: string): FrameStore {
    function stored(): { folder: string; frame: StoredFrame }[] {
        if (!existsSync(dir)) return [];
        return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
            if (!entry.isDirectory()) return [];

            const folder = join(dir, entry.name);

            try {
                const frame = JSON.parse(readFileSync(join(folder, 'frame.json'), 'utf-8')) as StoredFrame;

                return typeof frame.name === 'string' && typeof frame.takenAt === 'string' && Array.isArray(frame.widths) ? [{ folder, frame }] : [];
            } catch {
                return [];
            }
        });
    }

    function find(name: string): { folder: string; frame: StoredFrame } | undefined {
        return stored().find(({ frame }) => frame.name === name);
    }

    return {
        save(frame) {
            const taken = new Set(stored().map(({ frame: { name } }) => name));
            const url = maskUrl(frame.url);
            const routed = findArea(frame.structure, suggestArea(frame.structure));
            const base = (routed === undefined ? undefined : humanizeTag(routed.tag)) ?? 'Page';
            let name = base;

            for (let count = 2; taken.has(name); count += 1) name = `${base} ${count}`;

            const slug = slugOf(name);
            let folder = join(dir, slug);

            for (let count = 2; existsSync(folder); count += 1) folder = join(dir, `${slug}-${count}`);
            mkdirSync(folder, { recursive: true });
            for (const { width, html, css } of frame.widths) {
                writeFileSync(join(folder, `${width}.html`), html);
                writeFileSync(join(folder, `${width}.css`), css);
            }

            const record: StoredFrame = {
                name,
                url,
                takenAt: frame.takenAt,
                widths: frame.widths.map(({ width, bytes }) => ({ width, bytes })),
                structure: frame.structure,
                dropped: frame.dropped
            };

            writeFileSync(join(folder, 'frame.json'), JSON.stringify(record, null, 2));
            return name;
        },

        list() {
            return stored()
                .map(({ frame }) => frame)
                .sort((a, b) => b.takenAt.localeCompare(a.takenAt))
                .map((frame) => {
                    const node = frame.area === undefined ? undefined : findArea(frame.structure, frame.area);

                    return {
                        name: frame.name,
                        takenAt: frame.takenAt,
                        ...(node !== undefined && { area: { id: node.id, tag: node.tag, size: node.size } })
                    };
                });
        },

        read(name) {
            const found = find(name);

            if (found === undefined) return undefined;

            const { folder, frame } = found;

            return {
                name: frame.name,
                url: frame.url,
                takenAt: frame.takenAt,
                widths: frame.widths.map(({ width, bytes }) => ({
                    width,
                    html: readFileSync(join(folder, `${width}.html`), 'utf-8'),
                    css: readFileSync(join(folder, `${width}.css`), 'utf-8'),
                    bytes
                })),
                structure: frame.structure,
                dropped: frame.dropped,
                ...(frame.area !== undefined && { area: frame.area })
            };
        },

        saveArea(name, area) {
            const found = find(name);

            if (found === undefined) throw new Error(`There is no frame named "${name}".`);
            if (findArea(found.frame.structure, area) === undefined)
                throw new Error(`The frame "${name}" has no area "${area}": it is no node of the frame's structure.`);
            writeFileSync(join(found.folder, 'frame.json'), JSON.stringify({ ...found.frame, area }, null, 2));
        }
    };
}

/** `Candidate Detail Page 2` → `candidate-detail-page-2`. */
function slugOf(name: string): string {
    const slug = name
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');

    return slug === '' ? 'frame' : slug;
}

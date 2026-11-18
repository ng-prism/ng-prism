import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTempDir } from '../__test-utils__/tree.js';
import { createFrameStore } from './frame-store.js';
import type { LiftedFrame } from './lift.js';

let dir: string;

beforeEach(() => {
    dir = makeTempDir('frame-store');
});

afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
});

/**
 * A frame as the lift hands it over, taken at `url`: its `main` holds a router-outlet and the component of the route,
 * `routed`, or nothing when `routed` is `null`.
 */
function frame(url: string, { takenAt = '2026-11-18T10:00:00.000Z', routed = 'app-candidate-page' }: { takenAt?: string; routed?: string | null } = {}): LiftedFrame {
    return {
        url,
        takenAt,
        widths: [
            { width: 1280, html: '<div class="ngp-frame" data-ngp-id="n1"><main data-ngp-id="n2"></main></div>', css: '.ngp-frame{margin:0}', bytes: 92 },
            { width: 768, html: '<div class="ngp-frame" data-ngp-id="n1"></div>', css: '', bytes: 46 },
            { width: 375, html: '<div class="ngp-frame" data-ngp-id="n1"></div>', css: '', bytes: 46 }
        ],
        structure: {
            root: {
                id: 'n1',
                tag: 'body',
                size: { width: 1280, height: 900 },
                children: [
                    {
                        id: 'n2',
                        tag: 'main',
                        landmark: 'main',
                        size: { width: 1280, height: 800 },
                        ...(routed !== null && {
                            children: [
                                { id: 'n3', tag: 'router-outlet', size: { width: 0, height: 0 }, outlet: true as const },
                                { id: 'n4', tag: routed, size: { width: 1280, height: 800 } }
                            ]
                        })
                    }
                ]
            }
        },
        dropped: { images: 1, fonts: 0 }
    };
}

describe('createFrameStore', () => {
    it('names a frame after the component of its route and keeps names unique', () => {
        const store = createFrameStore(dir);
        const taken = frame('https://staging.example.com/candidates/:id/profile', { routed: 'app-candidate-detail-page' });

        expect(store.save(taken)).toBe('Candidate Detail Page');
        expect(store.save(taken)).toBe('Candidate Detail Page 2');
        expect(store.save(taken)).toBe('Candidate Detail Page 3');
    });

    it('calls a frame Page when the area it suggests is no component', () => {
        const store = createFrameStore(dir);

        expect(store.save(frame('https://app.example.com/', { routed: null }))).toBe('Page');
        expect(store.save(frame('https://app.example.com/jobs', { routed: 'section' }))).toBe('Page 2');
    });

    it('never names a frame after its address, which can hold a name or an id that masking keeps', () => {
        const store = createFrameStore(dir);
        const names = [
            'https://staging.example.com/candidates/max-mustermann',
            'https://staging.example.com/candidates/cand_8f3K2xQ',
            'https://staging.example.com/people/Max%20Mustermann'
        ].map((url) => store.save(frame(url)));

        expect(names).toEqual(['Candidate Page', 'Candidate Page 2', 'Candidate Page 3']);
        expect(JSON.stringify(store.list())).not.toMatch(/max|Mustermann|cand_8f3K2xQ|candidates|people/i);
    });

    it('masks what it stores, even a url that came unmasked', () => {
        const store = createFrameStore(dir);
        const name = store.save(frame('https://staging.example.com/candidates/12345/profile?name=Max#cv'));

        expect(store.read(name)?.url).toBe('https://staging.example.com/candidates/:id/profile');
        expect(readFileSync(join(dir, 'candidate-page', 'frame.json'), 'utf-8')).not.toMatch(/12345|Max|#cv/);
    });

    it('keeps each frame in a folder: frame.json and the html of each width', () => {
        const store = createFrameStore(dir);

        store.save(frame('https://app.example.com/candidates/:id/profile'));

        const folder = join(dir, 'candidate-page');

        expect(existsSync(join(folder, 'frame.json'))).toBe(true);
        expect(readFileSync(join(folder, '1280.html'), 'utf-8')).toContain('<main data-ngp-id="n2">');
        expect(readFileSync(join(folder, 'frame.json'), 'utf-8')).not.toContain('<main');
    });

    it('reads a frame back as it was saved, with its name', () => {
        const store = createFrameStore(dir);
        const saved = frame('https://app.example.com/candidates/:id/profile');
        const name = store.save(saved);

        expect(store.read(name)).toEqual({ ...saved, name });
        expect(store.read('Nothing')).toBeUndefined();
    });

    it('lists the frames, the latest first, with the time they were taken and without their address', () => {
        const store = createFrameStore(dir);

        store.save(frame('https://app.example.com/candidates', { takenAt: '2026-11-18T09:00:00.000Z', routed: 'app-candidates-page' }));
        store.save(frame('https://app.example.com/jobs', { takenAt: '2026-11-18T11:00:00.000Z', routed: 'app-jobs-page' }));

        expect(store.list()).toEqual([
            { name: 'Jobs Page', takenAt: '2026-11-18T11:00:00.000Z' },
            { name: 'Candidates Page', takenAt: '2026-11-18T09:00:00.000Z' }
        ]);
    });

    it('saves an area of the structure and lists it with its tag and size', () => {
        const store = createFrameStore(dir);
        const name = store.save(frame('https://app.example.com/candidates'));

        store.saveArea(name, 'n2');

        expect(store.list()[0].area).toEqual({ id: 'n2', tag: 'main', size: { width: 1280, height: 800 } });
        expect(store.read(name)?.area).toBe('n2');
        expect(createFrameStore(dir).read(name)?.area).toBe('n2');
    });

    it('refuses an area that is no node of the structure, and a frame it does not have', () => {
        const store = createFrameStore(dir);
        const name = store.save(frame('https://app.example.com/candidates'));

        expect(() => store.saveArea(name, 'n99')).toThrow(/n99/);
        expect(() => store.saveArea('Nothing', 'n2')).toThrow(/Nothing/);
    });

    it('starts empty, and passes over a folder that holds no frame', () => {
        const store = createFrameStore(join(dir, 'not-there-yet'));

        expect(store.list()).toEqual([]);

        writeFileSync(join(dir, 'stray.txt'), 'x');
        expect(createFrameStore(dir).list()).toEqual([]);
    });
});

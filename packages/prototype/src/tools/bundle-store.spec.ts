import type { AppLayer } from '../compile/prototype-compiler.js';
import { BundleStore } from './bundle-store.js';

const layer: AppLayer = { version: 'empty', js: '', files: [] };

describe('BundleStore', () => {
    it('keeps the last bundles up to its limit and drops the earlier ones', () => {
        const store = new BundleStore(2);

        store.add('p1', { js: 'one', layer });
        store.add('p2', { js: 'two', layer });
        store.add('p3', { js: 'three', layer });

        expect(store.get('p1')).toBeUndefined();
        expect(store.get('p2')).toEqual({ js: 'two', layer });
        expect(store.get('p3')).toEqual({ js: 'three', layer });
    });

    it('keeps the layer a bundle was built against, though a later one has another', () => {
        const store = new BundleStore(20);
        const older: AppLayer = { version: 'a', js: 'layer a', files: ['src/a.ts'] };
        const newer: AppLayer = { version: 'b', js: 'layer b', files: ['src/a.ts', 'src/b.ts'] };

        store.add('p1', { js: 'one', layer: older });
        store.add('p2', { js: 'two', layer: newer });

        expect(store.get('p1')?.layer).toBe(older);
        expect(store.get('p2')?.layer).toBe(newer);
    });
});

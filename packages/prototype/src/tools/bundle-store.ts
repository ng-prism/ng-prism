import type { AppLayer } from '../compile/prototype-compiler.js';

/** What the view loads of a prototype: its bundle, and the app layer the bundle was built against. */
export interface StoredBundle {
    js: string;
    layer: AppLayer;
}

/**
 * The bundles of the last `limit` prototypes, by id, in memory. A bundle holds its layer, so a layer stays as long as a
 * bundle built against it does (a layer can be megabytes, and the layer grows with the prototypes: an older bundle needs
 * the older one). Earlier bundles are dropped: a view that asks for one gets an error and shows the code only.
 */
export class BundleStore {
    private readonly bundles = new Map<string, StoredBundle>();

    constructor(private readonly limit: number) {}

    add(id: string, bundle: StoredBundle): void {
        this.bundles.delete(id);
        this.bundles.set(id, bundle);

        for (const oldest of this.bundles.keys()) {
            if (this.bundles.size <= this.limit) break;
            this.bundles.delete(oldest);
        }
    }

    get(id: string): StoredBundle | undefined {
        return this.bundles.get(id);
    }
}

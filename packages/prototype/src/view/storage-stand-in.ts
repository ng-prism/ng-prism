/**
 * In-memory `localStorage` and `sessionStorage` for a document whose own throw when they are touched: one on an opaque
 * origin, such as the stage, which is sandboxed without `allow-same-origin`. App code that reads a saved setting while
 * its module loads would otherwise throw a `SecurityError` there, and with it the whole bundle. What a prototype stores
 * lives as long as its stage.
 */
export function installStorageStandIns(target: Window): void {
    for (const name of ['localStorage', 'sessionStorage'] as const) {
        try {
            // The getter itself throws on an opaque origin.
            void target[name];
            continue;
        } catch {
            Object.defineProperty(target, name, { configurable: true, enumerable: true, value: new MemoryStorage() });
        }
    }
}

/** A `Storage` that keeps its items in a `Map`. Items set as properties (`storage.key = 'x'`) are plain properties, not items. */
class MemoryStorage implements Storage {
    [name: string]: unknown;

    readonly #items = new Map<string, string>();

    get length(): number {
        return this.#items.size;
    }

    clear(): void {
        this.#items.clear();
    }

    getItem(key: string): string | null {
        return this.#items.get(String(key)) ?? null;
    }

    key(index: number): string | null {
        return [...this.#items.keys()][index] ?? null;
    }

    removeItem(key: string): void {
        this.#items.delete(String(key));
    }

    setItem(key: string, value: string): void {
        this.#items.set(String(key), String(value));
    }
}

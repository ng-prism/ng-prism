import type { AppCatalog } from '@ng-prism/core/app-scan';
import { PrototypeSetupError } from './app/angular-project.js';
import { type Preparation, type Prepared, preparing, setupFailure } from './prepare.js';

const prepared = { warnings: [] } as unknown as Prepared;
const catalog = { library: { name: 'app' }, components: [], pipes: [] } as unknown as AppCatalog;

/** Preparations that end as `outcomes` say, one per start, and how many were started. */
function attempts(...outcomes: { result: Prepared | Error; catalog?: AppCatalog }[]): { start: () => Preparation; started: () => number } {
    let started = 0;

    return {
        start: () => {
            const { result, catalog: scanned } = outcomes[started++];

            return { ready: result instanceof Error ? Promise.reject(result) : Promise.resolve(result), appCatalog: () => scanned };
        },
        started: () => started
    };
}

describe('preparing', () => {
    it('starts the preparation at once and keeps one that succeeded', async () => {
        const { start, started } = attempts({ result: prepared });
        const preparation = preparing(start);

        expect(started()).toBe(1);
        expect(await preparation.ready()).toBe(prepared);
        expect(await preparation.ready()).toBe(prepared);
        expect(started()).toBe(1);
    });

    it('starts again with the next call after an attempt failed, one attempt for calls at the same time', async () => {
        const { start, started } = attempts({ result: new PrototypeSetupError('broken') }, { result: prepared });
        const preparation = preparing(start);

        await expect(preparation.ready()).rejects.toThrow('broken');
        expect(started()).toBe(1);

        const [first, second] = await Promise.all([preparation.ready(), preparation.ready()]);

        expect(first).toBe(prepared);
        expect(second).toBe(prepared);
        expect(started()).toBe(2);
    });

    it('hands every call that waits for a running attempt its outcome, a failure too', async () => {
        const { start, started } = attempts({ result: new PrototypeSetupError('broken') }, { result: prepared });
        const preparation = preparing(start);
        const waiting = [preparation.ready(), preparation.ready()];

        await expect(Promise.all(waiting)).rejects.toThrow('broken');
        expect(started()).toBe(1);
    });

    it('keeps the app catalog of an earlier attempt until a new one has its own', async () => {
        const { start } = attempts({ result: new PrototypeSetupError('runtime'), catalog }, { result: prepared });
        const preparation = preparing(start);

        await expect(preparation.ready()).rejects.toThrow('runtime');
        expect(preparation.appCatalog()).toBe(catalog);

        await preparation.ready();
        expect(preparation.appCatalog()).toBe(catalog);
    });
});

describe('setupFailure', () => {
    it('says what keeps the app from being prepared: the text of a setup error as it is, anything else as a failure', () => {
        expect(setupFailure(new PrototypeSetupError('Run npm install in the app first.'))).toBe('Run npm install in the app first.');
        expect(setupFailure(new Error('boom'))).toBe('The server could not prepare the app for prototypes: boom');
    });
});

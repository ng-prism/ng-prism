/**
 * Runs before the rest of the view (main.ts imports it first): tells zod, which ext-apps checks the protocol's messages
 * with, to parse without compiling code. ext-apps' `App` says the same, but only when it is created, and zod probes
 * whether `new Function` works as soon as a module builds an object schema, which ext-apps' modules do while they load.
 * Under the CSP of the spec (no `unsafe-eval`) that probe is a violation the host gets to see, and it gains nothing.
 *
 * zod keeps its configuration on `globalThis.__zod_globalConfig`, so that copies of it share one: it takes this object.
 */
const scope = globalThis as typeof globalThis & { __zod_globalConfig?: Record<string, unknown> };

scope.__zod_globalConfig = { ...scope.__zod_globalConfig, jitless: true };

export {};

/**
 * The `formatVersion` the builder writes into a catalog. It lives here and not next to the types in `src/catalog/`
 * because that entry point has no values: the package that reads a catalog imports it with `import type` alone.
 */
export const CATALOG_FORMAT_VERSION = 1;

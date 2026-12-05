// The catalog format, as types alone. A package that reads a catalog (`@ng-prism/mcp`) imports them with `import type`
// and needs no runtime from core, so nothing here may be a value: the format version lives with the builder.
export type {
    CatalogComponent,
    CatalogExample,
    CatalogInput,
    CatalogLocalInfo,
    CatalogOutput,
    CatalogPipe,
    CatalogService,
    CatalogSetup,
    CatalogToken,
    CatalogTokenKind,
    PrismCatalog
} from './catalog.types.js';

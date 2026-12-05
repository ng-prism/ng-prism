import { type Builder, type BuilderContext, type BuilderOutput, createBuilder } from '@angular-devkit/architect';
import type { json } from '@angular-devkit/core';
import { runCatalog } from './run-catalog.js';
import type { CatalogBuilderSchema } from './schema.js';

async function createCatalogBuilder(options: CatalogBuilderSchema, context: BuilderContext): Promise<BuilderOutput> {
    await runCatalog(options, context);

    return { success: true };
}

const builder: Builder<CatalogBuilderSchema & json.JsonObject> = createBuilder<CatalogBuilderSchema>(createCatalogBuilder);

export default builder;

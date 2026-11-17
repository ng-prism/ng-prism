import { chain, type Rule, type SchematicContext, type Tree } from '@angular-devkit/schematics';
import { addCatalogTarget, publishOrder } from '../utils/catalog-target.js';
import type { CatalogSchemaOptions } from './schema.js';

function logSummary(options: CatalogSchemaOptions): Rule {
    return (tree: Tree, context: SchematicContext) => {
        context.logger.info('');
        context.logger.info(`ng-prism catalog set up: ng run ${options.project}:prism-catalog`);
        context.logger.info(publishOrder(tree, options.project));
        context.logger.info('');
    };
}

/** Sets up the catalog for AI coding agents in a workspace where ng-prism is already set up. */
export function catalog(options: CatalogSchemaOptions): Rule {
    return chain([addCatalogTarget(options.project), logSummary(options)]);
}

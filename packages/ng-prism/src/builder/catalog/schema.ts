/**
 * Options of the `catalog` builder.
 *
 * @experimental Experimental until 23.0.0: it may change in a 22.x minor release. Since 22.10.0.
 */
export interface CatalogBuilderSchema {
    entryPoint: string;
    prismProject: string;
    libraryProject?: string;
    libraryImportPath?: string;
    configFile?: string;
    cacheDir?: string;
    outputPath?: string;
}

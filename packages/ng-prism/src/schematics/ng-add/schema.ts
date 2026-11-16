export interface NgAddSchemaOptions {
    project: string;
    port?: number;
    zoneless?: boolean;
    /** Also set up the catalog for AI coding agents (experimental). */
    catalog?: boolean;
}

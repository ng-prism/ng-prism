// The scan of a whole Angular app, for ng-prism's own packages (the prototype server): Node only, experimental until
// 23.0.0. It runs no builder and loads no ng-prism config. Besides Node and TypeScript it imports only the template
// parser of @angular/compiler, never the Angular runtime, so that a package can bundle it.
export { scanApp } from '../builder/app-scan/scan-app.js';
export type { AppCatalog, AppCatalogComponent, AppCatalogPipe, AppClassOrigin, ScanAppOptions, ScanAppResult } from '../builder/app-scan/scan-app.js';

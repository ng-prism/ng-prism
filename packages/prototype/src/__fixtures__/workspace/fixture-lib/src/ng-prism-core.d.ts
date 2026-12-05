// The fixture library is compiled without @ng-prism/core installed: this is the part of its types the button uses.
declare module '@ng-prism/core' {
    export function Showcase(config: { title: string; variants?: { name: string; inputs?: Record<string, unknown> }[] }): ClassDecorator;
}

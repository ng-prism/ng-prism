import path from 'node:path';
import type { CatalogComponent, PrismCatalog } from '../../catalog/index.js';
import type { ScannedComponent } from '../../plugin/plugin.types.js';
import { nestParts } from '../plugin-runner/nest-parts.js';
import { createScanner, type Scanner } from '../scanner/scanner.js';
import { buildCatalog } from './build-catalog.js';

// Scanner input, shared with the spec of the scanner's host directive reader.
const FIXTURES_DIR = path.join(__dirname, '..', 'scanner', '__fixtures__', 'host-directives');
const entryPoints = [{ entryFile: path.join(FIXTURES_DIR, 'public-api.ts'), importPath: 'my-lib', primary: true }];

let scanner: Scanner;
let scanned: ScannedComponent[];
let catalog: PrismCatalog;

beforeAll(() => {
    scanner = createScanner({ entryPoints });
    scanned = scanner.scan({ catalogApi: true, services: false, pipes: false }).components;
    catalog = buildCatalog({
        manifest: { components: nestParts(scanned) },
        library: { name: 'my-lib' },
        entryPoints: [{ importPath: 'my-lib', primary: true }],
        guides: [],
        generatorVersion: '0.0.0'
    });
});

/** The catalog entry of a showcased class, a part included. */
function entry(className: string): CatalogComponent {
    const found = catalog.components.flatMap((component) => [component, ...(component.parts ?? [])]).find((component) => component.className === className);

    if (!found) throw new Error(`the catalog has no entry ${className}`);

    return found;
}

const publicNames = ({ name, alias }: { name: string; alias?: string }) => alias ?? name;

describe('the catalog of a class with host directives', () => {
    it('lists inputs a host directive exposes, under their public name, with type and doc', () => {
        const { inputs, outputs } = entry('MenuTriggerDirective');

        expect(inputs).toContainEqual(expect.objectContaining({ name: 'sguiPopover', alias: 'libMenuTriggerFor', hostDirective: 'PopoverDirective' }));
        expect(inputs).toContainEqual({
            name: 'sguiPopover',
            alias: 'libMenuTriggerFor',
            type: 'object',
            rawType: 'TemplateRef<unknown>',
            required: false,
            doc: 'The content of the popover.',
            hostDirective: 'PopoverDirective'
        });
        expect(inputs).toContainEqual({
            name: 'placement',
            type: 'union',
            rawType: "'top' | 'bottom'",
            values: ['top', 'bottom'],
            defaultValue: 'bottom',
            required: false,
            doc: 'Where the popover opens.',
            hostDirective: 'PopoverDirective'
        });
        expect(outputs).toContainEqual(expect.objectContaining({ name: 'openedChange', hostDirective: 'PopoverDirective' }));
    });

    it('lists only what the host directive exposes, after the class’s own inputs, and an output named twice once', () => {
        const { inputs, outputs } = entry('MenuTriggerDirective');

        expect(inputs.map(publicNames)).toEqual(['readonly', 'libMenuTriggerFor', 'placement', 'popoverAnchor']);
        expect(outputs).toEqual([{ name: 'openedChange', doc: 'Fires when the popover opens or closes.', hostDirective: 'PopoverDirective' }]);
    });

    it('lists what a host directive exposes from a host directive of its own, as Angular applies it too', () => {
        expect(entry('MenuTriggerDirective').inputs).toContainEqual({
            name: 'anchor',
            alias: 'popoverAnchor',
            type: 'string',
            rawType: 'string',
            required: false,
            doc: 'The id of the element to place the popover at.',
            hostDirective: 'AnchoredDirective'
        });
    });

    it('reads exportAs', () => {
        expect(entry('MenuTriggerDirective').exportAs).toEqual(['libMenuTrigger']);
    });

    it('splits an exportAs with several names, on a part too, and has no key for a class without one', () => {
        expect(entry('MenuItemComponent').exportAs).toEqual(['libMenuItem', 'menuItem']);
        expect(entry('MenuComponent')).not.toHaveProperty('exportAs');
    });

    it('takes the type, doc, transform and required of a host directive from its declaration file', () => {
        const { inputs, outputs, inputsIncomplete } = entry('HelpIconComponent');

        expect(inputs).toEqual([
            {
                name: 'extTooltip',
                alias: 'help',
                type: 'string',
                rawType: 'string',
                required: true,
                doc: 'The text of the tooltip.',
                hostDirective: 'ExternalTooltipDirective'
            },
            {
                name: 'extTooltipDisabled',
                type: 'boolean',
                rawType: 'boolean',
                required: false,
                transform: 'other',
                doc: 'Keeps the tooltip hidden.',
                hostDirective: 'ExternalTooltipDirective'
            }
        ]);
        expect(outputs).toEqual([{ name: 'extTooltipShown', doc: 'Fires when the tooltip shows.', hostDirective: 'ExternalTooltipDirective' }]);
        expect(inputsIncomplete).toBeUndefined();
    });

    it('keeps a name only and inputsIncomplete for a host directive it cannot resolve', () => {
        const { inputs, outputs, inputsIncomplete } = entry('GhostDirective');

        expect(inputs).toEqual([{ name: 'ghost', alias: 'libGhost', type: 'unknown', required: false, hostDirective: 'MissingDirective' }]);
        expect(outputs).toEqual([{ name: 'vanished', hostDirective: 'MissingDirective' }]);
        expect(inputsIncomplete).toBe(true);
    });

    it('keeps the input and the output the class declares itself over those of the same name a host directive exposes', () => {
        const { inputs, outputs } = entry('DropdownTriggerDirective');

        expect(inputs.map(publicNames)).toEqual(['placement', 'libDropdown', 'popoverAnchor']);
        expect(inputs[0]).toMatchObject({ name: 'placement', values: ['start', 'end'] });
        expect(inputs[0]).not.toHaveProperty('hostDirective');
        expect(outputs).toEqual([expect.objectContaining({ name: 'openedChange', doc: 'Fires when the dropdown opens or closes.' })]);
        expect(outputs[0]).not.toHaveProperty('hostDirective');
    });

    it('marks the inputs incomplete for a spread in hostDirectives', () => {
        const { inputs, inputsIncomplete } = entry('SpreadHostsDirective');

        expect(inputs).toEqual([]);
        expect(inputsIncomplete).toBe(true);
    });

    it('leaves the inputs of the scanned component unchanged', () => {
        const trigger = scanned.find((component) => component.className === 'MenuTriggerDirective')!;

        expect(trigger.inputs.map(publicNames)).toEqual(['readonly']);
        expect(trigger.outputs).toEqual([]);
    });

    it('reads neither without the catalog option, which only the catalog builder sets', () => {
        const trigger = scanner.scan({ services: false, pipes: false }).components.find((component) => component.className === 'MenuTriggerDirective')!;

        expect(trigger.api).toBeDefined();
        expect(trigger.api).not.toHaveProperty('hostDirectives');
        expect(trigger.api).not.toHaveProperty('exportAs');
    });
});

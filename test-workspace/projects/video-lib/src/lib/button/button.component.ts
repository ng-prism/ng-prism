import { Component, input, output } from '@angular/core';
import { Showcase } from '@ng-prism/core';

@Showcase({
    title: 'Button',
    category: 'Inputs',
    variants: [
        { name: 'Filled', inputs: { label: 'Save' } },
        { name: 'Outlined', inputs: { label: 'Save', variant: 'outlined' } },
        { name: 'Elevated', inputs: { label: 'Save', variant: 'elevated' } },
        { name: 'Text', inputs: { label: 'Save', variant: 'text' } },
        { name: 'Icon Only', inputs: { variant: 'icon-only', icon: '★', label: 'Favorite' } }
    ],
    states: [
        { name: 'Hover', pseudo: { hover: '.btn' } },
        { name: 'Focus visible', pseudo: { 'focus-visible': '.btn' } },
        { name: 'Pressed', pseudo: { hover: '.btn', active: '.btn' } }
    ]
})
@Component({
    selector: 'ui-button',
    templateUrl: './button.component.html',
    styleUrl: './button.component.css'
})
export class ButtonComponent {
    readonly label = input('Button');
    readonly variant = input<'filled' | 'outlined' | 'elevated' | 'text' | 'icon-only'>('filled');
    readonly icon = input('');
    readonly clicked = output<void>();
}

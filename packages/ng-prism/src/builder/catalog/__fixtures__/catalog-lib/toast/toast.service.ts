import { Injectable } from '@angular/core';
import { Showcase } from '../showcase.js';

/** Shows short messages next to the page. */
@Showcase({ title: 'Toast', category: 'Feedback' })
@Injectable({ providedIn: 'root' })
export class ToastService {
    /** Puts a message on screen. */
    show(message: string): void {}
}

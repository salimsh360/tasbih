/**
 * The big number. When it changes, the digits that changed roll into place — from below when
 * it goes up, from above when it goes down — like a mechanical counter. The element's text stays
 * the plain number (screen readers, tests); each character is a span only to move it.
 */
import { h, prefersReducedMotion } from './dom';

const ROLL = 'cubic-bezier(0.2, 1.15, 0.3, 1)';

export class Odometer {
  private text: string;

  constructor(private readonly el: HTMLElement) {
    this.text = el.textContent ?? '';
  }

  set(text: string, motion: 'up' | 'down' | 'none' = 'none'): void {
    if (text === this.text) return;
    const before = [...this.text];
    this.text = text;
    if (motion === 'none' || prefersReducedMotion() || typeof this.el.animate !== 'function') {
      this.el.textContent = text;
      return;
    }
    const chars = [...text];
    const shift = before.length - chars.length;
    const spans = chars.map((c) => h('span', { class: 'digit' }, c));
    this.el.replaceChildren(...spans);
    // Units first, then the tens… (a carry ripples to the left).
    let rank = 0;
    for (let i = chars.length - 1; i >= 0; i--) {
      if (before[i + shift] === chars[i]) continue;
      spans[i]!.animate(
        [
          { transform: `translateY(${motion === 'up' ? 62 : -62}%)`, opacity: 0 },
          { transform: 'none', opacity: 1 },
        ],
        { duration: 440, delay: rank * 40, easing: ROLL, fill: 'backwards' },
      );
      rank += 1;
    }
  }
}

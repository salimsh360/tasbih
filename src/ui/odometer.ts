/**
 * The big number, as a mechanical counter: each digit sits in a small window; when it
 * changes, the old digit leaves while the new one comes in (upward when counting, downward
 * for an undo or ↺), and a carry ripples to the left. A roll still running when the next
 * tasbih comes is brought to its end first, so fast counting stays smooth.
 * Once settled, the element's text is the plain number (screen readers, tests).
 */
import { h, prefersReducedMotion } from './dom';

const ROLL_MS = 240;
const ROLL = 'cubic-bezier(0.2, 0.75, 0.25, 1)';

export class Odometer {
  private text: string;

  constructor(private readonly el: HTMLElement) {
    this.text = el.textContent ?? '';
  }

  set(text: string, motion: 'up' | 'down' | 'none' = 'none'): void {
    if (text === this.text) return;
    const before = [...this.text];
    this.text = text;
    for (const a of this.el.getAnimations({ subtree: true })) a.finish();
    if (motion === 'none' || prefersReducedMotion() || typeof this.el.animate !== 'function') {
      this.el.textContent = text;
      return;
    }
    const chars = [...text];
    const shift = before.length - chars.length;
    const sign = motion === 'up' ? 1 : -1;
    const wheels: HTMLElement[] = [];
    let rank = 0;
    for (let i = chars.length - 1; i >= 0; i--) {
      const c = chars[i]!;
      const prev = before[i + shift];
      const now = h('span', { class: 'digit' }, c);
      const wheel = h('span', { class: 'wheel' }, now);
      wheels[i] = wheel;
      if (prev === c) continue;
      const options: KeyframeAnimationOptions = { duration: ROLL_MS, delay: rank * 45, easing: ROLL, fill: 'backwards' };
      rank += 1;
      now.animate([{ transform: `translateY(${sign * 100}%)` }, { transform: 'none' }], options);
      if (prev === undefined) continue;
      const out = h('span', { class: 'digit out', 'aria-hidden': 'true' }, prev);
      wheel.append(out);
      const leave = out.animate([{ transform: 'none' }, { transform: `translateY(${-sign * 100}%)` }], { ...options, fill: 'both' });
      leave.onfinish = () => out.remove();
      leave.oncancel = () => out.remove();
    }
    this.el.replaceChildren(...wheels);
  }
}

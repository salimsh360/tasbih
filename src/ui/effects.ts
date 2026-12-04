/** Full-screen effects for the big moments (goal reached). Nothing with « Réduire les animations ». */
import { h, prefersReducedMotion } from './dom';

const COLORS = ['var(--lit)', 'var(--accent)', 'var(--lit-hi)', 'var(--accent-hi)'];

/** Confetti falling over the app, then gone (about 3 s). */
export function confetti(host: HTMLElement): void {
  if (prefersReducedMotion() || typeof host.animate !== 'function') return;
  const layer = h('div', { class: 'confetti', 'aria-hidden': 'true' });
  host.append(layer);
  for (let i = 0; i < 56; i++) {
    const piece = h('span', { class: i % 3 === 0 ? 'confetto round' : 'confetto' });
    // Spread without randomness: the same rain every time, but irregular to the eye.
    piece.style.left = `${(i * 37 + 11) % 100}%`;
    piece.style.background = COLORS[i % COLORS.length]!;
    layer.append(piece);
    const drift = ((i * 53) % 44) - 22;
    const turn = (i % 2 ? 1 : -1) * (300 + ((i * 47) % 420));
    piece.animate(
      [
        { transform: 'translate(0, -24px) rotate(0deg)', opacity: 1 },
        { transform: `translate(${drift}vw, 108vh) rotate(${turn}deg)`, opacity: 0.85 },
      ],
      { duration: 1900 + ((i * 29) % 900), delay: (i * 23) % 360, easing: 'cubic-bezier(0.25, 0.6, 0.4, 1)', fill: 'both' },
    );
  }
  setTimeout(() => layer.remove(), 3400);
}

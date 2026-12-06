/**
 * The tasbih drawn as a ring of beads around the count, with the "imam" bead and
 * its tassel at the top. Each tasbih slides one bead along the string to its place,
 * like the thumb on a misbaha; at the end of a round a wave of light runs back to the
 * imam. Without rounds (or more than 120 beads), a progress arc is drawn instead.
 */
import { prefersReducedMotion, s } from './dom';

const C = 200;
const R = 168;
const IMAM_SLOTS = 1.8;
const MAX_BEADS = 120;

export class BeadRing {
  readonly el: SVGSVGElement;
  private readonly beadLayer: SVGGElement;
  private readonly arcLayer: SVGGElement;
  private readonly arcFill: SVGCircleElement;
  private readonly halo: SVGCircleElement;
  private readonly imam: SVGGElement;
  private readonly imamGlow: SVGCircleElement;
  /** The lit bead that travels along the string (the gesture of the misbaha). */
  private readonly runner: SVGCircleElement;
  private readonly ping: SVGCircleElement;
  private beads: SVGCircleElement[] = [];
  private n = 0;
  private lit = -1;
  private stepDeg = 0;
  private mode: 'beads' | 'arc' = 'beads';

  constructor() {
    const defs = s(
      'defs',
      null,
      gradient('bead-idle', 'var(--bead-hi)', 'var(--bead)', 'var(--bead-lo)'),
      gradient('bead-lit', 'var(--lit-hi)', 'var(--lit)', 'var(--lit-lo)'),
      gradient('bead-imam', 'var(--accent-hi)', 'var(--accent)', 'var(--accent-lo)'),
      glow('bead-halo', 'var(--lit)', '0.55'),
      glow('imam-halo', 'var(--accent-hi)', '0.9'),
    );
    const thread = s('circle', { class: 'thread', cx: C, cy: C, r: R });
    this.arcFill = s('circle', { class: 'arc-fill', cx: C, cy: C, r: R, pathLength: 100, transform: `rotate(-90 ${C} ${C})` });
    this.arcLayer = s('g', { class: 'arc' }, s('circle', { class: 'arc-track', cx: C, cy: C, r: R }), this.arcFill);
    this.halo = s('circle', { class: 'halo', r: 0, cx: C, cy: C - R });
    this.beadLayer = s('g', { class: 'beads' });
    this.runner = s('circle', { class: 'runner', cx: C, cy: C - R, r: 10 });
    this.ping = s('circle', { class: 'ping', cx: C, cy: C - R, r: 10 });
    this.imamGlow = s('circle', { class: 'imam-glow', cx: C, cy: C - R, r: 30 });
    this.imam = s(
      'g',
      { class: 'imam' },
      s('path', { class: 'tassel', d: `M${C} ${C - R - 12} L${C - 7} ${C - R - 28} M${C} ${C - R - 12} L${C - 2.5} ${C - R - 30} M${C} ${C - R - 12} L${C + 2.5} ${C - R - 30} M${C} ${C - R - 12} L${C + 7} ${C - R - 28}` }),
      s('ellipse', { class: 'imam-bead', cx: C, cy: C - R, rx: 8.5, ry: 13 }),
    );
    this.el = s(
      'svg',
      { class: 'ring', viewBox: '0 0 400 400', 'aria-hidden': 'true', focusable: 'false' },
      defs,
      thread,
      this.arcLayer,
      this.halo,
      this.beadLayer,
      this.runner,
      this.ping,
      this.imamGlow,
      this.imam,
    );
  }

  /** Number of beads per round (0 = no rounds). */
  setup(cycle: number): void {
    const mode = cycle > 0 && cycle <= MAX_BEADS ? 'beads' : 'arc';
    if (mode === this.mode && cycle === this.n) return;
    this.mode = mode;
    this.n = mode === 'beads' ? cycle : 0;
    this.lit = -1;
    this.el.dataset.mode = mode;
    while (this.beadLayer.firstChild) this.beadLayer.firstChild.remove();
    this.beads = [];
    if (mode === 'arc') return;
    const step = (2 * Math.PI) / (this.n + IMAM_SLOTS);
    this.stepDeg = (step * 180) / Math.PI;
    const chord = 2 * R * Math.sin(step / 2);
    const r = Math.min(12.5, chord * 0.4);
    for (let i = 0; i < this.n; i++) {
      const a = -Math.PI / 2 + (IMAM_SLOTS / 2 + 0.5 + i) * step;
      const bead = s('circle', { class: 'b', cx: round(C + R * Math.cos(a)), cy: round(C + R * Math.sin(a)), r: round(r) });
      this.beads.push(bead);
      this.beadLayer.append(bead);
    }
    this.halo.setAttribute('r', String(round(r * 2.4)));
    this.ping.setAttribute('r', String(round(r)));
    this.runner.setAttribute('r', String(round(r)));
    this.assemble();
  }

  /** The string forms bead after bead, from the imam around (app opening, another dhikr). */
  private assemble(): void {
    if (!canAnimate(this.el)) return;
    const step = Math.min(18, 650 / Math.max(1, this.n));
    this.beads.forEach((bead, i) => {
      bead.animate([{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], {
        duration: 460,
        delay: 120 + i * step,
        easing: SPRING,
        fill: 'backwards',
      });
    });
    this.imam.animate([{ transform: 'translateY(-14px) scale(0.5)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 620, easing: SPRING, fill: 'backwards' });
  }

  /** Lights `count` beads of the current round (0…n). */
  show(count: number): void {
    if (this.mode !== 'beads') return;
    const next = Math.max(0, Math.min(this.n, count));
    if (next === this.lit) return;
    const before = this.lit;
    if (next === before + 1 && before >= 0) {
      this.beads[before - 1]?.setAttribute('class', 'b on');
      this.beads[next - 1]?.setAttribute('class', 'b on cur');
    } else {
      for (let i = 0; i < this.n; i++) {
        this.beads[i]!.setAttribute('class', i < next - 1 ? 'b on' : i === next - 1 ? 'b on cur' : 'b');
      }
    }
    this.lit = next;
    const cur = this.beads[next - 1];
    if (cur) {
      this.halo.setAttribute('cx', cur.getAttribute('cx') ?? String(C));
      this.halo.setAttribute('cy', cur.getAttribute('cy') ?? String(C - R));
      this.halo.style.opacity = '1';
    } else {
      this.halo.style.opacity = '0';
    }
    if (before < 0) return; // first display: the string is forming (assemble)
    if (next === before + 1) this.slideIn(next - 1);
    else if (next === before - 1) this.slideOut(next);
    else if (next < before) this.release(next, before);
  }

  /** One tasbih: the bead slides along the string to its place, lands, knocks the previous one. */
  private slideIn(index: number): void {
    if (!canAnimate(this.el)) return;
    const bead = this.beads[index]!;
    this.place(this.runner, bead);
    const from = Math.max(this.stepDeg * 1.2, 7);
    this.runner.animate([{ transform: `rotate(${from}deg)`, opacity: 1 }, { transform: 'rotate(0deg)', opacity: 1 }], { duration: SLIDE_MS, easing: GLIDE });
    // The bead itself appears when the runner reaches it…
    bead.animate([{ opacity: 0 }, { opacity: 0, offset: 0.98 }, { opacity: 1 }], { duration: SLIDE_MS });
    // …settles with a small bounce, and the previous bead takes the knock.
    bead.animate([{ transform: 'scale(1.2)' }, { transform: 'scale(1)' }], { duration: 300, delay: SLIDE_MS, easing: SPRING });
    this.beads[index - 1]?.animate([{ transform: 'scale(1)' }, { transform: 'scale(0.84)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: 240, delay: SLIDE_MS - 30, easing: 'ease-out' });
    this.place(this.ping, bead);
    this.ping.animate([{ opacity: 0.55, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(2.4)' }], { duration: 520, delay: SLIDE_MS, easing: EASE_OUT });
  }

  /** Undo: the bead slides back toward the beads still to count. */
  private slideOut(index: number): void {
    if (!canAnimate(this.el)) return;
    const bead = this.beads[index]!;
    this.place(this.runner, bead);
    const to = Math.max(this.stepDeg * 1.2, 7);
    this.runner.animate([{ transform: 'rotate(0deg)', opacity: 1 }, { transform: `rotate(${to}deg)`, opacity: 0 }], { duration: SLIDE_MS + 60, easing: GLIDE });
  }

  /** New round, or the counter back to 0: the beads let go, from the last one back to the imam. */
  private release(from: number, to: number): void {
    if (!canAnimate(this.el)) return;
    const count = to - from;
    const step = Math.min(16, 420 / Math.max(1, count));
    for (let i = to - 1; i >= from; i--) {
      this.beads[i]!.animate([{ transform: 'scale(1.18)', opacity: 0.35 }, { transform: 'scale(1)', opacity: 1 }], {
        duration: 380,
        delay: (to - 1 - i) * step,
        easing: EASE_OUT,
        fill: 'backwards',
      });
    }
    this.imam.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: 420, delay: count * step, easing: 'ease-out' });
  }

  private place(el: SVGCircleElement, bead: SVGCircleElement): void {
    el.setAttribute('cx', bead.getAttribute('cx') ?? String(C));
    el.setAttribute('cy', bead.getAttribute('cy') ?? String(C - R));
  }

  /** Arc mode: 0…1 */
  setArc(ratio: number): void {
    const r = Math.max(0, Math.min(1, ratio));
    this.arcFill.setAttribute('stroke-dasharray', `${(r * 100).toFixed(3)} 100`);
  }

  /**
   * End of a round, one clear movement: once the last bead has landed, a wave of light runs
   * through the beads back to the imam, which then shines.
   */
  pulse(): void {
    if (!canAnimate(this.el)) return;
    let at = 0;
    if (this.mode === 'beads') {
      const n = this.lit;
      const step = Math.min(22, 560 / Math.max(1, n));
      for (let i = n - 1; i >= 0; i--) {
        this.beads[i]!.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.32)', offset: 0.4 }, { transform: 'scale(1)' }], {
          duration: 460,
          delay: SLIDE_MS + (n - 1 - i) * step,
          easing: 'ease-out',
        });
      }
      at = SLIDE_MS + n * step;
    }
    this.imam.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.45)', offset: 0.3 }, { transform: 'scale(1)' }], { duration: 760, delay: at, easing: SPRING });
    this.imamGlow.animate([{ opacity: 0, transform: 'scale(0.5)' }, { opacity: 0.95, transform: 'scale(1.5)', offset: 0.3 }, { opacity: 0, transform: 'scale(2.6)' }], {
      duration: 1000,
      delay: at,
      easing: 'ease-out',
    });
  }

  /** 1 000, or the goal: sparks leave the imam bead. */
  burst(big = false): void {
    if (!canAnimate(this.el)) return;
    const n = big ? 26 : 14;
    const layer = s('g', { class: 'sparks' });
    this.el.append(layer);
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n + (i % 2) * 0.12;
      const d = (big ? 96 : 64) * (0.72 + 0.07 * ((i * 7) % 5));
      const dot = s('circle', { class: 'spark', cx: C, cy: C - R, r: big ? 3.4 : 2.6 });
      layer.append(dot);
      dot.animate(
        [
          { transform: 'translate(0, 0) scale(1)', opacity: 1 },
          { transform: `translate(${round(Math.cos(a) * d)}px, ${round(Math.sin(a) * d)}px) scale(0.3)`, opacity: 0 },
        ],
        { duration: big ? 1300 : 950, easing: EASE_OUT, fill: 'forwards' },
      );
    }
    setTimeout(() => layer.remove(), big ? 1400 : 1050);
  }
}

/** How long a bead takes to slide to its place (short: one tasbih can follow every 250 ms). */
const SLIDE_MS = 210;
const GLIDE = 'cubic-bezier(0.3, 0.75, 0.3, 1)';
const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
const SPRING = 'cubic-bezier(0.3, 1.5, 0.5, 1)';

function canAnimate(el: Element): boolean {
  return !prefersReducedMotion() && typeof el.animate === 'function';
}

function round(v: number): number {
  return Math.round(v * 100) / 100;
}

function glow(id: string, color: string, opacity: string): SVGRadialGradientElement {
  return s(
    'radialGradient',
    { id },
    s('stop', { offset: '0', style: { stopColor: color, stopOpacity: opacity } }),
    s('stop', { offset: '1', style: { stopColor: color, stopOpacity: '0' } }),
  );
}

function gradient(id: string, hi: string, mid: string, lo: string): SVGRadialGradientElement {
  return s(
    'radialGradient',
    { id, cx: '0.36', cy: '0.32', r: '0.75' },
    s('stop', { offset: '0', style: { stopColor: hi } }),
    s('stop', { offset: '0.55', style: { stopColor: mid } }),
    s('stop', { offset: '1', style: { stopColor: lo } }),
  );
}

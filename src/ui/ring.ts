/**
 * The tasbih drawn as a ring of beads around the count, with the "imam" bead and
 * its tassel at the top. One bead lights up per tasbih; at the end of a round
 * the ring pulses and starts again. Without rounds (or more than 120 beads), a
 * progress arc is drawn instead.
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
  private beads: SVGCircleElement[] = [];
  private n = 0;
  private lit = -1;
  private mode: 'beads' | 'arc' = 'beads';

  constructor() {
    const defs = s(
      'defs',
      null,
      gradient('bead-idle', 'var(--bead-hi)', 'var(--bead)', 'var(--bead-lo)'),
      gradient('bead-lit', 'var(--lit-hi)', 'var(--lit)', 'var(--lit-lo)'),
      gradient('bead-imam', 'var(--accent-hi)', 'var(--accent)', 'var(--accent-lo)'),
      s(
        'radialGradient',
        { id: 'bead-halo' },
        s('stop', { offset: '0', style: { stopColor: 'var(--lit)', stopOpacity: '0.55' } }),
        s('stop', { offset: '1', style: { stopColor: 'var(--lit)', stopOpacity: '0' } }),
      ),
    );
    const thread = s('circle', { class: 'thread', cx: C, cy: C, r: R });
    this.arcFill = s('circle', { class: 'arc-fill', cx: C, cy: C, r: R, pathLength: 100, transform: `rotate(-90 ${C} ${C})` });
    this.arcLayer = s('g', { class: 'arc' }, s('circle', { class: 'arc-track', cx: C, cy: C, r: R }), this.arcFill);
    this.halo = s('circle', { class: 'halo', r: 0, cx: C, cy: C - R });
    this.beadLayer = s('g', { class: 'beads' });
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
    const chord = 2 * R * Math.sin(step / 2);
    const r = Math.min(12.5, chord * 0.4);
    for (let i = 0; i < this.n; i++) {
      const a = -Math.PI / 2 + (IMAM_SLOTS / 2 + 0.5 + i) * step;
      const bead = s('circle', { class: 'b', cx: round(C + R * Math.cos(a)), cy: round(C + R * Math.sin(a)), r: round(r) });
      this.beads.push(bead);
      this.beadLayer.append(bead);
    }
    this.halo.setAttribute('r', String(round(r * 2.4)));
  }

  /** Lights `count` beads of the current round (0…n). */
  show(count: number): void {
    if (this.mode !== 'beads') return;
    const next = Math.max(0, Math.min(this.n, count));
    if (next === this.lit) return;
    if (next === this.lit + 1 && this.lit >= 0) {
      this.beads[this.lit - 1]?.setAttribute('class', 'b on');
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
  }

  /** Arc mode: 0…1 */
  setArc(ratio: number): void {
    const r = Math.max(0, Math.min(1, ratio));
    this.arcFill.setAttribute('stroke-dasharray', `${(r * 100).toFixed(3)} 100`);
  }

  /** End of a round. */
  pulse(): void {
    if (prefersReducedMotion() || typeof this.el.animate !== 'function') return;
    this.beadLayer.animate([{ opacity: 1 }, { opacity: 0.25 }, { opacity: 1 }], { duration: 650, easing: 'ease-in-out' });
    this.imam.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.35)' }, { transform: 'scale(1)' }], { duration: 650, easing: 'ease-out' });
  }
}

function round(v: number): number {
  return Math.round(v * 100) / 100;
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

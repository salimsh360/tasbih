/** Tiny DOM helpers: text is always set as text (never parsed as HTML). */
import { frenchSpacing } from '../core/format';

export type Child = Node | string | number | null | undefined | false;
type Handler = (event: never) => void;
export type Props = Record<string, unknown>;

const PROPERTY_KEYS = new Set(['value', 'checked', 'disabled', 'hidden', 'selected', 'type', 'min', 'max', 'step', 'placeholder', 'name', 'readOnly', 'tabIndex', 'htmlFor']);

function apply(el: Element, props: Props | null | undefined): void {
  if (!props) return;
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) {
      if (key === 'hidden' || key === 'disabled' || key === 'checked') (el as unknown as Record<string, unknown>)[key] = false;
      continue;
    }
    if (key.startsWith('on') && typeof value === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), value as EventListener);
    } else if (key === 'class') {
      el.setAttribute('class', String(value));
    } else if (key === 'dataset' && typeof value === 'object') {
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) (el as HTMLElement).dataset[k] = String(v);
    } else if (key === 'style' && typeof value === 'object') {
      Object.assign((el as HTMLElement).style, value);
    } else if (key === 'style') {
      // Through the CSSOM: allowed by the strict CSP (a style attribute would not be).
      (el as HTMLElement).style.cssText = String(value);
    } else if (PROPERTY_KEYS.has(key) && !(el instanceof SVGElement)) {
      (el as unknown as Record<string, unknown>)[key] = value;
    } else {
      el.setAttribute(key, value === true ? '' : String(value));
    }
  }
}

function append(el: Element, children: (Child | Child[])[]): void {
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(typeof child === 'string' ? document.createTextNode(frenchSpacing(child)) : typeof child === 'number' ? document.createTextNode(String(child)) : child);
  }
}

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props | null, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  apply(el, props);
  append(el, children);
  return el;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

export function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs?: Props | null, ...children: (Child | Child[])[]): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  apply(el, attrs);
  append(el, children);
  return el;
}

export function clear(el: Element): void {
  while (el.firstChild) el.firstChild.remove();
}

export function replace(el: Element, ...children: (Child | Child[])[]): void {
  clear(el);
  append(el, children);
}

type EventMap = HTMLElementEventMap & WindowEventMap & DocumentEventMap;

/** addEventListener with the event type inferred from its name (element, window or document events). */
export function on<K extends keyof EventMap>(target: EventTarget, type: K, handler: (event: EventMap[K]) => void, options?: AddEventListenerOptions): void;
export function on(target: EventTarget, type: string, handler: (event: Event) => void, options?: AddEventListenerOptions): void;
export function on(target: EventTarget, type: string, handler: (event: never) => void, options?: AddEventListenerOptions): void {
  target.addEventListener(type, handler as EventListener, options);
}

/** Appends children, skipping null/false (like `h`). */
export function add(el: Element, ...children: (Child | Child[])[]): void {
  append(el, children);
}

export type { Handler };

export function prefersReducedMotion(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

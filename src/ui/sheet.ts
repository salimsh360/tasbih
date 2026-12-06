/** One modal sheet (native <dialog>) whose content is swapped between views, with a back stack. */
import { frenchSpacing } from '../core/format';
import { h, on, replace } from './dom';
import { icon } from './icons';

export interface View {
  key: string;
  title: string;
  render(body: HTMLElement): void;
  onClose?: () => void;
}

export class Sheet {
  readonly dialog: HTMLDialogElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly body: HTMLDivElement;
  private readonly backBtn: HTMLButtonElement;
  private stack: View[] = [];
  private enterTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(parent: HTMLElement, private readonly onAnyClose: () => void) {
    this.titleEl = h('h2', { class: 'sheet-title', id: 'sheet-title' });
    this.backBtn = h('button', { class: 'icon-btn sheet-back', type: 'button', 'aria-label': 'Retour', hidden: true }, icon('chevron'));
    const closeBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Fermer' }, icon('close'));
    this.body = h('div', { class: 'sheet-body' });
    const inner = h('div', { class: 'sheet-inner' }, h('header', { class: 'sheet-head' }, this.backBtn, this.titleEl, closeBtn), this.body);
    // autofocus on the dialog itself: no button is pre-focused (and no keyboard pops up on the phone).
    this.dialog = h('dialog', { class: 'sheet', 'aria-labelledby': 'sheet-title', tabIndex: -1, autofocus: true }, inner);
    parent.append(this.dialog);

    on(closeBtn, 'click', () => this.close());
    on(this.backBtn, 'click', () => this.back());
    // A tap on the dimmed backdrop closes the sheet.
    on(this.dialog, 'click', (e) => {
      if (e.target === this.dialog) this.close();
    });
    on(this.dialog, 'close', () => {
      const views = this.stack;
      this.stack = [];
      for (const v of views.reverse()) v.onClose?.();
      this.onAnyClose();
    });
  }

  get isOpen(): boolean {
    return this.dialog.open;
  }

  get key(): string | null {
    return this.stack.at(-1)?.key ?? null;
  }

  /** Opens a view (replacing the stack) or, with `push`, on top of the current one. */
  open(view: View, push = false): void {
    const pushed = push && this.isOpen;
    if (pushed) this.stack.push(view);
    else {
      for (const v of this.stack.reverse()) v.onClose?.();
      this.stack = [view];
    }
    this.markEnter(pushed ? 'push' : 'open');
    this.paint(true);
    if (!this.dialog.open) {
      this.dialog.showModal();
      this.body.scrollTop = 0;
    }
  }

  back(): void {
    if (this.stack.length <= 1) return this.close();
    this.stack.pop()?.onClose?.();
    this.markEnter('back');
    this.paint(true);
  }

  close(): void {
    if (this.dialog.open) this.dialog.close();
  }

  /** Re-renders the current view (keeps the scroll position). */
  refresh(key?: string): void {
    if (!this.isOpen) return;
    if (key && this.key !== key) return;
    // A refresh (new data) never replays the opening animations.
    this.clearEnter();
    this.paint(false);
  }

  /** The content just arrived: the CSS plays its entrance (see « motion » in styles.css). */
  private markEnter(kind: 'open' | 'push' | 'back'): void {
    this.clearEnter();
    this.dialog.dataset.enter = kind;
    this.enterTimer = setTimeout(() => this.clearEnter(), 1300);
  }

  private clearEnter(): void {
    if (this.enterTimer) clearTimeout(this.enterTimer);
    this.enterTimer = null;
    delete this.dialog.dataset.enter;
  }

  private paint(resetScroll: boolean): void {
    const view = this.stack.at(-1);
    if (!view) return;
    const scroll = this.body.scrollTop;
    // Keep keyboard focus inside the sheet when its content is rebuilt.
    const focusedId = (document.activeElement as HTMLElement | null)?.id;
    this.titleEl.textContent = frenchSpacing(view.title);
    this.backBtn.hidden = this.stack.length <= 1;
    this.dialog.dataset.view = view.key;
    replace(this.body);
    view.render(this.body);
    this.body.scrollTop = resetScroll ? 0 : scroll;
    if (!resetScroll && focusedId) document.getElementById(focusedId)?.focus({ preventScroll: true });
  }
}

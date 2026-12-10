/**
 * Application controller: state, counting, persistence, feedback and the main screen.
 * The counting path (tap → save → screen) does a constant amount of work:
 * a few numbers updated, two beads re-coloured, no re-render of the page.
 */
import { dayKeyOf, hourOf, type DayKey } from './core/dates';
import { fmtDuration, fmtInt, fmtPace, fmtPercent, frenchSpacing, toArabicDigits } from './core/format';
import { ensureDefaults, ensurePresetDhikr } from './core/defaults';
import { isSafeId } from './core/ids';
import { buildInsights, type Insight } from './core/insights';
import {
  correctionOf,
  createDhikr as createDef,
  dailyTotals,
  decrementTotal,
  deleteDhikr as deleteDef,
  FIRST_EPOCH,
  hoursTotals,
  ledgerCovers,
  liveDhikrs,
  mergeLedgers,
  PAUSE_MS,
  recordTap,
  resetDhikr as resetDef,
  revertTap,
  setReplicaLabel,
  setTotal as setTotalDef,
  totalOf,
  totalsByReplica,
  updateDhikr as updateDef,
  type DayAgg,
  type DhikrDef,
  type DhikrInput,
  type Ledger,
  type TapRecord,
} from './core/ledger';
import { computePlan, type Plan } from './core/plan';
import { PRESETS } from './core/presets';
import { afterCount, runStillValid, seriesDef, seriesTotal, stepBack, stepLabel, type SeriesKey, type SeriesRun } from './core/series';
import { sanitizeSettings, type Settings } from './core/settings';
import { bestHours, estimatedPace, measuredPace, streakOf, summarize, type Streak, type Summary } from './core/stats';
import { connectClaudeDb, ClaudeDbSync, claudeRuntime } from './platform/claude-db';
import { BUILD, canOfferInstall, copyLater, deviceLabel, isStandalone, offerInstall, onInstallChange, PUBLIC_URL, reloadPage, saveFile, shareLink } from './platform/device';
import { Haptics, ScreenAwake, Sounds } from './platform/feedback';
import { KEYS, type LoadSource, type LocalStore } from './platform/storage';
import { GistSync, type GistConfig, type SyncEngine, type SyncStatus } from './platform/sync';
import { decodeAny, encodeCode, toExportFile } from './platform/transfer';
import { h, on, prefersReducedMotion } from './ui/dom';
import { icon } from './ui/icons';
import { confetti } from './ui/effects';
import { Odometer } from './ui/odometer';
import { BeadRing } from './ui/ring';
import { Sheet } from './ui/sheet';
import { openCelebration, openDhikrList, openProgress, openSettings, openWelcome, renderProgress } from './ui/views';

export type Target = 'pwa' | 'artifact';

export interface ProgressModel {
  today: DayKey;
  def: DhikrDef;
  total: number;
  plan: Plan;
  pace: number;
  paceMeasured: boolean;
  days: Map<DayKey, DayAgg>;
  allDays: Map<DayKey, DayAgg>;
  streak: Streak;
  hours: number[];
  insights: Insight[];
  devices: { replicaId: string; label: string; total: number }[];
  /** What "Corriger le total" adds to the devices' tasbih (0 without correction). */
  correction: number;
  summary: Summary;
  past: { epoch: string; endedAt: number; goal: number; total: number }[];
}

export interface ImportResult {
  ok: boolean;
  added: number;
  message: string;
}

const BACKUP_EVERY_MS = 10 * 60_000;
const SESSION_GAP_MS = 2 * 60_000;
/** claude.ai version: how long the welcome waits for the account's data before showing. */
/** Where the dhikr a series adds go in « Mes dhikr »: after the defaults. */
const SERIES_ORDER = 1100;
const ACCOUNT_WAIT_MS = 10_000;

export class TasbihApp {
  ledger: Ledger;
  settings: Settings;
  readonly replicaId: string;
  readonly loadSource: LoadSource;
  readonly haptics: Haptics;
  readonly sounds = new Sounds();
  readonly awake = new ScreenAwake();
  readonly sheet: Sheet;
  sync: SyncEngine | null = null;
  syncStatus: SyncStatus = { phase: 'off', message: 'Non configurée', lastSync: null };
  persistGranted: boolean | null = null;
  updateReady = false;
  /** When the page was last opened or brought back, and the tasbih counted since then. */
  private shownAt = performance.now();
  private tapsSinceShown = 0;
  desktopInstall: { state: string; request: () => void; open?: () => void } | null = null;
  /** claude.ai's file saving (the page itself may not download anything there). */
  downloads: { save(request: { filename: string; data: string }): Promise<{ status: string }> } | null = null;

  private active: DhikrDef | null = null;
  private total = 0;
  private today: DayKey;
  private todayDone = 0;
  private epochHistory = new Map<DayKey, number>();
  private plan: Plan | null = null;
  private pace = 30;
  private paceMeasured = false;
  private undoStack: TapRecord[] = [];
  private lastTapAt = 0;
  /**
   * When the last counted touch or key press happened, on the events' own clock
   * (`Event.timeStamp`): if the page is busy for a moment, two real taps 200 ms
   * apart may be handled 10 ms apart; the double-touch guard must judge the taps,
   * not the moment they were handled.
   */
  private lastTapStamp = Number.NEGATIVE_INFINITY;
  /** A pointer press is in progress: its click (whatever its length) must not count a second time. */
  private pointerGesture = false;
  private session = { start: 0, last: 0, count: 0 };
  /**
   * Session counter of this device, per dhikr ("Séance"): reset with a button whenever the
   * user starts a new sitting; never synchronised, unlike the total.
   */
  private seance: Record<string, number>;
  /** The series in progress on this device (core/series), never synchronised. */
  private series: SeriesRun | null;
  /** A series that has just ended: the next undo, before any other tasbih, goes back into it. */
  private lastFinished: SeriesRun | null = null;
  /** The data this page starts from is there (claude.ai: the account's data has arrived). */
  private dataReady = false;
  /** Dhikr created by the welcome during this visit (to drop it if it duplicates one found later). */
  private welcomeCreated: string | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private sideTimer: ReturnType<typeof setTimeout> | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private lastBackupAt: number;
  private readonly ring = new BeadRing();
  private readonly ui: ReturnType<TasbihApp['buildUi']>;
  private readonly odometer: Odometer;
  /** How the next change of the big number moves (a tasbih rolls up, an undo or ↺ rolls down). */
  private countMotion: 'up' | 'down' | 'none' = 'none';
  private lastRound = -1;
  private readonly wide = matchMedia('(min-width: 1024px)');

  constructor(
    private readonly root: HTMLElement,
    readonly store: LocalStore,
    readonly target: Target,
    private readonly fetchImpl: typeof fetch = globalThis.fetch?.bind(globalThis),
    private readonly clock: () => number = Date.now,
  ) {
    const loaded = store.loadLedger();
    this.ledger = loaded.ledger;
    this.loadSource = loaded.source;
    this.settings = store.loadSettings();
    this.replicaId = store.replicaId();
    this.lastBackupAt = store.loadMeta().backupAt;
    this.seance = store.loadSeance();
    this.series = store.loadSeries();
    this.today = dayKeyOf(this.clock(), this.settings.dayStartHour);
    const label = this.deviceName();
    if (this.ledger.replicas[this.replicaId]?.label !== label && liveDhikrs(this.ledger).length > 0) {
      setReplicaLabel(this.ledger, this.replicaId, label, this.clock());
    }

    this.ui = this.buildUi();
    this.odometer = new Odometer(this.ui.count);
    this.haptics = new Haptics(this.ui.hapticInput);
    this.sheet = new Sheet(this.root, () => this.afterSheetClose());
    this.applySettings();
    this.recompute();
    this.renderAll();
    this.bindEvents();
    this.startSync();

    if (this.waitsForAccount()) {
      // claude.ai keeps nothing on the device: wait for the account's data before offering
      // the welcome (which would otherwise create a second copy of the user's dhikr).
      this.ui.appEl.dataset.loading = 'true';
      this.ui.hint.textContent = 'Chargement de tes compteurs depuis claude.ai…';
      setTimeout(() => this.onDataReady(), ACCOUNT_WAIT_MS);
    } else {
      this.onDataReady();
    }
    if (this.loadSource === 'backup') this.toast('Données restaurées depuis la copie de secours.');
  }

  private waitsForAccount(): boolean {
    return this.target === 'artifact' || claudeRuntime() !== null;
  }

  private deviceName(): string {
    return this.store.isExtraWindow ? `${deviceLabel()} (autre fenêtre)` : deviceLabel();
  }

  /** The data to start from is there: welcome for a first visit, otherwise the default dhikr. */
  private onDataReady(): void {
    if (this.dataReady) return;
    this.dataReady = true;
    if (this.ui.appEl.dataset.loading) {
      delete this.ui.appEl.dataset.loading;
      this.ui.hint.textContent = this.hintText();
    }
    let told = false;
    const welcome = liveDhikrs(this.ledger).length === 0;
    if (!welcome) {
      if (!this.settings.onboarded) this.updateSettings({ onboarded: true });
      told = this.addDefaults();
    } else if (!this.sheet.isOpen) {
      openWelcome(this);
      told = true;
    }
    this.noteVersion(!told);
    this.renderInstallPromo();
    // A shortcut of the icon (not on the very first opening: the welcome comes first).
    if (!welcome) this.openFromLink();
  }

  /** Shortcuts of the installed app (long press on its icon): ?ouvrir=progres, ?ouvrir=dhikr. */
  private openFromLink(): void {
    const want = new URLSearchParams(location.search).get('ouvrir');
    if (!want) return;
    history.replaceState(null, '', location.pathname + location.hash);
    if (want === 'progres') openProgress(this);
    else if (want === 'dhikr') openDhikrList(this);
  }

  /** The browser can install the app in one tap (Android, Chrome or Edge on PC). */
  canInstallNow(): boolean {
    return this.target === 'pwa' && canOfferInstall() && !isStandalone();
  }

  /** Opens the browser's install dialog; call straight from the tap. */
  async installNow(): Promise<void> {
    const result = await offerInstall();
    if (result === 'dismissed') this.store.writeJSON(KEYS.installLater, this.clock());
    this.renderInstallPromo();
    this.sheet.refresh('settings');
    if (result === 'accepted') this.toast('Tasbih s’installe : tu le trouveras sur ton écran d’accueil.', 5000);
  }

  /** The install card: offered by the browser, not installed, not put off in the last 7 days. */
  private renderInstallPromo(): void {
    const later = this.store.readJSON(KEYS.installLater);
    const putOff = typeof later === 'number' && this.clock() - later < 7 * 86_400_000;
    this.ui.promo.hidden = !(this.dataReady && this.canInstallNow() && !putOff);
  }

  /** First opening of a new version on this device: says so, with its number. */
  private noteVersion(say: boolean): void {
    const seen = this.store.readJSON(KEYS.version);
    if (seen === BUILD.version) return;
    this.store.writeJSON(KEYS.version, BUILD.version);
    if (say && typeof seen === 'string') this.toast(`Tasbih est à jour : version ${BUILD.version}.`, 4000);
  }

  /** Taḥmīd, takbīr and istighfār next to the user's own dhikr (see core/defaults). */
  addDefaults(): boolean {
    const added = ensureDefaults(this.ledger);
    if (added.length === 0) return false;
    this.afterEdit();
    this.toast('Istighfar, takbir et taḥmīd sont prêts dans « Mes dhikr ».', 4000);
    return true;
  }

  /** End of the welcome: the chosen dhikr, then the default ones. */
  finishWelcome(input: Partial<DhikrInput>, presetKey: string | null): void {
    if (this.dhikrs().length === 0) {
      const def = this.createDhikr(input, presetKey);
      this.welcomeCreated = def.id;
    }
    if (!this.settings.onboarded) this.updateSettings({ onboarded: true });
    this.addDefaults();
  }

  private hintText(): string {
    return matchMedia('(pointer: coarse)').matches ? 'Touchez n’importe où pour compter' : 'Cliquez ou appuyez sur Espace pour compter';
  }

  // -------------------------------------------------------------------------
  // Main screen
  // -------------------------------------------------------------------------

  private buildUi() {
    const btn = (label: string, name: Parameters<typeof icon>[0], id: string) =>
      h('button', { class: 'icon-btn', type: 'button', id, 'aria-label': label, title: label }, icon(name));
    const dhikrBtn = h('button', { class: 'pill', type: 'button', id: 'dhikr-btn', 'aria-haspopup': 'dialog', title: 'Mes dhikr' });
    const syncDot = h('span', { class: 'sync-dot', hidden: true, title: '' });
    const undoBtn = btn('Annuler le dernier tasbih', 'undo', 'undo-btn');
    const seanceBtn = btn('Remettre le compteur à 0 (le total continue)', 'reset', 'seance-btn');
    const focusBtn = btn('Mode concentration (écran noir)', 'moon', 'focus-btn');
    const statsBtn = btn('Progrès et statistiques', 'chart', 'stats-btn');
    const settingsBtn = btn('Réglages', 'sliders', 'settings-btn');
    const header = h('header', { class: 'bar' }, dhikrBtn, h('div', { class: 'bar-actions' }, syncDot, seanceBtn, undoBtn, focusBtn, statsBtn, settingsBtn));

    const hapticInput = h('input', { type: 'checkbox', switch: true, tabIndex: -1, 'aria-hidden': 'true' });
    const hapticLabel = h('label', { class: 'haptic', 'aria-hidden': 'true' }, hapticInput);
    const ar = h('p', { class: 'ar', lang: 'ar', dir: 'rtl' });
    const meaning = h('p', { class: 'meaning' });
    // During a series: one dot per step (the words above say which dhikr it is).
    const seriesSteps = h('div', { class: 'series-steps', 'aria-hidden': 'true', hidden: true });
    // The big number is this séance (↺ puts it back to 0); the total is in the card below.
    const countLabel = h('span', { class: 'count-label', id: 'count-label' }, 'Séance');
    const count = h('output', { class: 'count', id: 'count', 'aria-live': 'off' }, '0');
    const round = h('span', { class: 'round', id: 'round' });
    // A soft light behind the string (it brightens at each tasbih) and a disc under the number.
    const aura = h('div', { class: 'aura', 'aria-hidden': 'true' });
    const ringWrap = h('div', { class: 'ring-wrap' }, aura, h('div', { class: 'disc', 'aria-hidden': 'true' }), this.ring.el, h('div', { class: 'count-box' }, countLabel, count, round));
    const goalFill = h('span', { class: 'goal-fill' });
    const goalBar = h('div', { class: 'goal-bar', role: 'progressbar', 'aria-label': 'Progression vers l’objectif', 'aria-valuemin': 0, 'aria-valuemax': 100 }, goalFill);
    const goalText = h('p', { class: 'goal-text', id: 'goal-text' });
    const todayText = h('p', { class: 'today', id: 'today-text' });
    const hint = h('p', { class: 'hint' }, this.hintText());
    const sessionText = h('p', { class: 'session', id: 'session-text', 'aria-live': 'off' });
    const ripples = h('div', { class: 'ripples', 'aria-hidden': 'true' }, [0, 1, 2, 3].map(() => h('span', { class: 'ripple' })));
    const tap = h(
      'main',
      { class: 'tap', id: 'tap', role: 'button', tabIndex: 0, 'aria-label': 'Compter un tasbih', 'aria-describedby': 'count-label count goal-text' },
      ripples,
      h('div', { class: 'dhikr' }, ar, meaning, seriesSteps),
      ringWrap,
      h('div', { class: 'goal' }, goalBar, goalText, todayText),
      h('div', { class: 'foot' }, sessionText, hint),
      hapticLabel,
    );
    const focusExit = h('button', { class: 'focus-exit', type: 'button', 'aria-label': 'Quitter le mode concentration' }, icon('close', 20));
    const side = h('aside', { class: 'side', id: 'side', 'aria-label': 'Progrès' });
    const toast = h('div', { class: 'toast', role: 'status', 'aria-live': 'polite' });
    // Android, Chrome on PC: « install Tasbih » in one tap, when the browser offers it.
    const promoInstall = h('button', { class: 'btn primary small', type: 'button', id: 'promo-install' }, 'Installer');
    const promoLater = h('button', { class: 'icon-btn', type: 'button', id: 'promo-later', 'aria-label': 'Plus tard' }, icon('close', 18));
    const promo = h(
      'div',
      { class: 'install-promo', id: 'install-promo', role: 'region', 'aria-label': 'Installer Tasbih', hidden: true },
      // The app's icon (the site only: the claude.ai version has no such file, and no install card).
      this.target === 'pwa' ? h('img', { class: 'promo-icon', src: './icons/icon-192.png', alt: '', width: 40, height: 40 }) : null,
      h('p', { class: 'promo-text' }, h('b', null, 'Installer Tasbih'), h('span', null, 'Sur l’écran d’accueil : plein écran, hors ligne.')),
      promoInstall,
      promoLater,
    );
    const live = h('div', { class: 'sr-only', 'aria-live': 'polite' });
    const appEl = h('div', { class: 'app' }, header, tap, side, focusExit, toast, promo, live);
    this.root.replaceChildren(appEl);
    return { appEl, header, dhikrBtn, syncDot, seanceBtn, undoBtn, focusBtn, statsBtn, settingsBtn, tap, hapticInput, ar, meaning, seriesSteps, count, round, aura, goalBar, goalFill, goalText, todayText, hint, sessionText, ripples, focusExit, side, toast, promo, promoInstall, promoLater, live };
  }

  private bindEvents(): void {
    const ui = this.ui;
    let ripple = 0;
    on(ui.tap, 'pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      this.pointerGesture = true;
      this.sounds.unlock();
      if (this.tap(e.timeStamp) && !prefersReducedMotion()) {
        const r = ui.ripples.children[ripple++ % 4] as HTMLElement;
        const box = ui.tap.getBoundingClientRect();
        r.style.left = `${e.clientX - box.left}px`;
        r.style.top = `${e.clientY - box.top}px`;
        r.animate?.([{ transform: 'translate(-50%,-50%) scale(.2)', opacity: 0.32 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 0 }], { duration: 520, easing: 'cubic-bezier(.2,.7,.3,1)' });
      }
    });
    // Audio can only start after a completed gesture on some browsers.
    on(ui.tap, 'pointerup', () => this.sounds.unlock());
    on(ui.tap, 'pointercancel', () => (this.pointerGesture = false));
    // A click counts only when no pointer press came before it: activation by VoiceOver,
    // Switch Control… The click that the haptic label forwards to its hidden switch is
    // never a new tasbih (a long press would otherwise count twice).
    on(ui.tap, 'click', (e) => {
      if (e.target === ui.hapticInput) return;
      if (this.pointerGesture) {
        this.pointerGesture = false;
        return;
      }
      this.tap(e.timeStamp);
    });
    on(ui.tap, 'contextmenu', (e) => e.preventDefault());
    on(ui.tap, 'dblclick', (e) => e.preventDefault());
    // Safari: no pinch-zoom from the counting zone (the sheets keep it for accessibility).
    on(ui.tap, 'gesturestart', (e: Event) => e.preventDefault());

    const headerAction = (el: HTMLButtonElement, fn: () => void) =>
      on(el, 'click', (e) => {
        // After a mouse click, give the keyboard back to counting: otherwise Space/Enter would
        // press the button again (also right after a sheet closes, as focus returns to its opener).
        if (e.detail > 0) el.blur();
        fn();
      });
    headerAction(ui.undoBtn, () => this.undo());
    headerAction(ui.seanceBtn, () => this.newSeance());
    headerAction(ui.focusBtn, () => this.setFocus(true));
    headerAction(ui.statsBtn, () => openProgress(this));
    headerAction(ui.settingsBtn, () => openSettings(this));
    headerAction(ui.dhikrBtn, () => openDhikrList(this));
    on(ui.focusExit, 'click', () => this.setFocus(false));
    on(ui.promoInstall, 'click', () => void this.installNow());
    on(ui.promoLater, 'click', () => {
      this.store.writeJSON(KEYS.installLater, this.clock());
      this.renderInstallPromo();
    });
    onInstallChange((installed) => {
      if (installed) this.toast('Tasbih est installé : ouvre-le depuis ton écran d’accueil.', 5000);
      this.renderInstallPromo();
      this.sheet.refresh('settings');
    });

    on(document, 'keydown', (e) => this.onKey(e));
    on(document, 'visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.onHide();
      else this.onShow();
    });
    on(window, 'pagehide', () => this.onHide());
    on(window, 'online', () => void this.sync?.wake());
    on(window, 'storage', (e) => {
      // Another tab of the app wrote: merge it rather than overwrite it.
      if (e.key === KEYS.ledger && e.newValue) this.absorbOtherTab();
    });
    this.wide.addEventListener('change', () => this.renderSide());
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.applyTheme());
    setInterval(() => this.checkDayChange(), 60_000);
  }

  private onKey(e: KeyboardEvent): void {
    if (this.sheet.isOpen) return;
    const t = e.target as HTMLElement | null;
    // A key on a button is for that button — unless the button belongs to a sheet that was just
    // closed (focus can stay on its « Fermer » for an instant): then it is a tasbih.
    if (t && t !== this.ui.tap && t !== this.ui.hapticInput && !t.closest('dialog:not([open])') && t.closest('button, a, input, select, textarea, summary, [contenteditable="true"]')) return;
    const k = e.key;
    const isCount = k === ' ' || k === 'Enter' || k === 'ArrowUp' || k === 'ArrowRight' || k === '+' || k === '=' || e.code === 'NumpadAdd' || e.code === 'NumpadEnter';
    const isUndo = k === 'Backspace' || k === 'Delete' || k === 'ArrowDown' || k === 'ArrowLeft' || k === '-' || e.code === 'NumpadSubtract';
    if ((e.ctrlKey || e.metaKey) && !e.altKey && k.toLowerCase() === 'z') {
      e.preventDefault();
      this.undo();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (isCount || isUndo) {
      e.preventDefault();
      if (e.repeat) return;
      this.sounds.unlock();
      if (isCount) this.tap(e.timeStamp);
      else this.undo();
      return;
    }
    if (e.repeat) return;
    if (k === 'f' || k === 'F') this.setFocus(!this.settings.focus);
    else if (k === 'Escape' && this.settings.focus) this.setFocus(false);
    else if (k === 'p' || k === 'P') openProgress(this);
    else if (k === 'd' || k === 'D') openDhikrList(this);
    else if (k === 'n' || k === 'N') this.newSeance();
    else if (/^[1-9]$/.test(k)) {
      // 1…9: the dhikr at that place in « Mes dhikr ».
      const def = this.dhikrs()[Number(k) - 1];
      if (def && def.id !== this.active?.id) {
        const inSeries = this.series !== null;
        this.select(def.id);
        const name = def.tr || def.ar;
        this.toast(inSeries && this.series === null ? `Série arrêtée. ${name}` : name);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Counting
  // -------------------------------------------------------------------------

  /**
   * One tasbih. `stamp` is the event's `timeStamp` (when the finger touched).
   * Returns false if it was ignored (no dhikr, double touch, sheet open).
   */
  tap(stamp: number = performance.now()): boolean {
    const def = this.active;
    if (!def || this.sheet.isOpen) return false;
    const at = this.clock();
    const sinceLast = stamp - this.lastTapStamp;
    if (sinceLast >= 0 && sinceLast < this.settings.guardMs) return false;
    const day = dayKeyOf(at, this.settings.dayStartHour);
    if (day !== this.today) this.recompute();
    // The pace uses the same clock: the true time between two taps.
    const interval = this.lastTapAt > 0 && sinceLast > 0 && sinceLast <= PAUSE_MS ? sinceLast : null;
    const rec = recordTap(this.ledger, this.replicaId, def.id, at, day, hourOf(at), interval);
    if (!rec) return false;
    if (this.ledger.replicas[this.replicaId]?.label === '') setReplicaLabel(this.ledger, this.replicaId, this.deviceName(), at);
    this.seance[def.id] = (this.seance[def.id] ?? 0) + 1;
    this.lastTapAt = at;
    this.lastTapStamp = stamp;
    this.tapsSinceShown += 1;
    this.undoStack.push(rec);
    if (this.undoStack.length > 2000) this.undoStack.splice(0, 500);

    this.total += 1;
    this.todayDone += 1;
    this.epochHistory.set(day, (this.epochHistory.get(day) ?? 0) + 1);
    if (this.session.count === 0 || at - this.session.last > SESSION_GAP_MS) this.session = { start: at, last: at, count: 0 };
    this.session.count += 1;
    this.session.last = at;
    this.plan = this.makePlan(def);

    const t = this.total;
    const s = this.seance[def.id] ?? 0;
    // A series moves on when its step is complete (only from the dhikr of the current step).
    const run = this.series && this.series.ids[this.series.step] === def.id ? this.series : null;
    const step = run ? afterCount(run, s) : null;
    const stepChange = step !== null && step.kind !== 'stay';
    this.lastFinished = null;
    // The ring shows the séance: a round ends on it. The 1 000 steps and the goal follow the total.
    const roundDone = def.cycle > 0 && s > 0 && s % def.cycle === 0;
    const thousand = t % 1000 === 0;
    const goalReached = def.goal > 0 && t === def.goal;
    if (goalReached) {
      this.haptics.goal();
      this.sounds.goal();
      this.ring.burst(true);
    } else if (step?.kind === 'done') {
      this.haptics.goal();
      this.sounds.goal();
      this.ring.burst();
    } else if (step?.kind === 'next') {
      // Felt without looking: the next dhikr starts.
      this.haptics.milestone();
      this.sounds.chime();
    } else if ((roundDone || thousand) && this.settings.milestones && !run) {
      // (During a series, a stronger signal means « next dhikr » only.)
      this.haptics.milestone();
      this.sounds.chime();
    } else {
      this.haptics.tick();
      this.sounds.tick();
    }
    this.awake.poke();
    this.renderCounts(true);
    this.motion(this.ui.aura, [{ opacity: 0.95, transform: 'scale(1.06)' }, { opacity: 0.5, transform: 'none' }], 700);
    if (roundDone && !stepChange) {
      this.ring.pulse();
      this.announce(`Tour terminé : ${this.num(s)}`);
    }
    if (thousand && !goalReached) {
      this.toast(`Palier : ${this.num(t)}`);
      this.ring.burst();
    }
    if (goalReached) {
      confetti(this.ui.appEl);
      // Taken now: a series may show its next dhikr before the sheet opens.
      const reached = this.progressModel();
      setTimeout(() => openCelebration(this, reached), 450);
    }
    if (step?.kind === 'next') {
      const next = step.run.ids[step.run.step]!;
      delete this.seance[next];
      this.setSeries(step.run);
      this.goTo(next);
      const nd = this.ledger.dhikrs[next];
      this.announce(`Étape ${step.run.step + 1} : ${nd?.tr || nd?.ar || ''}`);
    } else if (step?.kind === 'done' && run) {
      this.setSeries(null);
      this.lastFinished = run;
      const back = run.back && this.isLive(run.back) ? run.back : null;
      if (back && back !== def.id) this.goTo(back);
      else this.renderAll();
      const sd = seriesDef(run.key);
      this.toast(`Série terminée : ${this.num(sd ? seriesTotal(sd) : 0)}.`);
      this.announce('Série terminée');
    }
    this.changed();
    return true;
  }

  undo(): void {
    if (this.lastFinished) {
      // Right after the end of a series: the undo takes back its last tasbih.
      const run = this.lastFinished;
      this.lastFinished = null;
      const last = run.ids[run.step]!;
      if (!this.isLive(last)) {
        this.toast('Rien à annuler.');
        return;
      }
      if (runStillValid(run, this.liveIds())) this.setSeries(run);
      this.goTo(last);
    } else if (this.series && this.active && this.series.ids[this.series.step] === this.active.id) {
      const back = stepBack(this.series, this.seance[this.active.id] ?? 0);
      if (back) {
        this.setSeries(back);
        this.goTo(back.ids[back.step]!);
      }
    }
    const def = this.active;
    if (!def) return;
    const at = this.clock();
    let done = false;
    for (let i = this.undoStack.length - 1; i >= 0; i--) {
      const rec = this.undoStack[i]!;
      if (rec.dhikrId !== def.id) continue;
      this.undoStack.splice(i, 1);
      done = revertTap(this.ledger, this.replicaId, rec, at);
      break;
    }
    if (!done) done = decrementTotal(this.ledger, this.replicaId, def.id, at);
    if (!done) {
      this.toast('Rien à annuler.');
      return;
    }
    if ((this.seance[def.id] ?? 0) > 0) this.seance[def.id] = this.seance[def.id]! - 1;
    this.lastTapAt = 0;
    this.lastTapStamp = Number.NEGATIVE_INFINITY;
    if (this.session.count > 0) this.session.count -= 1;
    this.recompute();
    this.countMotion = 'down';
    this.renderCounts(false);
    this.motion(this.ui.undoBtn.querySelector('svg'), [{ transform: 'none' }, { transform: 'translateX(-4px) rotate(-12deg)' }, { transform: 'none' }], 420);
    this.toast(`Annulé. Total : ${this.num(this.total)}`);
    this.announce(`Annulé, total ${this.num(this.total)}`);
    this.changed();
  }

  /**
   * The ↺ button: the counter (the big number, this device's séance) goes back to 0, like on
   * a hand counter. The total toward the goal continues, on every device.
   */
  newSeance(): void {
    const def = this.active;
    const before = def ? (this.seance[def.id] ?? 0) : 0;
    this.seance = Object.create(null) as Record<string, number>;
    this.session = { start: 0, last: 0, count: 0 };
    this.store.saveSeance(this.seance);
    this.lastFinished = null;
    this.countMotion = 'down';
    if (this.series) {
      // During a series, ↺ starts it again from its first dhikr.
      const run = { ...this.series, step: 0 };
      this.setSeries(run);
      this.goTo(run.ids[0]!);
      this.motion(this.ui.seanceBtn.querySelector('svg'), [{ transform: 'none' }, { transform: 'rotate(-360deg)' }], 620);
      this.toast('Série recommencée.');
      this.announce('Série recommencée');
      return;
    }
    this.renderCounts(false);
    // The lit beads let go back toward the imam (see BeadRing.show), the 0 rolls in, ↺ turns.
    this.motion(this.ui.seanceBtn.querySelector('svg'), [{ transform: 'none' }, { transform: 'rotate(-360deg)' }], 620);
    const total = this.active ? ` Total : ${this.num(this.total)}, il continue.` : '';
    this.toast(`Compteur remis à 0${before > 0 ? ` (il était à ${this.num(before)})` : ''}.${total}`);
    this.announce('Compteur remis à zéro');
  }

  seanceOf(id: string): number {
    return this.seance[id] ?? 0;
  }

  // -------------------------------------------------------------------------
  // Actions used by the sheets
  // -------------------------------------------------------------------------

  activeDhikr(): DhikrDef | null {
    return this.active;
  }

  dhikrs(): DhikrDef[] {
    return liveDhikrs(this.ledger);
  }

  totalOf(id: string, epoch?: string): number {
    return totalOf(this.ledger, id, epoch);
  }

  /** Tasbih done today on this dhikr (current cycle only). */
  todayCount(id: string): number {
    const today = dayKeyOf(this.clock(), this.settings.dayStartHour);
    return Math.max(0, dailyTotals(this.ledger, { dhikrId: id, currentEpochOnly: true }).get(today)?.n ?? 0);
  }

  now(): number {
    return this.clock();
  }

  /** The user chooses a dhikr: a series in progress stops, unless it is its current dhikr. */
  select(id: string): void {
    if (!this.isLive(id)) return;
    this.lastFinished = null;
    if (this.series && this.series.ids[this.series.step] !== id) {
      this.setSeries(null);
      this.toast('Série arrêtée.');
    }
    this.lastTapAt = 0;
    this.lastTapStamp = Number.NEGATIVE_INFINITY;
    this.goTo(id);
  }

  // -------------------------------------------------------------------------
  // Series (after the prayer, before sleeping)
  // -------------------------------------------------------------------------

  seriesRun(): SeriesRun | null {
    return this.series;
  }

  /**
   * Starts a series from its first dhikr, every step's counter at 0. A dhikr of the series
   * missing from « Mes dhikr » is added from its model (one already there is reused).
   */
  startSeries(key: SeriesKey): void {
    const sd = seriesDef(key);
    if (!sd) return;
    const back = this.series ? this.series.back : (this.active?.id ?? null);
    const ids: string[] = [];
    const known = new Set(Object.keys(this.ledger.dhikrs));
    for (const [i, st] of sd.steps.entries()) {
      const preset = PRESETS.find((p) => p.key === st.preset);
      if (!preset) return;
      // A deleted model comes back as a new dhikr (its own id stays deleted).
      ids.push(ensurePresetDhikr(this.ledger, preset, SERIES_ORDER + i) ?? this.newDef({ ar: preset.ar, tr: preset.tr, fr: preset.fr, cycle: preset.cycle, goal: 0 }, null).id);
    }
    const added = Object.keys(this.ledger.dhikrs).some((id) => !known.has(id));
    for (const id of ids) delete this.seance[id];
    this.store.saveSeance(this.seance);
    this.lastFinished = null;
    this.lastTapAt = 0;
    this.lastTapStamp = Number.NEGATIVE_INFINITY;
    this.setSeries({ key, step: 0, ids, back });
    if (added) this.changed();
    this.countMotion = 'down';
    this.goTo(ids[0]!);
    // Without vibration (iPhone, PC) and without sound, the next dhikr can only be seen: say so once.
    const advise = this.haptics.mode !== 'vibrate' && !this.settings.sound && this.store.readJSON(KEYS.seriesHint) !== true;
    if (advise) {
      this.store.writeJSON(KEYS.seriesHint, true);
      const silent = this.haptics.mode === 'ios-switch' ? ' (sur iPhone, hors mode silencieux)' : '';
      this.toast(`Série commencée : ${sd.name}. Active « Son des perles » dans Réglages pour entendre le passage au dhikr suivant${silent}.`, 7000);
    } else {
      this.toast(`Série commencée : ${sd.name}.`);
    }
  }

  stopSeries(): void {
    if (!this.series) return;
    this.setSeries(null);
    this.lastFinished = null;
    this.renderAll();
    this.sheet.refresh();
  }

  private setSeries(run: SeriesRun | null): void {
    this.series = run;
    this.store.saveSeries(run);
  }

  private isLive(id: string): boolean {
    const d = this.ledger.dhikrs[id];
    return !!d && !d.deleted;
  }

  private liveIds(): Set<string> {
    return new Set(liveDhikrs(this.ledger).map((d) => d.id));
  }

  /** Shows this dhikr. Unlike select(), the double-touch guard and the rhythm keep running. */
  private goTo(id: string): void {
    if (!this.isLive(id)) return;
    const changed = this.settings.activeId !== id;
    this.updateSettings({ activeId: id });
    if (changed) {
      // The new dhikr comes in softly: its words, then its counter.
      const slide = [{ transform: 'translateX(28px)', opacity: 0 }, { transform: 'none', opacity: 1 }];
      this.motion(this.ui.ar.parentElement, slide, 460);
      this.motion(this.ui.count.parentElement, slide, 520, 70);
    }
  }

  /** A short animation (nothing with « Réduire les animations »). */
  private motion(el: Element | null | undefined, keyframes: Keyframe[], duration: number, delay = 0): void {
    if (!el || prefersReducedMotion() || typeof el.animate !== 'function') return;
    el.animate(keyframes, { duration, delay, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' });
  }

  /**
   * A dhikr made from a model gets the model's id and first cycle when they are free: the
   * same dhikr chosen on two devices before they sync is then one dhikr, not two.
   */
  createDhikr(input: Partial<DhikrInput>, presetKey: string | null = null): DhikrDef {
    const def = this.newDef(input, presetKey);
    // The new dhikr is the one shown: a series in progress stops.
    if (this.series) this.setSeries(null);
    this.lastFinished = null;
    this.settings.activeId = def.id;
    this.store.saveSettings(this.settings);
    this.afterEdit();
    return def;
  }

  /** Adds a dhikr (under the model's own id when it is free, the same on every device). */
  private newDef(input: Partial<DhikrInput>, presetKey: string | null): DhikrDef {
    const free = presetKey !== null && isSafeId(presetKey) && !Object.prototype.hasOwnProperty.call(this.ledger.dhikrs, presetKey);
    const def = free
      ? createDef(this.ledger, this.replicaId, input, this.clock(), presetKey, FIRST_EPOCH)
      : createDef(this.ledger, this.replicaId, input, this.clock());
    if (this.ledger.replicas[this.replicaId]?.label === '') setReplicaLabel(this.ledger, this.replicaId, this.deviceName(), this.clock());
    return def;
  }

  updateDhikr(id: string, patch: Partial<DhikrInput> & { order?: number }): void {
    if (updateDef(this.ledger, this.replicaId, id, patch, this.clock())) this.afterEdit();
  }

  deleteDhikr(id: string): void {
    if (!deleteDef(this.ledger, this.replicaId, id, this.clock())) return;
    this.undoStack = this.undoStack.filter((r) => r.dhikrId !== id);
    if (this.settings.activeId === id) this.settings.activeId = null;
    this.afterEdit();
  }

  resetDhikr(id: string): void {
    if (!resetDef(this.ledger, this.replicaId, id, this.clock())) return;
    this.undoStack = this.undoStack.filter((r) => r.dhikrId !== id);
    delete this.seance[id];
    this.store.saveSeance(this.seance);
    this.afterEdit();
    this.toast('Compteur remis à zéro. L’ancien total reste dans l’historique.');
  }

  setTotal(id: string, value: number): void {
    setTotalDef(this.ledger, this.replicaId, id, value, this.clock());
    this.undoStack = this.undoStack.filter((r) => r.dhikrId !== id);
    this.afterEdit();
  }

  updateSettings(patch: Partial<Settings>): void {
    this.settings = sanitizeSettings({ ...this.settings, ...patch });
    this.store.saveSettings(this.settings);
    this.applySettings();
    this.recompute();
    this.renderAll();
    this.sheet.refresh();
  }

  setFocus(focus: boolean): void {
    if (this.settings.focus === focus) return;
    this.updateSettings({ focus });
    if (!focus) this.ui.focusBtn.focus({ preventScroll: true });
  }

  num(n: number): string {
    const s = fmtInt(n);
    return this.settings.digits === 'arabic' ? toArabicDigits(s) : s;
  }

  progressModel(): ProgressModel | null {
    const def = this.active;
    if (!def || !this.plan) return null;
    const days = dailyTotals(this.ledger, { dhikrId: def.id });
    const allDays = dailyTotals(this.ledger);
    const hours = hoursTotals(this.ledger);
    const streak = streakOf(allDays, this.today);
    const best = bestHours(hours);
    return {
      today: this.today,
      def,
      total: this.total,
      plan: this.plan,
      pace: this.pace,
      paceMeasured: this.paceMeasured,
      days,
      allDays,
      streak,
      hours,
      insights: buildInsights({ today: this.today, plan: this.plan, pace: this.pace, paceMeasured: this.paceMeasured, streak, bestHours: best }),
      devices: totalsByReplica(this.ledger, def.id).map((d) => ({ ...d, label: d.replicaId === this.replicaId ? `${d.label || this.deviceName()} (cet appareil)` : d.label || 'Autre appareil' })),
      correction: correctionOf(this.ledger, def.id),
      summary: summarize(days),
      past: def.past.map((p) => ({ ...p, total: totalOf(this.ledger, def.id, p.epoch) })),
    };
  }

  // -------------------------------------------------------------------------
  // Backup, transfer, sync
  // -------------------------------------------------------------------------

  /** Call straight from the tap: the share sheet and claude.ai's save need the user's gesture. */
  async exportBackup(): Promise<string> {
    const at = this.clock();
    const name = `tasbih-sauvegarde-${dayKeyOf(at)}.json`;
    const text = toExportFile(this.ledger, at);
    const failed = 'Export impossible ici : utilise « Copier mon code ».';
    if (this.target === 'artifact') {
      if (!this.downloads) return failed;
      try {
        await this.downloads.save({ filename: name, data: text });
        this.store.saveMeta({ ...this.store.loadMeta(), exportAt: at });
        return `Sauvegarde enregistrée (${name}).`;
      } catch (e) {
        return (e as { code?: string } | null)?.code === 'declined' ? 'Export annulé.' : failed;
      }
    }
    const result = await saveFile(name, text);
    if (result === 'shared' || result === 'downloaded') {
      this.store.saveMeta({ ...this.store.loadMeta(), exportAt: at });
      return result === 'shared' ? 'Sauvegarde partagée.' : `Sauvegarde téléchargée (${name}).`;
    }
    return result === 'cancelled' ? 'Export annulé.' : failed;
  }

  /** The address to give to others: this site when served over HTTPS, otherwise the public one. */
  shareUrl(): string {
    return this.target === 'pwa' && location.protocol === 'https:' ? new URL('./', location.href).href : PUBLIC_URL;
  }

  /** Call straight from the tap (no `await` before). Only the link is shared, never any counter. */
  shareApp(): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
    return shareLink({ title: 'Tasbih', text: frenchSpacing('Tasbih : compteur de dhikr pour iPhone, Android et PC, hors ligne et sans compte.'), url: this.shareUrl() });
  }

  /** Call straight from the tap (no `await` before): see `copyLater`. */
  copyCode(): Promise<boolean> {
    return copyLater(encodeCode(this.ledger));
  }

  /** Merges a code or a backup file. Never removes anything. */
  async importText(text: string): Promise<ImportResult> {
    const incoming = await decodeAny(text);
    if (!incoming) return { ok: false, added: 0, message: 'Ce texte n’est ni un code ni une sauvegarde Tasbih valide.' };
    if (ledgerCovers(this.ledger, incoming)) return { ok: true, added: 0, message: 'Déjà à jour : rien de nouveau dans cette sauvegarde.' };
    const before = this.active ? this.total : 0;
    this.ledger = mergeLedgers(this.ledger, incoming);
    this.afterEdit();
    const added = this.active ? this.total - before : 0;
    return { ok: true, added, message: added > 0 ? `Fusion faite : +${this.num(added)} sur ce dhikr.` : 'Fusion faite.' };
  }

  gistConfig(): GistConfig | null {
    const raw = this.store.readJSON(KEYS.sync) as Partial<GistConfig> | null;
    if (!raw || typeof raw.token !== 'string' || raw.token.length < 10) return null;
    return {
      token: raw.token,
      gistId: typeof raw.gistId === 'string' ? raw.gistId : null,
      login: typeof raw.login === 'string' ? raw.login : null,
      lastSync: typeof raw.lastSync === 'number' ? raw.lastSync : null,
    };
  }

  async connectGist(token: string): Promise<void> {
    this.sync?.stop();
    const engine = this.makeGist({ token: token.trim(), gistId: null, login: null, lastSync: null });
    this.sync = engine;
    try {
      await engine.connect();
    } catch (e) {
      engine.stop();
      this.sync = null;
      this.store.remove(KEYS.sync);
      this.syncStatus = { phase: 'off', message: 'Non configurée', lastSync: null };
      throw e;
    }
  }

  disconnectGist(): void {
    this.sync?.stop();
    this.sync = null;
    this.store.remove(KEYS.sync);
    this.syncStatus = { phase: 'off', message: 'Non configurée', lastSync: null };
    this.renderSyncDot();
    this.sheet.refresh();
  }

  async syncNow(): Promise<void> {
    await this.sync?.syncNow();
  }

  canDownload(): boolean {
    return this.target === 'pwa' || this.downloads !== null;
  }

  canUseGist(): boolean {
    return this.target === 'pwa' && typeof this.fetchImpl === 'function';
  }

  isInstalled(): boolean {
    return this.target === 'pwa' && isStandalone();
  }

  private makeGist(config: GistConfig): GistSync {
    return new GistSync({
      fetch: this.fetchImpl,
      replicaId: this.replicaId,
      config,
      saveConfig: (c) => (c ? this.store.writeJSON(KEYS.sync, c) : this.store.remove(KEYS.sync)),
      host: this.syncHost(),
    });
  }

  private syncHost() {
    return {
      getLedger: () => this.ledger,
      setLedger: (merged: Ledger) => this.applyMerged(merged),
      onStatus: (status: SyncStatus) => {
        this.syncStatus = status;
        this.renderSyncDot();
        this.sheet.refresh('sync');
        this.sheet.refresh('settings');
      },
      onLoaded: () => this.onDataReady(),
      now: () => this.clock(),
    };
  }

  private startSync(): void {
    if (this.target === 'artifact' || claudeRuntime()) {
      void this.startClaudeSync();
      return;
    }
    const config = this.gistConfig();
    if (config && this.canUseGist()) {
      const engine = this.makeGist(config);
      this.sync = engine;
      void engine.wake();
    }
  }

  private async startClaudeSync(): Promise<void> {
    void claudeRuntime()
      ?.use('downloads')
      .then((d) => {
        this.downloads = (d as TasbihApp['downloads']) ?? null;
        if (this.downloads) this.sheet.refresh();
      })
      .catch(() => undefined);
    const conn = await connectClaudeDb();
    if (!conn) {
      this.syncStatus = { phase: 'off', message: 'Synchronisation claude.ai indisponible ici : tes tasbih restent sur cet appareil.', lastSync: null };
      this.renderSyncDot();
      this.onDataReady();
      return;
    }
    const engine = new ClaudeDbSync(conn.db, conn.uid, this.replicaId, this.deviceName(), this.syncHost());
    this.sync = engine;
    engine.start();
    // Optional: install as a desktop app from the Claude desktop app.
    try {
      const runtime = claudeRuntime();
      const desktop = (await runtime?.use('desktop')) as { install?: { state(): Promise<string>; request(): void; open?: () => void } } | null;
      if (desktop?.install) {
        const state = await desktop.install.state();
        if (state === 'available' || state === 'installed') {
          this.desktopInstall = { state, request: () => desktop.install!.request(), open: desktop.install.open?.bind(desktop.install) };
          this.sheet.refresh('settings');
        }
      }
    } catch {
      /* not available in this view */
    }
  }

  /** A merge brought data from another device (or another tab). */
  private applyMerged(merged: Ledger): void {
    this.ledger = merged;
    // An undo record of a cycle that ended elsewhere must not remove a tasbih from the new one.
    this.undoStack = this.undoStack.filter((r) => this.ledger.dhikrs[r.dhikrId]?.epoch === r.epoch);
    this.dropWelcomeDuplicate();
    this.recompute();
    this.renderAll();
    this.saveSoon();
    if (!this.settings.onboarded && liveDhikrs(this.ledger).length > 0) {
      this.settings.onboarded = true;
      this.store.saveSettings(this.settings);
      if (this.sheet.key === 'welcome') {
        this.sheet.close();
        this.toast('Tes compteurs ont été retrouvés depuis ton autre appareil.');
      }
    }
    this.sheet.refresh();
  }

  /**
   * The welcome was answered before the account's data arrived (slow network): if the
   * dhikr it created is still empty and the same text already existed, keep the old one.
   */
  private dropWelcomeDuplicate(): void {
    const id = this.welcomeCreated;
    if (!id) return;
    const created = this.ledger.dhikrs[id];
    if (!created || created.deleted || totalOf(this.ledger, id) > 0 || created.past.length > 0) return;
    const twin = liveDhikrs(this.ledger).find((d) => d.id !== id && d.ar === created.ar && d.tr === created.tr);
    if (!twin) return;
    this.welcomeCreated = null;
    deleteDef(this.ledger, this.replicaId, id, this.clock());
    if (this.settings.activeId === id) {
      this.settings.activeId = twin.id;
      this.store.saveSettings(this.settings);
    }
    this.sync?.notifyChange();
  }

  private absorbOtherTab(): void {
    const other = this.store.peekLedger();
    if (!other || ledgerCovers(this.ledger, other)) return;
    this.applyMerged(mergeLedgers(this.ledger, other));
  }

  // -------------------------------------------------------------------------
  // Derived state and rendering
  // -------------------------------------------------------------------------

  private makePlan(def: DhikrDef): Plan {
    return computePlan({
      goal: def.goal,
      total: this.total,
      today: this.today,
      deadline: def.deadline,
      daily: def.daily,
      doneToday: this.todayDone,
      history: this.epochHistory,
      pacePerMin: this.pace,
    });
  }

  private recompute(): void {
    const defs = liveDhikrs(this.ledger);
    const alive = new Set(defs.map((d) => d.id));
    if (this.series && !runStillValid(this.series, alive)) {
      const back = this.series.back;
      this.setSeries(null);
      if (back && alive.has(back) && !alive.has(this.settings.activeId ?? '')) {
        this.settings.activeId = back;
        this.store.saveSettings(this.settings);
      }
      this.toast('Série arrêtée : un de ses dhikr a été supprimé.');
      this.announce('Série arrêtée');
    }
    const active = defs.find((d) => d.id === this.settings.activeId) ?? defs[0] ?? null;
    if (active && active.id !== this.settings.activeId) {
      this.settings.activeId = active.id;
      this.store.saveSettings(this.settings);
    }
    this.active = active;
    this.today = dayKeyOf(this.clock(), this.settings.dayStartHour);
    if (!active) {
      this.total = 0;
      this.todayDone = 0;
      this.plan = null;
      return;
    }
    this.total = totalOf(this.ledger, active.id);
    const epochDays = dailyTotals(this.ledger, { dhikrId: active.id, currentEpochOnly: true });
    this.epochHistory = new Map([...epochDays].map(([d, a]) => [d, a.n]));
    this.todayDone = Math.max(0, this.epochHistory.get(this.today) ?? 0);
    const measured = measuredPace(dailyTotals(this.ledger, { dhikrId: active.id }), this.today);
    this.paceMeasured = measured !== null;
    this.pace = measured ?? estimatedPace(active.ar, active.tr);
    this.plan = this.makePlan(active);
  }

  private checkDayChange(): void {
    if (dayKeyOf(this.clock(), this.settings.dayStartHour) !== this.today) {
      this.recompute();
      this.renderAll();
    }
  }

  private renderAll(): void {
    const def = this.active;
    const ui = this.ui;
    ui.appEl.dataset.empty = def ? 'false' : 'true';
    const run = def && this.series && this.series.ids[this.series.step] === def.id ? this.series : null;
    ui.seriesSteps.hidden = !run;
    if (run) {
      if (ui.seriesSteps.children.length !== run.ids.length) ui.seriesSteps.replaceChildren(...run.ids.map(() => h('span')));
      [...ui.seriesSteps.children].forEach((dot, i) => (dot.className = i < run.step ? 'is-done' : i === run.step ? 'is-now' : ''));
    }
    if (def) {
      const title = run ? stepLabel(run) : def.tr || def.ar || 'Dhikr';
      ui.dhikrBtn.replaceChildren(h('span', { class: 'pill-text' }, title), icon('chevron', 18));
      const len = (def.ar || def.tr).length;
      ui.ar.className = `ar ${len <= 22 ? 'len-s' : len <= 48 ? 'len-m' : 'len-l'}`;
      if (def.ar) {
        ui.ar.textContent = def.ar;
        ui.ar.lang = 'ar';
        ui.ar.dir = 'rtl';
      } else {
        ui.ar.textContent = def.tr;
        ui.ar.lang = 'fr';
        ui.ar.dir = 'ltr';
      }
      ui.meaning.textContent = [def.ar ? def.tr : '', def.fr].filter(Boolean).join(' · ');
      this.ring.setup(def.cycle);
    } else {
      ui.dhikrBtn.replaceChildren(h('span', { class: 'pill-text' }, 'Choisir un dhikr'), icon('chevron', 18));
      ui.ar.textContent = '';
      ui.meaning.textContent = '';
    }
    this.renderCounts(false);
    this.renderSyncDot();
    this.renderSide();
  }

  private renderCounts(fromTap: boolean): void {
    const def = this.active;
    const ui = this.ui;
    if (!def || !this.plan) {
      this.odometer.set(this.num(0));
      ui.round.textContent = '';
      ui.goalText.textContent = '';
      ui.todayText.textContent = '';
      return;
    }
    const t = this.total;
    const p = this.plan;
    // The big number is the counter of this séance (↺ puts it back to 0, like a hand counter);
    // the total toward the goal is the line under the ring, and it never goes back.
    const s = this.seance[def.id] ?? 0;
    this.odometer.set(this.num(s), fromTap ? 'up' : this.countMotion);
    this.countMotion = 'none';
    if (def.cycle > 0) {
      const complete = s > 0 && s % def.cycle === 0;
      const pos = complete ? def.cycle : s % def.cycle;
      const round = complete ? s / def.cycle : Math.floor(s / def.cycle) + 1;
      ui.round.textContent = `tour ${this.num(round)} · ${this.num(pos)}/${this.num(def.cycle)}`;
      // A new round: its badge jumps.
      if (fromTap && round !== this.lastRound && this.lastRound !== -1) this.motion(ui.round, [{ transform: 'scale(1.28)' }, { transform: 'none' }], 480);
      this.lastRound = round;
      this.ring.show(pos);
      this.ring.setArc(pos / def.cycle);
    } else {
      ui.round.textContent = 'séance';
      this.ring.setArc(def.goal > 0 ? p.ratio : (s % 1000) / 1000);
    }
    if (def.goal > 0) {
      ui.goalBar.hidden = false;
      ui.goalFill.style.transform = `scaleX(${p.ratio})`;
      ui.goalBar.setAttribute('aria-valuenow', String(Math.round(p.ratio * 100)));
      ui.goalText.textContent = p.reached
        ? `Objectif atteint : ${this.num(t)} / ${this.num(def.goal)}`
        : `${this.num(t)} / ${this.num(def.goal)} · ${fmtPercent(p.ratio)} · reste ${this.num(p.remaining)}`;
    } else {
      ui.goalBar.hidden = true;
      ui.goalText.textContent = `Total ${this.num(t)}`;
    }
    if (p.todayTarget !== null && !p.reached) {
      const left = p.todayLeft ?? 0;
      const time = left > 0 && p.minutesToday !== null ? ` (≈ ${fmtDuration(p.minutesToday)})` : '';
      ui.todayText.textContent =
        left > 0 ? `Aujourd’hui ${this.num(p.todayDone)} / ${this.num(p.todayTarget)} · encore ${this.num(left)}${time}` : `Aujourd’hui ${this.num(p.todayDone)} · part du jour faite`;
      ui.todayText.dataset.done = left > 0 ? 'false' : 'true';
    } else {
      ui.todayText.textContent = `Aujourd’hui ${this.num(this.todayDone)}`;
      ui.todayText.dataset.done = 'false';
    }
    // While counting: how long, and at what pace.
    let detail: string[] = [];
    if (s > 0 && this.session.count > 0 && this.clock() - this.session.last < SESSION_GAP_MS) {
      const minutes = (this.session.last - this.session.start) / 60_000;
      detail = [minutes >= 1 ? fmtDuration(minutes) : '', minutes > 0.2 ? fmtPace(this.session.count / minutes) : ''].filter(Boolean);
    }
    ui.sessionText.textContent = detail.join(' · ');
    if (s > 0) ui.appEl.dataset.started = 'true';
    ui.seanceBtn.disabled = Object.keys(this.seance).every((k) => !this.seance[k]);
    if (fromTap) {
      ui.appEl.dataset.started = 'true';
      this.renderSideSoon();
    }
  }

  private renderSide(): void {
    if (!this.wide.matches) {
      this.ui.side.replaceChildren();
      return;
    }
    const model = this.progressModel();
    if (model) renderProgress(this.ui.side, this, model, true);
    else this.ui.side.replaceChildren();
  }

  private renderSideSoon(): void {
    if (!this.wide.matches || this.sideTimer) return;
    this.sideTimer = setTimeout(() => {
      this.sideTimer = null;
      this.renderSide();
    }, 800);
  }

  private renderSyncDot(): void {
    const dot = this.ui.syncDot;
    const phase = this.syncStatus.phase;
    dot.hidden = phase === 'off';
    dot.dataset.phase = phase;
    dot.title = this.syncStatus.message;
  }

  private applySettings(): void {
    this.haptics.enabled = this.settings.haptics;
    this.haptics.sync();
    this.sounds.enabled = this.settings.sound;
    this.sounds.volume = this.settings.volume;
    this.awake.enabled = this.settings.keepAwake;
    if (!this.settings.keepAwake) this.awake.release();
    this.ui.appEl.dataset.focus = this.settings.focus ? 'true' : 'false';
    // The page background also colours the iPhone status bar: black in focus mode.
    document.documentElement.dataset.focus = this.settings.focus ? 'true' : 'false';
    this.applyTheme();
  }

  private applyTheme(): void {
    const theme = this.settings.theme;
    const dark = theme === 'dark' || (theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = theme === 'auto' ? '' : theme;
    for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
      meta.content = dark || this.settings.focus ? '#000000' : '#f3f6f4';
      meta.removeAttribute('media');
    }
  }

  // -------------------------------------------------------------------------
  // Persistence and lifecycle
  // -------------------------------------------------------------------------

  private changed(): void {
    this.saveSoon();
    this.sync?.notifyChange();
  }

  private afterEdit(): void {
    this.recompute();
    this.renderAll();
    this.changed();
    this.sheet.refresh();
  }

  private saveSoon(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => this.saveNow(), 400);
  }

  saveNow(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    // Another window of the app may have saved since we last read: keep its tasbih too.
    const stored = this.store.peekLedger();
    if (stored && !ledgerCovers(this.ledger, stored)) this.applyMerged(mergeLedgers(this.ledger, stored));
    this.store.saveLedger(this.ledger);
    this.store.saveSeance(this.seance);
    const at = this.clock();
    if (at - this.lastBackupAt > BACKUP_EVERY_MS) {
      this.store.saveBackup(this.ledger, at);
      this.lastBackupAt = at;
    }
  }

  private onHide(): void {
    this.saveNow();
    this.store.saveBackup(this.ledger, this.clock());
    this.lastBackupAt = this.clock();
    this.sync?.flush();
  }

  private onShow(): void {
    // A new version arrived while the app was in use: it starts now, before any new tasbih.
    if (this.updateReady) {
      this.applyUpdate();
      return;
    }
    this.shownAt = performance.now();
    this.tapsSinceShown = 0;
    this.checkDayChange();
    this.absorbOtherTab();
    void this.sync?.wake();
  }

  private afterSheetClose(): void {
    // Keyboard counting resumes right after closing a sheet on PC.
    if (!matchMedia('(pointer: coarse)').matches) this.ui.tap.focus({ preventScroll: true });
  }

  /**
   * A new version is on the device (the service worker took it). On iPhone an installed app can
   * stay in memory for days, so waiting for the "next launch" could mean never: the new version
   * starts by itself — right away if the app was just opened and nothing was counted yet,
   * otherwise as soon as the app comes back to the foreground. Every tasbih is already saved.
   */
  onUpdateReady(version: string | null = null): void {
    this.updateReady = true;
    if (!this.sheet.isOpen && this.tapsSinceShown === 0 && performance.now() - this.shownAt < 20_000) {
      this.applyUpdate();
      return;
    }
    this.toast(`Nouvelle version${version ? ` ${version}` : ''} prête : elle démarre quand tu reviens dans l’app.`, 6000);
    this.sheet.refresh('settings');
  }

  /** Restarts on the new version (state saved first; « Tasbih est à jour » is said after). */
  applyUpdate(): void {
    this.saveNow();
    reloadPage();
  }

  toast(message: string, ms = 2600): void {
    const el = this.ui.toast;
    el.textContent = frenchSpacing(message);
    el.dataset.show = 'true';
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => (el.dataset.show = 'false'), ms);
  }

  private announce(message: string): void {
    this.ui.live.textContent = message;
  }

  /** For tests and debugging in the console. */
  debugState() {
    return { total: this.total, todayDone: this.todayDone, active: this.active?.id ?? null, plan: this.plan, sync: this.syncStatus, replicaId: this.replicaId, seance: this.active ? this.seanceOf(this.active.id) : 0, series: this.series };
  }
}

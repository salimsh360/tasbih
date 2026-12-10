/** Content of the sheets: welcome, dhikr list and editor, progress, settings, backup, sync. */
import { BUILD } from '../platform/device';
import type { ProgressModel, TasbihApp } from '../app';
import { addDays, dayKeyOf, diffDays, isDayKey, type DayKey } from '../core/dates';
import { fmtDay, fmtDuration, fmtDurationShort, fmtHourRange, fmtPace, fmtPercent, fmtShortDay, fmtWeekdayLetter, frenchSpacing, plural, versionLabel } from '../core/format';
import { type DhikrDef, type DhikrInput } from '../core/ledger';
import { computePlan, daysForMinutes } from '../core/plan';
import { CYCLE_CHOICES, GOAL_CHOICES, PRESETS, type Preset } from '../core/presets';
import { sameDhikr } from '../core/defaults';
import { SERIES, type SeriesDef } from '../core/series';
import { DAY_START_CHOICES, GUARD_CHOICES, type Settings } from '../core/settings';
import { bestHours, estimatedPace, heatmap, lastDays } from '../core/stats';
import { GistError } from '../platform/sync';
import { add, h, type Child } from './dom';
import { icon, type IconName } from './icons';

// ---------------------------------------------------------------------------
// Small components
// ---------------------------------------------------------------------------

function section(title: string | null, ...children: Child[]): HTMLElement {
  return h('section', { class: 'sec' }, title ? h('h3', { class: 'sec-title' }, title) : null, ...children);
}

function button(label: string, onClick: () => void, opts: { icon?: IconName; variant?: 'primary' | 'danger' | 'ghost' | 'plain'; id?: string; disabled?: boolean } = {}): HTMLButtonElement {
  return h(
    'button',
    { type: 'button', class: `btn ${opts.variant ?? 'plain'}`, id: opts.id, disabled: opts.disabled, onClick },
    opts.icon ? icon(opts.icon, 20) : null,
    h('span', null, label),
  );
}

interface Choice<T> {
  value: T;
  label: string;
}

function chips<T>(name: string, choices: Choice<T>[], current: T, onSelect: (v: T) => void): HTMLElement {
  return h(
    'div',
    { class: 'chips', role: 'group', 'aria-label': name },
    choices.map((c) =>
      h('button', { type: 'button', class: 'chip', 'aria-pressed': String(c.value === current), onClick: () => onSelect(c.value) }, c.label),
    ),
  );
}

function toggle(label: string, desc: string | null, checked: boolean, onChange: (v: boolean) => void, opts: { disabled?: boolean; id?: string } = {}): HTMLElement {
  const input = h('input', { type: 'checkbox', class: 'switch', checked, disabled: opts.disabled, id: opts.id, onChange: (e: Event) => onChange((e.target as HTMLInputElement).checked) });
  return h('label', { class: `row toggle${opts.disabled ? ' is-disabled' : ''}` }, h('span', { class: 'row-text' }, h('span', { class: 'row-label' }, label), desc ? h('span', { class: 'row-desc' }, desc) : null), input);
}

/**
 * A labelled control. A real <label> is only used for a single input: wrapping a group
 * of buttons in a <label> would make a tap on the caption press the first button.
 */
function field(label: string, control: HTMLElement, desc?: string): HTMLElement {
  const isInput = control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement || control instanceof HTMLSelectElement;
  if (isInput && !control.id) control.id = `f-${label.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-')}`;
  return h(
    'div',
    { class: 'field' },
    isInput ? h('label', { class: 'field-label', for: control.id }, label) : h('span', { class: 'field-label' }, label),
    control,
    desc ? h('span', { class: 'field-desc' }, desc) : null,
  );
}

function numberInput(value: number | '', onInput: (v: number) => void, opts: { placeholder?: string; id?: string; max?: number } = {}): HTMLInputElement {
  return h('input', {
    class: 'input',
    type: 'text',
    inputmode: 'numeric',
    pattern: '[0-9]*',
    autocomplete: 'off',
    id: opts.id,
    placeholder: opts.placeholder ?? '',
    value: value === '' ? '' : String(value),
    onInput: (e: Event) => {
      const el = e.target as HTMLInputElement;
      const digits = el.value.replace(/[^0-9]/g, '').slice(0, 10);
      if (digits !== el.value) el.value = digits;
      onInput(digits ? Math.min(opts.max ?? 1e9, Number(digits)) : 0);
    },
  });
}

function stat(value: string, label: string): HTMLElement {
  return h('div', { class: 'stat' }, h('span', { class: 'stat-value' }, value), h('span', { class: 'stat-label' }, label));
}

function arText(text: string, cls = ''): HTMLElement {
  return h('span', { class: `ar-inline ${cls}`, lang: 'ar', dir: 'rtl' }, text);
}

function todayOf(app: TasbihApp): DayKey {
  return dayKeyOf(app.now(), app.settings.dayStartHour);
}

// ---------------------------------------------------------------------------
// Plan form (shared by the welcome sheet and the editor)
// ---------------------------------------------------------------------------

type Rhythm = 'free' | 'date' | 'daily';

interface PlanForm {
  goal: number;
  rhythm: Rhythm;
  deadline: DayKey | null;
  daily: number;
}

function planHint(app: TasbihApp, form: PlanForm, ar: string, tr: string, total: number, measured: number | null, doneToday = 0): string {
  if (form.goal <= 0 && !(form.rhythm === 'daily' && form.daily > 0)) return 'Sans objectif : le compteur avance librement.';
  const today = todayOf(app);
  const pace = measured ?? estimatedPace(ar, tr);
  const plan = computePlan({
    goal: form.goal,
    total,
    today,
    deadline: form.rhythm === 'date' ? form.deadline : null,
    daily: form.rhythm === 'daily' ? form.daily : 0,
    doneToday,
    history: new Map(),
    pacePerMin: pace,
  });
  const paceText = `${measured !== null ? 'ton rythme' : 'rythme estimé'} : ${fmtPace(pace)}`;
  if (plan.goal > 0 && plan.remaining === 0) return 'Objectif déjà atteint.';
  if (form.rhythm === 'date' && form.deadline && plan.todayTarget !== null) {
    const days = diffDays(today, form.deadline) + 1;
    if (days < 1) return 'Choisis une date à venir.';
    return `≈ ${app.num(plan.todayTarget)} par jour pendant ${plural(days, 'jour', 'jours')}, environ ${fmtDuration(plan.todayTarget / pace)} par jour (${paceText}).`;
  }
  if (form.rhythm === 'daily' && form.daily > 0) {
    const end = plan.finishDate ? `, fin ${fmtDay(plan.finishDate, today)}` : '';
    return `${app.num(form.daily)} par jour : environ ${fmtDuration(form.daily / pace)} par jour${end} (${paceText}).`;
  }
  return `À ton rythme : il faut environ ${fmtDuration(plan.remaining / pace)} de dhikr au total (${paceText}).`;
}

function planControls(app: TasbihApp, form: PlanForm, refresh: () => void, updateHint: () => void, minutesHelper: { ar: string; tr: string; total: number; measured: number | null } | null): HTMLElement[] {
  const today = todayOf(app);
  const goalIsCustom = form.goal > 0 && !GOAL_CHOICES.includes(form.goal);
  const goalChoices: Choice<number | 'other'>[] = [
    ...GOAL_CHOICES.map((g) => ({ value: g as number | 'other', label: app.num(g) })),
    { value: 'other', label: 'Autre' },
    { value: 0, label: 'Aucun' },
  ];
  const out: HTMLElement[] = [];
  out.push(
    field(
      'Objectif',
      chips('Objectif', goalChoices, goalIsCustom ? 'other' : form.goal, (v) => {
        form.goal = v === 'other' ? (goalIsCustom ? form.goal : 500) : v;
        if (form.goal === 0 && form.rhythm === 'date') form.rhythm = 'free';
        refresh();
      }),
    ),
  );
  if (goalIsCustom || (form.goal > 0 && !GOAL_CHOICES.includes(form.goal))) {
    out.push(field('Nombre visé', numberInput(form.goal, (v) => ((form.goal = v), updateHint()), { id: 'goal-custom', placeholder: 'ex. 5000' })));
  }
  const rhythms: Choice<Rhythm>[] = form.goal > 0
    ? [
        { value: 'free', label: 'À mon rythme' },
        { value: 'date', label: 'Finir avant une date' },
        { value: 'daily', label: 'Un nombre par jour' },
      ]
    : [
        { value: 'free', label: 'Libre' },
        { value: 'daily', label: 'Un nombre par jour' },
      ];
  out.push(
    field(
      'Rythme',
      chips('Rythme', rhythms, form.rhythm, (v) => {
        form.rhythm = v;
        if (v === 'date' && !form.deadline) form.deadline = addDays(today, 69);
        if (v === 'daily' && form.daily <= 0) form.daily = 1000;
        refresh();
      }),
    ),
  );
  if (form.rhythm === 'date') {
    const quick: Choice<number>[] = [30, 40, 70, 100].map((d) => ({ value: d, label: `${d} jours` }));
    const current = form.deadline ? diffDays(today, form.deadline) + 1 : 0;
    out.push(
      chips('Durée', quick, current, (d) => {
        form.deadline = addDays(today, d - 1);
        refresh();
      }),
    );
    out.push(
      field(
        'Date de fin (incluse)',
        h('input', {
          class: 'input',
          type: 'date',
          id: 'deadline',
          min: today,
          value: form.deadline ?? '',
          onChange: (e: Event) => {
            const v = (e.target as HTMLInputElement).value;
            form.deadline = isDayKey(v) ? v : null;
            refresh();
          },
        }),
      ),
    );
    if (minutesHelper && form.goal > 0) {
      const pace = minutesHelper.measured ?? estimatedPace(minutesHelper.ar, minutesHelper.tr);
      const remaining = Math.max(0, form.goal - minutesHelper.total);
      const result = h('span', { class: 'helper-result' });
      let minutes = 30;
      const apply = h('button', { type: 'button', class: 'btn ghost small', onClick: () => {
        const days = daysForMinutes(remaining, pace, minutes);
        if (Number.isFinite(days) && days > 0) {
          form.deadline = addDays(today, days - 1);
          refresh();
        }
      } }, 'Utiliser cette date');
      const update = () => {
        const days = daysForMinutes(remaining, pace, minutes);
        result.textContent = Number.isFinite(days) && minutes > 0 ? `→ ${plural(days, 'jour', 'jours')}, fin ${fmtDay(addDays(today, Math.max(0, days - 1)), today)}` : '';
        apply.disabled = !(Number.isFinite(days) && days > 0);
      };
      update();
      out.push(
        h('div', { class: 'helper' },
          h('span', { class: 'helper-label' }, 'Assistant : avec'),
          numberInput(minutes, (v) => ((minutes = v), update()), { id: 'minutes-per-day', max: 1440 }),
          h('span', { class: 'helper-label' }, 'min par jour'),
          result,
          apply,
        ),
      );
    }
  }
  if (form.rhythm === 'daily') {
    out.push(field('Nombre par jour', numberInput(form.daily, (v) => ((form.daily = v), updateHint()), { id: 'daily', placeholder: 'ex. 1000' })));
  }
  return out;
}

function formToPatch(form: PlanForm): Pick<DhikrInput, 'goal' | 'deadline' | 'daily'> {
  return {
    goal: form.goal,
    deadline: form.goal > 0 && form.rhythm === 'date' ? form.deadline : null,
    daily: form.rhythm === 'daily' ? form.daily : 0,
  };
}

function formFromDef(def: DhikrDef | null): PlanForm {
  if (!def) return { goal: 0, rhythm: 'free', deadline: null, daily: 0 };
  return {
    goal: def.goal,
    rhythm: def.deadline && def.goal > 0 ? 'date' : def.daily > 0 ? 'daily' : 'free',
    deadline: def.deadline,
    daily: def.daily,
  };
}

// ---------------------------------------------------------------------------
// Welcome
// ---------------------------------------------------------------------------

export function openWelcome(app: TasbihApp): void {
  const today = todayOf(app);
  let preset: Preset = PRESETS.find((p) => p.key === 'subhanallah') ?? PRESETS[0]!;
  const form: PlanForm = { goal: 70_000, rhythm: 'date', deadline: addDays(today, 69), daily: 0 };
  app.sheet.open({
    key: 'welcome',
    title: 'Bienvenue',
    onClose: () => app.finishWelcome({ ...preset, ...formToPatch(form) }, preset.key),
    render(body) {
      const refresh = () => app.sheet.refresh('welcome');
      const hint = h('p', { class: 'plan-hint', id: 'plan-hint' });
      const updateHint = () => (hint.textContent = frenchSpacing(planHint(app, form, preset.ar, preset.tr, 0, null)));
      updateHint();
      add(body, 
        h('p', { class: 'lead' }, 'Choisis ton dhikr et ton objectif. Istighfar, takbir et taḥmīd seront aussi prêts dans « Mes dhikr ». Tout reste sur ton appareil, sans compte ni publicité.'),
        section(
          'Ton dhikr',
          h(
            'div',
            { class: 'preset-list', role: 'radiogroup', 'aria-label': 'Dhikr' },
            PRESETS.map((p) =>
              h(
                'button',
                { type: 'button', class: 'preset', role: 'radio', 'aria-checked': String(p.key === preset.key), onClick: () => ((preset = p), refresh()) },
                arText(p.ar, 'preset-ar'),
                h('span', { class: 'preset-tr' }, p.tr),
                h('span', { class: 'preset-fr' }, p.fr),
              ),
            ),
          ),
        ),
        section('Ton objectif', ...planControls(app, form, refresh, updateHint, { ar: preset.ar, tr: preset.tr, total: 0, measured: null }), hint),
        h(
          'div',
          { class: 'actions' },
          button('Commencer', () => {
            app.finishWelcome({ ...preset, ...formToPatch(form) }, preset.key);
            app.sheet.close();
          }, { variant: 'primary', id: 'start-btn' }),
        ),
        h(
          'p',
          { class: 'small center' },
          'Déjà utilisé sur un autre appareil ? ',
          h('button', { type: 'button', class: 'link', onClick: () => openBackup(app, true) }, 'Importer'),
          app.canUseGist() || app.target === 'artifact' ? ' · ' : '',
          app.canUseGist() || app.target === 'artifact' ? h('button', { type: 'button', class: 'link', onClick: () => openSync(app, true) }, 'Synchroniser') : null,
        ),
      );
    },
  });
}

// ---------------------------------------------------------------------------
// Dhikr list and editor
// ---------------------------------------------------------------------------

export function openDhikrList(app: TasbihApp): void {
  app.sheet.open({
    key: 'dhikrs',
    title: 'Mes dhikr',
    render(body) {
      const active = app.activeDhikr();
      const list = h('div', { class: 'dhikr-list' });
      for (const def of app.dhikrs()) {
        const total = app.totalOf(def.id);
        const ratio = def.goal > 0 ? Math.min(1, total / def.goal) : null;
        list.append(
          h(
            'div',
            { class: `dhikr-item${active?.id === def.id ? ' is-active' : ''}` },
            h(
              'button',
              {
                type: 'button',
                class: 'dhikr-main',
                'aria-current': active?.id === def.id ? 'true' : undefined,
                onClick: () => {
                  app.select(def.id);
                  app.sheet.close();
                },
              },
              def.ar ? arText(def.ar, 'dhikr-ar') : null,
              h('span', { class: 'dhikr-tr' }, def.tr || def.fr || 'Dhikr'),
              h(
                'span',
                { class: 'dhikr-meta' },
                h('b', null, app.num(total)),
                def.goal > 0 ? ` / ${app.num(def.goal)} · ${fmtPercent(ratio ?? 0)}` : '',
              ),
              ratio !== null ? h('span', { class: 'mini-bar' }, h('span', { style: { transform: `scaleX(${ratio})` } })) : null,
            ),
            h('button', { type: 'button', class: 'icon-btn', 'aria-label': `Modifier ${def.tr || 'ce dhikr'}`, onClick: () => openEditor(app, def, true) }, icon('edit', 20)),
          ),
        );
      }
      add(
        body,
        section('Séries', h('div', { class: 'series-list' }, SERIES.map((sd) => seriesItem(app, sd)))),
        section('Dhikr', list),
        h('div', { class: 'actions' }, button('Ajouter un dhikr', () => openEditor(app, null, true), { icon: 'plus', variant: 'primary', id: 'add-dhikr' })),
      );
    },
  });
}

/** « 33 Subḥāna-llāh · 33 Al-ḥamdu li-llāh · … » (a long formula is cut at its first comma). */
function seriesParts(sd: SeriesDef): string {
  return sd.steps
    .map((st) => {
      const tr = PRESETS.find((p) => p.key === st.preset)?.tr ?? '';
      const cut = tr.indexOf(',');
      return `${st.count} ${cut > 0 ? `${tr.slice(0, cut)}…` : tr}`;
    })
    .join(' · ');
}

/** A series in « Mes dhikr »: start it; the one in progress says its step, restarts or stops. */
function seriesItem(app: TasbihApp, sd: SeriesDef): HTMLElement {
  const run = app.seriesRun();
  const running = run?.key === sd.key ? run : null;
  const start = () => {
    app.startSeries(sd.key);
    app.sheet.close();
  };
  return h(
    'div',
    { class: `series-item${running ? ' is-running' : ''}` },
    h(
      'div',
      { class: 'series-text' },
      h('span', { class: 'series-name' }, sd.name),
      h('span', { class: 'series-parts' }, running ? `En cours · étape ${running.step + 1} sur ${sd.steps.length}` : seriesParts(sd)),
    ),
    running
      ? h(
          'div',
          { class: 'series-actions' },
          named(button('Recommencer', start, { id: `series-${sd.key}`, variant: 'ghost' }), `Recommencer la série ${sd.name}`),
          named(button('Arrêter', () => app.stopSeries(), { id: 'series-stop', variant: 'ghost' }), `Arrêter la série ${sd.name}`),
        )
      : named(button('Commencer', start, { id: `series-${sd.key}`, variant: 'primary' }), `Commencer la série ${sd.name}`),
  );
}

/** The same visible word on several buttons: each gets its full name for screen readers. */
function named(el: HTMLButtonElement, label: string): HTMLButtonElement {
  el.setAttribute('aria-label', label);
  return el;
}

export function openEditor(app: TasbihApp, def: DhikrDef | null, push: boolean): void {
  const text = { ar: def?.ar ?? '', tr: def?.tr ?? '', fr: def?.fr ?? '' };
  let cycle = def?.cycle ?? 33;
  const form = formFromDef(def);
  let fixing = false;
  let fixValue = 0;
  app.sheet.open(
    {
      key: 'editor',
      title: def ? 'Modifier le dhikr' : 'Nouveau dhikr',
      render(body) {
        const refresh = () => app.sheet.refresh('editor');
        const total = def ? app.totalOf(def.id) : 0;
        const measured = def && app.activeDhikr()?.id === def.id ? app.progressModel() : null;
        const measuredPace = measured?.paceMeasured ? measured.pace : null;
        const hint = h('p', { class: 'plan-hint', id: 'plan-hint' });
        const doneToday = def ? app.todayCount(def.id) : 0;
        const updateHint = () => (hint.textContent = frenchSpacing(planHint(app, form, text.ar, text.tr, total, measuredPace, doneToday)));
        updateHint();

        if (!def) {
          add(body, 
            section(
              'Choisir un modèle',
              h(
                'div',
                { class: 'preset-grid' },
                PRESETS.map((p) => {
                  // Already in « Mes dhikr » (like the defaults): choosing it again would split
                  // the count in two; it is selected instead.
                  const existing = app.dhikrs().find((d) => sameDhikr(d, p));
                  return h(
                    'button',
                    {
                      type: 'button',
                      class: `preset small${existing ? ' is-present' : ''}`,
                      'aria-pressed': existing ? undefined : String(text.ar === p.ar),
                      onClick: () => {
                        if (existing) {
                          app.select(existing.id);
                          app.sheet.close();
                          app.toast(`${existing.tr || p.tr} est déjà dans ta liste : le voici.`);
                          return;
                        }
                        text.ar = p.ar;
                        text.tr = p.tr;
                        text.fr = p.fr;
                        cycle = p.cycle;
                        refresh();
                      },
                    },
                    arText(p.ar, 'preset-ar'),
                    h('span', { class: 'preset-tr' }, p.tr),
                    existing ? h('span', { class: 'preset-note' }, 'Déjà dans ta liste') : null,
                  );
                }),
              ),
            ),
          );
        }

        const cycleIsCustom = cycle > 0 && !CYCLE_CHOICES.includes(cycle);
        add(body, 
          section(
            def ? null : 'Ou écrire le tien',
            field('Texte arabe', h('textarea', { class: 'input ar-input', id: 'f-ar', lang: 'ar', dir: 'rtl', rows: 2, value: text.ar, onInput: (e: Event) => ((text.ar = (e.target as HTMLTextAreaElement).value), updateHint()) })),
            field('Translittération', h('input', { class: 'input', id: 'f-tr', type: 'text', value: text.tr, autocomplete: 'off', onInput: (e: Event) => (text.tr = (e.target as HTMLInputElement).value) })),
            field('Sens', h('input', { class: 'input', id: 'f-fr', type: 'text', value: text.fr, autocomplete: 'off', onInput: (e: Event) => (text.fr = (e.target as HTMLInputElement).value) })),
            field(
              'Perles par tour',
              chips(
                'Perles par tour',
                [...CYCLE_CHOICES.map((c) => ({ value: c as number | 'other', label: String(c) })), { value: 'other', label: 'Autre' }, { value: 0, label: 'Aucun' }],
                cycleIsCustom ? 'other' : cycle,
                (v) => {
                  cycle = v === 'other' ? (cycleIsCustom ? cycle : 11) : v;
                  refresh();
                },
              ),
            ),
            cycleIsCustom ? field('Nombre de perles', numberInput(cycle, (v) => (cycle = Math.min(1000, v)), { id: 'cycle-custom', max: 1000 })) : null,
          ),
          section('Objectif et rythme', ...planControls(app, form, refresh, updateHint, { ar: text.ar, tr: text.tr, total, measured: measuredPace }), hint),
          h(
            'div',
            { class: 'actions' },
            button(def ? 'Enregistrer' : 'Créer', () => {
              if (!text.ar.trim() && !text.tr.trim()) {
                app.toast('Écris au moins le texte arabe ou la translittération.');
                return;
              }
              if (form.rhythm === 'date' && form.goal > 0 && (!form.deadline || diffDays(todayOf(app), form.deadline) < 0)) {
                app.toast('Choisis une date de fin à venir.');
                return;
              }
              const patch: Partial<DhikrInput> = { ...text, cycle, ...formToPatch(form) };
              if (def) app.updateDhikr(def.id, patch);
              else app.createDhikr(patch, PRESETS.find((p) => p.ar === text.ar.trim() && p.tr === text.tr.trim())?.key ?? null);
              app.toast(def ? 'Modifications enregistrées.' : 'Dhikr ajouté.');
              app.sheet.close();
            }, { variant: 'primary', id: 'save-dhikr' }),
          ),
        );

        if (def) {
          const fixRow = fixing
            ? h(
                'div',
                { class: 'inline-form' },
                numberInput(fixValue, (v) => (fixValue = v), { id: 'fix-total' }),
                button('Valider', () => {
                  app.setTotal(def.id, fixValue);
                  fixing = false;
                  app.toast(`Total corrigé : ${app.num(fixValue)}`);
                  refresh();
                }, { variant: 'primary' }),
                button('Annuler', () => ((fixing = false), refresh()), { variant: 'ghost' }),
              )
            : button('Corriger le total', () => {
                fixing = true;
                fixValue = total;
                refresh();
              }, { icon: 'edit', variant: 'ghost', id: 'fix-total-btn' });
          add(body, 
            section(
              'Total',
              h('p', { class: 'muted' }, `Total actuel : ${app.num(total)}. Si tu as déjà compté ailleurs (tasbih en perles…), corrige-le ici.`),
              fixRow,
            ),
            section(
              'Zone sensible',
              h(
                'div',
                { class: 'danger-zone' },
                button('Recommencer à zéro', () =>
                  openConfirm(app, {
                    title: 'Recommencer à zéro ?',
                    message: `Le compteur repart de 0 sur tous tes appareils. L’ancien total (${app.num(total)}) reste dans l’historique.`,
                    confirm: 'Recommencer',
                    onConfirm: () => app.resetDhikr(def.id),
                  }), { icon: 'reset', variant: 'danger', id: 'reset-btn' }),
                button('Supprimer ce dhikr', () =>
                  openConfirm(app, {
                    title: 'Supprimer ce dhikr ?',
                    message: 'Il disparaît de la liste et des statistiques, sur tous tes appareils.',
                    confirm: 'Supprimer',
                    onConfirm: () => app.deleteDhikr(def.id),
                  }), { icon: 'trash', variant: 'danger', id: 'delete-btn' }),
              ),
            ),
          );
        }
      },
    },
    push,
  );
}

export function openConfirm(app: TasbihApp, opts: { title: string; message: string; confirm: string; onConfirm: () => void }): void {
  app.sheet.open(
    {
      key: 'confirm',
      title: opts.title,
      render(body) {
        add(body, 
          h('p', { class: 'lead' }, opts.message),
          h(
            'div',
            { class: 'actions two' },
            button('Annuler', () => app.sheet.back(), { variant: 'ghost' }),
            button(opts.confirm, () => {
              opts.onConfirm();
              app.sheet.close();
            }, { variant: 'danger', id: 'confirm-btn' }),
          ),
        );
      },
    },
    true,
  );
}

// ---------------------------------------------------------------------------
// Progress
// ---------------------------------------------------------------------------

export function openProgress(app: TasbihApp): void {
  app.sheet.open({
    key: 'progress',
    title: 'Progrès',
    render(body) {
      const model = app.progressModel();
      if (!model) {
        add(body, h('p', { class: 'lead' }, 'Choisis d’abord un dhikr.'));
        return;
      }
      renderProgress(body, app, model, false);
    },
  });
}

const INSIGHT_ICONS: Record<string, IconName> = { goal: 'target', today: 'check', forecast: 'chart', pace: 'info', streak: 'refresh', moment: 'moon' };

export function renderProgress(container: HTMLElement, app: TasbihApp, m: ProgressModel, compact: boolean): void {
  const p = m.plan;
  const n = (v: number) => app.num(v);
  const parts: Child[] = [];

  if (compact) {
    parts.push(
      h('div', { class: 'side-head' },
        m.def.ar ? arText(m.def.ar, 'side-ar') : null,
        h('span', { class: 'side-tr' }, m.def.tr),
      ),
    );
  }

  // Goal
  if (m.def.goal > 0) {
    parts.push(
      h(
        'div',
        { class: 'hero' },
        h('div', { class: 'hero-top' }, h('span', { class: 'hero-num' }, n(m.total)), h('span', { class: 'hero-goal' }, ` / ${n(m.def.goal)}`)),
        h('div', { class: 'goal-bar big' }, h('span', { class: 'goal-fill', style: { transform: `scaleX(${p.ratio})` } })),
        h('div', { class: 'hero-sub' }, h('span', null, fmtPercent(p.ratio)), h('span', null, p.reached ? 'Objectif atteint' : `reste ${n(p.remaining)}`)),
      ),
    );
  } else {
    parts.push(h('div', { class: 'hero' }, h('div', { class: 'hero-top' }, h('span', { class: 'hero-num' }, n(m.total)), h('span', { class: 'hero-goal' }, ' au total'))));
  }

  // Key figures
  const figures: HTMLElement[] = [];
  figures.push(stat(n(p.todayDone), p.todayTarget !== null && !p.reached ? `aujourd’hui sur ${n(p.todayTarget)}` : 'aujourd’hui'));
  if (p.finishDate && !p.reached && m.def.goal > 0) figures.push(stat(fmtShortDay(p.finishDate), p.mode === 'deadline' ? 'date de fin' : 'fin prévue'));
  else if (p.forecastDate) figures.push(stat(fmtShortDay(p.forecastDate), 'fin à ta moyenne'));
  figures.push(stat(fmtPace(m.pace), m.paceMeasured ? 'ton rythme' : 'rythme estimé'));
  figures.push(stat(String(m.streak.current), m.streak.current > 1 ? 'jours d’affilée' : 'jour d’affilée'));
  parts.push(h('div', { class: 'stats-grid' }, figures));

  // Assistant
  if (m.insights.length) {
    parts.push(
      section(
        'Assistant',
        h('ul', { class: 'insights' }, m.insights.map((i) => h('li', { class: `insight is-${i.kind}` }, icon(INSIGHT_ICONS[i.kind] ?? 'info', 18), h('span', null, i.text)))),
      ),
    );
  }

  // Last 7 days
  const week = lastDays(m.days, m.today, 7);
  const max = Math.max(1, ...week.map((d) => d.n), p.todayTarget ?? 0);
  parts.push(
    section(
      '7 derniers jours',
      h(
        'div',
        { class: 'week' },
        week.map((d) =>
          h(
            'div',
            { class: `week-col${d.day === m.today ? ' is-today' : ''}`, title: `${fmtDay(d.day, m.today)} : ${n(d.n)}` },
            h('span', { class: 'week-val' }, d.n > 0 ? compactNumber(d.n) : ''),
            h('span', { class: 'week-bar' }, h('span', { style: { transform: `scaleY(${d.n / max})` } })),
            h('span', { class: 'week-day' }, fmtWeekdayLetter(d.day)),
          ),
        ),
      ),
      p.todayTarget !== null && !p.reached ? h('p', { class: 'small muted' }, `Part du jour : ${n(p.todayTarget)}.`) : null,
    ),
  );

  // Regularity heatmap (all dhikr)
  const weeks = compact ? 12 : 18;
  const cols = heatmap(m.allDays, m.today, weeks);
  parts.push(
    section(
      'Régularité',
      h(
        'div',
        { class: 'heat-wrap' },
        h('div', { class: 'heat-days', 'aria-hidden': 'true' }, ['L', '', 'M', '', 'V', '', 'D'].map((l) => h('span', null, l))),
        h(
          'div',
          { class: 'heat', style: { gridTemplateColumns: `repeat(${weeks}, 1fr)` }, role: 'img', 'aria-label': `Activité des ${weeks} dernières semaines` },
          cols.flatMap((col) => col.map((c) => h('span', { class: 'heat-cell', dataset: { level: String(c.level) }, title: c.level >= 0 ? `${fmtShortDay(c.day)} : ${n(c.n)}` : '' }))),
        ),
      ),
      h('p', { class: 'small muted' }, `D’affilée : ${plural(m.streak.current, 'jour', 'jours')} · record : ${plural(m.streak.best, 'jour', 'jours')} · tous dhikr confondus.`),
    ),
  );

  if (!compact) {
    // Time and pace
    parts.push(
      section(
        'Temps et rythme',
        h(
          'div',
          { class: 'stats-grid' },
          stat(fmtDurationShort(m.summary.activeMs / 60_000), 'temps de dhikr mesuré'),
          stat(String(m.summary.activeDays), m.summary.activeDays > 1 ? 'jours actifs' : 'jour actif'),
          m.summary.best ? stat(n(m.summary.best.n), `meilleur jour (${fmtShortDay(m.summary.best.day)})`) : null,
          p.minutesLeft !== null && !p.reached ? stat(fmtDurationShort(p.minutesLeft), 'restant à ce rythme') : null,
        ),
        h('p', { class: 'small muted' }, 'Le temps compte seulement les intervalles de moins de 15 s entre deux tasbih (les pauses sont exclues).'),
      ),
    );

    // Moment of the day
    const hoursMax = Math.max(1, ...m.hours);
    const best = bestHours(m.hours);
    parts.push(
      section(
        'Moment de la journée',
        h(
          'div',
          { class: 'hours', role: 'img', 'aria-label': best ? `Plus actif entre ${best.from} h et ${best.to} h` : 'Répartition par heure' },
          m.hours.map((v, hr) => h('span', { class: 'hour', title: `${hr} h : ${n(v)}` }, h('span', { style: { transform: `scaleY(${v / hoursMax})` } }))),
        ),
        h('div', { class: 'hours-axis', 'aria-hidden': 'true' }, ['0 h', '6 h', '12 h', '18 h', '24 h'].map((t) => h('span', null, t))),
        best ? h('p', { class: 'small muted' }, `Ton créneau le plus fréquent : ${fmtHourRange(best.from, best.to)}.`) : null,
      ),
    );

    if (m.devices.length > 1 || m.correction !== 0) {
      parts.push(
        section(
          'Par appareil',
          h(
            'ul',
            { class: 'devices' },
            m.devices.map((d) => h('li', null, h('span', null, d.label), h('b', null, n(d.total)))),
            m.correction !== 0 ? h('li', { class: 'correction' }, h('span', null, 'Correction du total'), h('b', null, `${m.correction > 0 ? '+' : '−'}${n(Math.abs(m.correction))}`)) : null,
          ),
        ),
      );
    }

    if (m.past.length) {
      parts.push(
        section(
          'Cycles précédents',
          h(
            'ul',
            { class: 'devices' },
            m.past.map((c) => h('li', null, h('span', null, `Jusqu’au ${fmtDay(dayKeyOf(c.endedAt), m.today)}`), h('b', null, c.goal > 0 ? `${n(c.total)} / ${n(c.goal)}` : n(c.total)))),
          ),
        ),
      );
    }

    parts.push(h('div', { class: 'actions' }, button('Modifier l’objectif', () => openEditor(app, m.def, true), { icon: 'target', variant: 'ghost', id: 'edit-goal' })));
  }

  container.replaceChildren(...parts.filter((x): x is HTMLElement => x instanceof HTMLElement));
}

function compactNumber(v: number): string {
  if (v >= 10_000) return `${Math.round(v / 1000)}k`;
  if (v >= 1000) return `${(v / 1000).toFixed(1).replace('.', ',').replace(',0', '')}k`;
  return String(v);
}

// ---------------------------------------------------------------------------
// Celebration
// ---------------------------------------------------------------------------

/** `model`: the dhikr that reached its goal (taken at that tasbih: a series may have moved on). */
export function openCelebration(app: TasbihApp, model: ProgressModel | null = app.progressModel()): void {
  const m = model;
  if (!m) return;
  app.sheet.open({
    key: 'celebration',
    title: 'Objectif atteint',
    render(body) {
      add(body, 
        h('div', { class: 'celebrate' }, arText('ٱلْحَمْدُ لِلَّهِ', 'celebrate-ar'), h('p', { class: 'celebrate-num' }, app.num(m.total)), h('p', { class: 'lead center' }, 'Qu’Allah l’accepte de toi.')),
        h(
          'div',
          { class: 'stats-grid' },
          stat(String(m.summary.activeDays), 'jours actifs'),
          stat(fmtDurationShort(m.summary.activeMs / 60_000), 'de dhikr mesuré'),
          stat(fmtPace(m.pace), 'rythme moyen'),
        ),
        h(
          'div',
          { class: 'actions' },
          button('Continuer à compter', () => app.sheet.close(), { variant: 'primary' }),
          button('Nouvel objectif', () => openEditor(app, m.def, true), { variant: 'ghost', icon: 'target' }),
        ),
      );
    },
  });
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export function openSettings(app: TasbihApp): void {
  app.sheet.open({
    key: 'settings',
    title: 'Réglages',
    render(body) {
      const st = app.settings;
      const set = (patch: Partial<Settings>) => app.updateSettings(patch);
      const hapticDesc =
        app.haptics.mode === 'vibrate'
          ? 'Une courte vibration à chaque tasbih, plus marquée à chaque tour.'
          : app.haptics.mode === 'ios-switch'
            ? 'iPhone : Safari ne donne pas d’accès officiel au vibreur. L’app utilise la vibration du système quand ta version d’iOS l’autorise ; sinon, active le son.'
            : 'Pas de vibreur sur cet appareil.';
      add(body, 
        section(
          'Retour à chaque tasbih',
          toggle('Vibration', hapticDesc, st.haptics && app.haptics.mode !== 'none', (v) => set({ haptics: v }), { disabled: app.haptics.mode === 'none', id: 's-haptics' }),
          toggle('Son des perles', 'Un clic discret (suit le mode silencieux de l’iPhone). Pratique avec des écouteurs.', st.sound, (v) => {
            set({ sound: v });
            if (v) {
              app.sounds.unlock();
              setTimeout(() => app.sounds.tick(), 60);
            }
          }, { id: 's-sound' }),
          st.sound
            ? field(
                'Volume',
                h('input', { type: 'range', class: 'range', min: 0.1, max: 1, step: 0.05, value: st.volume, id: 's-volume', onChange: (e: Event) => {
                  set({ volume: Number((e.target as HTMLInputElement).value) });
                  app.sounds.tick();
                } }),
              )
            : null,
          toggle('Signal à chaque tour et tous les 1 000', 'Vibration ou son plus marqués, et l’anneau qui pulse.', st.milestones, (v) => set({ milestones: v }), { id: 's-milestones' }),
        ),
        section(
          'Écran',
          toggle(
            'Garder l’écran allumé',
            app.awake.supported ? 'Pendant le tasbih seulement ; il se remet en veille après 3 min sans toucher.' : 'Non disponible ici (sur iPhone : iOS 18.4 ou plus récent, app installée).',
            st.keepAwake && app.awake.supported,
            (v) => set({ keepAwake: v }),
            { disabled: !app.awake.supported, id: 's-awake' },
          ),
          field(
            'Thème',
            chips('Thème', [
              { value: 'auto', label: 'Auto' },
              { value: 'dark', label: 'Sombre' },
              { value: 'light', label: 'Clair' },
            ], st.theme, (v) => set({ theme: v as Settings['theme'] })),
            'Le thème sombre est noir pur : l’écran OLED de l’iPhone consomme presque rien.',
          ),
          field('Chiffres', chips('Chiffres', [
            { value: 'latin', label: '123' },
            { value: 'arabic', label: '١٢٣' },
          ], st.digits, (v) => set({ digits: v as Settings['digits'] }))),
          toggle('Mode concentration', 'Écran noir avec le seul compteur, pour compter sans distraction. Touche F sur PC.', st.focus, (v) => set({ focus: v }), { id: 's-focus' }),
        ),
        section(
          'Comptage',
          field(
            'Ignorer les doubles touches',
            chips('Ignorer les doubles touches', GUARD_CHOICES.map((g) => ({ value: g, label: g === 0 ? 'Non' : `${g} ms` })), st.guardMs, (v) => set({ guardMs: v })),
            'Deux touches plus rapprochées que ce délai comptent pour une (doigt qui rebondit).',
          ),
          field(
            'La journée commence à',
            chips('La journée commence à', DAY_START_CHOICES.map((d) => ({ value: d, label: d === 0 ? 'Minuit' : `${d} h` })), st.dayStartHour, (v) => set({ dayStartHour: v })),
            'Pour que le dhikr de la nuit compte pour la veille dans les objectifs du jour.',
          ),
        ),
        section(
          'Synchronisation et sauvegarde',
          h(
            'div',
            { class: 'nav-list' },
            navRow('cloud', 'Synchroniser mes appareils', syncSummary(app), () => openSync(app, true), 'open-sync'),
            navRow('download', 'Sauvegarde', storageSummary(app), () => openBackup(app, true), 'open-backup'),
            app.target === 'pwa' && !app.isInstalled()
              ? app.canInstallNow()
                ? navRow('download', 'Installer l’application', 'En un appui : icône sur l’écran d’accueil, plein écran, hors ligne.', () => void app.installNow(), 'install-now')
                : navRow('share', 'Installer l’application', 'Sur l’écran d’accueil (iPhone, Android), ou comme application sur PC.', () => openInstall(app), 'open-install')
              : null,
          ),
          app.desktopInstall
            ? button(app.desktopInstall.state === 'installed' ? 'Ouvrir l’application de bureau' : 'Installer comme application de bureau', () => {
                if (app.desktopInstall?.state === 'installed') app.desktopInstall.open?.();
                else app.desktopInstall?.request();
              }, { icon: 'download', variant: 'ghost' })
            : null,
        ),
        matchMedia('(pointer: fine)').matches
          ? section(
              'Raccourcis clavier',
              h(
                'dl',
                { class: 'keys' },
                ...[
                  ['Espace, Entrée, ↑, +', 'compter'],
                  ['Retour arrière, ↓, −, Ctrl+Z', 'annuler'],
                  ['F', 'mode concentration'],
                  ['N', 'remettre le compteur à 0 (le total continue)'],
                  ['1 … 9', 'choisir le dhikr n° 1 à 9 de la liste'],
                  ['P', 'progrès'],
                  ['D', 'mes dhikr'],
                ].flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)]),
              ),
              h('p', { class: 'small muted' }, 'Une pédale USB ou une télécommande de présentation qui envoie Espace ou → compte aussi.'),
            )
          : null,
        section(
          'Partager',
          h('p', { class: 'small muted' }, 'Envoie le lien de Tasbih à tes proches. Chacun a ses propres compteurs : rien des tiens n’est partagé.'),
          button('Partager Tasbih', () => {
            void app.shareApp().then((result) => {
              if (result === 'copied') app.toast('Lien copié : colle-le dans un message.');
              else if (result === 'failed') app.toast(`Le lien : ${app.shareUrl()}`, 6000);
            });
          }, { icon: 'share', variant: 'ghost', id: 'share-app' }),
          h('p', { class: 'small share-url', id: 'share-url' }, app.shareUrl()),
        ),
        section(
          'À propos',
          h('p', { class: 'small', id: 'app-version' }, versionLabel(BUILD)),
          h('p', { class: 'small muted' }, 'Tasbih fonctionne hors ligne. Aucune donnée ne quitte l’appareil, sauf si tu actives la synchronisation. Police arabe : Amiri (licence SIL OFL 1.1).'),
          app.updateReady ? button('Passer à la nouvelle version maintenant', () => app.applyUpdate(), { icon: 'refresh', variant: 'ghost', id: 'apply-update' }) : null,
        ),
      );
    },
  });
}

function navRow(iconName: IconName, label: string, desc: string, onClick: () => void, id: string): HTMLElement {
  return h(
    'button',
    { type: 'button', class: 'nav-row', id, onClick },
    icon(iconName, 22),
    h('span', { class: 'row-text' }, h('span', { class: 'row-label' }, label), h('span', { class: 'row-desc' }, desc)),
    h('span', { class: 'nav-chevron' }, icon('chevron', 18)),
  );
}

function syncSummary(app: TasbihApp): string {
  const st = app.syncStatus;
  if (st.phase === 'off') return app.target === 'artifact' ? st.message || 'Automatique avec ton compte Claude.' : 'Désactivée. Un même total sur tous tes appareils.';
  const when = st.lastSync ? ` · ${timeAgo(st.lastSync)}` : '';
  return `${st.message}${when}`;
}

function storageSummary(app: TasbihApp): string {
  if (!app.store.persistent) return 'Attention : ce navigateur ne garde pas les données. Copie un code avant de fermer.';
  if (app.store.lastWriteError) return `Erreur d’écriture (${app.store.lastWriteError}). Exporte une sauvegarde.`;
  const exportAt = app.store.loadMeta().exportAt;
  return exportAt ? `Dernier export : ${timeAgo(exportAt)}.` : 'Exporter ou importer, copier un code de transfert.';
}

function timeAgo(at: number): string {
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (s < 60) return 'à l’instant';
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  if (s < 86_400) return `il y a ${Math.round(s / 3600)} h`;
  return `il y a ${plural(Math.round(s / 86_400), 'jour', 'jours')}`;
}

// ---------------------------------------------------------------------------
// Backup and transfer
// ---------------------------------------------------------------------------

export function openBackup(app: TasbihApp, push: boolean): void {
  let message = '';
  app.sheet.open(
    {
      key: 'backup',
      title: 'Sauvegarde',
      render(body) {
        const refresh = () => app.sheet.refresh('backup');
        const say = (m: string) => {
          message = m;
          refresh();
        };
        const fileInput = h('input', {
          type: 'file',
          accept: 'application/json,.json,.txt',
          class: 'sr-only',
          id: 'import-file',
          onChange: async (e: Event) => {
            const file = (e.target as HTMLInputElement).files?.[0];
            if (!file) return;
            const result = await app.importText(await file.text());
            say(result.message);
          },
        });
        const paste = h('textarea', { class: 'input code', id: 'paste-code', rows: 3, placeholder: 'Colle ici un code TASBIH… ou le contenu d’une sauvegarde', spellcheck: false });
        add(body, 
          h('p', { class: 'lead' }, 'Importer ne remplace jamais rien : les compteurs sont fusionnés, sans doublon. Tu peux importer deux fois la même sauvegarde sans risque.'),
          section(
            'Fichier',
            h(
              'div',
              { class: 'btn-row' },
              app.canDownload() ? button('Exporter une sauvegarde', async () => say(await app.exportBackup()), { icon: 'download', variant: 'ghost', id: 'export-btn' }) : null,
              h('label', { class: 'btn ghost', for: 'import-file' }, icon('upload', 20), h('span', null, 'Importer un fichier')),
              fileInput,
            ),
            app.canDownload() ? h('p', { class: 'small muted' }, 'Sur iPhone, « Exporter » ouvre le menu Partager : choisis « Enregistrer dans Fichiers » (iCloud Drive).') : null,
          ),
          section(
            'Code de transfert',
            h('p', { class: 'small muted' }, 'Pour passer tes compteurs d’un appareil à l’autre sans compte : copie le code, envoie-le-toi (Notes, mail…), puis colle-le sur l’autre appareil.'),
            h(
              'div',
              { class: 'btn-row' },
              button('Copier mon code', async () => say((await app.copyCode()) ? 'Code copié. Colle-le sur ton autre appareil.' : 'Copie refusée par le navigateur.'), { icon: 'copy', variant: 'ghost', id: 'copy-code' }),
            ),
            paste,
            button('Fusionner ce code', async () => {
              if (!paste.value.trim()) return say('Colle d’abord un code.');
              const result = await app.importText(paste.value);
              say(result.message);
            }, { icon: 'paste', variant: 'primary', id: 'merge-code' }),
          ),
          message ? h('p', { class: 'notice', role: 'status' }, message) : null,
          section(
            'État du stockage',
            h(
              'p',
              { class: 'small muted' },
              !app.store.persistent
                ? 'Ce navigateur refuse le stockage : les données disparaîtront à la fermeture.'
                : app.persistGranted
                  ? 'Stockage protégé : le navigateur ne l’effacera pas de lui-même.'
                  : app.isInstalled()
                    ? 'Données gardées par l’application installée, avec une copie de secours.'
                    : 'Données gardées par le navigateur, avec une copie de secours. Sur iPhone, installe l’app sur l’écran d’accueil : Safari peut effacer les données d’un site non visité pendant 7 jours.',
            ),
          ),
        );
      },
    },
    push,
  );
}

// ---------------------------------------------------------------------------
// Sync
// ---------------------------------------------------------------------------

export function openSync(app: TasbihApp, push: boolean): void {
  let busy = false;
  let error = '';
  let tokenValue = '';
  app.sheet.open(
    {
      key: 'sync',
      title: 'Synchroniser',
      render(body) {
        const refresh = () => app.sheet.refresh('sync');
        const st = app.syncStatus;
        if (app.target === 'artifact') {
          add(body, 
            h('p', { class: 'lead' }, 'Dans claude.ai, la synchronisation est automatique : ouvre cette même page sur ton téléphone (app Claude ou navigateur) et sur ton PC, avec le même compte.'),
            h('p', { class: 'notice', dataset: { phase: st.phase } }, st.message || 'En attente…'),
            h('p', { class: 'small muted' }, 'Chaque appareil écrit son propre document privé : personne d’autre ne peut le lire, et deux appareils ne peuvent pas s’écraser.'),
          );
          return;
        }
        const config = app.gistConfig();
        if (config && app.sync?.kind === 'gist') {
          add(body, 
            h('p', { class: 'notice', dataset: { phase: st.phase } }, st.message, st.lastSync ? ` · ${timeAgo(st.lastSync)}` : ''),
            h('p', { class: 'small muted' }, `Compte GitHub : ${config.login ?? '—'} · gist secret « Tasbih — synchronisation ». Fais la même connexion sur ton autre appareil : il retrouvera ce gist tout seul.`),
            h(
              'div',
              { class: 'btn-row' },
              button('Synchroniser maintenant', async () => {
                await app.syncNow();
                refresh();
              }, { icon: 'refresh', variant: 'primary', id: 'sync-now' }),
              button('Déconnecter cet appareil', () => app.disconnectGist(), { variant: 'ghost', id: 'sync-off' }),
            ),
            h('p', { class: 'small muted' }, 'Rythme : à l’ouverture, quand l’app revient au premier plan, toutes les 45 s pendant le tasbih et à la fermeture.'),
          );
          return;
        }
        const tokenInput = h('input', {
          class: 'input',
          type: 'password',
          id: 'gist-token',
          autocomplete: 'off',
          autocapitalize: 'off',
          spellcheck: false,
          placeholder: 'ghp_…',
          value: tokenValue,
          onInput: (e: Event) => (tokenValue = (e.target as HTMLInputElement).value),
        });
        add(body, 
          h('p', { class: 'lead' }, 'Pour avoir le même total sur tous tes appareils (iPhone, Android, PC), l’app range tes compteurs dans un gist secret de ton compte GitHub : un fichier par appareil, fusionnés sans perte.'),
          h(
            'ol',
            { class: 'steps' },
            h('li', null, 'Crée un jeton « classic » avec uniquement la case ', h('b', null, 'gist'), ' cochée : ', h('a', { href: 'https://github.com/settings/tokens/new?scopes=gist&description=Tasbih%20sync', target: '_blank', rel: 'noopener noreferrer' }, 'créer le jeton sur GitHub'), '.'),
            h('li', null, 'Colle-le ici, puis « Connecter ».'),
            h('li', null, 'Fais pareil sur ton autre appareil (même jeton ou un autre du même compte).'),
          ),
          field('Jeton GitHub', tokenInput),
          button(busy ? 'Connexion…' : 'Connecter', async () => {
            if (busy) return;
            if (tokenValue.trim().length < 20) {
              error = 'Ce jeton paraît incomplet.';
              return refresh();
            }
            busy = true;
            error = '';
            refresh();
            try {
              await app.connectGist(tokenValue);
              tokenValue = '';
              app.toast('Synchronisation activée.');
            } catch (e) {
              error = e instanceof GistError || e instanceof Error ? e.message : 'Connexion impossible.';
            } finally {
              busy = false;
              refresh();
            }
          }, { variant: 'primary', id: 'gist-connect', disabled: busy }),
          error ? h('p', { class: 'notice', dataset: { phase: 'error' }, role: 'alert' }, error) : null,
          h('p', { class: 'small muted' }, 'Le jeton reste sur cet appareil. Un gist secret n’apparaît nulle part publiquement, mais reste lisible par quelqu’un qui en connaîtrait l’adresse : il ne contient que tes compteurs. Sans compte GitHub, utilise le code de transfert (Sauvegarde).'),
        );
      },
    },
    push,
  );
}

// ---------------------------------------------------------------------------
// Install help
// ---------------------------------------------------------------------------

function openInstall(app: TasbihApp): void {
  app.sheet.open(
    {
      key: 'install',
      title: 'Installer',
      render(body) {
        add(body, 
          section(
            'iPhone (Safari)',
            h(
              'ol',
              { class: 'steps' },
              h('li', null, 'Touche le bouton Partager ', icon('share', 18), ' (en bas, ou dans le menu « … »).'),
              h('li', null, 'Choisis « Sur l’écran d’accueil », puis « Ajouter ».'),
              h('li', null, 'Ouvre Tasbih depuis son icône : plein écran, hors ligne, et données gardées durablement.'),
            ),
            h('p', { class: 'small muted' }, 'Astuce : glisse l’icône Tasbih dans le Dock pour l’avoir toujours sous le pouce.'),
          ),
          section(
            'Android (Chrome)',
            h(
              'ol',
              { class: 'steps' },
              h('li', null, 'Touche le menu ⋮ en haut à droite.'),
              h('li', null, 'Choisis « Installer l’application » (ou « Ajouter à l’écran d’accueil »), puis « Installer ».'),
              h('li', null, 'Ouvre Tasbih depuis son icône : plein écran, hors ligne, avec la vibration à chaque tasbih.'),
            ),
            h('p', { class: 'small muted' }, 'Samsung Internet : menu ☰ › « Ajouter la page à » › « Écran d’accueil ». Astuce : un appui long sur l’icône ouvre directement Progrès ou Mes dhikr.'),
          ),
          section(
            'PC (Chrome ou Edge)',
            h(
              'ol',
              { class: 'steps' },
              h('li', null, 'Clique sur l’icône d’installation à droite de la barre d’adresse (ou menu › « Installer Tasbih »).'),
              h('li', null, 'L’app s’ouvre dans sa propre fenêtre ; épingle-la à la barre des tâches.'),
            ),
          ),
        );
      },
    },
    true,
  );
}

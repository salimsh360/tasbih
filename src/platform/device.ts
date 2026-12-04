/** Device and installation helpers. */

export function deviceLabel(nav: Navigator = navigator): string {
  const ua = nav.userAgent || '';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1)) return 'iPad';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android' : 'Tablette Android';
  if (/Windows/.test(ua)) return 'PC Windows';
  if (/Macintosh|Mac OS X/.test(ua)) return 'Mac';
  if (/CrOS/.test(ua)) return 'Chromebook';
  if (/Linux/.test(ua)) return 'PC Linux';
  return 'Appareil';
}

export function isStandalone(): boolean {
  const iosStandalone = (navigator as unknown as { standalone?: boolean }).standalone === true;
  return iosStandalone || matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches;
}

/**
 * Chrome, Edge, Samsung Internet (Android, PC): the browser's own « install this app » dialog.
 * Its offer is kept for the app's button (in place of the browser's banner), usable once.
 */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
let installOffer: InstallPromptEvent | null = null;
const installListeners = new Set<(installed: boolean) => void>();

/** To call at once on start: the offer can come before the app is built. */
export function watchInstallOffer(): void {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installOffer = e as InstallPromptEvent;
    for (const f of installListeners) f(false);
  });
  window.addEventListener('appinstalled', () => {
    installOffer = null;
    for (const f of installListeners) f(true);
  });
}

export function canOfferInstall(): boolean {
  return installOffer !== null;
}

export function onInstallChange(f: (installed: boolean) => void): void {
  installListeners.add(f);
}

/** Opens the browser's install dialog (call it straight from the tap). */
export async function offerInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const offer = installOffer;
  if (!offer) return 'unavailable';
  installOffer = null;
  try {
    await offer.prompt();
    return (await offer.userChoice).outcome;
  } catch {
    return 'unavailable';
  }
}

export function isAndroid(): boolean {
  return /Android/.test(navigator.userAgent);
}

export function isTouchDevice(): boolean {
  return matchMedia('(pointer: coarse)').matches;
}

/** Asks the browser not to evict the data under storage pressure. */
export async function requestPersistence(): Promise<boolean | null> {
  try {
    if (!navigator.storage?.persist) return null;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return null;
  }
}

const SW_URL = './sw.js';

interface TrustedTypesLike {
  createPolicy(name: string, rules: { createScriptURL(url: string): string }): { createScriptURL(url: string): unknown };
}

/** The strict CSP requires Trusted Types: this policy accepts exactly one script URL, the service worker. */
function serviceWorkerUrl(): string {
  const tt = (globalThis as { trustedTypes?: TrustedTypesLike }).trustedTypes;
  if (!tt) return SW_URL;
  const policy = tt.createPolicy('tasbih-sw', {
    createScriptURL(url) {
      if (url !== SW_URL) throw new TypeError(`Script refusé : ${url}`);
      return url;
    },
  });
  return policy.createScriptURL(SW_URL) as string;
}

/** The page is restarting on a new version: no update check is started on the way out. */
let leaving = false;

/** Restarts the page (on the new version the service worker holds). */
export function reloadPage(): void {
  leaving = true;
  location.reload();
}

/** This build of the app (see buildInfo in vite.config.ts). */
export const BUILD = { version: __APP_VERSION__, date: __APP_DATE__, commit: __APP_COMMIT__ } as const;

/** Asks a service worker which version of the app it holds (null if it does not answer). */
function askVersion(worker: ServiceWorker | null): Promise<string | null> {
  return new Promise((resolve) => {
    if (!worker) return resolve(null);
    const timer = setTimeout(() => done(null), 2000);
    const onMessage = (e: MessageEvent) => {
      const data = e.data as { type?: unknown; app?: unknown } | null;
      if (data && data.type === 'version') done(typeof data.app === 'string' ? data.app : null);
    };
    const done = (v: string | null) => {
      clearTimeout(timer);
      navigator.serviceWorker.removeEventListener('message', onMessage);
      resolve(v);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    worker.postMessage('version');
  });
}

export function registerServiceWorker(onUpdate: (version: string | null) => void): void {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  // Only where the app is really served as a site (not inside a sandboxed frame).
  // After the page load, so that caching does not slow down the first display; if the
  // load already happened (the app starts after awaiting something), right away.
  const register = () => {
    navigator.serviceWorker
      .register(serviceWorkerUrl(), { updateViaCache: 'none' })
      .then((reg) => {
        const hadController = navigator.serviceWorker.controller !== null;
        navigator.serviceWorker.addEventListener('controllerchange', () => {
          if (hadController) void askVersion(navigator.serviceWorker.controller).then(onUpdate);
        });
        // Look for a new version when the app comes back to the foreground.
        // After the app's own handler (which may restart the page on a version already there).
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState !== 'visible') return;
          setTimeout(() => {
            if (!leaving) void reg.update().catch(() => undefined);
          }, 0);
        });
      })
      .catch(() => undefined);
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}

/** Copy text; falls back to a hidden textarea where the async clipboard is refused. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      // Inside the open sheet: outside a modal dialog the page is inert and cannot be selected.
      (document.querySelector('dialog[open]') ?? document.body).append(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/**
 * Copies a text that is still being prepared (the compressed transfer code).
 * Safari only opens the clipboard during the tap itself, not after an `await`:
 * the clipboard item is created at once, with the text to come as a promise
 * (also supported by Chrome and Edge). Must be called before any `await`.
 */
export async function copyLater(text: Promise<string>): Promise<boolean> {
  const clipboard = navigator.clipboard as Clipboard | undefined;
  if (typeof ClipboardItem === 'function' && typeof clipboard?.write === 'function') {
    try {
      const blob = text.then((t) => new Blob([t], { type: 'text/plain' }));
      await clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
      return true;
    } catch {
      /* refused, or promises not supported: try the plain way */
    }
  }
  return copyText(await text);
}

/** The public address of the app (GitHub Pages): what is shared from the claude.ai version. */
export const PUBLIC_URL = 'https://salimsh360.github.io/tasbih/';

/**
 * Shares a link: the system's share sheet on phones (Messages, WhatsApp, AirDrop…), the
 * clipboard on PC. Call it straight from the tap (no `await` before), like the other ones.
 */
export async function shareLink(data: { title: string; text: string; url: string }): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.share && matchMedia('(pointer: coarse)').matches && (!nav.canShare || nav.canShare(data))) {
    try {
      await nav.share(data);
      return 'shared';
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
      /* refused (sandboxed frame…): the link is copied instead */
    }
  }
  return (await copyText(data.url)) ? 'copied' : 'failed';
}

/**
 * Saves a file: share sheet on iPhone (Enregistrer dans Fichiers, AirDrop…),
 * download elsewhere. Returns false if neither is allowed (sandboxed frame).
 */
export async function saveFile(name: string, text: string, mime = 'application/json'): Promise<'shared' | 'downloaded' | 'cancelled' | 'failed'> {
  const file = new File([text], name, { type: mime });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare && nav.share && matchMedia('(pointer: coarse)').matches) {
    try {
      if (nav.canShare({ files: [file] })) {
        await nav.share({ files: [file], title: name });
        return 'shared';
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
    }
  }
  try {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return 'downloaded';
  } catch {
    return 'failed';
  }
}

export function readFileText(file: File): Promise<string> {
  return file.text();
}

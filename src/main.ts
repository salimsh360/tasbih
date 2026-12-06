/**
 * Entry point. The same code runs as an installable site (PWA: offline, own storage,
 * optional GitHub sync) and as a claude.ai artifact (sync through the Claude account).
 */
import { TasbihApp, type Target } from './app';
import { isStandalone, registerServiceWorker, requestPersistence, watchInstallOffer } from './platform/device';
import { browserKV, LocalStore, type LockManagerLike } from './platform/storage';

const target: Target = (globalThis as { TASBIH_TARGET?: string }).TASBIH_TARGET === 'artifact' ? 'artifact' : 'pwa';
const root = document.getElementById('app');

async function start(root: HTMLElement): Promise<void> {
  let app: TasbihApp | null = null;
  // Registered first: the offline copy must never depend on what follows.
  if (target === 'pwa') {
    registerServiceWorker((version) => app?.onUpdateReady(version));
    watchInstallOffer();
  }
  const store = new LocalStore(browserKV());
  store.renewIfRestoring();
  // One device id per open window of the app (see LocalStore.claimReplica).
  await store.claimReplica((navigator as { locks?: LockManagerLike }).locks);
  app = new TasbihApp(root, store, target);
  // Handy in the browser console, and used by the end-to-end tests.
  (globalThis as { tasbih?: TasbihApp }).tasbih = app;

  if (target === 'pwa') {
    const started = app;
    // Ask the browser to never evict the counts. Firefox asks the user, so only once installed there.
    const asks = /Firefox\//.test(navigator.userAgent);
    if (!asks || isStandalone()) {
      void requestPersistence().then((granted) => {
        started.persistGranted = granted;
      });
    }
  }
}

if (root) void start(root);

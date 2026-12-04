/**
 * Entry point. The same code runs as an installable site (PWA: offline, own storage,
 * optional GitHub sync) and as a claude.ai artifact (sync through the Claude account).
 */
import { TasbihApp, type Target } from './app';
import { isStandalone, registerServiceWorker, requestPersistence } from './platform/device';
import { browserKV, LocalStore } from './platform/storage';

const target: Target = (globalThis as { TASBIH_TARGET?: string }).TASBIH_TARGET === 'artifact' ? 'artifact' : 'pwa';
const root = document.getElementById('app');

if (root) {
  const app = new TasbihApp(root, new LocalStore(browserKV()), target);
  // Handy in the browser console, and used by the end-to-end tests.
  (globalThis as { tasbih?: TasbihApp }).tasbih = app;

  if (target === 'pwa') {
    registerServiceWorker(() => app.onUpdateReady());
    // Ask the browser to never evict the counts. Firefox asks the user, so only once installed there.
    const asks = /Firefox\//.test(navigator.userAgent);
    if (!asks || isStandalone()) {
      void requestPersistence().then((granted) => {
        app.persistGranted = granted;
      });
    }
  }
}

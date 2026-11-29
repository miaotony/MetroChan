import { byId } from './dom';
import type { UpdateTrip } from './update-trip';

export function watchUpdates(registration: ServiceWorkerRegistration, trip: UpdateTrip): void {
  const workers = navigator.serviceWorker;
  const dialog = byId<HTMLDialogElement>('updateDialog');
  const review = byId<HTMLButtonElement>('reviewUpdate');
  const apply = byId<HTMLButtonElement>('updateNow');
  const later = byId<HTMLButtonElement>('updateLater');
  const build = document.querySelector<HTMLMetaElement>('meta[name="metrochan-build"]')?.content;
  let initial = workers.controller;
  let offered: ServiceWorker | null = null, applying: ServiceWorker | null = null;
  let lastCheck = -Infinity, retryTimer = 0;

  function candidate() {
    if (!initial || !workers.controller) return null;
    if (registration.waiting?.state === 'installed') return registration.waiting;
    return workers.controller !== initial ? workers.controller : null;
  }
  function show() {
    const target = candidate();
    if (!target) return;
    offered = target;
    const [label, detail] = trip.summary();
    byId('updateTrip').textContent = label;
    byId('updateDetail').textContent = detail;
    if (!dialog.open) dialog.showModal();
  }
  function sync() {
    const target = candidate();
    review.hidden = !target;
    if (!target && dialog.open) dialog.close();
    if (target && target !== offered && !document.hidden) show();
  }
  function reset() {
    clearTimeout(retryTimer);
    applying = null;
    apply.disabled = later.disabled = false;
    apply.textContent = '立即更新';
    sync();
  }
  function check() {
    if (document.hidden) return;
    sync();
    workers.controller?.postMessage({ type: 'PAGE_READY', build });
    if (!workers.controller || !navigator.onLine || registration.installing || registration.waiting || Date.now() - lastCheck < 60_000) return;
    lastCheck = Date.now();
    void registration.update().catch(() => {});
  }

  review.addEventListener('click', show);
  later.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', event => { if (applying) event.preventDefault(); });
  apply.addEventListener('click', () => {
    const target = candidate();
    if (!target) { sync(); return; }
    if (target === workers.controller) { trip.resume(); return; }
    applying = target;
    apply.disabled = later.disabled = true;
    apply.textContent = '正在更新…';
    retryTimer = window.setTimeout(reset, 10_000);
    try { target.postMessage({ type: 'ACTIVATE_UPDATE' }); } catch { reset(); }
  });
  workers.addEventListener('controllerchange', () => {
    initial ??= workers.controller;
    if (applying && workers.controller === applying) {
      clearTimeout(retryTimer);
      trip.resume();
    } else {
      workers.controller?.postMessage({ type: 'PAGE_READY', build });
      sync();
    }
  });
  function observe() {
    registration.installing?.addEventListener('statechange', sync);
    sync();
  }
  registration.addEventListener('updatefound', observe);
  observe();
  document.addEventListener('visibilitychange', check);
  window.addEventListener('online', check);
  check();
}

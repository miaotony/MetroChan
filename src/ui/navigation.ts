import { byId } from './dom';

export type Tab = 's2s' | 'dist' | 'cal' | 'cities' | 'change';

const tabListeners = new Set<(tab: Tab) => void>();

function isTab(value: string | undefined): value is Tab {
  return value === 's2s' || value === 'dist' || value === 'cal' || value === 'cities' || value === 'change';
}

export function currentTab(): Tab {
  const tab = document.body.dataset.tab;
  return isTab(tab) ? tab : 's2s';
}

export function distanceInput(tab: Tab): HTMLInputElement {
  return byId<HTMLInputElement>(tab === 'cities' ? 'cityKmNum' : 'kmNum');
}

export function showTab(tab: Tab): void {
  document.body.dataset.tab = tab;
  for (const button of document.querySelectorAll<HTMLElement>('.tab')) {
    button.classList.toggle('active', button.dataset.tab === tab);
  }
  for (const panel of document.querySelectorAll('.panel')) {
    panel.classList.toggle('active', panel.id === `panel-${tab}`);
  }
  tabListeners.forEach(notify => notify(tab));
}

export function navigateTab(tab: Tab): void {
  showTab(tab);
  const hash = tab === 's2s' ? '' : `#${tab}`;
  try {
    history.replaceState(null, '', hash || location.pathname + location.search);
  } catch {
    location.hash = hash;
  }
}

export function onTabChange(notify: (tab: Tab) => void): () => void {
  tabListeners.add(notify);
  return () => tabListeners.delete(notify);
}

export function restoreOnLoad(restore: (query: URLSearchParams) => void): void {
  const run = () => restore(new URLSearchParams(location.search));
  if (document.readyState === 'complete') queueMicrotask(run);
  else window.addEventListener('load', run, { once: true });
}

export function initNavigation(): void {
  for (const button of document.querySelectorAll<HTMLElement>('.tab')) {
    button.addEventListener('click', () => {
      const tab = button.dataset.tab;
      if (!isTab(tab)) return;
      navigateTab(tab);
    });
  }

  function restoreTab(): void {
    const hash = location.hash.slice(1);
    const params = new URLSearchParams(location.search);
    const legacyDistance = !hash && params.has('km') && !params.has('from') && !params.has('to');
    const calDeepLink = !hash && params.has('cal');
    showTab(isTab(hash) ? hash : calDeepLink ? 'cal' : legacyDistance ? 'dist' : 's2s');
  }
  restoreTab();
  window.addEventListener('hashchange', restoreTab);

  restoreOnLoad(query => {
    if (currentTab() === 'cal') return;
    const km = Number.parseFloat(query.get('km') ?? '');
    if (Number.isNaN(km) || km < 1) return;
    const input = distanceInput(currentTab());
    input.value = String(Math.round(Math.min(km, 135)));
    input.dispatchEvent(new Event('input'));
  });
}

import type { ReachController } from '../panels/reach';
import { byId } from './dom';
import { currentTab, distanceInput, onTabChange, restoreOnLoad, showTab } from './navigation';
import { createQrDialog } from './share-qr';

interface Stations {
  get(): { from: string; to: string };
  set(from: string, to: string): void;
  reach: ReachController;
}

async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {}
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  try {
    textarea.select();
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
}

export function initShare(stations: Stations): void {
  const button = byId('shareBtn');
  const label = byId('shareBtnText');
  const includeTrip = byId<HTMLInputElement>('shareWithParams');
  const rides = byId<HTMLInputElement>('ridesS2s');
  const shareOptLabel = includeTrip.parentElement;

  function syncShareLabel(tab = currentTab()): void {
    const textNode = shareOptLabel ? Array.from(shareOptLabel.childNodes).find(node => node.nodeType === Node.TEXT_NODE) : null;
    if (textNode) {
      textNode.textContent = tab === 'reach' ? ' 带上出发站、票价上限和换乘设置' : ' 带上起点、终点和每月乘坐次数';
    }
  }
  onTabChange(syncShareLabel);
  syncShareLabel();

  function buildUrl(): string {
    const portable = document.querySelector('meta[name="metrochan-offline"]') !== null || !['https:', 'http:'].includes(location.protocol);
    const base = portable
      ? document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href ?? 'https://metrochan.miaotony.xyz/'
      : location.origin + location.pathname;
    const url = new URL(base);
    const tab = currentTab();
    url.search = '';
    url.hash = tab;
    if (tab === 's2s') {
      if (includeTrip.checked) {
        const { from, to } = stations.get();
        if (from) url.searchParams.set('from', from);
        if (to) url.searchParams.set('to', to);
        if (rides.value) url.searchParams.set('rides', rides.value);
      }
    } else if (tab === 'reach') {
      if (includeTrip.checked) {
        const state = stations.reach.get();
        if (state.from) url.searchParams.set('from', state.from);
        url.searchParams.set('max', String(state.maxFare));
        url.searchParams.set('bus', state.busEnabled ? String(state.busFare) : '0');
        url.searchParams.set('rides', String(state.rides));
        if (!state.useDiscount) url.searchParams.set('disc', '0');
        if (state.showOld) url.searchParams.set('old', '1');
      }
    } else {
      const km = distanceInput(tab).value;
      if (km) url.searchParams.set('km', km);
    }
    return url.href;
  }

  async function copyLink(): Promise<boolean> {
    const copied = await copyText(buildUrl());
    label.textContent = copied ? '✅ 已复制链接' : '复制失败，请手动复制';
    button.classList.toggle('done', copied);
    window.setTimeout(() => {
      label.textContent = '🔗 复制当前视图链接';
      button.classList.remove('done');
    }, 2000);
    return copied;
  }
  button.addEventListener('click', copyLink);

  let openQr: (() => void) | undefined;
  function showQr(): void {
    openQr ??= createQrDialog(buildUrl, copyLink, includeTrip);
    openQr();
  }
  byId('qrBtn').addEventListener('click', showQr);
  byId('mQrBtn').addEventListener('click', showQr);

  restoreOnLoad(query => {
    if (location.hash === '#reach' || (query.has('max') && !query.has('to'))) {
      const from = query.get('from') || undefined;
      const max = Number.parseInt(query.get('max') ?? '', 10);
      const busRaw = query.get('bus');
      const busNum = busRaw === null ? undefined : Number.parseFloat(busRaw);
      const ridesParam = Number.parseInt(query.get('rides') ?? '', 10);
      stations.reach.set({
        from,
        maxFare: Number.isNaN(max) ? undefined : max,
        busEnabled: busNum === undefined || Number.isNaN(busNum) ? undefined : busNum > 0,
        busFare: busNum && busNum > 0 ? busNum : undefined,
        rides: Number.isNaN(ridesParam) ? undefined : ridesParam,
        useDiscount: query.has('disc') ? query.get('disc') !== '0' : undefined,
        showOld: query.has('old') ? query.get('old') === '1' : undefined,
      });
      showTab('reach');
      return;
    }
    const from = query.get('from');
    const to = query.get('to');
    if (!from || !to) return;
    const count = query.get('rides');
    if (count) {
      rides.value = String(Math.max(1, Math.min(120, Number.parseInt(count, 10) || 44)));
      byId<HTMLInputElement>('ridesS2sRange').value = rides.value;
    }
    stations.set(from, to);
    showTab('s2s');
  });
}

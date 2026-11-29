import { byId } from './dom';
import { watchUpdates } from './update';
import type { UpdateTrip } from './update-trip';

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function manualSteps(): string {
  const agent = navigator.userAgent;
  if (/iPad|iPhone|iPod/.test(agent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
    return '在 Safari 中点「分享」→「添加到主屏幕」。如果看到「作为网页 App 打开」，请保持开启，再点「添加」。';
  }
  if (/Macintosh/.test(agent) && /Safari\//.test(agent) && !/Chrome\//.test(agent)) {
    return '在 Safari 的「文件」菜单中选「添加到程序坞」。';
  }
  return '在 Chrome 或 Edge 的浏览器菜单中选「安装应用」或「添加到主屏幕」。如果没有此选项，请用支持安装的浏览器打开本站。';
}

export function initInstall(trip: UpdateTrip): void {
  if (!window.isSecureContext || !('serviceWorker' in navigator)) return;
  const button = byId<HTMLButtonElement>('installApp');
  const help = byId('installHelp');
  const steps = byId('installSteps');
  const state = byId('offlineState');
  const standalone = matchMedia('(display-mode: standalone)');
  let installed = !!(navigator as Navigator & { standalone?: boolean }).standalone;
  let invitation: InstallPrompt | null = null;

  function showHelp(open: boolean): void {
    help.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  }
  function refresh(): void {
    button.hidden = installed || standalone.matches;
    steps.hidden = button.hidden;
    showHelp(button.hidden);
  }
  refresh();
  standalone.addEventListener('change', refresh);
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    invitation = event as InstallPrompt;
  });
  window.addEventListener('appinstalled', () => {
    invitation = null;
    installed = true;
    refresh();
  });
  steps.textContent = manualSteps();
  button.addEventListener('click', async () => {
    const prompt = invitation;
    if (prompt) {
      invitation = null;
      showHelp(false);
      try {
        await prompt.prompt();
        await prompt.userChoice;
      } catch { showHelp(true); }
      return;
    }
    showHelp(help.hidden);
  });

  state.textContent = '首次联网时会在后台保存票价和路线。';
  async function register(): Promise<void> {
    try {
      const registration = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
      watchUpdates(registration, trip);
      const pending = registration.installing;
      const update = () => {
        if (registration.active || pending?.state === 'activated') state.textContent = '已可离线查询全部站对。';
        else if (pending?.state === 'redundant') state.textContent = '离线数据未就绪，请联网重新打开本站。';
      };
      pending?.addEventListener('statechange', update);
      update();
    } catch {
      state.textContent = '当前浏览器未能保存离线数据，仍可联网使用或下载离线版。';
    }
  }
  if (document.readyState === 'complete') void register();
  else window.addEventListener('load', register, { once: true });
}

import type { CalendarController, CalendarSnapshot } from '../panels/calendar';
import { byId } from './dom';
import { currentTab, restoreOnLoad, showTab } from './navigation';

interface Stations {
  get(): { from: string; to: string };
  set(from: string, to: string): void;
}

const fields = ['kmNum', 'cityKmNum', 'rides', 'ridesS2s', 'discount', 'discountS2s', 'showHearing', 'shareWithParams'] as const;
const input = (id: string) => byId<HTMLInputElement>(id);

export function updateTrip(stations: Stations, calendar: CalendarController) {
  function snapshot() {
    return {
      ...stations.get(), tab: currentTab(),
      values: Object.fromEntries(fields.map(id => [id, input(id).type === 'checkbox' ? input(id).checked : input(id).value])),
      cal: calendar.snapshot(),
    };
  }

  const saved: (Omit<ReturnType<typeof snapshot>, 'cal'> & { cal?: CalendarSnapshot }) | undefined = history.state?.metrochanResume;
  if (saved) {
    const { metrochanResume, ...rest } = history.state;
    history.replaceState(rest, '');
    restoreOnLoad(() => {
      stations.set(saved.from, saved.to);
      for (const id of fields) {
        const field = input(id), value = saved.values[id];
        if (typeof value === 'boolean') {
          field.checked = value;
          field.dispatchEvent(new Event('change'));
        } else if (typeof value === 'string') {
          field.value = value;
          field.dispatchEvent(new Event('input'));
        }
      }
      if (saved.cal) calendar.restoreSnapshot(saved.cal);
      showTab(saved.tab);
    });
  }
  return {
    resume() {
      history.replaceState({ ...history.state, metrochanResume: snapshot() }, '');
      location.reload();
    },
    summary() {
      const { from, to } = stations.get();
      switch (currentTab()) {
        case 's2s': return [from + ' → ' + to, `${input('ridesS2s').value} 次/月`];
        case 'dist': return ['按乘距 · ' + input('kmNum').value + ' 公里', `${input('rides').value} 次/月`];
        case 'cal': return calendar.summary();
        case 'cities': return ['城市对比', `${input('cityKmNum').value} 公里`];
        case 'change': return ['改版详情', ''];
      }
    },
  };
}

export type UpdateTrip = ReturnType<typeof updateTrip>;

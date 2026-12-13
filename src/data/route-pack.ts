import type { OfficialPair, OfficialRouteGroup } from './official.ts';

export const ROUTE_BLOCK_SIZE = 16;
export const FROM = '\u0001';
export const TO = '\u0002';
const SUBURBAN_SUFFIX = '（市域）';

export function cleanRouteStation(name: string): string {
  return name.endsWith(SUBURBAN_SUFFIX) ? name.slice(0, -SUBURBAN_SUFFIX.length) : name;
}

type Option = [name: string, template: number, transfers: number];
type Group = [name: string, ...options: Option[]];
type LineTypeHead = string | [lineType: string, sy: number];
type Profile = [lineType: LineTypeHead, ...groups: Group[]];
type GroupExtra = [p: number, dt: number, sy: number];
type PairExtra = [splitMinutes: number, ...groups: (GroupExtra | 0)[]];

interface PackedRoutes {
  version: number;
  first: number;
  end: number;
  stationCount: number;
  templates: (string | [string])[];
  profiles: Profile[];
  profileIds: number[];
  fares: number[];
  minutes: number[];
  extras?: Record<number, PairExtra>;
}

export function decodeRouteBlock(bytes: Uint8Array, stations: readonly string[]) {
  const pack: PackedRoutes = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  const { version, first, end, stationCount, templates, profiles, profileIds, fares, minutes, extras } = pack;
  if (version !== 1 || stationCount !== stations.length || !Number.isInteger(first) || first < 0 ||
      first % ROUTE_BLOCK_SIZE !== 0 || end !== Math.min(first + ROUTE_BLOCK_SIZE, stationCount - 1) || first >= end) {
    throw new Error('Invalid official route block header');
  }
  const optionCounts = profiles.map(([, ...groups]) => groups.reduce((count, group) => count + group.length - 1, 0));
  const rowStarts: number[] = [];
  const minuteStarts = new Uint32Array(profileIds.length);
  const previous: number[][] = [];
  let cell = 0;
  let minute = 0;
  for (let from = first; from < end; from++) {
    rowStarts.push(cell);
    for (let to = from + 1; to < stationCount; to++, cell++) {
      const id = profileIds[cell];
      if (id === 0) continue;
      if (!Number.isInteger(id) || id < 1 || id > profiles.length) throw new Error('Invalid route profile');
      minuteStarts[cell] = minute;
      const last = previous[to] ??= [];
      for (let option = 0; option < optionCounts[id - 1]; option++, minute++) {
        if (!Number.isSafeInteger(minutes[minute])) throw new Error('Invalid route minutes');
        last[option] = minutes[minute] += last[option] ?? 0;
      }
    }
  }
  if (cell !== profileIds.length || cell !== fares.length || minute !== minutes.length) throw new Error('Invalid route columns');

  function pair(from: number, to: number): OfficialPair | null {
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < first || from >= end || to <= from || to >= stationCount) return null;
    const cell = rowStarts[from - first] + to - from - 1;
    const id = profileIds[cell];
    if (!id) return null;
    let minute = minuteStarts[cell];
    const [rawLt, ...groups] = profiles[id - 1];
    const lt = typeof rawLt === 'string' ? rawLt : rawLt[0];
    const inlineSy = typeof rawLt === 'string' ? -1 : rawLt[1];
    const extra = extras?.[cell];
    const sp = extra && extra[0] > 0 ? extra[0] : undefined;
    const r: OfficialRouteGroup[] = groups.map(([n, ...options], groupIndex) => {
      const groupExtra = extra?.[groupIndex + 1];
      const meta: { p?: number; dt?: number; sy?: number } = {};
      if (Array.isArray(groupExtra)) {
        if (groupExtra[0] >= 0) meta.p = groupExtra[0];
        if (groupExtra[1] >= 0) meta.dt = groupExtra[1];
        if (groupExtra[2] >= 0) meta.sy = groupExtra[2];
      } else if (!extra && groupIndex === 0 && inlineSy >= 0) {
        meta.dt = fares[cell] - inlineSy;
        meta.sy = inlineSy;
      }
      return {
        n,
        ...meta,
        opts: options.map(([name, template, tr]) => {
          const pattern = templates[template];
          const desc = typeof pattern === 'string'
            ? pattern.replace(/[\u0001\u0002]/g, token => cleanRouteStation(stations[token === FROM ? from : to])) : pattern[0];
          return { name, desc, min: minutes[minute++], tr };
        }),
      };
    });
    return sp !== undefined ? { p: fares[cell], lt, sp, r } : { p: fares[cell], lt, r };
  }
  return { first, end, pair };
}

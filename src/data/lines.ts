import suburbanOverlay from '../../data/official/suburban-map.json' with { type: 'json' };
import type { SuburbanMapOverlay } from './official.ts';

export const LINE_COLORS: Record<string, string> = {'1号线':'#E3002B','2号线':'#82BF25','3号线':'#FCD600','4号线':'#461D84','5号线':'#944D9A','6号线':'#D40068','7号线':'#ED6F00','8号线':'#0094D8','9号线':'#87CAED','10号线':'#C6AFD4','11号线':'#871C2B','12号线':'#007B61','13号线':'#E999C0','14号线':'#626020','15号线':'#BCA886','16号线':'#98D1C0','17号线':'#BC796F','18号线':'#C4984F','浦江线':'#B5B5B6'};
export const LINE_ORDER = ['1号线','2号线','3号线','4号线','5号线','6号线','7号线','8号线','9号线','10号线','11号线','12号线','13号线','14号线','15号线','16号线','17号线','18号线','浦江线'];

export const SUBURBAN_MAP = suburbanOverlay as unknown as SuburbanMapOverlay;

export const SUBURBAN_SUFFIX = '（市域）';

export function baseStationName(name: string): string {
  return name.endsWith(SUBURBAN_SUFFIX) ? name.slice(0, -SUBURBAN_SUFFIX.length) : name;
}

export interface SuburbanLineSpec {
  name: string;
  color: string;
  stations: readonly string[];
  independent: readonly string[];
  py: Record<string, [string, string]>;
}

export const SUBURBAN_LINES: Record<string, SuburbanLineSpec> = Object.fromEntries(
  SUBURBAN_MAP.lines
    .filter((line): line is typeof line & { kind: 'suburban'; stations: string[] } =>
      line.kind === 'suburban' && Array.isArray(line.stations))
    .map(line => [line.name, {
      name: line.name,
      color: line.color ?? '#888889',
      stations: line.stations,
      independent: line.independent ?? [],
      py: line.py ?? {},
    }]),
);

export const SUBURBAN_ORDER = Object.keys(SUBURBAN_LINES);

export function isSuburbanLine(line: string): boolean {
  return Object.hasOwn(SUBURBAN_LINES, line);
}

export function suburbanStationKey(line: string, name: string): string {
  const base = baseStationName(name);
  return SUBURBAN_LINES[line]?.independent.includes(base) ? `${base}${SUBURBAN_SUFFIX}` : base;
}

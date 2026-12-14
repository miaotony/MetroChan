import rawHolidayData from '../../data/holidays.json' with { type: 'json' };

export interface HolidayEntry {
  readonly name: string;
  readonly off: readonly [string, string];
  readonly days?: number;
  readonly work?: readonly string[];
}

export interface YearHolidayNotice {
  readonly notice: string;
  readonly url: string;
  readonly holidays: readonly HolidayEntry[];
}

export interface HolidayDataset {
  readonly schemaVersion: number;
  readonly years: Readonly<Record<string, YearHolidayNotice>>;
}

export type PackedHolidayTuple = readonly [name: string, offStart: string, offEnd: string, ...work: string[]];
export type PackedHolidays = Readonly<Record<string, readonly PackedHolidayTuple[]>>;

export interface HolidayDay {
  readonly kind: 'off' | 'work';
  readonly name: string;
}

const DAY_MS = 86_400_000;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const pad2 = (n: number) => String(n).padStart(2, '0');
const fmtIso = (y: number, m: number, d: number) => `${String(y).padStart(4, '0')}-${pad2(m)}-${pad2(d)}`;

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function parseIsoDay(iso: string): number | null {
  const match = ISO_DATE_RE.exec(iso);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return Math.round(Date.UTC(year, month - 1, day) / DAY_MS);
}

export function dayOf(iso: string): number {
  const parsed = parseIsoDay(iso);
  if (parsed === null) throw new Error(`Invalid ISO date: ${iso}`);
  return parsed;
}

export function isoOf(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

export function weekdayOf(day: number): number {
  return new Date(day * DAY_MS).getUTCDay();
}

export function mondayIndexOf(day: number): number {
  return (weekdayOf(day) + 6) % 7;
}

export function isEndOfMonth(day: number): boolean {
  return isoOf(day + 1).endsWith('-01');
}

export function addMonthsInclusiveEnd(startIso: string, months: number): string {
  const startDay = dayOf(startIso);
  const year = Number(startIso.slice(0, 4));
  const month = Number(startIso.slice(5, 7));
  const date = Number(startIso.slice(8, 10));
  const span = Math.max(1, Math.min(24, Math.trunc(months)));
  const totalMonths = year * 12 + (month - 1) + span - (date === 1 ? 1 : 0);
  const endYear = Math.floor(totalMonths / 12);
  const endMonth = (totalMonths % 12) + 1;
  const maxDay = daysInMonth(endYear, endMonth);
  const result = fmtIso(endYear, endMonth, date === 1 ? maxDay : Math.min(date - 1, maxDay));
  return dayOf(result) >= startDay ? result : startIso;
}

export interface HolidayBook {
  readonly years: readonly number[];
  readonly rangeLabel: string;
  lookup(iso: string): HolidayDay | undefined;
  uncoveredYears(startDay: number, endDay: number): number[];
}

export function createHolidayBook(dataset: HolidayDataset): HolidayBook {
  const sortedYears = Object.keys(dataset.years)
    .map(Number)
    .filter(Number.isInteger)
    .sort((a, b) => a - b);
  const coveredSet = new Set(sortedYears);
  const days = new Map<string, HolidayDay>();

  for (const year of sortedYears) {
    const entry = dataset.years[String(year)];
    if (!entry) continue;
    for (const holiday of entry.holidays) {
      const offStart = dayOf(holiday.off[0]);
      const offEnd = dayOf(holiday.off[1]);
      for (let cursor = offStart; cursor <= offEnd; cursor++) {
        days.set(isoOf(cursor), { kind: 'off', name: holiday.name });
      }
      for (const workIso of holiday.work ?? []) {
        dayOf(workIso);
        days.set(workIso, { kind: 'work', name: holiday.name });
      }
    }
  }

  const rangeLabel = sortedYears.length === 0
    ? ''
    : sortedYears.length === 1
      ? String(sortedYears[0])
      : `${sortedYears[0]}–${sortedYears[sortedYears.length - 1]}`;

  return {
    years: sortedYears,
    rangeLabel,
    lookup: iso => days.get(iso),
    uncoveredYears(startDay, endDay) {
      const firstYear = Number(isoOf(startDay).slice(0, 4));
      const lastYear = Number(isoOf(endDay).slice(0, 4));
      const missing: number[] = [];
      for (let year = firstYear; year <= lastYear; year++) {
        if (!coveredSet.has(year)) missing.push(year);
      }
      return missing;
    },
  };
}

export function unpackHolidays(packed: string): HolidayDataset {
  const parsed = JSON.parse(packed) as PackedHolidays;
  const years: Record<string, YearHolidayNotice> = {};
  for (const [year, tuples] of Object.entries(parsed)) {
    const expand = (s: string) => (s.length === 5 ? `${year}-${s}` : s);
    years[year] = {
      notice: '',
      url: '',
      holidays: tuples.map(([name, offStart, offEnd, ...work]) => ({
        name,
        off: [expand(offStart), expand(offEnd)] as const,
        ...(work.length > 0 ? { work: work.map(expand) } : {}),
      })),
    };
  }
  return { schemaVersion: 1, years };
}

declare const __PACKED_HOLIDAYS__: string;

export const HOLIDAY_DATA = rawHolidayData as unknown as HolidayDataset;
export const HOLIDAYS = createHolidayBook(
  typeof __PACKED_HOLIDAYS__ === 'string' ? unpackHolidays(__PACKED_HOLIDAYS__) : HOLIDAY_DATA,
);

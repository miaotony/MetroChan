import { addMonthsInclusiveEnd, dayOf, isoOf, parseIsoDay } from './holidays.ts';

export type SevenDays = readonly [number, number, number, number, number, number, number];

export type RidePattern =
  | { readonly kind: 'weekly'; readonly days: SevenDays }
  | { readonly kind: 'biweekly'; readonly weekA: SevenDays; readonly weekB: SevenDays }
  | { readonly kind: 'cycle'; readonly days: readonly number[] };

export interface CalendarConfig {
  readonly startDate: string;
  readonly months: number;
  readonly pattern: RidePattern;
  readonly useHolidays: boolean;
  readonly useDiscount: boolean;
  readonly overrides: Readonly<Record<string, number>>;
}

const MAX_RIDES_PER_DAY = 35;
const COMPACT_DATE_RE = /^(\d{4})(\d{2})(\d{2})$/;
const SPAN_RE = /^(\d{1,2})m$/;
const OVERRIDE_SEG_RE = /^(\d+)(?:-(\d+))?x(\d+)$/;

function clampRides(value: number): number {
  return Math.max(0, Math.min(MAX_RIDES_PER_DAY, Math.trunc(value) || 0));
}

function encodeDigit(count: number): string {
  return clampRides(count).toString(36);
}

function decodeDigits(raw: string): number[] | null {
  if (!raw || !/^[0-9a-z]+$/.test(raw)) return null;
  return Array.from(raw, ch => Number.parseInt(ch, 36));
}

function toSevenDays(values: readonly number[]): SevenDays | null {
  return values.length === 7
    ? [values[0]!, values[1]!, values[2]!, values[3]!, values[4]!, values[5]!, values[6]!]
    : null;
}

function encodePattern(pattern: RidePattern): string {
  if (pattern.kind === 'weekly') {
    return 'w' + pattern.days.map(encodeDigit).join('');
  }
  if (pattern.kind === 'biweekly') {
    return 'b' + pattern.weekA.map(encodeDigit).join('') + '_' + pattern.weekB.map(encodeDigit).join('');
  }
  return 'c' + pattern.days.slice(0, 31).map(encodeDigit).join('');
}

function decodePattern(token: string): RidePattern | null {
  if (token.startsWith('w')) {
    const parsed = decodeDigits(token.slice(1));
    const days = parsed ? toSevenDays(parsed) : null;
    return days ? { kind: 'weekly', days } : null;
  }
  if (token.startsWith('b')) {
    const parts = token.slice(1).split('_');
    if (parts.length !== 2) return null;
    const first = decodeDigits(parts[0]!);
    const second = decodeDigits(parts[1]!);
    const weekA = first ? toSevenDays(first) : null;
    const weekB = second ? toSevenDays(second) : null;
    return weekA && weekB ? { kind: 'biweekly', weekA, weekB } : null;
  }
  if (token.startsWith('c')) {
    const days = decodeDigits(token.slice(1));
    return days && days.length >= 1 && days.length <= 31 ? { kind: 'cycle', days } : null;
  }
  return null;
}

export function encodeCalParam(config: CalendarConfig): string {
  const startDay = dayOf(config.startDate);
  const months = Math.max(1, Math.min(12, Math.trunc(config.months) || 3));
  const endDay = dayOf(addMonthsInclusiveEnd(config.startDate, months));
  const compactStart = config.startDate.replaceAll('-', '');
  const parts = ['1', compactStart, `${months}m`, encodePattern(config.pattern)];

  if (!config.useHolidays) parts.push('h0');
  if (!config.useDiscount) parts.push('d0');

  const entries: Array<{ offset: number; count: number }> = [];
  for (const [iso, rawCount] of Object.entries(config.overrides)) {
    const parsed = parseIsoDay(iso);
    if (parsed === null || parsed < startDay || parsed > endDay) continue;
    entries.push({ offset: parsed - startDay, count: clampRides(rawCount) });
  }
  entries.sort((a, b) => a.offset - b.offset);

  if (entries.length > 0) {
    const runs: string[] = [];
    let runStart = entries[0]!.offset;
    let runEnd = runStart;
    let runCount = entries[0]!.count;
    for (let index = 1; index < entries.length; index++) {
      const item = entries[index]!;
      if (item.offset === runEnd + 1 && item.count === runCount) {
        runEnd = item.offset;
      } else {
        runs.push(runStart === runEnd ? `${runStart}x${runCount}` : `${runStart}-${runEnd}x${runCount}`);
        runStart = runEnd = item.offset;
        runCount = item.count;
      }
    }
    runs.push(runStart === runEnd ? `${runStart}x${runCount}` : `${runStart}-${runEnd}x${runCount}`);
    parts.push('o' + runs.join('_'));
  }

  return parts.join('.');
}

export function decodeCalParam(raw: string | null | undefined): CalendarConfig | null {
  if (!raw) return null;
  const parts = raw.trim().split('.');
  if (parts.length < 4 || parts[0] !== '1') return null;

  const dateMatch = COMPACT_DATE_RE.exec(parts[1]!);
  if (!dateMatch) return null;
  const year = Number(dateMatch[1]);
  if (year < 2020 || year > 2099) return null;
  const startDate = `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}`;
  const startDay = parseIsoDay(startDate);
  if (startDay === null) return null;

  const spanMatch = SPAN_RE.exec(parts[2]!);
  if (!spanMatch) return null;
  const months = Number(spanMatch[1]);
  if (months < 1 || months > 12) return null;
  const maxOffset = dayOf(addMonthsInclusiveEnd(startDate, months)) - startDay;

  const pattern = decodePattern(parts[3]!);
  if (!pattern) return null;

  let useHolidays = true;
  let useDiscount = true;
  const overrides: Record<string, number> = {};

  for (let index = 4; index < parts.length; index++) {
    const ext = parts[index]!;
    if (ext === 'h0') {
      useHolidays = false;
    } else if (ext === 'd0') {
      useDiscount = false;
    } else if (ext.startsWith('o') && ext.length > 1) {
      for (const seg of ext.slice(1).split('_')) {
        const match = OVERRIDE_SEG_RE.exec(seg);
        if (!match) continue;
        const fromOff = Number(match[1]);
        const toOff = match[2] !== undefined ? Number(match[2]) : fromOff;
        const count = clampRides(Number(match[3]));
        if (fromOff > toOff || toOff > maxOffset) continue;
        for (let offset = fromOff; offset <= toOff; offset++) {
          overrides[isoOf(startDay + offset)] = count;
        }
      }
    }
  }

  return { startDate, months, pattern, useHolidays, useDiscount, overrides };
}

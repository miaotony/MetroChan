import type { RidePattern } from './cal-codec.ts';
import { DISCOUNT_RATE, DISCOUNT_THRESHOLDS, PASSES, type RidePass } from './cost.ts';
import type { FareScheme } from './fares.ts';
import {
  HOLIDAYS,
  addMonthsInclusiveEnd,
  dayOf,
  isEndOfMonth,
  isoOf,
  mondayIndexOf,
  weekdayOf,
  type HolidayBook,
} from './holidays.ts';

export const PASS_VALID_DAYS = 31;
export const WEEKDAY_NAMES = ['日', '一', '二', '三', '四', '五', '六'] as const;

export type DayReason = 'mark' | 'off' | 'work' | 'pattern';

export interface CalendarDayInfo {
  readonly day: number;
  readonly iso: string;
  readonly count: number;
  readonly autoCount: number;
  readonly reason: DayReason;
  readonly holidayName?: string;
}

export interface ScheduledRide {
  readonly day: number;
  readonly month: string;
  readonly inHorizon: boolean;
}

export interface ExpandedCalendar {
  readonly startDate: string;
  readonly endDate: string;
  readonly firstDay: number;
  readonly lastDay: number;
  readonly rides: readonly ScheduledRide[];
  readonly horizonRides: number;
  readonly days: ReadonlyMap<number, CalendarDayInfo>;
  readonly uncoveredYears: readonly number[];
}

export interface SimulatedPass {
  readonly pass: RidePass;
  readonly fromDay: number;
  readonly lastValidDay: number;
  readonly lastRideDay: number;
  readonly used: number;
  readonly inHorizon: number;
  readonly unused: number;
  readonly endedBy: 'exhausted' | 'expired';
  readonly charged: number;
}

export type LedgerEntry =
  | { readonly day: number; readonly kind: 'single' | 'discounted'; readonly paid: number; readonly saved: number }
  | { readonly day: number; readonly kind: 'pass'; readonly passIndex: number; readonly paid: 0 };

export interface SimulationResult {
  readonly total: number;
  readonly paid: number;
  readonly ledger: readonly LedgerEntry[];
  readonly passes: readonly SimulatedPass[];
}

export interface SimulateOptions {
  readonly useDiscount?: boolean;
  readonly threshold?: number;
  readonly settle?: 'used' | 'full';
}

export type PlanChoice = 'single' | RidePass;

export function patternRideCount(pattern: RidePattern, firstDay: number, day: number): number {
  if (pattern.kind === 'weekly') {
    return pattern.days[mondayIndexOf(day)]!;
  }
  if (pattern.kind === 'biweekly') {
    const mondayOf = (d: number) => d - mondayIndexOf(d);
    const weekIndex = Math.floor((mondayOf(day) - mondayOf(firstDay)) / 7);
    const week = ((weekIndex % 2) + 2) % 2 === 0 ? pattern.weekA : pattern.weekB;
    return week[mondayIndexOf(day)]!;
  }
  const len = pattern.days.length;
  const offset = (((day - firstDay) % len) + len) % len;
  return pattern.days[offset]!;
}

export function makeupWorkdayRides(pattern: RidePattern): number {
  const values = pattern.kind === 'biweekly'
    ? [...pattern.weekA, ...pattern.weekB]
    : [...pattern.days];
  const counts = new Map<number, number>();
  let bestValue = 0;
  let bestFreq = 0;
  for (const value of values) {
    if (value <= 0) continue;
    const freq = (counts.get(value) ?? 0) + 1;
    counts.set(value, freq);
    if (freq > bestFreq || (freq === bestFreq && value > bestValue)) {
      bestFreq = freq;
      bestValue = value;
    }
  }
  return bestValue;
}

export interface ExpandCalendarOptions {
  readonly startDate: string;
  readonly endDate?: string;
  readonly months?: number;
  readonly pattern: RidePattern;
  readonly useHolidays?: boolean;
  readonly overrides?: Readonly<Record<string, number>>;
  readonly holidayBook?: HolidayBook;
}

export function expandCalendar(options: ExpandCalendarOptions): ExpandedCalendar {
  const {
    startDate,
    pattern,
    useHolidays = true,
    overrides = {},
    holidayBook = HOLIDAYS,
  } = options;
  const endDate = options.endDate ?? addMonthsInclusiveEnd(startDate, options.months ?? 3);
  const firstDay = dayOf(startDate);
  const lastDay = dayOf(endDate);
  const workdayRides = makeupWorkdayRides(pattern);
  const rides: ScheduledRide[] = [];
  const days = new Map<number, CalendarDayInfo>();

  for (let day = firstDay; day <= lastDay + PASS_VALID_DAYS; day++) {
    const iso = isoOf(day);
    const holiday = useHolidays ? holidayBook.lookup(iso) : undefined;
    const baseCount = patternRideCount(pattern, firstDay, day);
    const autoCount = holiday?.kind === 'off'
      ? 0
      : holiday?.kind === 'work'
        ? workdayRides
        : baseCount;
    const marked = day <= lastDay ? overrides[iso] : undefined;
    const count = marked ?? autoCount;
    const reason: DayReason = marked !== undefined
      ? 'mark'
      : holiday?.kind ?? 'pattern';
    days.set(day, { day, iso, count, autoCount, reason, holidayName: holiday?.name });
    const month = iso.slice(0, 7);
    const inHorizon = day <= lastDay;
    for (let index = 0; index < count; index++) {
      rides.push({ day, month, inHorizon });
    }
  }

  const horizonRides = rides.reduce((sum, ride) => sum + (ride.inHorizon ? 1 : 0), 0);
  const uncoveredYears = useHolidays ? holidayBook.uncoveredYears(firstDay, lastDay) : [];
  return { startDate, endDate, firstDay, lastDay, rides, horizonRides, days, uncoveredYears };
}

export function singleRidePrice(
  spentBefore: number,
  fare: number,
  useDiscount = true,
  threshold = DISCOUNT_THRESHOLDS.final,
): number {
  if (!useDiscount || fare <= 0) return fare;
  if (spentBefore >= threshold) return fare * DISCOUNT_RATE;
  if (spentBefore + fare <= threshold) return fare;
  return threshold - spentBefore + (spentBefore + fare - threshold) * DISCOUNT_RATE;
}

interface PassSpan {
  readonly end: number;
  readonly used: number;
  readonly inHorizon: number;
  readonly lastValidDay: number;
}

function computePassSpan(rides: readonly ScheduledRide[], index: number, pass: RidePass): PassSpan {
  const lastValidDay = rides[index]!.day + PASS_VALID_DAYS - 1;
  let end = index;
  let inHorizon = 0;
  const limit = Math.min(rides.length, index + pass.rides);
  while (end < limit && rides[end]!.day <= lastValidDay) {
    if (rides[end]!.inHorizon) inHorizon++;
    end++;
  }
  return { end, used: end - index, inHorizon, lastValidDay };
}

export function simulateCalendar(
  calendar: ExpandedCalendar,
  fare: number,
  choose: (rideIndex: number, singlesInMonth: number) => PlanChoice,
  options: SimulateOptions = {},
): SimulationResult {
  const {
    useDiscount = true,
    threshold = DISCOUNT_THRESHOLDS.final,
    settle = 'used',
  } = options;
  const { rides, horizonRides } = calendar;
  const ledger: LedgerEntry[] = [];
  const passes: SimulatedPass[] = [];
  let total = 0;
  let paid = 0;
  let currentMonth = '';
  let singles = 0;
  let index = 0;

  while (index < horizonRides) {
    const ride = rides[index]!;
    if (ride.month !== currentMonth) {
      currentMonth = ride.month;
      singles = 0;
    }
    const choice = choose(index, singles);
    if (choice === 'single') {
      const price = singleRidePrice(singles * fare, fare, useDiscount, threshold);
      singles++;
      total += price;
      paid += price;
      ledger.push({
        day: ride.day,
        kind: price < fare - 1e-9 ? 'discounted' : 'single',
        paid: price,
        saved: Math.max(0, fare - price),
      });
      index++;
    } else {
      const span = computePassSpan(rides, index, choice);
      const charged = settle === 'used' ? (choice.price * span.inHorizon) / span.used : choice.price;
      total += charged;
      paid += choice.price;
      const passIndex = passes.length;
      passes.push({
        pass: choice,
        fromDay: ride.day,
        lastValidDay: span.lastValidDay,
        lastRideDay: rides[span.end - 1]!.day,
        used: span.used,
        inHorizon: span.inHorizon,
        unused: choice.rides - span.used,
        endedBy: span.used === choice.rides ? 'exhausted' : 'expired',
        charged,
      });
      for (let cursor = index; cursor < span.end && rides[cursor]!.inHorizon; cursor++) {
        ledger.push({ day: rides[cursor]!.day, kind: 'pass', passIndex, paid: 0 });
      }
      index = span.end;
    }
  }

  return { total, paid, ledger, passes };
}

export function solveOptimalPlan(
  calendar: ExpandedCalendar,
  fare: number,
  options: SimulateOptions = {},
): { readonly cost: number; readonly choose: (rideIndex: number, singlesInMonth: number) => PlanChoice } {
  const {
    useDiscount = true,
    threshold = DISCOUNT_THRESHOLDS.final,
    settle = 'used',
  } = options;
  const { rides, horizonRides } = calendar;
  if (horizonRides === 0) {
    return { cost: 0, choose: () => 'single' };
  }

  const cap = useDiscount && fare > 0 ? Math.ceil(threshold / fare) : 0;
  const stride = cap + 1;
  const bestCost = new Float64Array(horizonRides * stride);
  const bestChoice = new Int8Array(horizonRides * stride);
  const spansByTier = PASSES.map(pass =>
    Array.from({ length: horizonRides }, (_, index) => computePassSpan(rides, index, pass)));

  for (let index = horizonRides - 1; index >= 0; index--) {
    const ride = rides[index]!;
    const nextIsSameMonth = index + 1 < horizonRides && rides[index + 1]!.month === ride.month;
    for (let singles = 0; singles <= cap; singles++) {
      let minCost = Infinity;
      let chosen = -1;

      for (let tier = 0; tier < PASSES.length; tier++) {
        const pass = PASSES[tier]!;
        const span = spansByTier[tier]![index]!;
        const tailCost = span.end < horizonRides
          ? bestCost[span.end * stride + (rides[span.end]!.month === ride.month ? singles : 0)]!
          : 0;
        const passCost = (settle === 'used' ? (pass.price * span.inHorizon) / span.used : pass.price) + tailCost;
        if (passCost < minCost - 1e-9) {
          minCost = passCost;
          chosen = tier;
        }
      }

      const nextSingles = nextIsSameMonth ? Math.min(cap, singles + 1) : 0;
      const singleTail = index + 1 < horizonRides ? bestCost[(index + 1) * stride + nextSingles]! : 0;
      const singleCost = singleRidePrice(singles * fare, fare, useDiscount, threshold) + singleTail;
      if (singleCost < minCost - 1e-9) {
        minCost = singleCost;
        chosen = -1;
      }

      const offset = index * stride + singles;
      bestCost[offset] = minCost;
      bestChoice[offset] = chosen;
    }
  }

  return {
    cost: bestCost[0]!,
    choose(rideIndex, singlesInMonth) {
      if (rideIndex >= horizonRides) return 'single';
      const code = bestChoice[rideIndex * stride + Math.min(cap, singlesInMonth)]!;
      return code >= 0 ? PASSES[code]! : 'single';
    },
  };
}

export const allSinglesChoice = (): PlanChoice => 'single';
export const fixedTierChoice = (pass: RidePass) => (): PlanChoice => pass;

export function formatMoney(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return (Object.is(rounded, -0) ? 0 : rounded).toFixed(1);
}

export function shortDate(day: number): string {
  const iso = isoOf(day);
  return `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
}

export function passCircledMark(index: number): string {
  return index < 20 ? String.fromCodePoint(0x2460 + index) : `${index + 1}`;
}

export function describePassSimulation(
  sim: SimulationResult,
  lastDay: number,
  compact = false,
): string {
  const count = sim.passes.length;
  if (count === 0) return '期间无需乘车（0 次）';
  const expiredUnused = sim.passes.reduce(
    (sum, item) => sum + (item.endedBy === 'expired' ? item.unused : 0),
    0,
  );
  const last = sim.passes[count - 1]!;
  const carryAfter = Math.max(0, last.used - last.inHorizon);

  if (expiredUnused === 0 && carryAfter > 0) {
    if (compact) {
      if (isEndOfMonth(lastDay)) {
        const nextMonth = Number(isoOf(lastDay + 1).slice(5, 7));
        return count === 1
          ? `买 1 张 · 剩 ${carryAfter} 次留到 ${nextMonth} 月用`
          : `买 ${count} 张 · 第 ${count} 张剩 ${carryAfter} 次留到 ${nextMonth} 月用`;
      }
      return `买 ${count} 张 · 剩 ${carryAfter} 次可用到 ${shortDate(last.lastValidDay)}`;
    }
    return count === 1
      ? `买 1 张 · 还剩 ${carryAfter} 次（可用到 ${shortDate(last.lastValidDay)}）`
      : `买 ${count} 张 · 前 ${count - 1} 张用完，第 ${count} 张还剩 ${carryAfter} 次（可用到 ${shortDate(last.lastValidDay)}）`;
  }
  if (expiredUnused === 0) {
    return count === 1 ? '买 1 张 · 刚好用完' : `买 ${count} 张 · 每张都刚好用完`;
  }
  return `买 ${count} 张 · 有 ${expiredUnused} 次过期没用完`;
}

export function describeOptimalSimulation(
  sim: SimulationResult,
  lastDay: number,
  compact = false,
): string {
  const singleCount = sim.ledger.reduce((sum, item) => sum + (item.kind !== 'pass' ? 1 : 0), 0);
  if (sim.passes.length === 0 && singleCount === 0) {
    return '期间无需乘车（0 次）';
  }
  if (sim.passes.length === 0) {
    return compact ? `全程刷单程 · ${singleCount} 次` : `全程直接刷单程（共 ${singleCount} 次）`;
  }

  const countsByTier = new Map<number, number>();
  for (const item of sim.passes) {
    countsByTier.set(item.pass.rides, (countsByTier.get(item.pass.rides) ?? 0) + 1);
  }
  const tierParts = [...countsByTier.entries()].map(([rides, count]) => `${count} 张 ${rides} 次票`);
  const baseCombo = tierParts.join(' + ') + (singleCount > 0 ? ` + ${singleCount} 次单程` : '');
  const last = sim.passes[sim.passes.length - 1]!;
  const carryAfter = Math.max(0, last.used - last.inHorizon);
  if (compact) {
    if (carryAfter > 0) {
      const tail = isEndOfMonth(lastDay)
        ? `留到 ${Number(isoOf(lastDay + 1).slice(5, 7))} 月`
        : `可用到 ${shortDate(last.lastValidDay)}`;
      return `${baseCombo} · 剩 ${carryAfter} 次${tail}`;
    }
    return baseCombo;
  }

  let suffix = '';
  if (carryAfter > 0) {
    const mixedTiers = countsByTier.size > 1;
    if (isEndOfMonth(lastDay)) {
      const nextMonth = Number(isoOf(lastDay + 1).slice(5, 7));
      const which = mixedTiers
        ? `最后那张 ${last.pass.rides} 次票`
        : sim.passes.length === 1
          ? '最后'
          : `第 ${sim.passes.length} 张`;
      suffix = `（${which}剩 ${carryAfter} 次留到 ${nextMonth} 月用）`;
    } else {
      const which = mixedTiers ? `最后那张 ${last.pass.rides} 次票还` : '还';
      suffix = `（${which}剩 ${carryAfter} 次可用到 ${shortDate(last.lastValidDay)}）`;
    }
  }
  return `买 ${baseCombo}${suffix}`;
}

export interface CalendarComparisonRow {
  readonly key: string;
  readonly name: string;
  readonly shortName: string;
  readonly howFull: string;
  readonly howCompact: string;
  readonly cost: number;
  readonly totalText: string;
  readonly monthlyText: string;
  readonly diffText: string;
  readonly estimated?: true;
  readonly excluded?: true;
  readonly best?: true;
  readonly sim: SimulationResult;
  readonly unitFare: number;
  readonly threshold: number;
}

export interface CalendarComparison {
  readonly rows: readonly CalendarComparisonRow[];
  readonly bestRow: CalendarComparisonRow;
}

export interface BuildComparisonOptions {
  readonly calendar: ExpandedCalendar;
  readonly months: number;
  readonly newFare: number;
  readonly useDiscount: boolean;
  readonly km?: number;
  readonly schemes?: readonly FareScheme[];
}

export function compareCalendarPlans(options: BuildComparisonOptions): CalendarComparison {
  const { calendar, months, newFare, useDiscount, km, schemes } = options;
  const rawRows: Array<Omit<CalendarComparisonRow, 'totalText' | 'monthlyText' | 'diffText' | 'best'>> = [];
  const pushSingle = (key: string, name: string, shortName: string, unitFare: number, threshold: number, excluded?: true) => {
    const sim = simulateCalendar(calendar, unitFare, allSinglesChoice, { useDiscount, threshold });
    rawRows.push({
      key, name, shortName, cost: sim.total, estimated: excluded, excluded, sim, unitFare, threshold,
      howFull: `${unitFare} 元/次，${useDiscount ? `月满 ${threshold} 元后 9 折` : '不计满额折扣'}`,
      howCompact: `${unitFare} 元/次 · ${useDiscount ? `满 ${threshold} 后 9 折` : '原价计费'}`,
    });
  };

  if (km !== undefined && schemes) {
    for (const scheme of schemes) {
      const short = scheme.key === 'cur'
        ? '老方案（单程）'
        : scheme.key === 'final'
          ? '新方案（单程）'
          : `${scheme.name.replace('（未采纳）', '')}（单程）`;
      pushSingle(
        `single-${scheme.key}`, `${scheme.name}（单程）`, short,
        scheme.key === 'final' ? newFare : scheme.fn(km),
        DISCOUNT_THRESHOLDS[scheme.key],
        scheme.key === 'cur' ? true : undefined,
      );
    }
  } else {
    pushSingle('single-final', '新方案（2026-12）（单程）', '新方案（单程）', newFare, DISCOUNT_THRESHOLDS.final);
  }

  const simOpts = { useDiscount, threshold: DISCOUNT_THRESHOLDS.final };
  for (const pass of PASSES) {
    const sim = simulateCalendar(calendar, newFare, fixedTierChoice(pass), simOpts);
    const label = `计次票 ${pass.rides} 次`;
    rawRows.push({
      key: `pass-${pass.rides}`, name: label, shortName: label, cost: sim.total, sim,
      unitFare: newFare, threshold: DISCOUNT_THRESHOLDS.final,
      howFull: describePassSimulation(sim, calendar.lastDay, false),
      howCompact: describePassSimulation(sim, calendar.lastDay, true),
    });
  }

  const bestSim = simulateCalendar(calendar, newFare, solveOptimalPlan(calendar, newFare, simOpts).choose, simOpts);
  rawRows.push({
    key: 'best', name: '推荐买法', shortName: '推荐买法', cost: bestSim.total, sim: bestSim,
    unitFare: newFare, threshold: DISCOUNT_THRESHOLDS.final,
    howFull: describeOptimalSimulation(bestSim, calendar.lastDay, false),
    howCompact: describeOptimalSimulation(bestSim, calendar.lastDay, true),
  });

  const eligible = rawRows.filter(row => !row.excluded);
  const minCost = eligible.reduce((lowest, row) => Math.min(lowest, row.cost), Infinity);
  const bestKey = eligible.find(row => row.key === 'best' && row.cost <= minCost + 1e-6)?.key
    ?? eligible.find(row => row.cost <= minCost + 1e-6)!.key;

  const rows: CalendarComparisonRow[] = rawRows.map(row => {
    const isBest = row.key === bestKey;
    const delta = row.cost - minCost;
    const diffText = row.excluded
      ? '不参与评比'
      : isBest || Math.abs(delta) < 0.05
        ? (isBest ? '最低' : '持平')
        : delta > 0
          ? `+¥ ${formatMoney(delta)}`
          : `−¥ ${formatMoney(Math.abs(delta))}`;
    return {
      ...row,
      best: isBest ? true : undefined,
      totalText: formatMoney(row.cost),
      monthlyText: formatMoney(row.cost / Math.max(1, months)),
      diffText,
    };
  });

  const bestRow = rows.find(row => row.best) ?? rows[rows.length - 1]!;
  return { rows, bestRow };
}

export interface PurchaseStep {
  readonly dotClass: 'c0' | 'c1' | 'cs';
  readonly mark: string;
  readonly what: string;
  readonly note: string;
  readonly amount: string;
  readonly amountNote: string;
}

export interface PurchaseChecklist {
  readonly steps: readonly PurchaseStep[];
  readonly amortizedTotal: number;
  readonly paidTotal: number;
}

function formatCleanAmount(value: number): string {
  const text = formatMoney(value);
  return text.endsWith('.0') ? text.slice(0, -2) : text;
}

function explainSingleBridge(
  calendar: ExpandedCalendar,
  sim: SimulationResult,
  groupStart: number,
  groupEnd: number,
  unitFare: number,
  threshold: number,
  useDiscount: boolean,
): string {
  const count = groupEnd - groupStart + 1;
  if (sim.passes.length === 0) {
    const saved = sim.ledger.reduce(
      (sum, entry) => sum + (entry.kind !== 'pass' ? entry.saved : 0),
      0,
    );
    if (useDiscount && saved > 0.04) {
      return `按自然月累计，满 ${threshold} 元后超出部分享 9 折（共省 ¥${formatMoney(saved)}）`;
    }
    return `每次 ${unitFare} 元，直接刷卡或扫码进站`;
  }

  const toDay = sim.ledger[groupEnd]!.day;
  const nextEntry = sim.ledger[groupEnd + 1];
  const searchLimit = nextEntry ? nextEntry.day - 1 : Math.min(calendar.lastDay, toDay + 10);

  let holidayName: string | undefined;
  let holidayDays = 0;
  let markRestDays = 0;
  for (let day = toDay + 1; day <= searchLimit; day++) {
    const info = calendar.days.get(day);
    if (info?.reason === 'off') {
      holidayName ??= info.holidayName;
      if (info.holidayName === holidayName) holidayDays++;
    } else if (info?.reason === 'mark' && info.count === 0) {
      markRestDays++;
    }
  }

  if (holidayName && holidayDays > 0) {
    const shortHol = holidayName === '劳动节' ? '五一' : holidayName.length > 2 ? holidayName.replace(/节$/, '') : holidayName;
    return holidayDays >= 5
      ? `马上放 ${holidayDays} 天${shortHol}假，节前不开新票，免得假期白占天数`
      : `后面就是${holidayName}假期，放完假再开新票，免得假期白占天数`;
  }
  if (markRestDays > 0) {
    return '后面有请假休息日，休完再开新票更划算';
  }
  if (!nextEntry) {
    return `临近统计结束，剩下 ${count} 次零头直接刷单程更划算`;
  }
  return `两张计次票之间差 ${count} 次，零头刷单程比提前开新票更划算`;
}

export function buildPurchaseChecklist(
  calendar: ExpandedCalendar,
  sim: SimulationResult,
  options: { readonly unitFare: number; readonly threshold?: number; readonly useDiscount?: boolean },
): PurchaseChecklist {
  const {
    unitFare,
    threshold = DISCOUNT_THRESHOLDS.final,
    useDiscount = true,
  } = options;
  const steps: PurchaseStep[] = [];
  const { ledger } = sim;
  let index = 0;

  while (index < ledger.length) {
    const entry = ledger[index]!;
    let end = index;
    while (
      end + 1 < ledger.length
      && (entry.kind === 'pass'
        ? ledger[end + 1]!.kind === 'pass' && (ledger[end + 1] as Extract<LedgerEntry, { kind: 'pass' }>).passIndex === entry.passIndex
        : ledger[end + 1]!.kind !== 'pass')
    ) {
      end++;
    }

    if (entry.kind === 'pass') {
      const pass = sim.passes[entry.passIndex]!;
      const partial = pass.inHorizon < pass.used;
      const fromInfo = calendar.days.get(pass.fromDay);
      const wd = WEEKDAY_NAMES[weekdayOf(pass.fromDay)]!;
      const dayNote = fromInfo?.reason === 'work'
        ? `周${wd}补班`
        : fromInfo?.reason === 'mark'
          ? `周${wd}·手动调整`
          : `周${wd}`;
      let note: string;
      if (partial) {
        const endAtMonthEnd = isEndOfMonth(calendar.lastDay);
        const endLabel = endAtMonthEnd
          ? `${Number(isoOf(calendar.lastDay).slice(5, 7))} 月底`
          : `${shortDate(calendar.lastDay)} `;
        const nextLabel = endAtMonthEnd
          ? ` ${Number(isoOf(calendar.lastDay + 1).slice(5, 7))} 月接着用`
          : '之后接着用';
        const afterRides = pass.used - pass.inHorizon;
        note = pass.unused > 0
          ? `到 ${endLabel}坐 ${pass.inHorizon} 次，之后还能坐 ${afterRides} 次（另有 ${pass.unused} 次到 ${shortDate(pass.lastValidDay)} 过期）`
          : `到 ${endLabel}坐 ${pass.inHorizon} 次，剩下 ${afterRides} 次${nextLabel}（${shortDate(pass.lastValidDay)} 到期）`;
      } else if (pass.endedBy === 'exhausted') {
        note = `用到 ${shortDate(pass.lastRideDay)} 刚好坐完（有效期到 ${shortDate(pass.lastValidDay)}）`;
      } else {
        note = `到 ${shortDate(pass.lastValidDay)} 到期共坐 ${pass.used} 次，剩 ${pass.unused} 次过期没用完`;
      }
      steps.push({
        dotClass: entry.passIndex % 2 === 0 ? 'c0' : 'c1',
        mark: String(entry.passIndex + 1),
        what: `${shortDate(pass.fromDay)}（${dayNote}）买并激活 ${pass.pass.rides} 次票`,
        note,
        amount: partial ? `折算 ¥${formatMoney(pass.charged)}` : `¥${pass.pass.price}`,
        amountNote: partial ? `买票付 ¥${pass.pass.price}` : '',
      });
    } else {
      const count = end - index + 1;
      const fromDay = ledger[index]!.day;
      const toDay = ledger[end]!.day;
      const hadEarlierPassSameDay = index > 0 && ledger[index - 1]!.kind === 'pass' && ledger[index - 1]!.day === fromDay;
      const fromLabel = hadEarlierPassSameDay ? `${shortDate(fromDay)} 晚` : shortDate(fromDay);
      const rangeLabel = fromDay === toDay ? fromLabel : `${fromLabel}–${shortDate(toDay)}`;
      let groupPaid = 0;
      for (let cursor = index; cursor <= end; cursor++) {
        groupPaid += ledger[cursor]!.paid;
      }
      steps.push({
        dotClass: 'cs',
        mark: '单',
        what: `${rangeLabel} 刷 ${count} 次单程`,
        note: explainSingleBridge(calendar, sim, index, end, unitFare, threshold, useDiscount),
        amount: `¥${formatCleanAmount(groupPaid)}`,
        amountNote: '',
      });
    }

    index = end + 1;
  }

  return { steps, amortizedTotal: sim.total, paidTotal: sim.paid };
}

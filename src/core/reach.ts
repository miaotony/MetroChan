import { LINE_ORDER } from '../data/lines.ts';
import { METRO_DATA } from '../data/network.ts';
import type { OfficialFareSummary } from '../data/official.ts';
import { calculateCosts, type CostRow } from './cost.ts';
import { FARES, fareCurrent, fareFinal } from './fares.ts';
import { dijkstra, lineAdj } from './route.ts';

export const MIN_REACH_FARE = 3;
export const MAX_REACH_FARE = 15;
export const BUS_TRANSFER_DISCOUNT = 1;

export function clampReachFare(value: number): number {
  if (!Number.isFinite(value)) return 4;
  return Math.min(MAX_REACH_FARE, Math.max(MIN_REACH_FARE, Math.round(value)));
}

export interface StationReach {
  readonly name: string;
  readonly km: number;
  readonly fare: number;
  readonly oldFare: number;
  readonly minutes?: number;
  readonly transfers?: number;
  readonly lineType: string;
  readonly estimated: boolean;
  readonly reachable: boolean;
  readonly oldReachable: boolean;
  readonly isOrigin: boolean;
  readonly isBoundary: boolean;
  readonly isTransfer: boolean;
}

export interface NextOverStop {
  readonly name: string;
  readonly fare: number;
}

export interface LineLimitStop {
  readonly station: string;
  readonly kind: 'boundary' | 'terminus';
  readonly fare: number;
  readonly km: number;
  readonly minutes?: number;
  readonly lineType: string;
  readonly estimated: boolean;
  readonly otherLines: readonly string[];
  readonly nextStops: readonly NextOverStop[];
}

export interface LineReachGroup {
  readonly line: string;
  readonly reachableCount: number;
  readonly totalCount: number;
  readonly allReachable: boolean;
  readonly stops: readonly LineLimitStop[];
}

export interface EdgeReach {
  readonly a: string;
  readonly b: string;
  readonly line: string;
  readonly status: 'reachable' | 'old-only' | 'frontier' | 'beyond';
}

export interface ReachAnalysis {
  readonly origin: string;
  readonly maxFare: number;
  readonly totalDestinations: number;
  readonly reachableCount: number;
  readonly exactTierCount: number;
  readonly boundaryCount: number;
  readonly oldReachableCount: number;
  readonly droppedCount: number;
  readonly suburbanCount: number;
  readonly estimatedCount: number;
  readonly stations: Readonly<Record<string, StationReach>>;
  readonly lineGroups: readonly LineReachGroup[];
  readonly edges: readonly EdgeReach[];
}

export function analyzeReachability(
  origin: string,
  rawMaxFare: number,
  official: ReadonlyMap<string, OfficialFareSummary>,
): ReachAnalysis | null {
  if (!Object.hasOwn(METRO_DATA.stations, origin)) return null;
  const maxFare = clampReachFare(rawMaxFare);
  const route = dijkstra(origin);
  const stationNames = Object.keys(METRO_DATA.stations);

  const draft: Record<string, Omit<StationReach, 'isBoundary'>> = {};
  for (const name of stationNames) {
    const isOrigin = name === origin;
    const connected = isOrigin || name in route.dist;
    const km = isOrigin || !connected ? 0 : route.dist[name] / 1000;
    const oldFare = isOrigin ? 0 : fareCurrent(km);
    const info = isOrigin ? undefined : official.get(name);
    const fare = isOrigin ? 0 : info ? info.p : fareFinal(km);
    const estimated = !isOrigin && !info;
    const lineType = isOrigin ? 'URBAN' : info?.lt ?? 'URBAN';
    draft[name] = {
      name,
      km,
      fare,
      oldFare,
      minutes: info?.min,
      transfers: info?.tr,
      lineType,
      estimated,
      reachable: isOrigin || (connected && fare <= maxFare),
      oldReachable: isOrigin || (connected && oldFare <= maxFare),
      isOrigin,
      isTransfer: (METRO_DATA.stations[name]?.length ?? 0) > 1,
    };
  }

  const boundarySet = new Set<string>();
  const lineGroups: LineReachGroup[] = [];
  const orderedLines = LINE_ORDER.filter(line => METRO_DATA.lines[line]?.length);

  for (const line of orderedLines) {
    const sequence = METRO_DATA.lines[line] ?? [];
    const adj = lineAdj(line);
    let reachableOnLine = 0;
    for (const name of sequence) {
      if (draft[name]?.reachable) reachableOnLine++;
    }
    if (reachableOnLine === 0) continue;

    const stops: LineLimitStop[] = [];
    const seen = new Set<string>();
    for (const name of sequence) {
      if (seen.has(name)) continue;
      seen.add(name);
      const info = draft[name];
      if (!info || !info.reachable || info.isOrigin) continue;

      const uniqueNeighbors = [...new Set(adj[name] ?? [])];
      const overNeighbors = uniqueNeighbors.filter(next => draft[next] && !draft[next].reachable);
      const otherLines = (METRO_DATA.stations[name] ?? []).filter(item => item !== line);

      if (overNeighbors.length > 0) {
        boundarySet.add(name);
        stops.push({
          station: name,
          kind: 'boundary',
          fare: info.fare,
          km: info.km,
          minutes: info.minutes,
          lineType: info.lineType,
          estimated: info.estimated,
          otherLines,
          nextStops: overNeighbors.map(next => ({ name: next, fare: draft[next].fare })),
        });
      } else if (uniqueNeighbors.length === 1) {
        stops.push({
          station: name,
          kind: 'terminus',
          fare: info.fare,
          km: info.km,
          minutes: info.minutes,
          lineType: info.lineType,
          estimated: info.estimated,
          otherLines,
          nextStops: [],
        });
      }
    }

    const allReachable = sequence.length > 0 && reachableOnLine === sequence.length;
    if (stops.length > 0 || allReachable) {
      lineGroups.push({
        line,
        reachableCount: reachableOnLine,
        totalCount: sequence.length,
        allReachable,
        stops,
      });
    }
  }

  const stations: Record<string, StationReach> = {};
  let reachableCount = 0;
  let exactTierCount = 0;
  let oldReachableCount = 0;
  let droppedCount = 0;
  let suburbanCount = 0;
  let estimatedCount = 0;

  for (const name of stationNames) {
    const base = draft[name];
    const isBoundary = boundarySet.has(name);
    stations[name] = { ...base, isBoundary };
    if (base.isOrigin) continue;
    if (base.reachable) {
      reachableCount++;
      if (base.fare === maxFare) exactTierCount++;
      if (base.lineType !== 'URBAN') suburbanCount++;
      if (base.estimated) estimatedCount++;
    }
    if (base.oldReachable) {
      oldReachableCount++;
      if (!base.reachable) droppedCount++;
    }
  }

  const edges: EdgeReach[] = METRO_DATA.edges.map(edge => {
    const left = stations[edge.a];
    const right = stations[edge.b];
    const leftOk = left?.reachable ?? false;
    const rightOk = right?.reachable ?? false;
    let status: EdgeReach['status'];
    if (leftOk && rightOk) status = 'reachable';
    else if ((left?.oldReachable ?? false) && (right?.oldReachable ?? false)) status = 'old-only';
    else if (leftOk !== rightOk) status = 'frontier';
    else status = 'beyond';
    return { a: edge.a, b: edge.b, line: edge.l, status };
  });

  return {
    origin,
    maxFare,
    totalDestinations: stationNames.length - 1,
    reachableCount,
    exactTierCount,
    boundaryCount: boundarySet.size,
    oldReachableCount,
    droppedCount,
    suburbanCount,
    estimatedCount,
    stations,
    lineGroups,
    edges,
  };
}

export interface TransitPayInput {
  readonly metroFare: number;
  readonly busEnabled: boolean;
  readonly busFare: number;
  readonly rides: number;
  readonly useDiscount: boolean;
}

export interface TransitPlanCost {
  readonly key: 'card' | 'metro-qr' | 'pass';
  readonly title: string;
  readonly subtitle: string;
  readonly singleBase: number;
  readonly singleAfterThreshold?: number;
  readonly metroMonthly: number;
  readonly busMonthly: number;
  readonly totalMonthly: number;
  readonly avgPerRide: number;
  readonly transferSavedPerRide: number;
}

export interface TransitPayComparison {
  readonly metroFare: number;
  readonly busEnabled: boolean;
  readonly busFare: number;
  readonly discountedBusFare: number;
  readonly rides: number;
  readonly useDiscount: boolean;
  readonly card: TransitPlanCost;
  readonly metroQr: TransitPlanCost;
  readonly pass: TransitPlanCost & { readonly passLabel: string; readonly passDetail: string };
  readonly bestKey: 'card' | 'pass';
  readonly passMinusCardMonthly: number;
  readonly qrMinusCardMonthly: number;
  readonly stepDownSaveOneTierMonthly: number;
}

function formatPassChoice(row: Exclude<CostRow, { kind: 'single' }>): { label: string; detail: string } {
  if (row.kind === 'pass') {
    const label = `计次票 ${row.pass.rides} 次`;
    const detail = row.extraRides > 0 ? `${row.pass.price} 元 + ${row.extraRides} 次单程` : `${row.pass.price} 元`;
    return { label, detail };
  }
  const label = `计次票 ${row.passes.map(item => item.rides).join(' + ')} 次`;
  const total = row.passes.reduce((sum, item) => sum + item.price, 0);
  const detail = row.extraRides > 0
    ? `${row.passes.length} 张 ${total} 元 + ${row.extraRides} 次单程`
    : `${row.passes.length} 张 ${total} 元`;
  return { label, detail };
}

function metroMonthlyWithThreshold(unitFare: number, rides: number, useDiscount: boolean): number {
  const subtotal = unitFare * rides;
  return useDiscount && subtotal > 90 ? 90 + (subtotal - 90) * 0.9 : subtotal;
}

export function compareTransitPay(input: TransitPayInput): TransitPayComparison {
  const metroFare = clampReachFare(input.metroFare);
  const rides = Math.max(1, Math.min(200, Math.round(input.rides || 44)));
  const busEnabled = Boolean(input.busEnabled);
  const busFare = busEnabled ? Math.max(0, Math.round((Number.isFinite(input.busFare) ? input.busFare : 2) * 10) / 10) : 0;
  const transferSaved = busEnabled ? Math.min(BUS_TRANSFER_DISCOUNT, busFare) : 0;
  const discountedBusFare = Math.max(0, Math.round((busFare - transferSaved) * 10) / 10);

  const metroMonthly = metroMonthlyWithThreshold(metroFare, rides, input.useDiscount);
  const cardBusMonthly = discountedBusFare * rides;
  const cardTotal = metroMonthly + cardBusMonthly;

  const fullBusMonthly = busFare * rides;
  const qrTotal = metroMonthly + fullBusMonthly;

  const finalScheme = FARES.find(scheme => scheme.key === 'final')!;
  const costResult = calculateCosts(0, rides, input.useDiscount, [finalScheme], metroFare);
  const passRows = costResult.rows.filter((row): row is Exclude<CostRow, { kind: 'single' }> => row.kind !== 'single');
  const cheapestPassRow = passRows.reduce((best, row) => row.cost < best.cost ? row : best);
  const { label: passLabel, detail: passDetail } = formatPassChoice(cheapestPassRow);
  const passTotal = cheapestPassRow.cost + fullBusMonthly;

  const card: TransitPlanCost = {
    key: 'card',
    title: '交通卡 / 公共交通码 / 随申码',
    subtitle: busEnabled
      ? `同卡或同渠道 120 分钟换乘立减 ${transferSaved} 元${input.useDiscount ? ' · 满 90 元后 9 折' : ''}`
      : input.useDiscount ? '地铁月累计满 90 元后超出部分 9 折' : '按单程基准价扣费',
    singleBase: metroFare + discountedBusFare,
    singleAfterThreshold: input.useDiscount ? Math.round((metroFare * 0.9 + discountedBusFare) * 100) / 100 : undefined,
    metroMonthly,
    busMonthly: cardBusMonthly,
    totalMonthly: cardTotal,
    avgPerRide: cardTotal / rides,
    transferSavedPerRide: transferSaved,
  };

  const metroQr: TransitPlanCost = {
    key: 'metro-qr',
    title: '大都会码 / 银联卡 + 另刷公交',
    subtitle: '或地铁与公交混用不同码/不同渠道，无 1 元换乘优惠',
    singleBase: metroFare + busFare,
    singleAfterThreshold: input.useDiscount ? Math.round((metroFare * 0.9 + busFare) * 100) / 100 : undefined,
    metroMonthly,
    busMonthly: fullBusMonthly,
    totalMonthly: qrTotal,
    avgPerRide: qrTotal / rides,
    transferSavedPerRide: 0,
  };

  const pass = {
    key: 'pass' as const,
    title: passLabel,
    subtitle: busEnabled
      ? `${passDetail} · 不享公交换乘优惠，公交另付 ${busFare} 元/次`
      : `${passDetail} · 激活当日及之后 30 个自然日的运营时段内有效，不与满额优惠同享`,
    passLabel,
    passDetail,
    singleBase: cheapestPassRow.cost / rides + busFare,
    metroMonthly: cheapestPassRow.cost,
    busMonthly: fullBusMonthly,
    totalMonthly: passTotal,
    avgPerRide: passTotal / rides,
    transferSavedPerRide: 0,
  };

  const higherTierCardTotal = metroMonthlyWithThreshold(metroFare + 1, rides, input.useDiscount) + cardBusMonthly;

  return {
    metroFare,
    busEnabled,
    busFare,
    discountedBusFare,
    rides,
    useDiscount: input.useDiscount,
    card,
    metroQr,
    pass,
    bestKey: cardTotal <= passTotal ? 'card' : 'pass',
    passMinusCardMonthly: passTotal - cardTotal,
    qrMinusCardMonthly: qrTotal - cardTotal,
    stepDownSaveOneTierMonthly: higherTierCardTotal - cardTotal,
  };
}

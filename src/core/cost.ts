import { fareFinal, type FareKey, type FareScheme } from './fares.ts';

export interface RidePass {
  readonly rides: number;
  readonly price: number;
}

export type CostRow =
  | { readonly kind: 'single'; readonly scheme: FareScheme; readonly unitFare: number; readonly cost: number }
  | { readonly kind: 'pass'; readonly pass: RidePass; readonly extraRides: number; readonly cost: number }
  | { readonly kind: 'renew'; readonly passes: readonly RidePass[]; readonly extraRides: number; readonly cost: number };

export interface CostComparison {
  readonly rows: readonly CostRow[];
  readonly best: CostRow;
}

export const DISCOUNT_RATE = 0.9;
export const DISCOUNT_THRESHOLDS: Record<FareKey, number> = { cur: 70, final: 90, p1: 100, p2: 100 };
export const PASSES: readonly RidePass[] = [
  { rides: 35, price: 190 }, { rides: 45, price: 210 }, { rides: 60, price: 270 }, { rides: 90, price: 390 },
];
const MAX_RENEWED_PASSES = 4;

function cheapestRenewal(rides: number, extraFare: number): Extract<CostRow, { kind: 'renew' }> | undefined {
  let best: Extract<CostRow, { kind: 'renew' }> | undefined;
  const search = (start: number, chosen: RidePass[]): void => {
    if (chosen.length >= 2) {
      const capacity = chosen.reduce((sum, pass) => sum + pass.rides, 0);
      const extraRides = Math.max(0, rides - capacity);
      const cost = chosen.reduce((sum, pass) => sum + pass.price, 0) + extraRides * extraFare;
      if (!best || cost < best.cost) {
        best = { kind: 'renew', passes: [...chosen].sort((a, b) => b.rides - a.rides), extraRides, cost };
      }
    }
    if (chosen.length === MAX_RENEWED_PASSES) return;
    for (let index = start; index < PASSES.length; index++) search(index, [...chosen, PASSES[index]!]);
  };
  search(0, []);
  return best;
}

export function calculateCosts(km: number, rides: number, useDisc: boolean, schemes: readonly FareScheme[], officialFare?: number): CostComparison {
  const rows: CostRow[] = schemes.map(scheme => {
    const unitFare = officialFare !== undefined && scheme.key === 'final' ? officialFare : scheme.fn(km);
    const subtotal = unitFare * rides;
    const threshold = DISCOUNT_THRESHOLDS[scheme.key];
    const cost = useDisc && subtotal > threshold ? threshold + (subtotal - threshold) * DISCOUNT_RATE : subtotal;
    return { kind: 'single', scheme, unitFare, cost };
  });

  const extraFare = officialFare ?? fareFinal(km);
  let cheapestPass = Infinity;
  for (const pass of PASSES) {
    const extraRides = rides > pass.rides ? rides - pass.rides : 0;
    const cost = extraRides > 0 ? pass.price + extraRides * extraFare : pass.price;
    rows.push({ kind: 'pass', pass, extraRides, cost });
    cheapestPass = Math.min(cheapestPass, cost);
  }

  const renewal = cheapestRenewal(rides, extraFare);
  if (renewal && renewal.cost < cheapestPass) rows.push(renewal);

  const eligible = rows.filter(row => row.kind !== 'single' || row.scheme.key !== 'cur');
  const best = eligible.reduce((cheapest, row) => row.cost < cheapest.cost ? row : cheapest);
  return { rows, best };
}

import { clampReachFare, MAX_REACH_FARE, MIN_REACH_FARE } from './reach.ts';

export interface ReachConfig {
  readonly maxFare: number;
  readonly busEnabled: boolean;
  readonly busFare: number;
  readonly rides: number;
  readonly useDiscount: boolean;
  readonly showOld: boolean;
  readonly onlyHub: boolean;
}

const INT_RE = /^\d{1,3}$/;

export function encodeReachParam(config: ReachConfig): string {
  const maxFare = clampReachFare(Math.trunc(config.maxFare) || 4);
  const rides = Math.max(1, Math.min(200, Math.trunc(config.rides) || 44));
  const busFare = Math.max(1, Math.min(20, Math.trunc(config.busFare) || 2));
  const parts = ['1', String(maxFare)];
  if (!config.busEnabled) parts.push('b0');
  else if (busFare !== 2) parts.push(`b${busFare}`);
  if (rides !== 44) parts.push(`r${rides}`);
  if (!config.useDiscount) parts.push('d0');
  if (config.showOld) parts.push('o1');
  if (config.onlyHub) parts.push('h1');
  return parts.join('.');
}

export function decodeReachParam(raw: string | null | undefined): ReachConfig | null {
  if (!raw) return null;
  const parts = raw.trim().split('.');
  if (parts.length < 2 || parts[0] !== '1' || !INT_RE.test(parts[1]!)) return null;
  const maxFare = Number(parts[1]);
  if (maxFare < MIN_REACH_FARE || maxFare > MAX_REACH_FARE) return null;

  let busEnabled = true;
  let busFare = 2;
  let rides = 44;
  let useDiscount = true;
  let showOld = false;
  let onlyHub = false;

  for (let index = 2; index < parts.length; index++) {
    const ext = parts[index]!;
    if (ext === 'b0') {
      busEnabled = false;
    } else if (ext.startsWith('b') && INT_RE.test(ext.slice(1))) {
      const parsedBus = Number(ext.slice(1));
      if (parsedBus >= 1 && parsedBus <= 20) {
        busEnabled = true;
        busFare = parsedBus;
      }
    } else if (ext.startsWith('r') && INT_RE.test(ext.slice(1))) {
      const parsedRides = Number(ext.slice(1));
      if (parsedRides >= 1 && parsedRides <= 200) rides = parsedRides;
    } else if (ext === 'd0' || ext === 'd1') {
      useDiscount = ext === 'd1';
    } else if (ext === 'o0' || ext === 'o1') {
      showOld = ext === 'o1';
    } else if (ext === 'h0' || ext === 'h1') {
      onlyHub = ext === 'h1';
    }
  }

  return { maxFare, busEnabled, busFare, rides, useDiscount, showOld, onlyHub };
}

import { decodeRouteBlock, ROUTE_BLOCK_SIZE } from './route-pack.ts';

export interface ExtraMapLayer {
  name: string;
  kind: 'suburban' | 'railway';
  paths: string[];
}

export interface SuburbanMapLine {
  name: string;
  kind: 'suburban' | 'railway';
  color?: string;
  stations?: string[];
  independent?: string[];
  py?: Record<string, [string, string]>;
  seg?: Record<string, string>;
  base?: string[];
}

export interface SuburbanMapOverlay {
  st?: Record<string, [number, number]>;
  seg?: Record<string, string>;
  lines: SuburbanMapLine[];
}

export interface MapGeometry {
  st: Record<string, [number, number]>;
  base: string[];
  seg: Record<string, string>;
  extra?: ExtraMapLayer[];
}

function joinContiguousPaths(segments: string[]): string[] {
  const joined: string[] = [];
  let lastEnd = '';
  for (const segment of segments) {
    if (!segment.startsWith('M')) continue;
    const points = segment.slice(1).split('L');
    if (points.length < 2) continue;
    if (joined.length && points[0] === lastEnd) {
      joined[joined.length - 1] += 'L' + points.slice(1).join('L');
    } else {
      joined.push(segment);
    }
    lastEnd = points[points.length - 1];
  }
  return joined;
}

export function mergeSuburbanMap(geometry: MapGeometry, overlay: SuburbanMapOverlay): MapGeometry {
  const st: MapGeometry['st'] = { ...geometry.st, ...overlay.st };
  const seg: MapGeometry['seg'] = { ...geometry.seg, ...overlay.seg };
  const extra: ExtraMapLayer[] = [...(geometry.extra ?? [])];
  for (const line of overlay.lines) {
    const rawPaths: string[] = [...(line.base ?? [])];
    if (line.seg) {
      for (const [pair, path] of Object.entries(line.seg)) {
        seg[`${pair}|${line.name}`] = path;
        rawPaths.push(path);
      }
    }
    const paths = joinContiguousPaths(rawPaths);
    if (paths.length) extra.push({ name: line.name, kind: line.kind, paths });
  }
  return { st, base: geometry.base, seg, extra };
}

export interface OfficialRouteOption {
  name: string;
  desc: string;
  min: number;
  tr: number;
}

export interface OfficialRouteGroup {
  n: string;
  p?: number;
  dt?: number;
  sy?: number;
  opts: OfficialRouteOption[];
}

export interface OfficialPair {
  p: number;
  lt: string;
  sp?: number;
  r: OfficialRouteGroup[];
}

export function createOfficialData(
  order: readonly string[],
  readRoute: (first: number) => Promise<Uint8Array>,
  readMap: () => Promise<Uint8Array>,
) {
  const index = new Map(order.map((name, id) => [name, id]));
  const blocks = new Map<number, ReturnType<typeof loadBlock>>();
  let geometry: Promise<MapGeometry | null> | undefined;

  async function loadBlock(first: number) {
    const block = decodeRouteBlock(await readRoute(first), order);
    return block.first === first ? block : null;
  }

  async function readGeometry(): Promise<MapGeometry> {
    const json = new TextDecoder('utf-8', { fatal: true }).decode(await readMap());
    return JSON.parse(json);
  }

  function loadGeometry(): Promise<MapGeometry | null> {
    return geometry ??= readGeometry().catch(() => null);
  }

  async function officialPair(from: string, to: string): Promise<{ pair: OfficialPair | null; reversed: boolean }> {
    const fromId = index.get(from);
    const toId = index.get(to);
    if (fromId === undefined || toId === undefined || fromId === toId) {
      return { pair: null, reversed: false };
    }

    const lower = Math.min(fromId, toId);
    const upper = Math.max(fromId, toId);
    const first = lower - lower % ROUTE_BLOCK_SIZE;
    const reversed = fromId > toId;
    let pending = blocks.get(first);
    if (!pending) {
      pending = loadBlock(first);
      blocks.set(first, pending);
    }
    try {
      return { pair: (await pending)?.pair(lower, upper) ?? null, reversed };
    } catch {
      return { pair: null, reversed };
    }
  }

  return { officialPair, loadGeometry };
}

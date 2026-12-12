import { decodeRouteBlock, ROUTE_BLOCK_SIZE, type OfficialFareSummary } from './route-pack.ts';

export type { OfficialFareSummary };

export interface MapGeometry {
  st: Record<string, [number, number]>;
  base: string[];
  seg: Record<string, string>;
}

export interface OfficialPair {
  p: number;
  lt: string;
  r: { n: string; opts: { name: string; desc: string; min: number; tr: number }[] }[];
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

  function getBlock(first: number) {
    let pending = blocks.get(first);
    if (!pending) {
      pending = loadBlock(first);
      blocks.set(first, pending);
    }
    return pending;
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
    try {
      return { pair: (await getBlock(first))?.pair(lower, upper) ?? null, reversed };
    } catch {
      return { pair: null, reversed };
    }
  }

  async function officialFaresFrom(from: string): Promise<Map<string, OfficialFareSummary>> {
    const result = new Map<string, OfficialFareSummary>();
    const fromId = index.get(from);
    if (fromId === undefined || order.length < 2) return result;

    const lastOrigin = Math.min(fromId, order.length - 2);
    const maxFirst = lastOrigin - lastOrigin % ROUTE_BLOCK_SIZE;
    const firsts: number[] = [];
    for (let first = 0; first <= maxFirst; first += ROUTE_BLOCK_SIZE) firsts.push(first);

    const loaded = await Promise.all(firsts.map(first => getBlock(first).catch(() => null)));
    const byFirst = new Map<number, NonNullable<(typeof loaded)[number]>>();
    for (let i = 0; i < firsts.length; i++) {
      const block = loaded[i];
      if (block) byFirst.set(firsts[i], block);
    }

    for (let otherId = 0; otherId < order.length; otherId++) {
      if (otherId === fromId) continue;
      const lower = Math.min(fromId, otherId);
      const upper = Math.max(fromId, otherId);
      const block = byFirst.get(lower - lower % ROUTE_BLOCK_SIZE);
      const info = block?.summary(lower, upper);
      if (info) result.set(order[otherId], info);
    }
    return result;
  }

  return { officialPair, officialFaresFrom, loadGeometry };
}

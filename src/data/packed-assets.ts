import mapUrl from '../../data/official/map.bin?url';
import { order } from '../../data/official/stations.json';
import { SUBURBAN_MAP } from './lines.ts';
import { createOfficialData, mergeSuburbanMap, type MapGeometry } from './official.ts';
import { readData } from './read-data.ts';

const routes = import.meta.glob<string>('../../data/official/routes/*.bin', { eager: true, import: 'default', query: '?url' });

const official = createOfficialData(
  order,
  first => readData(routes[`../../data/official/routes/${first}.bin`]),
  () => readData(mapUrl),
);

let mergedGeometry: Promise<MapGeometry | null> | undefined;

export const officialPair = official.officialPair;

export function loadGeometry(): Promise<MapGeometry | null> {
  return mergedGeometry ??= official.loadGeometry().then(geo => geo ? mergeSuburbanMap(geo, SUBURBAN_MAP) : null);
}

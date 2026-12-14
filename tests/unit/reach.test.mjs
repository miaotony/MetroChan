import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { createOfficialData } from '../../src/data/official.ts';
import { analyzeReachability, clampReachFare, compareTransitPay } from '../../src/core/reach.ts';
import { decodeReachParam, encodeReachParam } from '../../src/core/reach-codec.ts';
import { renderReachMap } from '../../src/panels/reach/map.ts';

const officialDir = new URL('../../data/official/', import.meta.url);

async function createRealOfficial() {
  const { order } = JSON.parse(await readFile(new URL('stations.json', officialDir), 'utf8'));
  return createOfficialData(
    order,
    async first => gunzipSync(await readFile(new URL(`routes/${first}.bin`, officialDir))),
    async () => gunzipSync(await readFile(new URL('map.bin', officialDir))),
  );
}

test('clampReachFare restricts fare inputs to valid integer tiers 3..15', () => {
  assert.equal(clampReachFare(1), 3);
  assert.equal(clampReachFare(3.6), 4);
  assert.equal(clampReachFare(99), 15);
  assert.equal(clampReachFare(Number.NaN), 4);
});

test('analyzeReachability identifies official 4-yuan boundaries, full-ring Line 4 and unindexed estimates', async () => {
  const { officialFaresFrom } = await createRealOfficial();
  assert.equal(analyzeReachability('不存在的站', 4, new Map()), null);

  const xinzhuangFares = await officialFaresFrom('莘庄');
  const xz4 = analyzeReachability('莘庄', 4, xinzhuangFares);
  assert.ok(xz4);
  assert.equal(xz4.origin, '莘庄');
  assert.equal(xz4.maxFare, 4);
  assert.equal(xz4.stations['莘庄'].isOrigin, true);
  assert.equal(xz4.stations['莘庄'].isBoundary, false);
  assert.equal(xz4.stations['上海南站'].fare, 4);
  assert.equal(xz4.stations['上海南站'].isBoundary, true);
  assert.equal(xz4.stations['漕宝路'].fare, 5);
  assert.equal(xz4.stations['漕宝路'].reachable, false);

  const line1 = xz4.lineGroups.find(group => group.line === '1号线');
  assert.ok(line1);
  const southStop = line1.stops.find(stop => stop.station === '上海南站');
  assert.ok(southStop);
  assert.equal(southStop.kind, 'boundary');
  assert.deepEqual(southStop.nextStops, [{ name: '漕宝路', fare: 5 }]);

  // Official fare wins over raw track-distance formula on borderline pairs (莘庄 → 虹桥路: 12.17km est 6, official 5)
  const xz5 = analyzeReachability('莘庄', 5, xinzhuangFares);
  assert.ok(xz5);
  assert.equal(xz5.stations['虹桥路'].fare, 5);
  assert.equal(xz5.stations['虹桥路'].reachable, true);

  // People's Square at 4 yuan covers all 26 stations of the Line 4 loop and shows reform shrinkage vs 2005 scheme
  const psFares = await officialFaresFrom('人民广场');
  const ps4 = analyzeReachability('人民广场', 4, psFares);
  assert.ok(ps4);
  const line4 = ps4.lineGroups.find(group => group.line === '4号线');
  assert.ok(line4);
  assert.equal(line4.allReachable, true);
  assert.equal(line4.reachableCount, 26);
  assert.ok(ps4.droppedCount > 0, '2005 4-yuan 16km zone reaches more stations than 2026 4-yuan 8km zone');

  // Unindexed stations fall back to distance estimate and mark estimated = true
  assert.equal(ps4.stations['丹桂路'].estimated, true);
});

test('compareTransitPay applies 1-yuan bus transfer discount only to transit card/code, never to ride passes', () => {
  // 4-yuan metro + 2-yuan bus * 44 rides/month with 90-yuan 90% discount
  const result = compareTransitPay({
    metroFare: 4,
    busEnabled: true,
    busFare: 2,
    rides: 44,
    useDiscount: true,
  });
  // Metro: 4 * 44 = 176 -> 90 + 86 * 0.9 = 167.4; Bus with -1 discount: 1 * 44 = 44; Total = 211.4
  assert.equal(result.discountedBusFare, 1);
  assert.equal(result.card.singleBase, 5);
  assert.equal(result.card.singleAfterThreshold, 4.6);
  assert.equal(Math.round(result.card.metroMonthly * 10) / 10, 167.4);
  assert.equal(result.card.busMonthly, 44);
  assert.equal(Math.round(result.card.totalMonthly * 10) / 10, 211.4);

  // Standalone metro QR pays full 2-yuan bus (88/month) -> 255.4
  assert.equal(Math.round(result.metroQr.totalMonthly * 10) / 10, 255.4);
  assert.equal(Math.round(result.qrMinusCardMonthly * 10) / 10, 44);

  // Cheapest pass for 44 rides at 4 yuan is 45-ride pass (210) + full 2-yuan bus (88) = 298
  assert.equal(result.pass.passLabel, '计次票 45 次');
  assert.equal(result.pass.totalMonthly, 298);
  assert.equal(result.bestKey, 'card');
  assert.equal(Math.round(result.passMinusCardMonthly * 10) / 10, 86.6);

  // 1-yuan community bus gets reduced to 0 yuan (never negative)
  const cheapBus = compareTransitPay({
    metroFare: 3,
    busEnabled: true,
    busFare: 0.5,
    rides: 20,
    useDiscount: true,
  });
  assert.equal(cheapBus.discountedBusFare, 0);
  assert.equal(cheapBus.card.totalMonthly, 60);

  // High-fare pure metro without bus transfer lets ride pass beat transit card
  const longMetroOnly = compareTransitPay({
    metroFare: 7,
    busEnabled: false,
    busFare: 2,
    rides: 45,
    useDiscount: true,
  });
  assert.equal(longMetroOnly.bestKey, 'pass');
  assert.equal(longMetroOnly.pass.totalMonthly, 210);
  assert.ok(longMetroOnly.passMinusCardMonthly < 0);
});

test('renderReachMap outputs reachable tracks, boundary markers and optional 2005 comparison overlay', async () => {
  const { officialFaresFrom, loadGeometry } = await createRealOfficial();
  const [fares, geo] = await Promise.all([officialFaresFrom('莘庄'), loadGeometry()]);
  const analysis = analyzeReachability('莘庄', 4, fares);
  assert.ok(analysis && geo);

  const baseSvg = renderReachMap(geo, analysis, { showOld: false, fullNetworkView: false, selectedStation: '上海南站' });
  assert.match(baseSvg, /从 莘庄 出发 4 元以内可达地铁站点图/);
  assert.match(baseSvg, /class="mstop flag"[^>]*data-st="莘庄"/);
  assert.match(baseSvg, /class="mstop limit sel"[^>]*data-st="上海南站"/);
  assert.doesNotMatch(baseSvg, /class="rold-edge"/);

  const oldOverlaySvg = renderReachMap(geo, analysis, { showOld: true, fullNetworkView: true, selectedStation: null });
  assert.match(oldOverlaySvg, /class="rold-edge"/);
  assert.match(oldOverlaySvg, /聚焦可达圈/);
});

test('reach=1 codec packs fare ceiling and optional flags without URL percent-encoding', () => {
  const cases = [
    {
      config: {
        maxFare: 4,
        busEnabled: true,
        busFare: 2,
        rides: 44,
        useDiscount: true,
        showOld: false,
        onlyHub: false,
      },
      expected: '1.4',
    },
    {
      config: {
        maxFare: 5,
        busEnabled: false,
        busFare: 2,
        rides: 60,
        useDiscount: true,
        showOld: false,
        onlyHub: false,
      },
      expected: '1.5.b0.r60',
    },
    {
      config: {
        maxFare: 6,
        busEnabled: true,
        busFare: 1,
        rides: 22,
        useDiscount: false,
        showOld: true,
        onlyHub: true,
      },
      expected: '1.6.b1.r22.d0.o1.h1',
    },
  ];

  for (const { config, expected } of cases) {
    const encoded = encodeReachParam(config);
    assert.equal(encoded, expected);
    const qs = new URLSearchParams({ reach: encoded }).toString();
    assert.equal(qs.includes('%'), false, `unexpected percent-encoding in ${qs}`);
    assert.deepEqual(decodeReachParam(encoded), config);
  }

  // Unknown future extensions and arbitrary segment order decode safely
  assert.deepEqual(decodeReachParam('1.7.o1.future99.r30.b1.d0'), {
    maxFare: 7,
    busEnabled: true,
    busFare: 1,
    rides: 30,
    useDiscount: false,
    showOld: true,
    onlyHub: false,
  });

  assert.equal(decodeReachParam('2.4'), null);
  assert.equal(decodeReachParam('1.2'), null);
  assert.equal(decodeReachParam('1.16'), null);
  assert.equal(decodeReachParam('1'), null);
  assert.equal(decodeReachParam(''), null);
  assert.equal(decodeReachParam(null), null);
});

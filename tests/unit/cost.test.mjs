import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateCosts } from '../../src/core/cost.ts';
import { FARES } from '../../src/core/fares.ts';
import { getHearing, setHearing } from '../../src/core/hearing.ts';
import { renderCostTable } from '../../src/ui/cost-table.ts';

const adopted = FARES.filter(scheme => !scheme.hearing);

test('only the spend above each monthly threshold gets 10% off', () => {
  for (const [key, km, ridesAtLimit, threshold] of [
    ['cur', 25, 14, 70], ['final', 10, 18, 90], ['p1', 10, 20, 100], ['p2', 10, 20, 100],
  ]) {
    const cost = (rides, useDisc) => calculateCosts(km, rides, useDisc, FARES).rows
      .find(row => row.kind === 'single' && row.scheme.key === key).cost;
    assert.equal(cost(ridesAtLimit - 1, true), threshold - 5, key);
    assert.equal(cost(ridesAtLimit, true), threshold, key);
    assert.equal(cost(ridesAtLimit + 1, true), threshold + 4.5, key);
    assert.equal(cost(ridesAtLimit + 1, false), threshold + 5, key);
  }
});

test('ranking excludes the cheaper old fare and retains the first eligible row on ties', () => {
  const { rows, best } = calculateCosts(16, 1, false, FARES);
  assert.deepEqual(rows.filter(row => row.kind === 'single').map(row => row.cost), [4, 6, 6, 6]);
  assert.equal(best.scheme.key, 'final');
  assert.equal(calculateCosts(25.841, 1, false, adopted).best.scheme.key, 'final');
  assert.equal(calculateCosts(25.841, 1, false, FARES).best.scheme.key, 'p2');

  const tiedPasses = calculateCosts(50, 37, true, adopted);
  const passes = tiedPasses.rows.filter(row => row.kind === 'pass');
  assert.deepEqual(passes.slice(0, 2).map(row => row.cost), [210, 210]);
  assert.equal(tiedPasses.best.pass.rides, 35);
});

test('all four passes include their last ride and charge the full new fare for each extra ride', () => {
  for (const [capacity, price] of [[35, 190], [45, 210], [60, 270], [90, 390]]) {
    for (const useDisc of [false, true]) {
      const passFor = rides => calculateCosts(25.841, rides, useDisc, FARES).rows
        .find(row => row.kind === 'pass' && row.pass.rides === capacity);
      const included = passFor(capacity);
      assert.deepEqual([included.extraRides, included.cost], [0, price]);
      const combo = passFor(capacity + 2);
      assert.deepEqual([combo.extraRides, combo.cost], [2, price + 16]);
    }
  }
});

test('a renewed second pass is listed only when it beats every single-pass plan', () => {
  const longTrip = calculateCosts(45, 100, true, adopted);
  assert.equal(longTrip.rows.filter(row => row.kind === 'pass').reduce((min, row) => Math.min(min, row.cost), Infinity), 490);
  assert.deepEqual(longTrip.best.kind, 'renew');
  assert.deepEqual([longTrip.best.passes.map(pass => pass.rides), longTrip.best.extraRides, longTrip.best.cost], [[60, 45], 0, 480]);

  const fullMonth = calculateCosts(25.841, 120, true, adopted).best;
  assert.deepEqual([fullMonth.kind, fullMonth.passes.map(pass => pass.rides), fullMonth.cost], ['renew', [60, 60], 540]);

  assert.equal(calculateCosts(25.841, 52, true, adopted).rows.some(row => row.kind === 'renew'), false);
  assert.equal(calculateCosts(45, 90, true, adopted).rows.some(row => row.kind === 'renew'), false);
});

test('an official station-pair fare replaces the distance estimate for the new fare and for rides beyond a pass', () => {
  const single = (comparison, key) => comparison.rows.find(row => row.kind === 'single' && row.scheme.key === key);
  const pass = (comparison, capacity) => comparison.rows.find(row => row.kind === 'pass' && row.pass.rides === capacity);

  const estimated = calculateCosts(12.17, 44, true, FARES);
  assert.deepEqual([single(estimated, 'final').unitFare, single(estimated, 'final').cost, pass(estimated, 35).cost], [6, 246.6, 244]);
  assert.deepEqual([estimated.best.kind, estimated.best.cost], ['pass', 210]);

  const measured = calculateCosts(12.17, 44, true, FARES, 5);
  assert.deepEqual([single(measured, 'final').unitFare, single(measured, 'final').cost, pass(measured, 35).cost], [5, 207, 235]);
  assert.equal(measured.best, single(measured, 'final'));
  for (const key of ['cur', 'p1', 'p2']) assert.deepEqual(single(measured, key), single(estimated, key), key);

  const underestimated = calculateCosts(29.87, 52, true, adopted);
  assert.deepEqual([underestimated.best.pass.rides, underestimated.best.cost], [45, 266]);
  const corrected = calculateCosts(29.87, 52, true, adopted, 9);
  assert.deepEqual([pass(corrected, 45).cost, corrected.best.pass.rides, corrected.best.cost], [273, 60, 270]);

  assert.equal(calculateCosts(16.24, 125, true, adopted).best.cost, 575);
  const renewed = calculateCosts(16.24, 125, true, adopted, 6).best;
  assert.deepEqual([renewed.kind, renewed.passes.map(item => item.rides), renewed.extraRides, renewed.cost], ['renew', [60, 60], 5, 570]);
});

test('the station-pair cost table prices the new single fare and pass top-ups at the official fare', context => {
  const original = getHearing();
  context.after(() => setHearing(original));
  setHearing(false);
  const container = { innerHTML: '' };
  renderCostTable(container, 12.17, 44, true, 5);
  assert.equal(container.innerHTML, [
    '<table class="cost"><thead><tr><th>方案</th><th>单价</th><th>月成本</th><th>均次</th><th>对比最低</th></tr></thead><tbody>',
    '<tr><td>老方案（2005 版）（单程）<span class="badge est">推算</span></td><td>4 元/次</td><td class="cst">¥ 165.4</td><td>¥ 3.8</td><td>不参与评比</td></tr>',
    '<tr class="best"><td>新方案（2026-12）（单程）<span class="badge">最低</span></td><td>5 元/次</td><td class="cst">¥ 207.0</td><td>¥ 4.7</td><td>最低</td></tr>',
    '<tr><td>计次票 35 次<span class="badge combo">组合</span></td><td>190 元 + 9 次单程</td><td class="cst">¥ 235.0</td><td>¥ 5.3</td><td>+¥ 28.0</td></tr>',
    '<tr><td>计次票 45 次</td><td>210 元/30天</td><td class="cst">¥ 210.0</td><td>¥ 4.8</td><td>+¥ 3.0</td></tr>',
    '<tr><td>计次票 60 次</td><td>270 元/30天</td><td class="cst">¥ 270.0</td><td>¥ 6.1</td><td>+¥ 63.0</td></tr>',
    '<tr><td>计次票 90 次</td><td>390 元/30天</td><td class="cst">¥ 390.0</td><td>¥ 8.9</td><td>+¥ 183.0</td></tr>',
    '</tbody></table>',
  ].join(''));
});

test('the renewed-pass row shows both passes and a renewal badge', context => {
  const original = getHearing();
  context.after(() => setHearing(original));
  setHearing(false);
  const container = { innerHTML: '' };
  renderCostTable(container, 45, 100, true);
  assert.match(container.innerHTML,
    /<tr class="best"><td>计次票 60 \+ 45 次<span class="badge">最低<\/span><span class="badge combo">续购<\/span><\/td><td>2 张 480 元<\/td><td class="cst">¥ 480\.0<\/td><td>¥ 4\.8<\/td><td>最低<\/td><\/tr><\/tbody>/);
});

test('the 52-ride cost table preserves the original labels, badges, rounding and row order', context => {
  const original = getHearing();
  context.after(() => setHearing(original));
  setHearing(false);
  const container = { innerHTML: '' };
  renderCostTable(container, 25.841, 52, true);
  assert.equal(container.innerHTML, [
    '<table class="cost"><thead><tr><th>方案</th><th>单价</th><th>月成本</th><th>均次</th><th>对比最低</th></tr></thead><tbody>',
    '<tr><td>老方案（2005 版）（单程）<span class="badge est">推算</span></td><td>5 元/次</td><td class="cst">¥ 241.0</td><td>¥ 4.6</td><td>不参与评比</td></tr>',
    '<tr><td>新方案（2026-12）（单程）</td><td>8 元/次</td><td class="cst">¥ 383.4</td><td>¥ 7.4</td><td>+¥ 117.4</td></tr>',
    '<tr><td>计次票 35 次<span class="badge combo">组合</span></td><td>190 元 + 17 次单程</td><td class="cst">¥ 326.0</td><td>¥ 6.3</td><td>+¥ 60.0</td></tr>',
    '<tr class="best"><td>计次票 45 次<span class="badge">最低</span><span class="badge combo">组合</span></td><td>210 元 + 7 次单程</td><td class="cst">¥ 266.0</td><td>¥ 5.1</td><td>最低</td></tr>',
    '<tr><td>计次票 60 次</td><td>270 元/30天</td><td class="cst">¥ 270.0</td><td>¥ 5.2</td><td>+¥ 4.0</td></tr>',
    '<tr><td>计次票 90 次</td><td>390 元/30天</td><td class="cst">¥ 390.0</td><td>¥ 7.5</td><td>+¥ 124.0</td></tr>',
    '</tbody></table>',
  ].join(''));
});

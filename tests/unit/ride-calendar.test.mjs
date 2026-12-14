import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeCalParam, encodeCalParam } from '../../src/core/cal-codec.ts';
import { PASSES } from '../../src/core/cost.ts';
import { FARES } from '../../src/core/fares.ts';
import { dayOf, isoOf } from '../../src/core/holidays.ts';
import {
  PASS_VALID_DAYS,
  buildPurchaseChecklist,
  compareCalendarPlans,
  expandCalendar,
  formatMoney,
  simulateCalendar,
  singleRidePrice,
  solveOptimalPlan,
} from '../../src/core/ride-calendar.ts';

const adopted = FARES.filter(scheme => !scheme.hearing);

test('cal=1 codec round-trips weekly, biweekly, shift cycles and RLE overrides without URL percent-encoding', () => {
  const cases = [
    {
      config: {
        startDate: '2026-12-01',
        months: 3,
        pattern: { kind: 'weekly', days: [2, 2, 2, 2, 2, 0, 0] },
        useHolidays: true,
        useDiscount: true,
        overrides: {},
      },
      expected: '1.20261201.3m.w2222200',
    },
    {
      config: {
        startDate: '2026-12-01',
        months: 3,
        pattern: { kind: 'biweekly', weekA: [2, 2, 2, 2, 2, 2, 0], weekB: [2, 2, 2, 2, 2, 0, 0] },
        useHolidays: true,
        useDiscount: true,
        overrides: {},
      },
      expected: '1.20261201.3m.b2222220_2222200',
    },
    {
      config: {
        startDate: '2026-12-01',
        months: 3,
        pattern: { kind: 'cycle', days: [2, 2, 2, 2, 0, 0] },
        useHolidays: false,
        useDiscount: false,
        overrides: {
          '2026-12-13': 2,
          '2027-02-03': 0,
          '2027-02-04': 0,
          '2027-02-05': 0,
        },
      },
      expected: '1.20261201.3m.c222200.h0.d0.o12x2_64-66x0',
    },
  ];

  for (const { config, expected } of cases) {
    const encoded = encodeCalParam(config);
    assert.equal(encoded, expected);
    const qs = new URLSearchParams({ cal: encoded }).toString();
    assert.equal(qs.includes('%'), false, `unexpected percent-encoding in ${qs}`);
    assert.deepEqual(decodeCalParam(encoded), config);
  }

  const withFutureSegment = decodeCalParam('1.20261201.3m.w2222100.future99.o0x0');
  assert.deepEqual(withFutureSegment?.pattern, { kind: 'weekly', days: [2, 2, 2, 2, 1, 0, 0] });
  assert.deepEqual(withFutureSegment?.overrides, { '2026-12-01': 0 });

  assert.equal(decodeCalParam('2.20261201.3m.w2222200'), null);
  assert.equal(decodeCalParam('1.20270229.3m.w2222200'), null);
  assert.equal(decodeCalParam('1.20261201.0m.w2222200'), null);
  assert.equal(decodeCalParam('1.20261201.3m.w222'), null);
});

test('3-month Xinzhuang → Lujiazui scenario matches verified statutory holiday & pass schedule and plain-Chinese copy', () => {
  const calendar = expandCalendar({
    startDate: '2026-12-01',
    months: 3,
    pattern: { kind: 'weekly', days: [2, 2, 2, 2, 2, 0, 0] },
    useHolidays: true,
  });
  assert.equal(calendar.endDate, '2027-02-28');
  assert.equal(calendar.horizonRides, 118);
  assert.deepEqual(calendar.uncoveredYears, []);

  const comparison = compareCalendarPlans({
    calendar,
    months: 3,
    newFare: 7,
    useDiscount: true,
    km: 19.15,
    schemes: adopted,
  });

  assert.equal(comparison.bestRow.key, 'best');
  assert.equal(comparison.bestRow.totalText, '564.7');
  assert.equal(comparison.bestRow.monthlyText, '188.2');
  assert.equal(comparison.bestRow.howFull, '买 3 张 45 次票 + 6 次单程（第 3 张剩 23 次留到 3 月用）');
  assert.equal(comparison.bestRow.howCompact, '3 张 45 次票 + 6 次单程 · 剩 23 次留到 3 月');

  const pass45 = comparison.rows.find(row => row.key === 'pass-45');
  assert.equal(pass45?.totalText, '606.7');
  assert.equal(pass45?.howFull, '买 3 张 · 有 13 次过期没用完');

  const pass35 = comparison.rows.find(row => row.key === 'pass-35');
  assert.equal(pass35?.howFull, '买 4 张 · 前 3 张用完，第 4 张还剩 22 次（可用到 3/20）');
  assert.equal(pass35?.howCompact, '买 4 张 · 第 4 张剩 22 次留到 3 月用');

  const checklist = buildPurchaseChecklist(calendar, comparison.bestRow.sim, {
    unitFare: 7,
    useDiscount: true,
  });
  assert.equal(formatMoney(checklist.amortizedTotal), '564.7');
  assert.equal(formatMoney(checklist.paidTotal), '672.0');
  assert.equal(checklist.steps.length, 5);
  assert.match(checklist.steps[1].what, /12\/31 晚 刷 1 次单程/);
  assert.match(checklist.steps[1].note, /元旦/);
  assert.match(checklist.steps[3].what, /2\/2 晚–2\/4 刷 5 次单程/);
  assert.match(checklist.steps[3].note, /9 天春节假/);
  assert.equal(checklist.steps[4].what, '2/14（周日补班）买并激活 45 次票');
  assert.equal(checklist.steps[4].amount, '折算 ¥102.7');
  assert.equal(checklist.steps[4].amountNote, '买票付 ¥210');
  assert.equal(checklist.steps[4].mark, '3');

  const pass90 = comparison.rows.find(row => row.key === 'pass-90');
  const list90 = buildPurchaseChecklist(calendar, pass90.sim, { unitFare: 7, useDiscount: true });
  assert.match(list90.steps.at(-1).note, /到 2 月底坐 \d+ 次，之后还能坐 \d+ 次（另有 \d+ 次到 3\/\d+ 过期）/);

  const allCopy = [
    ...comparison.rows.flatMap(row => [row.howFull, row.howCompact]),
    ...checklist.steps.flatMap(step => [step.what, step.note]),
  ].join('\n');
  assert.doesNotMatch(allCopy, /作废|张张用满|0 次过期浪费|跨期/);

  const mixedCal = expandCalendar({
    startDate: '2026-12-01',
    months: 3,
    pattern: { kind: 'biweekly', weekA: [2, 2, 2, 2, 2, 2, 0], weekB: [2, 2, 2, 2, 2, 0, 0] },
    useHolidays: true,
    overrides: { '2026-12-16': 0, '2026-12-20': 2 },
  });
  const mixedCmp = compareCalendarPlans({ calendar: mixedCal, months: 3, newFare: 7, useDiscount: true });
  assert.match(mixedCmp.bestRow.howFull, /最后那张 45 次票剩 42 次留到 3 月用/);
  assert.doesNotMatch(mixedCmp.bestRow.howFull, /1 张 35 次票（第 4 张/);
});

test('day resolution prioritizes manual override > statutory holiday/makeup > biweekly pattern', () => {
  const calendar = expandCalendar({
    startDate: '2027-01-25',
    endDate: '2027-02-15',
    pattern: { kind: 'biweekly', weekA: [2, 2, 2, 2, 2, 2, 0], weekB: [2, 2, 2, 2, 2, 0, 0] },
    useHolidays: true,
    overrides: {
      '2027-02-06': 2,
      '2027-02-14': 0,
    },
  });

  assert.equal(calendar.days.get(dayOf('2027-01-30'))?.count, 2);
  assert.equal(calendar.days.get(dayOf('2027-01-31'))?.count, 2);
  assert.equal(calendar.days.get(dayOf('2027-01-31'))?.reason, 'work');
  assert.equal(calendar.days.get(dayOf('2027-02-05'))?.count, 0);
  assert.equal(calendar.days.get(dayOf('2027-02-05'))?.reason, 'off');
  assert.equal(calendar.days.get(dayOf('2027-02-06'))?.count, 2);
  assert.equal(calendar.days.get(dayOf('2027-02-06'))?.reason, 'mark');
  assert.equal(calendar.days.get(dayOf('2027-02-14'))?.count, 0);
  assert.equal(calendar.days.get(dayOf('2027-02-14'))?.reason, 'mark');
});

function bruteForceOptimalCost(calendar, fare, { useDiscount = true, threshold = 90, settle = 'used' } = {}) {
  const { rides, horizonRides } = calendar;
  const memo = new Map();
  const dfs = (index, singles) => {
    if (index >= horizonRides) return 0;
    const key = `${index}:${singles}`;
    if (memo.has(key)) return memo.get(key);
    const ride = rides[index];
    const nextSingles = index + 1 < horizonRides && rides[index + 1].month === ride.month ? singles + 1 : 0;
    let best = singleRidePrice(singles * fare, fare, useDiscount, threshold) + dfs(index + 1, nextSingles);
    for (const pass of PASSES) {
      const lastValidDay = ride.day + PASS_VALID_DAYS - 1;
      let end = index;
      let inHorizon = 0;
      while (end < rides.length && end < index + pass.rides && rides[end].day <= lastValidDay) {
        if (rides[end].inHorizon) inHorizon++;
        end++;
      }
      const carried = end < horizonRides && rides[end].month === ride.month ? singles : 0;
      const cost = (settle === 'used' ? (pass.price * inHorizon) / (end - index) : pass.price) + dfs(end, carried);
      if (cost < best) best = cost;
    }
    memo.set(key, best);
    return best;
  };
  return dfs(0, 0);
}

test('iterative DP solver matches exhaustive brute-force across varied schedules, discounts and settlement modes', () => {
  let seed = 20261201;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };

  for (let trial = 0; trial < 28; trial++) {
    const startDay = dayOf('2026-12-01') + Math.floor(nextRand() * 75);
    const spanDays = 20 + Math.floor(nextRand() * 45);
    const startDate = isoOf(startDay);
    const endDate = isoOf(startDay + spanDays);
    const overrides = {};
    for (let offset = 0; offset <= spanDays; offset++) {
      if (nextRand() < 0.22) overrides[isoOf(startDay + offset)] = Math.floor(nextRand() * 4);
    }
    const perDay = 1 + Math.floor(nextRand() * 3);
    const calendar = expandCalendar({
      startDate,
      endDate,
      pattern: { kind: 'weekly', days: [perDay, perDay, perDay, perDay, perDay, nextRand() < 0.4 ? perDay : 0, 0] },
      useHolidays: trial % 2 === 0,
      overrides,
    });
    const fare = 3 + (trial % 10);
    const useDiscount = trial % 3 !== 0;
    const settle = trial % 4 === 0 ? 'full' : 'used';

    const dp = solveOptimalPlan(calendar, fare, { useDiscount, settle });
    const sim = simulateCalendar(calendar, fare, dp.choose, { useDiscount, settle });
    const exact = bruteForceOptimalCost(calendar, fare, { useDiscount, settle });
    assert.ok(Math.abs(dp.cost - exact) < 1e-9, `trial ${trial}: dp=${dp.cost} exact=${exact}`);
    assert.ok(Math.abs(sim.total - exact) < 1e-9, `trial ${trial}: sim=${sim.total} exact=${exact}`);
  }

  const emptyCal = expandCalendar({
    startDate: '2026-12-01',
    months: 1,
    pattern: { kind: 'weekly', days: [0, 0, 0, 0, 0, 0, 0] },
    useHolidays: false,
  });
  const emptyCmp = compareCalendarPlans({
    calendar: emptyCal,
    months: 1,
    newFare: 7,
    useDiscount: true,
  });
  assert.equal(emptyCmp.bestRow.cost, 0);
  assert.equal(emptyCmp.bestRow.totalText, '0.0');
});

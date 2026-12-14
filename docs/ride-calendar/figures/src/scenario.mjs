// 统一的演示算例：莘庄 → 陆家嘴（官方实测 7 元，老方案 5 元），2026-12-01 起 3 个月，开启内置法定节假日与调休。
import { readFileSync } from 'node:fs';
import { RULES, holidayIndex, expandCalendar, simulate, optimal, allSingles, sameTier, tableByMonth, dayOf, isoOf, weekdayOf } from './engine.mjs';

const rawHolidays = JSON.parse(readFileSync(new URL('./holidays.json', import.meta.url), 'utf8'));
export const holidays = holidayIndex(rawHolidays);
export const START = '2026-12-01';
export const END = '2027-02-28';
export const FARE = 7;
export const OLD_FARE = 5;
export const KM = 19.15;
export const MONTHS = 3;
export const WEEKLY = [0, 2, 2, 2, 2, 2, 0];

export const calendar = expandCalendar({ start: START, end: END, weekly: WEEKLY, perDay: 2, holidays });
export const monthlyTable = tableByMonth(calendar, FARE, KM);
export const singleSim = simulate(calendar, FARE, allSingles);
export const tierSims = RULES.passes.map(pass => ({ pass, sim: simulate(calendar, FARE, sameTier(pass)) }));

const bestPlan = optimal(calendar, FARE);
export const bestSim = simulate(calendar, FARE, bestPlan.choose);

const conservativePlan = optimal(calendar, FARE, { settle: 'full' });
export const conservativeSim = simulate(calendar, FARE, conservativePlan.choose, { settle: 'full' });

const oldDiscounted = subtotal => (subtotal > 70 ? 70 + (subtotal - 70) * 0.9 : subtotal);
export const oldSingleTotal = monthlyTable.months.reduce((sum, item) => sum + oldDiscounted(item.rides * OLD_FARE), 0);

export const money = value => (Math.round(value * 10) / 10).toFixed(1);
export const shortDate = day => {
  const iso = isoOf(day);
  return `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
};
export const WEEKDAY_NAMES = ['日', '一', '二', '三', '四', '五', '六'];
export { dayOf, isoOf, weekdayOf, rawHolidays };

export const dayRides = new Map();
for (const entry of bestSim.ledger) {
  const list = dayRides.get(entry.day) ?? [];
  list.push(entry);
  dayRides.set(entry.day, list);
}

export const dayEvents = new Map();
bestSim.passes.forEach((pass, index) => {
  dayEvents.set(pass.from, [...(dayEvents.get(pass.from) ?? []), { type: 'start', index }]);
  if (pass.lastRideDay <= dayOf(END)) {
    dayEvents.set(pass.lastRideDay, [...(dayEvents.get(pass.lastRideDay) ?? []), { type: pass.endedBy, index }]);
  }
});

// 把每一档计次票的模拟结果写成日常大白话（不用“作废”“张张用满”“跨期”等生造词）
export function describeTierSim(sim, compact = false) {
  const count = sim.passes.length;
  const expiredUnused = sim.passes.reduce((sum, item) => sum + (item.endedBy === 'expired' ? item.unused : 0), 0);
  const last = sim.passes.at(-1);
  const carryAfter = last && last.inHorizon < last.used ? last.used - last.inHorizon : 0;
  if (expiredUnused === 0 && carryAfter > 0) {
    const nextMonth = Number(isoOf(last.lastValidDay).slice(5, 7));
    return compact
      ? `买 ${count} 张 · 第 ${count} 张剩 ${carryAfter} 次留到 ${nextMonth} 月用`
      : `买 ${count} 张 · 前 ${count - 1} 张用完，第 ${count} 张还剩 ${carryAfter} 次（可用到 ${shortDate(last.lastValidDay)}）`;
  }
  if (expiredUnused === 0) return `买 ${count} 张 · 每张都刚好用完`;
  return `买 ${count} 张 · 有 ${expiredUnused} 次过期没用完`;
}

export function buildComparisonRows(compact = false) {
  const singleCount = bestSim.ledger.filter(item => item.kind !== 'pass').length;
  const lastBest = bestSim.passes.at(-1);
  const bestCarry = lastBest && lastBest.inHorizon < lastBest.used ? lastBest.used - lastBest.inHorizon : 0;
  const bestNextMonth = lastBest ? Number(isoOf(lastBest.lastValidDay).slice(5, 7)) : 0;
  const rows = [
    {
      name: compact ? '老方案（单程）' : '老方案（2005 版）（单程）',
      badges: '<span class="badge est">推算</span>',
      how: compact ? `${OLD_FARE} 元/次 · 满 70 后 9 折` : `${OLD_FARE} 元/次，月满 70 元后 9 折`,
      cost: oldSingleTotal,
      excluded: true,
    },
    {
      name: compact ? '新方案（单程）' : '新方案（2026-12）（单程）',
      badges: '',
      how: compact ? `${FARE} 元/次 · 满 90 后 9 折` : `${FARE} 元/次，月满 90 元后 9 折`,
      cost: singleSim.total,
    },
    ...tierSims.map(({ pass, sim }) => ({
      name: `计次票 ${pass.rides} 次`,
      badges: '',
      how: describeTierSim(sim, compact),
      cost: sim.total,
    })),
    {
      name: '推荐买法',
      badges: '<span class="badge">最低</span>',
      how: compact
        ? `${bestSim.passes.length} 张 45 次票 + ${singleCount} 次单程`
        : `买 ${bestSim.passes.length} 张 45 次票 + ${singleCount} 次单程${bestCarry ? `（第 ${bestSim.passes.length} 张剩 ${bestCarry} 次留到 ${bestNextMonth} 月用）` : ''}`,
      cost: bestSim.total,
      best: true,
    },
  ];
  return rows.map(row => ({
    ...row,
    totalText: money(row.cost),
    monthlyText: money(row.cost / MONTHS),
    diffText: row.excluded ? '不参与评比' : row.best ? '最低' : `+¥ ${money(row.cost - bestSim.total)}`,
  }));
}

export function buildPurchaseSteps() {
  const circled = ['①', '②', '③', '④'];
  const steps = [];
  const ledger = bestSim.ledger;
  let index = 0;
  while (index < ledger.length) {
    const entry = ledger[index];
    let end = index;
    while (end + 1 < ledger.length && ledger[end + 1].kind === entry.kind && ledger[end + 1].passIndex === entry.passIndex) end++;
    if (entry.kind === 'pass') {
      const pass = bestSim.passes[entry.passIndex];
      const partial = pass.inHorizon < pass.used;
      const fromHoliday = calendar.days.get(pass.from);
      const dayNote = fromHoliday?.reason === 'work' ? `周${WEEKDAY_NAMES[weekdayOf(pass.from)]}补班` : `周${WEEKDAY_NAMES[weekdayOf(pass.from)]}`;
      const nextMonth = Number(isoOf(pass.lastValidDay).slice(5, 7));
      steps.push({
        dot: `c${entry.passIndex % 2}`,
        mark: circled[entry.passIndex],
        what: `${shortDate(pass.from)}（${dayNote}）买并激活 ${pass.pass.rides} 次票`,
        note: partial
          ? `到 2 月底坐 ${pass.inHorizon} 次，剩下 ${pass.used - pass.inHorizon} 次 ${nextMonth} 月接着用（${shortDate(pass.lastValidDay)} 到期）`
          : `用到 ${shortDate(pass.lastRideDay)} 刚好坐完（有效期到 ${shortDate(pass.lastValidDay)}）`,
        amount: partial ? `折算 ¥${money(pass.charged)}` : `¥${pass.pass.price}`,
        amountNote: partial ? `买票付 ¥${pass.pass.price}` : '',
      });
    } else {
      const count = end - index + 1;
      const from = ledger[index].day;
      const to = ledger[end].day;
      const paid = ledger.slice(index, end + 1).reduce((sum, item) => sum + item.paid, 0);
      const beforeSpring = count >= 3;
      steps.push({
        dot: 'cs',
        mark: '单',
        what: `${from === to ? `${shortDate(from)} 晚` : `${shortDate(from)} 晚–${shortDate(to)}`} 刷 ${count} 次单程`,
        note: beforeSpring ? '马上放 9 天春节假，节前不开新票，免得假期白占天数' : '第二天就放元旦假了，放完假再开新票',
        amount: `¥${money(paid).replace('.0', '')}`,
        amountNote: '',
      });
    }
    index = end + 1;
  }
  return { steps, amortizedTotal: bestSim.total, paidTotal: bestSim.paid };
}

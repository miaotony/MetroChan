// 出图与核对数字用的原型，不参与网站构建。
// 功能实现后以 src/core/ride-calendar.ts 为准，届时这个目录可以整个删除。
import { calculateCosts } from '../../../../src/core/cost.ts';
import { FARES } from '../../../../src/core/fares.ts';

export const RULES = {
  passes: [{ rides: 35, price: 190 }, { rides: 45, price: 210 }, { rides: 60, price: 270 }, { rides: 90, price: 390 }],
  threshold: 90,
  discountRate: 0.9,
  validDays: 31,
};

const DAY_MS = 86400000;
const adopted = FARES.filter(scheme => !scheme.hearing);

export const dayOf = iso => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);
export const isoOf = day => new Date(day * DAY_MS).toISOString().slice(0, 10);
export const weekdayOf = day => new Date(day * DAY_MS).getUTCDay();
const monthOf = day => isoOf(day).slice(0, 7);

export function holidayIndex(years) {
  const days = new Map();
  for (const { holidays } of Object.values(years)) {
    for (const holiday of holidays) {
      for (let day = dayOf(holiday.off[0]); day <= dayOf(holiday.off[1]); day++) days.set(isoOf(day), { kind: 'off', name: holiday.name });
      for (const iso of holiday.work ?? []) days.set(iso, { kind: 'work', name: holiday.name });
    }
  }
  const covered = Object.keys(years).sort();
  return { kindOf: iso => days.get(iso), from: `${covered[0]}-01-01`, to: `${covered.at(-1)}-12-31` };
}

// 周期规律：支持单周 (weekly)、大小周 (biweekly) 与任意 K 天轮班 (cycle)
export function patternCount(pattern, firstDay, day) {
  if (Array.isArray(pattern)) return pattern[weekdayOf(day)];
  if (pattern.kind === 'weekly') return pattern.days[weekdayOf(day)];
  if (pattern.kind === 'biweekly') {
    const mondayOf = d => d - (weekdayOf(d) + 6) % 7;
    const weekIndex = Math.floor((mondayOf(day) - mondayOf(firstDay)) / 7);
    return (weekIndex % 2 === 0 ? pattern.weekA : pattern.weekB)[weekdayOf(day)];
  }
  return pattern.days[(day - firstDay) % pattern.days.length];
}

// 一天坐几次：自己点的标记 > 法定安排（放假不坐、补班照常坐） > 周期规律
export function expandCalendar({ start, end, weekly, pattern, perDay = 2, marks = {}, holidays }) {
  const first = dayOf(start), last = dayOf(end);
  const schedule = pattern ?? weekly;
  const rides = [], days = new Map();
  for (let day = first; day <= last + RULES.validDays; day++) {
    const iso = isoOf(day), holiday = holidays?.kindOf(iso), marked = marks[iso];
    const count = marked ?? (holiday?.kind === 'off' ? 0 : holiday?.kind === 'work' ? perDay : patternCount(schedule, first, day));
    days.set(day, { count, reason: marked !== undefined ? 'mark' : holiday?.kind ?? 'weekly', name: holiday?.name });
    for (let ride = 0; ride < count; ride++) rides.push({ day, month: monthOf(day), inHorizon: day <= last });
  }
  return { rides, horizonRides: rides.filter(ride => ride.inHorizon).length, first, last, days };
}

// 跨门槛那一笔：门槛内原价、超出部分 9 折（'next' 表示整笔原价、下一笔才打折，用于核对两种读法的差距）
export function singlePrice(spentBefore, fare, crossing = 'split') {
  if (spentBefore >= RULES.threshold) return fare * RULES.discountRate;
  if (crossing === 'next' || spentBefore + fare <= RULES.threshold) return fare;
  return RULES.threshold - spentBefore + (spentBefore + fare - RULES.threshold) * RULES.discountRate;
}

function passSpan(rides, index, pass) {
  const lastValidDay = rides[index].day + RULES.validDays - 1;
  let end = index, inHorizon = 0;
  while (end < rides.length && end < index + pass.rides && rides[end].day <= lastValidDay) {
    if (rides[end].inHorizon) inHorizon++;
    end++;
  }
  return { end, used: end - index, inHorizon, lastValidDay };
}

// choose(index, singlesThisMonth) 返回 'single' 或某一档票。settle = 'used' 时，统计结束还没用完的票只算已用掉的次数。
export function simulate(calendar, fare, choose, { crossing = 'split', settle = 'used' } = {}) {
  const { rides, horizonRides } = calendar;
  const ledger = [], passes = [];
  let total = 0, paid = 0, month, singles = 0, index = 0;
  while (index < horizonRides) {
    const ride = rides[index];
    if (ride.month !== month) {
      month = ride.month;
      singles = 0;
    }
    const choice = choose(index, singles);
    if (choice === 'single') {
      const price = singlePrice(singles * fare, fare, crossing);
      singles++;
      total += price;
      paid += price;
      ledger.push({ day: ride.day, kind: price < fare ? 'discounted' : 'single', paid: price });
      index++;
    } else {
      const span = passSpan(rides, index, choice);
      const charged = settle === 'used' ? choice.price * span.inHorizon / span.used : choice.price;
      total += charged;
      paid += choice.price;
      const lastRideDay = rides[span.end - 1].day;
      passes.push({
        pass: choice, from: ride.day, lastValidDay: span.lastValidDay, lastRideDay, used: span.used, inHorizon: span.inHorizon,
        unused: choice.rides - span.used, endedBy: span.used === choice.rides ? 'exhausted' : 'expired', charged,
      });
      for (let cursor = index; cursor < span.end && rides[cursor].inHorizon; cursor++) {
        ledger.push({ day: rides[cursor].day, kind: 'pass', passIndex: passes.length - 1, paid: 0 });
      }
      index = span.end;
    }
  }
  return { total, paid, ledger, passes };
}

// 最省买法：记住「走到第 index 次乘车、本月已刷 singles 次单程」之后的最低花费，从后往前推。
// 花费相同时优先现在就激活、优先小票，让零头单程落在票的尾巴上。
export function optimal(calendar, fare, { crossing = 'split', settle = 'used' } = {}) {
  const { rides, horizonRides } = calendar;
  const memo = new Map();
  const solve = (index, singles) => {
    if (index >= horizonRides) return { cost: 0, choice: undefined };
    const key = index * 1000 + singles;
    const cached = memo.get(key);
    if (cached) return cached;
    const ride = rides[index];
    let best = { cost: Infinity, choice: undefined };
    for (const pass of RULES.passes) {
      const span = passSpan(rides, index, pass);
      const carried = rides[span.end]?.month === ride.month ? singles : 0;
      const cost = (settle === 'used' ? pass.price * span.inHorizon / span.used : pass.price) + solve(span.end, carried).cost;
      if (cost < best.cost - 1e-9) best = { cost, choice: pass };
    }
    const carried = rides[index + 1]?.month === ride.month ? singles + 1 : 0;
    const single = singlePrice(singles * fare, fare, crossing) + solve(index + 1, carried).cost;
    if (single < best.cost - 1e-9) best = { cost: single, choice: 'single' };
    memo.set(key, best);
    return best;
  };
  const perMonth = new Map();
  for (const ride of rides) perMonth.set(ride.month, (perMonth.get(ride.month) ?? 0) + 1);
  const mostInMonth = Math.max(...perMonth.values());
  for (let index = horizonRides - 1; index >= 0; index--) {
    for (let singles = 0; singles <= mostInMonth; singles++) solve(index, singles);
  }
  return { cost: solve(0, 0).cost, choose: (index, singles) => solve(index, singles).choice };
}

export const allSingles = () => 'single';
export const sameTier = pass => () => pass;

// 现在的月度表：每个自然月按当月次数单独做预算，取最低一行
export function tableByMonth(calendar, fare, km) {
  const counts = new Map();
  for (const ride of calendar.rides) if (ride.inHorizon) counts.set(ride.month, (counts.get(ride.month) ?? 0) + 1);
  const months = [...counts].map(([month, rides]) => {
    const { best } = calculateCosts(km, rides, true, adopted, fare);
    return { month, rides, cost: best.cost, best };
  });
  return { total: months.reduce((sum, item) => sum + item.cost, 0), months };
}

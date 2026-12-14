import {
  decodeCalParam,
  encodeCalParam,
  type CalendarConfig,
  type RidePattern,
  type SevenDays,
} from '../core/cal-codec';
import { activeFares, fareCurrent, fareFinal } from '../core/fares';
import { onHearingChange } from '../core/hearing';
import { HOLIDAYS, dayOf, daysInMonth, mondayIndexOf, parseIsoDay, weekdayOf } from '../core/holidays';
import {
  WEEKDAY_NAMES,
  buildPurchaseChecklist,
  compareCalendarPlans,
  expandCalendar,
  formatMoney,
  makeupWorkdayRides,
  passCircledMark,
  type CalendarComparisonRow,
  type ExpandedCalendar,
  type LedgerEntry,
  type SimulationResult,
} from '../core/ride-calendar';
import { byId } from '../ui/dom';
import { navigateTab } from '../ui/navigation';
import type { StationTripInfo, StationsController } from './s2s';

export type FareSource = 's2s' | 'fare';

export interface CalendarSnapshot {
  readonly source: FareSource;
  readonly directFare: number;
  readonly config: CalendarConfig;
  readonly perDay: number;
  readonly selectedRowKey: string;
}

const PRESETS: Readonly<Record<string, { readonly pattern: RidePattern; readonly perDay: number }>> = {
  work2: { pattern: { kind: 'weekly', days: [2, 2, 2, 2, 2, 0, 0] }, perDay: 2 },
  biweek2: { pattern: { kind: 'biweekly', weekA: [2, 2, 2, 2, 2, 2, 0], weekB: [2, 2, 2, 2, 2, 0, 0] }, perDay: 2 },
  six2: { pattern: { kind: 'weekly', days: [2, 2, 2, 2, 2, 2, 0] }, perDay: 2 },
  work1: { pattern: { kind: 'weekly', days: [1, 1, 1, 1, 1, 0, 0] }, perDay: 1 },
  daily2: { pattern: { kind: 'weekly', days: [2, 2, 2, 2, 2, 2, 2] }, perDay: 2 },
};
const PRESET_LIST = [
  ['work2', '工作日往返'], ['biweek2', '大小周往返'], ['six2', '单休往返'], ['work1', '工作日单程'], ['daily2', '每天往返'],
] as const;

const MON_LABELS = ['一', '二', '三', '四', '五', '六', '日'] as const;
const clamp = (val: number, min: number, max: number) => Math.max(min, Math.min(max, val));
const sameArr = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => v === b[i]);
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function setPressed(btn: Element, active: boolean): void {
  btn.classList.toggle('on', active);
  btn.setAttribute('aria-pressed', String(active));
}

function defaultStartIso(): string {
  const now = new Date();
  const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return iso < '2026-12-01' ? '2026-12-01' : iso;
}

function matchingPreset(pattern: RidePattern): string | null {
  for (const [id, { pattern: p }] of Object.entries(PRESETS)) {
    if (pattern.kind === 'weekly' && p.kind === 'weekly' && sameArr(pattern.days, p.days)) return id;
    if (pattern.kind === 'biweekly' && p.kind === 'biweekly' && sameArr(pattern.weekA, p.weekA) && sameArr(pattern.weekB, p.weekB)) return id;
  }
  return null;
}

const replaceDay = (days: SevenDays, idx: number, val: number) =>
  days.map((v, i) => (i === idx ? val : v)) as unknown as SevenDays;
const scaleDays = (days: SevenDays, perDay: number) =>
  days.map(v => (v > 0 ? perDay : 0)) as unknown as SevenDays;

export function initCalendar(stations: StationsController) {
  const rangeText = HOLIDAYS.rangeLabel ? `（已收录 ${HOLIDAYS.rangeLabel} 国办通知）` : '';
  byId('calRoot').innerHTML = `<div class="cal-src"><div class="cal-seg" id="calSrcSeg" role="group" aria-label="票价来源">`
    + `<button type="button" class="on" data-cal-src="s2s" aria-pressed="true">按站到站路线</button>`
    + `<button type="button" data-cal-src="fare" aria-pressed="false">直接选票价</button></div>`
    + `<div class="cal-rp" id="calRouteBox"><span id="calRouteInfo"></span><button type="button" class="cal-link-btn" id="calPickRoute">换站点</button></div>`
    + `<div class="cal-fp" id="calFareBox" hidden><div class="ride-chips" id="calFareChips">${[3, 4, 5, 6, 7, 8, 9, 10].map(p => `<button type="button" data-fare="${p}">${p}元</button>`).join('')}</div>`
    + `<label class="cal-fld">单程 <input type="number" id="calFareInput" min="3" max="15" value="7"> 元</label></div></div>`
    + `<div class="cal-controls"><div class="cal-inputs"><div class="cal-wd-wrap" id="calWdWrap"></div>`
    + `<label class="cal-fld">每天 <input type="number" id="calPerDay" min="1" max="10" value="2"> 次</label>`
    + `<label class="cal-fld">从 <input type="date" id="calStart"> 起</label>`
    + `<div class="cal-fld">统计<div class="cal-seg sm" id="calMonthsSeg" role="group" aria-label="统计月数">${[1, 3, 6].map(m => `<button type="button" data-months="${m}" aria-pressed="${m === 3}">${m}</button>`).join('')}</div>个月</div></div>`
    + `<div class="ride-chips cal-presets" id="calPresets">${PRESET_LIST.map(([id, label]) => `<button type="button" data-preset="${id}">${label}</button>`).join('')}</div>`
    + `<div class="cal-toggles"><label class="toggle"><input type="checkbox" id="calHolidays" checked> <span>自动套用国家法定节假日与调休 <small>${rangeText}</small></span></label>`
    + `<label class="toggle"><input type="checkbox" id="calDiscount" checked> 单程计入自然月满额后 9 折</label>`
    + `<label class="toggle hearing-toggle" id="calHearingWrap"><input type="checkbox" id="showHearingCal"> 显示听证方案一、二（未采纳）</label></div>`
    + `<div class="cal-yr-warn" id="calYearWarn" role="status" hidden></div></div>`
    + `<div id="calTable"></div><div id="calChecklist"></div>`
    + `<div class="cal-grid-sec"><div class="cal-head"><span id="calGridTitle"></span><div class="cal-hr"><small>点表格行切方案 · 点日期改「请假 / 乘车」</small><button type="button" class="cal-clear-btn" id="calClearMarks" hidden></button></div></div>`
    + `<div class="cal-months" id="calMonths"></div>`
    + `<div class="cal-legend"><span><i class="lg-bar p0"></i><i class="lg-bar p1 overlap"></i>计次票覆盖（相邻两张交替配色）</span><span><i class="lg-bar ps"></i>刷单程</span><span><b class="mini-tag off">休</b>国定放假</span><span><b class="mini-tag work">班</b>调休上班</span><span><b class="mini-tag mark">假/×N</b>手动调整</span></div></div>`
    + `<div class="hint">计次票激活当日及之后 30 个自然日内有效（共 31 天），不与满额或公交换乘优惠同享；单程满额 9 折按自然月累计。截止日仍在有效期内的计次票，表中按区间已坐次数折算费用，清单同时列出实付金额。</div>`;

  const srcSeg = byId('calSrcSeg');
  const routeBox = byId('calRouteBox');
  const routeInfo = byId('calRouteInfo');
  const pickRouteBtn = byId<HTMLButtonElement>('calPickRoute');
  const fareBox = byId('calFareBox');
  const fareChips = byId('calFareChips');
  const fareInput = byId<HTMLInputElement>('calFareInput');
  const wdWrap = byId('calWdWrap');
  const perDayInput = byId<HTMLInputElement>('calPerDay');
  const startInput = byId<HTMLInputElement>('calStart');
  const monthsSeg = byId('calMonthsSeg');
  const presetsBox = byId('calPresets');
  const holidaysToggle = byId<HTMLInputElement>('calHolidays');
  const discountToggle = byId<HTMLInputElement>('calDiscount');
  const hearingWrap = byId('calHearingWrap');
  const yearWarn = byId('calYearWarn');
  const tableBox = byId('calTable');
  const checklistBox = byId('calChecklist');
  const gridTitle = byId('calGridTitle');
  const clearMarksBtn = byId<HTMLButtonElement>('calClearMarks');
  const monthsBox = byId('calMonths');

  let source: FareSource = 's2s';
  let directFare = 7;
  let startDate = defaultStartIso();
  let months = 3;
  let pattern: RidePattern = PRESETS.work2!.pattern;
  let perDay = 2;
  let useHolidays = true;
  let useDiscount = true;
  let overrides: Record<string, number> = {};
  let selectedRowKey = 'best';

  let lastValidTrip: StationTripInfo = stations.getTrip() ?? { from: '人民广场', to: '徐家汇', km: 4.86, officialFare: 4 };
  let stationInvalid = false;
  let lastHorizonRides = 0;

  startInput.value = startDate;

  function pruneOverrides(validStart: string, validMonths: number): void {
    const cal = expandCalendar({ startDate: validStart, months: validMonths, pattern, useHolidays });
    const next: Record<string, number> = {};
    for (const [iso, count] of Object.entries(overrides)) {
      const parsed = parseIsoDay(iso);
      if (parsed !== null && parsed >= cal.firstDay && parsed <= cal.lastDay) next[iso] = count;
    }
    overrides = next;
  }

  function renderSourceBar(): void {
    srcSeg.querySelectorAll<HTMLButtonElement>('button[data-cal-src]').forEach(b => setPressed(b, b.dataset.calSrc === source));
    routeBox.hidden = source !== 's2s';
    fareBox.hidden = source !== 'fare';
    hearingWrap.hidden = source !== 's2s';

    if (source === 's2s') {
      const trip = lastValidTrip;
      const fare = trip.officialFare ?? fareFinal(trip.km);
      const basis = trip.officialFare !== undefined ? '官方实测' : '里程推算';
      routeInfo.innerHTML = `${stationInvalid ? '起终点相同，暂沿用 ' : ''}${esc(trip.from)} → ${esc(trip.to)} · ${basis} <b>${fare} 元</b> <span class="muted">（老方案推算 ${fareCurrent(trip.km)} 元）</span>`;
    } else {
      fareInput.value = String(directFare);
      fareChips.querySelectorAll<HTMLButtonElement>('button[data-fare]').forEach(b => b.classList.toggle('on', Number(b.dataset.fare) === directFare));
    }
  }

  function renderPatternControls(): void {
    perDayInput.value = String(perDay);
    startInput.value = startDate;
    holidaysToggle.checked = useHolidays;
    discountToggle.checked = useDiscount;
    monthsSeg.querySelectorAll<HTMLButtonElement>('button[data-months]').forEach(b => setPressed(b, Number(b.dataset.months) === months));

    const presetId = matchingPreset(pattern);
    presetsBox.querySelectorAll<HTMLButtonElement>('button[data-preset]').forEach(b => b.classList.toggle('on', b.dataset.preset === presetId));

    const wdBtns = (days: SevenDays, tag: 'single' | 'A' | 'B') =>
      MON_LABELS.map((label, idx) => {
        const count = days[idx]!;
        const active = count > 0;
        const badge = active && count !== perDay ? `<span class="wd-cnt">${count}</span>` : '';
        const pfx = tag === 'A' ? '第1周·周' : tag === 'B' ? '第2周·周' : '周';
        return `<button type="button" class="${active ? 'on' : ''}" data-wd="${idx}" data-week="${tag}" aria-pressed="${active}" aria-label="${pfx}${label}">${label}${badge}</button>`;
      }).join('');

    if (pattern.kind === 'weekly') {
      wdWrap.innerHTML = `<div class="cal-wd-row"><span>每周乘车日</span><div class="cal-wd">${wdBtns(pattern.days, 'single')}</div></div>`;
    } else if (pattern.kind === 'biweekly') {
      wdWrap.innerHTML = `<div class="cal-wd-row"><span class="cal-wd-lbl">第1周（大）</span><div class="cal-wd">${wdBtns(pattern.weekA, 'A')}</div></div>`
        + `<div class="cal-wd-row"><span class="cal-wd-lbl">第2周（小）</span><div class="cal-wd">${wdBtns(pattern.weekB, 'B')}</div></div>`;
    } else {
      wdWrap.innerHTML = `<div class="cal-cn">当前按 <b>${pattern.days.length} 天轮班循环</b>（${pattern.days.join('-')} 次/天）· 点下方快捷档可切回按周</div>`;
    }
  }

  function renderTable(rows: readonly CalendarComparisonRow[], activeKey: string): void {
    const body = rows.map(row => {
      const cls = [row.best ? 'best' : '', row.key === activeKey ? 'inspecting' : ''].filter(Boolean).join(' ');
      const badges = (row.estimated ? '<span class="badge est">推算</span>' : '') + (row.best ? '<span class="badge">最低</span>' : '');
      return `<tr${cls ? ` class="${cls}"` : ''} data-row-key="${row.key}" tabindex="0">`
        + `<td><span class="cal-full">${row.name}</span><span class="cal-short">${row.shortName}</span>${badges}<span class="cal-row-sub">${row.howCompact}</span></td>`
        + `<td class="col-how">${row.howFull}</td><td class="cst">¥ ${row.totalText}</td><td>¥ ${row.monthlyText}</td><td>${row.diffText}</td></tr>`;
    }).join('');

    tableBox.innerHTML = '<table class="cost cal-cost"><thead><tr><th>方案</th><th class="col-how">怎么买</th>'
      + `<th><span class="cal-full">${months} 个月费用</span><span class="cal-short">${months}月费用</span></th>`
      + `<th>月均</th><th><span class="cal-full">对比最低</span><span class="cal-short">对比</span></th></tr></thead><tbody>${body}</tbody></table>`;
  }

  function renderChecklistSection(calendar: ExpandedCalendar, selected: CalendarComparisonRow, bestRow: CalendarComparisonRow): void {
    const list = buildPurchaseChecklist(calendar, selected.sim, { unitFare: selected.unitFare, threshold: selected.threshold, useDiscount });
    const titleHtml = selected.key === bestRow.key
      ? '<span>这样买最省</span>'
      : `<span>「${esc(selected.shortName)}」买票清单</span><button type="button" class="cal-link-btn" id="calBackBest">切回最低方案</button>`;
    const metaText = Math.abs(list.amortizedTotal - list.paidTotal) >= 0.05
      ? `按实坐折算 ¥${formatMoney(list.amortizedTotal)} · 买票实付 ¥${formatMoney(list.paidTotal)}`
      : `${months} 个月合计 ¥${formatMoney(list.amortizedTotal)}`;
    const body = list.steps.length === 0
      ? '<div class="cal-empty">所选日期内共 0 次乘车，无需购票。可勾选上方乘车日或点下方日期添加行程。</div>'
      : list.steps.map(s => `<div class="cal-step"><span class="cal-dot ${s.dotClass}">${s.mark}</span>`
        + `<div class="cal-sw">${s.what}<small>${s.note}</small></div>`
        + `<div class="cal-sa">${s.amount}${s.amountNote ? `<small>${s.amountNote}</small>` : ''}</div></div>`).join('');
    checklistBox.innerHTML = `<div class="cal-buy"><div class="cal-bh"><div class="cal-bt">${titleHtml}</div><span class="cal-bm">${metaText}</span></div>${body}</div>`;
  }

  function renderMonthsSection(calendar: ExpandedCalendar, sim: SimulationResult, selected: CalendarComparisonRow): void {
    gridTitle.textContent = `乘车日历 · ${selected.shortName}（共 ${calendar.horizonRides} 次）`;
    const overrideCount = Object.keys(overrides).length;
    clearMarksBtn.hidden = overrideCount === 0;
    if (overrideCount > 0) clearMarksBtn.textContent = `清空手动调整（${overrideCount} 天）`;

    const dayRides = new Map<number, LedgerEntry[]>();
    for (const e of sim.ledger) dayRides.set(e.day, [...(dayRides.get(e.day) ?? []), e]);

    type PassEvent = { readonly type: 'start' | 'exhausted' | 'expired'; readonly index: number };
    const dayEvents = new Map<number, PassEvent[]>();
    sim.passes.forEach((pass, idx) => {
      dayEvents.set(pass.fromDay, [...(dayEvents.get(pass.fromDay) ?? []), { type: 'start', index: idx }]);
      if (pass.lastRideDay <= calendar.lastDay) dayEvents.set(pass.lastRideDay, [...(dayEvents.get(pass.lastRideDay) ?? []), { type: pass.endedBy, index: idx }]);
    });

    const startYm = Number(calendar.startDate.slice(0, 4)) * 12 + Number(calendar.startDate.slice(5, 7)) - 1;
    const endYm = Number(calendar.endDate.slice(0, 4)) * 12 + Number(calendar.endDate.slice(5, 7)) - 1;
    const monthCards: string[] = [];

    for (let ym = startYm; ym <= endYm; ym++) {
      const year = Math.floor(ym / 12);
      const month = (ym % 12) + 1;
      const monthFirstDay = dayOf(`${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`);
      const totalDays = daysInMonth(year, month);
      const partialMonth = monthFirstDay < calendar.firstDay || monthFirstDay + totalDays - 1 > calendar.lastDay;
      let monthRides = 0;
      let cells = MON_LABELS.map(n => `<div class="wk">${n}</div>`).join('') + '<div class="cal-day blank"></div>'.repeat(mondayIndexOf(monthFirstDay));

      for (let offset = 0; offset < totalDays; offset++) {
        const day = monthFirstDay + offset;
        const dateNum = offset + 1;
        if (day < calendar.firstDay || day > calendar.lastDay) {
          cells += `<div class="cal-day out" title="不在当前统计区间内"><div class="cal-day-top"><span class="n">${dateNum}</span></div></div>`;
          continue;
        }

        const info = calendar.days.get(day)!;
        const entries = dayRides.get(day) ?? [];
        monthRides += entries.length;
        const events = dayEvents.get(day) ?? [];
        const isHolidayOff = info.reason === 'off';
        const isMakeupWork = info.reason === 'work';
        const isMarked = info.reason === 'mark';
        const lastPass = entries.filter((e): e is Extract<LedgerEntry, { kind: 'pass' }> => e.kind === 'pass').at(-1);
        const tone = lastPass ? `t${lastPass.passIndex % 2}` : entries.length > 0 ? 'single' : isHolidayOff ? 'hol' : 'idle';
        const corner = isMarked ? `<span class="mini-tag mark">${info.count === 0 ? '假' : `×${info.count}`}</span>`
          : isHolidayOff ? '<span class="mini-tag off">休</span>'
          : isMakeupWork ? '<span class="mini-tag work">班</span>' : '';

        let eventHtml = '';
        if (events.length >= 2) {
          const endEv = events.find(ev => ev.type !== 'start');
          const startEv = events.find(ev => ev.type === 'start');
          if (endEv && startEv) eventHtml = `<span class="ev s${startEv.index % 2}">${passCircledMark(endEv.index)}→${passCircledMark(startEv.index)}</span>`;
        }
        if (!eventHtml && events.length > 0) {
          const ev = events[0]!;
          eventHtml = ev.type === 'start'
            ? `<span class="ev s${ev.index % 2}">${passCircledMark(ev.index)}开</span>`
            : `<span class="ev e${ev.index % 2}">${ev.type === 'exhausted' ? '用完' : '到期'}</span>`;
        }
        const shortHol = info.holidayName === '劳动节' ? '五一' : (info.holidayName && info.holidayName.length > 2 ? info.holidayName.replace(/节$/, '') : info.holidayName);
        const holidayLabel = !eventHtml && isHolidayOff && shortHol && (offset === 0 || calendar.days.get(day - 1)?.holidayName !== info.holidayName)
          ? `<span class="ev hol-name">${shortHol}</span>` : '';

        const pills = entries.slice(0, 4).map(e => `<i class="${e.kind === 'pass' ? `p${e.passIndex % 2}` : 'ps'}"></i>`).join('')
          + (entries.length > 4 ? `<b>×${entries.length}</b>` : '');
        const desc = isMarked ? `手动设为 ${info.count} 次`
          : isHolidayOff ? `${info.holidayName ?? '节假日'}放假`
          : isMakeupWork ? `${info.holidayName ?? ''}调休上班` : `乘车 ${info.count} 次`;
        const title = `${info.iso} 周${WEEKDAY_NAMES[weekdayOf(day)]} · ${desc}`;

        cells += `<button type="button" class="cal-day ${tone}${isMarked ? ' marked' : ''}" data-iso="${info.iso}" title="${title}" aria-label="${title}">`
          + `<div class="cal-day-top"><span class="n">${dateNum}</span>${corner}</div>${eventHtml || holidayLabel}<div class="pills">${pills}</div></button>`;
      }

      monthCards.push(`<div class="cal-month"><div class="m-name"><span>${year} 年 ${month} 月</span><small>${partialMonth ? '区间内' : '本月'} ${monthRides} 次</small></div><div class="cal-mgrid">${cells}</div></div>`);
    }

    monthsBox.innerHTML = monthCards.join('');
  }

  function render(): void {
    renderSourceBar();
    renderPatternControls();
    const calendar = expandCalendar({ startDate, months, pattern, useHolidays, overrides });
    lastHorizonRides = calendar.horizonRides;

    const yrs = calendar.uncoveredYears.join('、');
    yearWarn.hidden = !yrs;
    if (yrs) yearWarn.textContent = `${yrs} 年国办放假通知尚未发布，${yrs} 年日期暂按每周规律推算（也可点下方日历手动调整）。`;

    const newFare = source === 'fare' ? directFare : (lastValidTrip.officialFare ?? fareFinal(lastValidTrip.km));
    const km = source === 's2s' ? lastValidTrip.km : undefined;
    const comparison = compareCalendarPlans({ calendar, months, newFare, useDiscount, km, schemes: km !== undefined ? activeFares() : undefined });
    const selected = comparison.rows.find(row => row.key === selectedRowKey) ?? comparison.bestRow;
    selectedRowKey = selected.key;

    renderTable(comparison.rows, selected.key);
    renderChecklistSection(calendar, selected, comparison.bestRow);
    renderMonthsSection(calendar, selected.sim, selected);
  }

  srcSeg.addEventListener('click', event => {
    const btn = (event.target as Element).closest<HTMLButtonElement>('button[data-cal-src]');
    if (!btn) return;
    source = btn.dataset.calSrc === 'fare' ? 'fare' : 's2s';
    render();
  });

  pickRouteBtn.addEventListener('click', () => {
    navigateTab('s2s');
    window.scrollTo({ top: 0 });
    byId<HTMLInputElement>('fromSearch').focus();
  });

  fareChips.addEventListener('click', event => {
    const btn = (event.target as Element).closest<HTMLButtonElement>('button[data-fare]');
    if (!btn) return;
    directFare = clamp(Number(btn.dataset.fare) || 7, 3, 15);
    render();
  });

  fareInput.addEventListener('input', () => {
    const parsed = Number.parseInt(fareInput.value, 10);
    if (!Number.isNaN(parsed)) {
      directFare = clamp(parsed, 3, 15);
      render();
    }
  });

  wdWrap.addEventListener('click', event => {
    const btn = (event.target as Element).closest<HTMLButtonElement>('button[data-wd]');
    if (!btn) return;
    const dayIdx = Number(btn.dataset.wd);
    const weekTag = btn.dataset.week;
    const targetCount = Math.max(1, perDay);
    if (pattern.kind === 'weekly') {
      const nextVal = pattern.days[dayIdx]! > 0 ? 0 : targetCount;
      pattern = { kind: 'weekly', days: replaceDay(pattern.days, dayIdx, nextVal) };
    } else if (pattern.kind === 'biweekly') {
      if (weekTag === 'A') {
        const nextVal = pattern.weekA[dayIdx]! > 0 ? 0 : targetCount;
        pattern = { kind: 'biweekly', weekA: replaceDay(pattern.weekA, dayIdx, nextVal), weekB: pattern.weekB };
      } else {
        const nextVal = pattern.weekB[dayIdx]! > 0 ? 0 : targetCount;
        pattern = { kind: 'biweekly', weekA: pattern.weekA, weekB: replaceDay(pattern.weekB, dayIdx, nextVal) };
      }
    }
    render();
  });

  perDayInput.addEventListener('input', () => {
    const parsed = Number.parseInt(perDayInput.value, 10);
    if (Number.isNaN(parsed) || parsed < 1) return;
    perDay = Math.min(10, parsed);
    pattern = pattern.kind === 'weekly'
      ? { kind: 'weekly', days: scaleDays(pattern.days, perDay) }
      : pattern.kind === 'biweekly'
        ? { kind: 'biweekly', weekA: scaleDays(pattern.weekA, perDay), weekB: scaleDays(pattern.weekB, perDay) }
        : { kind: 'cycle', days: pattern.days.map(v => (v > 0 ? perDay : 0)) };
    render();
  });

  startInput.addEventListener('change', () => {
    if (parseIsoDay(startInput.value) === null) {
      startInput.value = startDate;
      return;
    }
    startDate = startInput.value;
    pruneOverrides(startDate, months);
    render();
  });

  monthsSeg.addEventListener('click', event => {
    const btn = (event.target as Element).closest<HTMLButtonElement>('button[data-months]');
    if (!btn) return;
    months = clamp(Number(btn.dataset.months) || 3, 1, 12);
    pruneOverrides(startDate, months);
    render();
  });

  presetsBox.addEventListener('click', event => {
    const btn = (event.target as Element).closest<HTMLButtonElement>('button[data-preset]');
    if (!btn) return;
    const preset = PRESETS[btn.dataset.preset ?? ''];
    if (!preset) return;
    pattern = preset.pattern;
    perDay = preset.perDay;
    render();
  });

  holidaysToggle.addEventListener('change', () => {
    useHolidays = holidaysToggle.checked;
    render();
  });

  discountToggle.addEventListener('change', () => {
    useDiscount = discountToggle.checked;
    render();
  });

  function selectTableRow(event: Event): void {
    const row = (event.target as Element).closest<HTMLElement>('tr[data-row-key]');
    if (!row?.dataset.rowKey) return;
    selectedRowKey = row.dataset.rowKey;
    render();
  }
  tableBox.addEventListener('click', selectTableRow);
  tableBox.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      selectTableRow(event);
    }
  });

  checklistBox.addEventListener('click', event => {
    if ((event.target as Element).closest('#calBackBest')) {
      selectedRowKey = 'best';
      render();
    }
  });

  monthsBox.addEventListener('click', event => {
    const btn = (event.target as Element).closest<HTMLButtonElement>('button.cal-day[data-iso]');
    if (!btn?.dataset.iso) return;
    const iso = btn.dataset.iso;
    const cal = expandCalendar({ startDate, months, pattern, useHolidays });
    const dayInfo = cal.days.get(dayOf(iso));
    if (!dayInfo) return;
    const autoCount = dayInfo.autoCount;
    const activeTarget = Math.max(1, perDay);
    const currentMark = overrides[iso];

    let nextMark: number | undefined;
    if (currentMark === undefined) {
      nextMark = autoCount > 0 ? 0 : activeTarget;
    } else if (autoCount > 0) {
      nextMark = currentMark === 0 && activeTarget > 1 ? 1 : undefined;
    } else {
      nextMark = currentMark === activeTarget && activeTarget > 1 ? 1 : undefined;
    }

    const nextOverrides = { ...overrides };
    if (nextMark === undefined || nextMark === autoCount) delete nextOverrides[iso];
    else nextOverrides[iso] = nextMark;
    overrides = nextOverrides;
    render();
  });

  clearMarksBtn.addEventListener('click', () => {
    overrides = {};
    render();
  });

  byId('jumpCalS2s').addEventListener('click', () => {
    source = 's2s';
    useDiscount = byId<HTMLInputElement>('discountS2s').checked;
    render();
    navigateTab('cal');
    window.scrollTo({ top: 0 });
  });

  byId('jumpCalDist').addEventListener('click', () => {
    const km = clamp(Number.parseFloat(byId<HTMLInputElement>('kmNum').value) || 16, 1, 200);
    directFare = clamp(fareFinal(km), 3, 15);
    source = 'fare';
    useDiscount = byId<HTMLInputElement>('discount').checked;
    render();
    navigateTab('cal');
    window.scrollTo({ top: 0 });
  });

  stations.onTripChange(trip => {
    if (trip === null) {
      stationInvalid = true;
    } else {
      stationInvalid = false;
      lastValidTrip = trip;
    }
    if (source === 's2s') render();
  });

  onHearingChange(render);
  render();

  return {
    getShareState() {
      return {
        source,
        from: lastValidTrip.from,
        to: lastValidTrip.to,
        directFare,
        calParam: encodeCalParam({
          startDate,
          months,
          pattern,
          useHolidays,
          useDiscount,
          overrides,
        }),
      };
    },
    restoreFromQuery(query: URLSearchParams) {
      const rawFare = query.get('fare');
      if (rawFare !== null) {
        const parsedFare = Number.parseInt(rawFare, 10);
        if (!Number.isNaN(parsedFare)) {
          directFare = Math.max(3, Math.min(15, parsedFare));
          source = 'fare';
        }
      } else if (query.has('from') && query.has('to')) {
        source = 's2s';
      }

      const decoded = decodeCalParam(query.get('cal'));
      if (decoded) {
        startDate = decoded.startDate;
        months = decoded.months;
        pattern = decoded.pattern;
        const inferredPerDay = makeupWorkdayRides(decoded.pattern);
        if (inferredPerDay > 0) perDay = Math.min(10, inferredPerDay);
        useHolidays = decoded.useHolidays;
        useDiscount = decoded.useDiscount;
        overrides = { ...decoded.overrides };
      }
      selectedRowKey = 'best';
      render();
    },
    snapshot(): CalendarSnapshot {
      return {
        source,
        directFare,
        config: { startDate, months, pattern, useHolidays, useDiscount, overrides: { ...overrides } },
        perDay,
        selectedRowKey,
      };
    },
    restoreSnapshot(snap: CalendarSnapshot) {
      source = snap.source;
      directFare = snap.directFare;
      startDate = snap.config.startDate;
      months = snap.config.months;
      pattern = snap.config.pattern;
      perDay = snap.perDay;
      useHolidays = snap.config.useHolidays;
      useDiscount = snap.config.useDiscount;
      overrides = { ...snap.config.overrides };
      selectedRowKey = snap.selectedRowKey;
      render();
    },
    summary(): [string, string] {
      const head = source === 's2s'
        ? `乘车日历 · ${lastValidTrip.from} → ${lastValidTrip.to}`
        : `乘车日历 · 单程 ${directFare} 元`;
      return [head, `${months} 个月 · ${lastHorizonRides} 次`];
    },
  };
}

export type CalendarController = ReturnType<typeof initCalendar>;

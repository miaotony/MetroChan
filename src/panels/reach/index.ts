import {
  analyzeReachability,
  clampReachFare,
  compareTransitPay,
  MAX_REACH_FARE,
  MIN_REACH_FARE,
  type ReachAnalysis,
} from '../../core/reach.ts';
import { LINE_COLORS } from '../../data/lines.ts';
import { METRO_DATA } from '../../data/network.ts';
import type { MapGeometry } from '../../data/official.ts';
import { loadGeometry, officialFaresFrom } from '../../data/packed-assets.ts';
import { byId } from '../../ui/dom.ts';
import { onTabChange } from '../../ui/navigation.ts';
import { createEndpoint } from '../s2s/picker.ts';
import { fitReachMapLabels, renderReachMap, wireReachMap } from './map.ts';

export interface ReachState {
  from: string;
  maxFare: number;
  busEnabled: boolean;
  busFare: number;
  rides: number;
  useDiscount: boolean;
  showOld: boolean;
}

export interface ReachController {
  get(): ReachState;
  set(next: Partial<ReachState>): void;
}

function esc(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function fmtMoney(value: number): string {
  return Number.isInteger(Math.round(value * 10) / 10)
    ? value.toFixed(1)
    : (Math.round(value * 10) / 10).toFixed(1);
}

function fmtUnit(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(rounded * 10 % 1 === 0 ? 1 : 2);
}

function lineDotsMarkup(lines: readonly string[]): string {
  return lines.map(line =>
    `<span class="ln-dot" style="width:8px;height:8px;border-radius:50%;display:inline-block;background:${LINE_COLORS[line] || '#888'}" title="${esc(line)}"></span>`,
  ).join('');
}

export function initReach(onPickRoute?: (from: string, to: string) => void): ReachController {
  const originPicker = createEndpoint('reachFrom', '1号线', '莘庄');
  const fareInput = byId<HTMLInputElement>('reachFareNum');
  const fareDec = byId<HTMLButtonElement>('reachFareDec');
  const fareInc = byId<HTMLButtonElement>('reachFareInc');
  const showOldInput = byId<HTMLInputElement>('reachShowOld');
  const busOnInput = byId<HTMLInputElement>('reachBusOn');
  const ridesInput = byId<HTMLInputElement>('reachRides');
  const discountInput = byId<HTMLInputElement>('reachDiscount');
  const onlyHubInput = byId<HTMLInputElement>('reachOnlyHub');

  const kpisEl = byId('reachKpis');
  const mapWrapEl = byId('reachMapWrap');
  const selectedEl = byId('reachSelected');
  const busResultEl = byId('reachBusResult');
  const limitSummaryEl = byId('reachLimitSummary');
  const limitListEl = byId('reachLimitList');

  const fareChips = document.querySelectorAll<HTMLButtonElement>('#reachFareChips button');
  const busFareButtons = document.querySelectorAll<HTMLButtonElement>('#reachBusFareGroup button');
  const rideChips = document.querySelectorAll<HTMLButtonElement>('#reachRideChips button');

  let busFare = 2;
  let fullNetworkView = false;
  let selectedStation: string | null = null;
  let currentAnalysis: ReachAnalysis | null = null;
  let currentGeo: MapGeometry | null = null;
  let requestToken = 0;

  function maxFare(): number {
    return clampReachFare(Number.parseInt(fareInput.value, 10));
  }

  function rides(): number {
    return Math.max(1, Math.min(200, Number.parseInt(ridesInput.value, 10) || 44));
  }

  function syncFareControls(nextFare: number): void {
    const clamped = clampReachFare(nextFare);
    fareInput.value = String(clamped);
    fareChips.forEach(chip => chip.classList.toggle('on', Number(chip.dataset.fare) === clamped));
  }

  function syncBusControls(): void {
    const enabled = busOnInput.checked;
    busFareButtons.forEach(btn => {
      btn.disabled = !enabled;
      btn.classList.toggle('on', enabled && Number(btn.dataset.busFare) === busFare);
    });
  }

  function renderKpis(analysis: ReachAnalysis): void {
    const pay = compareTransitPay({
      metroFare: analysis.maxFare,
      busEnabled: busOnInput.checked,
      busFare,
      rides: rides(),
      useDiscount: discountInput.checked,
    });
    const ratio = Math.round(analysis.reachableCount / Math.max(1, analysis.totalDestinations) * 100);
    const singleTitle = busOnInput.checked ? '刷卡换乘公交单趟' : '刷卡单趟实付';
    const singleMain = `${fmtUnit(pay.card.singleBase)}<small>元</small>`;
    const singleSub = busOnInput.checked
      ? `地铁 ≤${analysis.maxFare} + 公交 ${pay.discountedBusFare} 元${pay.card.singleAfterThreshold !== undefined ? `（满额后 ${fmtUnit(pay.card.singleAfterThreshold)} 元）` : ''}`
      : pay.card.singleAfterThreshold !== undefined
        ? `月满 90 元后折合 ${fmtUnit(pay.card.singleAfterThreshold)} 元/趟`
        : `按 ${analysis.maxFare} 元封顶计算`;

    kpisEl.innerHTML = `<div class="rkpi"><div class="rkpi-k">${analysis.maxFare} 元内可达</div>`
      + `<div class="rkpi-v">${analysis.reachableCount}<small>站</small></div>`
      + `<div class="rkpi-sub">占全网 ${ratio}% · 含 ${analysis.exactTierCount} 个 ${analysis.maxFare} 元站</div></div>`
      + `<div class="rkpi hl"><div class="rkpi-k">卡档极限站</div>`
      + `<div class="rkpi-v">${analysis.boundaryCount}<small>站</small></div>`
      + `<div class="rkpi-sub">再多坐 1 站即跳至 ${analysis.maxFare + 1} 元+</div></div>`
      + `<div class="rkpi"><div class="rkpi-k">较老方案同价</div>`
      + `<div class="rkpi-v">${analysis.droppedCount > 0 ? `−${analysis.droppedCount}` : '0'}<small>站</small></div>`
      + `<div class="rkpi-sub">2005 版 ${analysis.maxFare} 元原可达 ${analysis.oldReachableCount} 站</div></div>`
      + `<div class="rkpi"><div class="rkpi-k">${singleTitle}</div>`
      + `<div class="rkpi-v">≤ ${singleMain}</div>`
      + `<div class="rkpi-sub">${singleSub}</div></div>`;
  }

  function renderSelectedBar(analysis: ReachAnalysis): void {
    if (!selectedStation || !analysis.stations[selectedStation]) {
      selectedEl.hidden = true;
      selectedEl.replaceChildren();
      return;
    }
    const st = analysis.stations[selectedStation];
    const lines = METRO_DATA.stations[st.name] ?? [];
    const chips = lines.map(line =>
      `<span class="line-chip" style="background:${LINE_COLORS[line] || '#888'};font-size:11px;padding:2px 7px">${esc(line)}</span>`,
    ).join('');

    let statusBadge = '';
    if (st.isOrigin) {
      statusBadge = '<span class="badge">当前起点</span>';
    } else if (st.isBoundary) {
      statusBadge = `<span class="badge">${analysis.maxFare} 元极限站</span>`;
    } else if (!st.reachable) {
      statusBadge = `<span class="badge combo">超预算 +${st.fare - analysis.maxFare} 元</span>`;
    }
    if (st.estimated) statusBadge += '<span class="badge est">里程推算</span>';

    const nextBoundaryNotes: string[] = [];
    for (const group of analysis.lineGroups) {
      for (const stop of group.stops) {
        if (stop.station === st.name && stop.kind === 'boundary') {
          const targets = stop.nextStops.map(next => `${next.name}（${next.fare}元）`).join(' / ');
          nextBoundaryNotes.push(`${group.line}下一站 ${targets}`);
        }
      }
    }

    const details: string[] = [];
    if (st.isOrigin) {
      details.push(`当前出发站 · 可在地图上查看 ${analysis.maxFare} 元内可达的 ${analysis.reachableCount} 个车站`);
    } else {
      details.push(`${st.estimated ? '推算票价' : '官方实测'} ${st.fare} 元（老方案推算 ${st.oldFare} 元）`);
      if (st.minutes) details.push(`约 ${st.minutes} 分钟`);
      details.push(`计价里程约 ${st.km.toFixed(1)} 公里`);
      if (nextBoundaryNotes.length) details.push(nextBoundaryNotes.join('；'));
      if (st.lineType !== 'URBAN') details.push('含市域线区段，不适用普通地铁计次票');
      if (busOnInput.checked && st.reachable) {
        const discountedBus = Math.max(0, busFare - 1);
        const combo = st.fare + discountedBus;
        details.push(`在此出站换乘 ${busFare} 元公交：刷交通卡/随申码联程实付 ${fmtUnit(combo)} 元`);
      }
    }

    const actions = st.isOrigin
      ? '<button type="button" class="reach-act" data-act="clear">收起</button>'
      : `<button type="button" class="reach-act pri" data-act="to-s2s">设为「站到站」终点查换乘 →</button>`
        + `<button type="button" class="reach-act" data-act="as-origin">以此站为新起点</button>`
        + `<button type="button" class="reach-act" data-act="clear">收起</button>`;

    selectedEl.hidden = false;
    selectedEl.innerHTML = `<div class="reach-sel-main">`
      + `<div class="reach-sel-title"><span>${esc(st.name)}</span>${chips}${statusBadge}</div>`
      + `<div class="reach-sel-meta">${esc(details.join(' · '))}</div>`
      + `</div><div class="reach-sel-btns">${actions}</div>`;

    selectedEl.querySelector('[data-act="to-s2s"]')?.addEventListener('click', () => {
      onPickRoute?.(analysis.origin, st.name);
    });
    selectedEl.querySelector('[data-act="as-origin"]')?.addEventListener('click', () => {
      selectedStation = null;
      originPicker.set(st.name);
    });
    selectedEl.querySelector('[data-act="clear"]')?.addEventListener('click', () => {
      selectedStation = null;
      paintMapAndSelection();
    });
  }

  function renderBusSection(targetMetroFare: number): void {
    syncBusControls();
    const cmp = compareTransitPay({
      metroFare: targetMetroFare,
      busEnabled: busOnInput.checked,
      busFare,
      rides: rides(),
      useDiscount: discountInput.checked,
    });

    let bannerClass = 'bus-banner';
    let bannerText: string;
    if (cmp.busEnabled) {
      if (cmp.bestKey === 'card') {
        const saveVsPass = fmtMoney(cmp.passMinusCardMonthly);
        const saveStepDown = fmtMoney(cmp.stepDownSaveOneTierMonthly);
        bannerText = `💡 在 ${cmp.metroFare} 元极限站下车换乘 ${cmp.busFare} 元公交：刷「交通卡 / 随申码」享立减 1 元${cmp.useDiscount ? ' + 地铁满 90 元后 9 折' : ''}，`
          + `按每月 ${cmp.rides} 次算共 ¥${fmtMoney(cmp.card.totalMonthly)}（均 ${cmp.card.avgPerRide.toFixed(2)} 元/趟），`
          + `比买「${cmp.pass.passLabel}」（无公交换乘优惠，共 ¥${fmtMoney(cmp.pass.totalMonthly)}）立省 ¥${saveVsPass}/月；`
          + `相比多坐 1 档（${cmp.metroFare + 1} 元）再转公交还可省 ¥${saveStepDown}/月。`;
      } else {
        bannerClass += ' pass-win';
        bannerText = `💡 单程地铁达 ${cmp.metroFare} 元且每月 ${cmp.rides} 次时，即便计次票无公交换乘立减，「${cmp.pass.passLabel}」总支出（¥${fmtMoney(cmp.pass.totalMonthly)}）仍比刷卡（¥${fmtMoney(cmp.card.totalMonthly)}）省 ¥${fmtMoney(-cmp.passMinusCardMonthly)}/月。`;
      }
    } else if (cmp.bestKey === 'card') {
      bannerText = `💡 纯坐 ${cmp.metroFare} 元地铁（不转公交）、每月 ${cmp.rides} 次：刷交通卡/乘车码（¥${fmtMoney(cmp.card.totalMonthly)}，均 ${cmp.card.avgPerRide.toFixed(2)} 元/趟）比「${cmp.pass.passLabel}」（¥${fmtMoney(cmp.pass.totalMonthly)}）省 ¥${fmtMoney(cmp.passMinusCardMonthly)}/月，无需购置计次票。`;
    } else {
      bannerClass += ' pass-win';
      bannerText = `💡 纯坐 ${cmp.metroFare} 元地铁（不转公交）、每月 ${cmp.rides} 次：「${cmp.pass.passLabel}」（¥${fmtMoney(cmp.pass.totalMonthly)}，均 ${cmp.pass.avgPerRide.toFixed(2)} 元/趟）比刷卡（¥${fmtMoney(cmp.card.totalMonthly)}）省 ¥${fmtMoney(-cmp.passMinusCardMonthly)}/月。`;
    }

    const middleCard = cmp.busEnabled
      ? `<div class="bcard warn">`
        + `<div class="bcard-head"><span class="bcard-name">${esc(cmp.metroQr.title)}</span><span class="bcard-tag">无换乘立减</span></div>`
        + `<div class="bcard-price">¥ ${fmtMoney(cmp.metroQr.totalMonthly)}<small>/ ${cmp.rides} 次</small></div>`
        + `<div class="bcard-sub">${esc(cmp.metroQr.subtitle)}</div>`
        + `<div class="bcard-foot">单趟 ${fmtUnit(cmp.metroQr.singleBase)} 元 · 比交通卡/随申码多花 <b>¥${fmtMoney(cmp.qrMinusCardMonthly)}</b>/月</div>`
        + `</div>`
      : `<div class="bcard">`
        + `<div class="bcard-head"><span class="bcard-name">临时单程票（不打折）</span><span class="bcard-tag">原价基准</span></div>`
        + `<div class="bcard-price">¥ ${fmtMoney(cmp.metroFare * cmp.rides)}<small>/ ${cmp.rides} 次</small></div>`
        + `<div class="bcard-sub">车站购单程卡，无满 90 元 9 折及换乘减免</div>`
        + `<div class="bcard-foot">固定 ${cmp.metroFare} 元/次</div>`
        + `</div>`;

    const cardAfterNote = cmp.card.singleAfterThreshold !== undefined
      ? `满额前 ${fmtUnit(cmp.card.singleBase)} 元/趟 · 满 90 元后 ${fmtUnit(cmp.card.singleAfterThreshold)} 元/趟`
      : `固定 ${fmtUnit(cmp.card.singleBase)} 元/趟`;

    busResultEl.innerHTML = `<div class="${bannerClass}">${esc(bannerText)}</div>`
      + `<div class="bus-cards">`
      + `<div class="bcard${cmp.bestKey === 'card' ? ' best' : ''}">`
      + `<div class="bcard-head"><span class="bcard-name">${esc(cmp.card.title)}</span><span class="bcard-tag">${cmp.bestKey === 'card' ? '最省推荐' : '支持换乘减免'}</span></div>`
      + `<div class="bcard-price">¥ ${fmtMoney(cmp.card.totalMonthly)}<small>/ ${cmp.rides} 次</small></div>`
      + `<div class="bcard-sub">${esc(cmp.card.subtitle)}</div>`
      + `<div class="bcard-foot">折合 <b>${cmp.card.avgPerRide.toFixed(2)}</b> 元/趟（${cardAfterNote}）</div>`
      + `</div>`
      + middleCard
      + `<div class="bcard${cmp.bestKey === 'pass' ? ' best' : ''}">`
      + `<div class="bcard-head"><span class="bcard-name">${esc(cmp.pass.title)}</span><span class="bcard-tag">${cmp.bestKey === 'pass' ? '最省推荐' : '无换乘优惠'}</span></div>`
      + `<div class="bcard-price">¥ ${fmtMoney(cmp.pass.totalMonthly)}<small>/ ${cmp.rides} 次</small></div>`
      + `<div class="bcard-sub">${esc(cmp.pass.subtitle)}</div>`
      + `<div class="bcard-foot">折合 <b>${cmp.pass.avgPerRide.toFixed(2)}</b> 元/趟 · 提前下车仍扣 1 次</div>`
      + `</div>`
      + `</div>`;
  }

  function renderLimitList(analysis: ReachAnalysis): void {
    const onlyHub = onlyHubInput.checked;
    const groups = analysis.lineGroups
      .map(group => ({
        ...group,
        filteredStops: onlyHub ? group.stops.filter(stop => stop.otherLines.length > 0) : group.stops,
      }))
      .filter(group => group.filteredStops.length > 0 || (!onlyHub && group.allReachable));

    limitSummaryEl.textContent = `共涉及 ${analysis.lineGroups.length} 条线路 · ${analysis.boundaryCount} 个卡档极限站（点按可在地图高亮或设为终点）`;

    if (!groups.length) {
      limitListEl.innerHTML = `<div class="hint">${onlyHub ? '当前预算下没有多线换乘极限站，可取消筛选查看全部极限站。' : '当前条件下暂无可展示的边界站点。'}</div>`;
      return;
    }

    limitListEl.innerHTML = groups.map(group => {
      const color = LINE_COLORS[group.line] || '#888';
      const stopsHtml = group.filteredStops.map(stop => {
        const active = selectedStation === stop.station ? ' on' : '';
        const dots = lineDotsMarkup(stop.otherLines);
        const nextDesc = stop.kind === 'boundary'
          ? `下一站 ${stop.nextStops.map(next => `${next.name} ${next.fare}元`).join(' / ')}`
          : '可直达本线终点';
        const minText = stop.minutes ? ` · ${stop.minutes}分` : '';
        return `<button type="button" class="lstop-btn${active}" data-limit-st="${esc(stop.station)}">`
          + `<span class="lstop-top"><span>${esc(stop.station)}</span>${dots}<span class="lstop-fare">${stop.fare}元${minText}</span></span>`
          + `<span class="lstop-next">${esc(nextDesc)}</span>`
          + `</button>`;
      }).join('');
      const allBadge = group.allReachable
        ? `<span class="lgrp-all">全线 ${group.totalCount} 站均在 ${analysis.maxFare} 元内</span>`
        : '';
      return `<div class="lgrp">`
        + `<div class="lgrp-line"><span class="line-chip" style="background:${color};align-self:flex-start">${esc(group.line)}</span>`
        + `<span class="lgrp-cnt">可达 ${group.reachableCount}/${group.totalCount} 站</span></div>`
        + `<div class="lgrp-stops">${allBadge}${stopsHtml}</div>`
        + `</div>`;
    }).join('');

    limitListEl.querySelectorAll<HTMLButtonElement>('[data-limit-st]').forEach(btn => {
      btn.addEventListener('click', () => {
        const st = btn.dataset.limitSt!;
        selectedStation = selectedStation === st ? null : st;
        paintMapAndSelection();
        if (selectedStation) {
          selectedEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      });
    });
  }

  function paintMapAndSelection(): void {
    if (!currentAnalysis) return;
    renderKpis(currentAnalysis);
    if (currentGeo) {
      mapWrapEl.innerHTML = renderReachMap(currentGeo, currentAnalysis, {
        showOld: showOldInput.checked,
        fullNetworkView,
        selectedStation,
      });
      fitReachMapLabels(mapWrapEl);
      wireReachMap(mapWrapEl, currentGeo, {
        onToggleScope() {
          fullNetworkView = !fullNetworkView;
          paintMapAndSelection();
        },
        onSelectStation(station) {
          selectedStation = selectedStation === station ? null : station;
          paintMapAndSelection();
        },
      });
    } else {
      mapWrapEl.innerHTML = '<div class="hint">线路图加载失败，仍可通过下方列表查看各线路极限站。</div>';
    }
    renderSelectedBar(currentAnalysis);
    renderBusSection(currentAnalysis.maxFare);
    renderLimitList(currentAnalysis);
  }

  async function refreshOriginOrFare(): Promise<void> {
    const token = ++requestToken;
    const start = originPicker.get();
    const targetFare = maxFare();
    syncFareControls(targetFare);

    const [fares, geo] = await Promise.all([officialFaresFrom(start), loadGeometry()]);
    if (token !== requestToken) return;

    currentGeo = geo;
    currentAnalysis = analyzeReachability(start, targetFare, fares);
    if (selectedStation && (!currentAnalysis?.stations[selectedStation] || selectedStation === start)) {
      selectedStation = null;
    }
    paintMapAndSelection();
  }

  originPicker.onchange = () => {
    selectedStation = null;
    void refreshOriginOrFare();
  };

  document.querySelectorAll<HTMLButtonElement>('#reachOriginPresets button').forEach(btn => {
    btn.addEventListener('click', () => {
      const st = btn.dataset.origin;
      if (st) originPicker.set(st);
    });
  });

  fareDec.addEventListener('click', () => {
    syncFareControls(maxFare() - 1);
    void refreshOriginOrFare();
  });
  fareInc.addEventListener('click', () => {
    syncFareControls(maxFare() + 1);
    void refreshOriginOrFare();
  });
  fareInput.addEventListener('change', () => {
    syncFareControls(Number.parseInt(fareInput.value, 10));
    void refreshOriginOrFare();
  });
  fareChips.forEach(chip => {
    chip.addEventListener('click', () => {
      syncFareControls(Number(chip.dataset.fare));
      void refreshOriginOrFare();
    });
  });

  showOldInput.addEventListener('change', paintMapAndSelection);
  onlyHubInput.addEventListener('change', () => {
    if (currentAnalysis) renderLimitList(currentAnalysis);
  });

  busOnInput.addEventListener('change', () => {
    paintMapAndSelection();
  });
  busFareButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      busFare = Number(btn.dataset.busFare) || 2;
      paintMapAndSelection();
    });
  });
  rideChips.forEach(chip => {
    chip.addEventListener('click', () => {
      ridesInput.value = chip.dataset.rides || '44';
      rideChips.forEach(item => item.classList.toggle('on', item === chip));
      paintMapAndSelection();
    });
  });
  ridesInput.addEventListener('input', () => {
    rideChips.forEach(item => item.classList.toggle('on', item.dataset.rides === ridesInput.value));
    paintMapAndSelection();
  });
  discountInput.addEventListener('change', paintMapAndSelection);

  onTabChange(tab => {
    if (tab === 'reach') fitReachMapLabels(mapWrapEl);
  });
  window.addEventListener('resize', () => fitReachMapLabels(mapWrapEl));

  syncFareControls(4);
  syncBusControls();
  void refreshOriginOrFare();

  return {
    get() {
      return {
        from: originPicker.get(),
        maxFare: maxFare(),
        busEnabled: busOnInput.checked,
        busFare,
        rides: rides(),
        useDiscount: discountInput.checked,
        showOld: showOldInput.checked,
      };
    },
    set(next) {
      let needFetch = false;
      if (next.maxFare !== undefined) {
        const clamped = Math.min(MAX_REACH_FARE, Math.max(MIN_REACH_FARE, Math.round(next.maxFare)));
        if (clamped !== maxFare()) {
          syncFareControls(clamped);
          needFetch = true;
        }
      }
      if (next.busEnabled !== undefined) busOnInput.checked = next.busEnabled;
      if (next.busFare !== undefined && next.busFare > 0) busFare = next.busFare;
      if (next.rides !== undefined) {
        ridesInput.value = String(Math.max(1, Math.min(200, Math.round(next.rides))));
        rideChips.forEach(item => item.classList.toggle('on', item.dataset.rides === ridesInput.value));
      }
      if (next.useDiscount !== undefined) discountInput.checked = next.useDiscount;
      if (next.showOld !== undefined) showOldInput.checked = next.showOld;
      if (next.from && Object.hasOwn(METRO_DATA.stations, next.from) && next.from !== originPicker.get()) {
        originPicker.set(next.from);
        return;
      }
      if (needFetch) void refreshOriginOrFare();
      else paintMapAndSelection();
    },
  };
}

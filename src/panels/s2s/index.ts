import { onHearingChange } from '../../core/hearing';
import { graph, dijkstra, parseOfficialPath } from '../../core/route';
import { baseStationName, isSuburbanLine, SUBURBAN_LINES } from '../../data/lines';
import { officialPair, loadGeometry } from '../../data/packed-assets';
import { renderCostTable } from '../../ui/cost-table';
import { byId } from '../../ui/dom';
import { maybeShowS2sModal } from '../../ui/estimate-notice';
import { createEndpoint } from './picker';
import { renderJourney, wireJourney } from './journey';
import { renderMapBox, wireMap, fitMapLabels } from './map';
import { estimateResult, priceCards } from './result';

function formatFare(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

export function initStations() {
  const from = createEndpoint('from', '1号线', '人民广场');
  const to = createEndpoint('to', '1号线', '徐家汇');
  const rides = byId<HTMLInputElement>('ridesS2s');
  const slider = byId<HTMLInputElement>('ridesS2sRange');
  const discount = byId<HTMLInputElement>('discountS2s');
  const hearingLabel = byId('showHearingS2s').closest<HTMLElement>('label')!;
  const costTable = byId('costTableS2s');
  const costSection = costTable.closest<HTMLElement>('section')!;
  const result = byId('routeResult');
  let lastTrip: { km: number; officialFare?: number } | null = null;
  let repaintCurrent: () => void = () => { void renderRoute(); };
  let requestId = 0;

  function renderCost() {
    if (lastTrip === null) costTable.replaceChildren();
    else renderCostTable(costTable, lastTrip.km, Math.max(1, Number.parseInt(rides.value, 10) || 1), discount.checked, lastTrip.officialFare);
  }

  async function renderRoute() {
    const token = ++requestId;
    const start = from.get(), end = to.get();
    if (start === end) {
      result.innerHTML = '<div class="no-route">起点和终点相同。</div>';
      hearingLabel.hidden = false;
      costSection.hidden = false;
      lastTrip = null;
      repaintCurrent = () => {};
      renderCost();
      return;
    }
    const startBase = baseStationName(start), endBase = baseStationName(end);
    if (startBase === endBase) {
      result.innerHTML = `<div class="route-note">${startBase}的地铁站台与市域机场线站台为站外换乘（出闸步行换乘即可，无需乘车绕行），两段行程分别过闸计费。</div>`;
      hearingLabel.hidden = true;
      costSection.hidden = true;
      lastTrip = null;
      repaintCurrent = () => {};
      renderCost();
      return;
    }
    const route = graph[start] && graph[end] ? dijkstra(start) : null;
    const km = route && end in route.dist ? route.dist[end] / 1000 : null;
    const [lookup, geometry] = await Promise.all([officialPair(start, end), loadGeometry()]);
    if (token !== requestId) return;

    const pair = lookup.pair;
    const multiGroup = (pair?.r.length ?? 0) > 1;
    const options = pair?.r.flatMap(group => {
      const valid = group.opts.filter(option => option.desc);
      return valid.map(option => ({
        ...option,
        groupFare: group.p ?? pair.p,
        dt: group.dt,
        sy: group.sy,
        label: multiGroup ? (valid.length > 1 ? `${group.n} · ${option.name}` : group.n) : option.name,
      }));
    }) ?? [];
    if (!pair || options.length === 0) {
      if (km === null || !route) {
        result.innerHTML = '<div class="no-route">官方票价库暂未收录该站对，且跨市域线行程无法按城轨站间距推算。</div>';
        hearingLabel.hidden = true;
        costSection.hidden = true;
        lastTrip = null;
        repaintCurrent = () => {};
        renderCost();
        return;
      }
      const path: string[] = [];
      for (let stop: string | undefined = end; stop; stop = route.prev[stop]) path.push(stop);
      path.reverse();
      const paintEstimate = () => {
        hearingLabel.hidden = false;
        costSection.hidden = false;
        result.innerHTML = estimateResult(path, km);
        wireJourney(result);
        lastTrip = { km };
        renderCost();
      };
      repaintCurrent = paintEstimate;
      paintEstimate();
      if (!pair?.r.length) maybeShowS2sModal();
      return;
    }
    const { lt: lineType, sp: splitMinutes } = pair;
    const variedFare = new Set(options.map(choice => choice.groupFare)).size > 1;
    const independentSet = new Set(Object.values(SUBURBAN_LINES).flatMap(spec => spec.independent));
    const startIsMetroHub = start === startBase && independentSet.has(startBase);
    const endIsMetroHub = end === endBase && independentSet.has(endBase);
    const otherUsesSuburban = isSuburbanLine(from.getLine()) || isSuburbanLine(to.getLine());
    const metroHub = otherUsesSuburban ? (endIsMetroHub ? endBase : startIsMetroHub ? startBase : '') : '';
    const terminalNote = metroHub
      ? `<div class="route-note">当前所选「${metroHub}」为地铁站台（与市域机场线站外换乘、分别计费）；若进出市域机场线站台，请选择「${metroHub}（市域）」。</div>`
      : '';
    let activePlan = 0;
    function paint(index: number) {
      activePlan = index;
      const option = options[index];
      const activeFare = option.groupFare;
      const parsed = parseOfficialPath(option.desc);
      const segments = lookup.reversed ? parsed.reverse().map(segment => ({ line: segment.line, from: segment.to, to: segment.from })) : parsed;
      const hasSuburbanLeg = segments.some(segment => isSuburbanLine(segment.line));
      const hasMetroLeg = segments.some(segment => !isSuburbanLine(segment.line));
      const usesSuburban = hasSuburbanLeg || (Boolean(lineType) && lineType !== 'URBAN');
      const showMetroMetrics = !usesSuburban && km !== null;
      const plans = options.length < 2 ? '' : '<div class="plan-switch">' + options.map((choice, position) =>
        `<button class="plan-btn${position === index ? ' active' : ''}" data-plan="${position}">${choice.label}${variedFare ? ` · ${formatFare(choice.groupFare)}元` : ''}${choice.tr ? `（${choice.tr} 次换乘）` : ''}</button>`).join('') + '</div>';
      const typeTag = !usesSuburban
        ? ''
        : lineType === 'URBAN'
          ? '含市域线'
          : hasMetroLeg
            ? '城轨 + 市域联程'
            : '市域线';
      const splitBreakdown = !showMetroMetrics && option.dt && option.sy
        ? ` · 城轨 ${formatFare(option.dt)} 元 + 市域 ${formatFare(option.sy)} 元`
        : '';
      const footer = showMetroMetrics
        ? '<div class="fare-foot"><span>里程按公开站间距推算最短路径 · 老方案（2005 版）票价按旧规则与站间距推算，可能与实际扣费有差异，仅供参考</span></div>'
        : '<div class="route-note">市域线执行独立计价（不适用城轨阶梯里程与 35/45/60/90 次轨道交通计次票，已隐藏老方案对比与月度计次票表；市域段另有 20 次 7 折市域计次票）；同一支付渠道乘车纳入自然月满 90 元后 9 折累计'
          + (splitMinutes ? `；本区间按进出站用时（以 ${splitMinutes} 分钟为界）区分快速出行与普通出行票价。` : '。')
          + '</div>';
      result.innerHTML = `<div class="fare-head"><div class="fare-big">${formatFare(activeFare)}<span class="u">元</span></div>`
        + `<div class="fare-meta"><div class="fm-1">官方实测票价${typeTag ? ` <span class="fm-tag">${typeTag}</span>` : ''}</div>`
        + `<div class="fm-2">${option.min ? `约 ${option.min} 分钟 · ` : ''}${option.tr ? `换乘 ${option.tr} 次` : '无需换乘'}`
        + (showMetroMetrics ? ` · 计价里程约 ${km.toFixed(1)} 公里（本页按站间距推算）` : splitBreakdown) + '</div></div></div>'
        + terminalNote + plans + renderJourney(segments) + '<div class="map-row">' + (geometry ? renderMapBox(geometry, segments, startBase, endBase) : '')
        + (showMetroMetrics ? priceCards(km, activeFare) : '') + '</div>' + footer;
      hearingLabel.hidden = !showMetroMetrics;
      costSection.hidden = !showMetroMetrics;
      lastTrip = showMetroMetrics ? { km, officialFare: activeFare } : null;
      fitMapLabels(result);
      wireJourney(result);
      if (geometry) wireMap(result, geometry);
      result.querySelectorAll<HTMLButtonElement>('.plan-btn').forEach(button => {
        button.addEventListener('click', () => paint(Number(button.dataset.plan)));
      });
      renderCost();
    }
    repaintCurrent = () => paint(activePlan);
    paint(0);
  }

  const chips = document.querySelectorAll<HTMLButtonElement>('.ride-chips[data-target="s2s"] button');
  function setRides(value: string, selected?: HTMLButtonElement) {
    rides.value = value;
    slider.value = value;
    chips.forEach(chip => chip.classList.toggle('on', chip === selected));
    renderCost();
  }
  chips.forEach(chip => chip.addEventListener('click', () => setRides(chip.dataset.rides!, chip)));
  slider.addEventListener('input', () => setRides(slider.value));
  rides.addEventListener('input', () => setRides(rides.value));
  discount.addEventListener('change', renderCost);

  function set(start: string, end: string) {
    if (start) from.set(start);
    if (end) to.set(end);
  }
  from.onchange = to.onchange = renderRoute;
  byId('swapBtn').addEventListener('click', () => set(to.get(), from.get()));
  document.querySelectorAll<HTMLButtonElement>('#s2sPresets button').forEach(button => {
    button.addEventListener('click', () => {
      const [start, end] = button.dataset.pair!.split(',');
      set(start, end);
    });
  });
  onHearingChange(() => repaintCurrent());
  window.addEventListener('resize', () => fitMapLabels());
  void renderRoute();
  return { get: () => ({ from: from.get(), to: to.get() }), set };
}

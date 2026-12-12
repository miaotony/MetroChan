import { lineColor } from '../../core/route.ts';
import type { ReachAnalysis, StationReach } from '../../core/reach.ts';
import type { MapGeometry } from '../../data/official.ts';
import { openMapViewer } from '../s2s/map-viewer.ts';

type Point = MapGeometry['st'][string];
type Box = [number, number, number, number];

export interface ReachMapOptions {
  readonly showOld: boolean;
  readonly fullNetworkView: boolean;
  readonly selectedStation?: string | null;
}

function esc(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function edgePath(geo: MapGeometry, a: string, b: string, line: string): string {
  const direct = geo.seg[`${a}|${b}|${line}`] || geo.seg[`${b}|${a}|${line}`];
  if (direct) return direct;
  const pa = geo.st[a], pb = geo.st[b];
  if (!pa || !pb) return '';
  return `M${pa[0].toFixed(1)},${pa[1].toFixed(1)}L${pb[0].toFixed(1)},${pb[1].toFixed(1)}`;
}

function computeReachViewBox(geo: MapGeometry, analysis: ReachAnalysis, options: ReachMapOptions): Box {
  if (options.fullNetworkView) {
    const allPoints = Object.values(geo.st);
    return fitPointsBox(allPoints, 0.06);
  }

  const focusNames = new Set<string>([analysis.origin]);
  for (const station of Object.values(analysis.stations)) {
    if (station.reachable || (options.showOld && station.oldReachable)) {
      focusNames.add(station.name);
    }
  }
  for (const edge of analysis.edges) {
    if (edge.status === 'frontier') {
      focusNames.add(edge.a);
      focusNames.add(edge.b);
    }
  }
  if (options.selectedStation && geo.st[options.selectedStation]) {
    focusNames.add(options.selectedStation);
  }

  const points: Point[] = [];
  for (const name of focusNames) {
    const pt = geo.st[name];
    if (pt) points.push(pt);
  }
  return fitPointsBox(points.length ? points : Object.values(geo.st), 0.13);
}

function fitPointsBox(points: Point[], padRatio: number): Box {
  const xs = points.map(point => point[0]);
  const ys = points.map(point => point[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  let width = Math.max(maxX - minX, 170);
  let height = Math.max(maxY - minY, 170);
  const pad = Math.max(width, height) * padRatio;
  width += pad * 2;
  height += pad * 2;
  const ratio = (typeof window !== 'undefined' && window.innerWidth < 700) ? 1.08 : 1.45;
  if (width / height < ratio) width = height * ratio;
  else height = width / ratio;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return [cx - width / 2, cy - height / 2, width, height];
}

function stationTitle(station: StationReach, maxFare: number, nextSummary: Map<string, string>): string {
  if (station.isOrigin) return `${station.name}（起点站）`;
  const fareTag = `${station.estimated ? '估算 ' : ''}${station.fare} 元`;
  const timeTag = station.minutes ? ` · 约 ${station.minutes} 分钟` : '';
  if (station.isBoundary) {
    const nextText = nextSummary.get(station.name);
    return `${station.name} · ${fareTag}${timeTag}（${maxFare} 元极限站${nextText ? `，下一站 ${nextText}` : ''}）`;
  }
  if (station.reachable) {
    return `${station.name} · ${fareTag}${timeTag}`;
  }
  const over = station.fare - maxFare;
  return `${station.name} · ${fareTag}（超预算 +${over} 元）`;
}

export function renderReachMap(
  geo: MapGeometry,
  analysis: ReachAnalysis,
  options: ReachMapOptions,
): string {
  const box = computeReachViewBox(geo, analysis, options);
  const viewBox = box.map(value => value.toFixed(1)).join(' ');
  const scale = Math.max(box[2] / 780, 0.16);

  const nextSummary = new Map<string, string>();
  for (const group of analysis.lineGroups) {
    for (const stop of group.stops) {
      if (stop.kind !== 'boundary' || nextSummary.has(stop.station)) continue;
      const firstNext = stop.nextStops[0];
      if (firstNext) nextSummary.set(stop.station, `${firstNext.name} ${firstNext.fare}元`);
    }
  }

  const baseSvg = geo.base.map(path => `<path class="lbase" d="${path}"/>`).join('');

  let oldOverlaySvg = '';
  let frontierSvg = '';
  let reachableHaloSvg = '';
  let reachableTrackSvg = '';

  for (const edge of analysis.edges) {
    if (edge.status === 'beyond') continue;
    const path = edgePath(geo, edge.a, edge.b, edge.line);
    if (!path) continue;
    if (edge.status === 'reachable') {
      reachableHaloSvg += `<path class="mhalo" d="${path}" fill="none" stroke-width="${(8.2 * scale).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round"/>`;
      reachableTrackSvg += `<path class="rtrack" d="${path}" fill="none" stroke="${lineColor(edge.line)}" stroke-width="${(4.6 * scale).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    } else if (options.showOld && edge.status === 'old-only') {
      oldOverlaySvg += `<path class="rold-edge" d="${path}" fill="none" stroke-width="${(3.4 * scale).toFixed(2)}" stroke-dasharray="${(6 * scale).toFixed(1)} ${(4.5 * scale).toFixed(1)}" stroke-linecap="round"/>`;
    } else if (edge.status === 'frontier') {
      frontierSvg += `<path class="rfront-edge" d="${path}" fill="none" stroke-width="${(2.6 * scale).toFixed(2)}" stroke-dasharray="${(3.5 * scale).toFixed(1)} ${(4 * scale).toFixed(1)}" stroke-linecap="round"/>`;
    }
  }

  let beyondStops = '';
  let oldDroppedStops = '';
  let midStops = '';
  let keyStops = '';
  let labelNodes = '';

  interface LabelCandidate {
    name: string;
    point: Point;
    cls: string;
    priority: number;
  }
  const labelCandidates: LabelCandidate[] = [];

  for (const station of Object.values(analysis.stations)) {
    const point = geo.st[station.name];
    if (!point) continue;
    const cx = point[0].toFixed(1);
    const cy = point[1].toFixed(1);
    const title = esc(stationTitle(station, analysis.maxFare, nextSummary));
    const selected = options.selectedStation === station.name;
    const selClass = selected ? ' sel' : '';

    if (station.isOrigin) {
      keyStops += `<circle class="rhalo-origin" cx="${cx}" cy="${cy}" r="${(11.5 * scale).toFixed(2)}"/>`;
      keyStops += `<circle class="mstop flag${selClass}" data-st="${esc(station.name)}" cx="${cx}" cy="${cy}" r="${(6.8 * scale).toFixed(2)}" stroke-width="${(2.6 * scale).toFixed(2)}"><title>${title}</title></circle>`;
      labelCandidates.push({ name: station.name, point, cls: 'flag', priority: 0 });
    } else if (station.isBoundary) {
      keyStops += `<circle class="rhalo-limit" cx="${cx}" cy="${cy}" r="${(8.8 * scale).toFixed(2)}"/>`;
      keyStops += `<circle class="mstop limit${selClass}" data-st="${esc(station.name)}" cx="${cx}" cy="${cy}" r="${(5.1 * scale).toFixed(2)}" stroke-width="${(2.2 * scale).toFixed(2)}"><title>${title}</title></circle>`;
      labelCandidates.push({
        name: station.name,
        point,
        cls: 'limit',
        priority: selected ? 1 : station.isTransfer ? 2 : 3,
      });
    } else if (station.reachable) {
      const kindClass = station.isTransfer ? 'inter' : 'mid';
      const radius = (station.isTransfer ? 3.8 : 2.9) * scale;
      const stroke = (station.isTransfer ? 1.7 : 1.3) * scale;
      const circleMarkup = `<circle class="mstop ${kindClass}${selClass}" data-st="${esc(station.name)}" cx="${cx}" cy="${cy}" r="${radius.toFixed(2)}" stroke-width="${stroke.toFixed(2)}"><title>${title}</title></circle>`;
      if (selected) {
        keyStops += circleMarkup;
      } else {
        midStops += circleMarkup;
      }
      if (selected || station.isTransfer) {
        labelCandidates.push({
          name: station.name,
          point,
          cls: selected ? 'sel' : 'hub',
          priority: selected ? 1 : 4,
        });
      }
    } else if (options.showOld && station.oldReachable) {
      oldDroppedStops += `<circle class="mstop rold-stop${selClass}" data-st="${esc(station.name)}" cx="${cx}" cy="${cy}" r="${(3.1 * scale).toFixed(2)}" stroke-width="${(1.4 * scale).toFixed(2)}"><title>${title}</title></circle>`;
      if (selected) labelCandidates.push({ name: station.name, point, cls: 'sel', priority: 1 });
    } else {
      beyondStops += `<circle class="mstop rbeyond${selClass}" data-st="${esc(station.name)}" cx="${cx}" cy="${cy}" r="${(2.0 * scale).toFixed(2)}" stroke-width="${(1.0 * scale).toFixed(2)}"><title>${title}</title></circle>`;
      if (selected) labelCandidates.push({ name: station.name, point, cls: 'sel', priority: 1 });
    }
  }

  labelCandidates.sort((a, b) => a.priority - b.priority || (a.name < b.name ? -1 : 1));
  for (const item of labelCandidates) {
    labelNodes += `<text class="mlab-sm rlab ${item.cls}" data-x="${item.point[0].toFixed(1)}" data-y="${item.point[1].toFixed(1)}" data-prio="${item.priority}" x="${item.point[0].toFixed(1)}" y="${item.point[1].toFixed(1)}">${esc(item.name)}</text>`;
  }

  const viewBtnLabel = options.fullNetworkView ? '聚焦可达圈' : '看全网全景';
  const oldLegend = options.showOld
    ? '<span class="rm-lg"><i class="rm-old"></i>老方案同价多出范围</span>'
    : '';

  return '<div class="metromap reach-map">'
    + '<div class="map-cap">'
    + `<span>可达线路图</span>`
    + `<span class="map-hint">点按站点看实测票价与换乘操作</span>`
    + `<div class="rm-actions">`
    + `<button type="button" class="map-zoom rm-scope" data-action="scope">${viewBtnLabel}</button>`
    + `<button type="button" class="map-zoom rm-full" data-action="fullscreen" aria-label="放大可达线路图">⤢ 放大</button>`
    + `</div></div>`
    + `<div class="rm-legend">`
    + `<span class="rm-lg"><i class="rm-dot origin"></i>起点</span>`
    + `<span class="rm-lg"><i class="rm-dot limit"></i>${analysis.maxFare} 元极限站（再坐 1 站涨价）</span>`
    + `<span class="rm-lg"><i class="rm-line"></i>≤ ${analysis.maxFare} 元可达区段</span>`
    + oldLegend
    + `</div>`
    + `<svg viewBox="${viewBox}" data-full="0 0 1000 1400" preserveAspectRatio="xMidYMid meet" role="img" aria-label="从 ${esc(analysis.origin)} 出发 ${analysis.maxFare} 元以内可达地铁站点图">`
    + baseSvg
    + frontierSvg
    + oldOverlaySvg
    + `<g class="rbeyond-layer">${beyondStops}${oldDroppedStops}</g>`
    + reachableHaloSvg
    + reachableTrackSvg
    + `<g class="mids">${midStops}</g>`
    + `<g class="rkeys">${keyStops}</g>`
    + `<g class="mlabels-sm rlabels">${labelNodes}</g>`
    + `</svg></div>`;
}

export function fitReachMapLabels(root: ParentNode = document): void {
  for (const svg of root.querySelectorAll<SVGSVGElement>('.reach-map svg')) {
    const viewBox = svg.getAttribute('viewBox');
    if (!viewBox) continue;
    const [vx, vy, vw, vh] = viewBox.split(' ').map(Number);
    const clientW = svg.clientWidth || 760;
    const clientH = svg.clientHeight || 520;

    const boxRatio = vw / vh;
    const elemRatio = clientW / clientH;
    let renderW = clientW, renderH = clientH;
    if (elemRatio > boxRatio) renderW = clientH * boxRatio;
    else renderH = clientW / boxRatio;

    const scaleX = renderW / vw;
    const scaleY = renderH / vh;
    const unitsPerPx = vw / renderW;
    const basePx = clientW < 520 ? 10.5 : 11.5;

    const placed: Box[] = [];
    const labels = svg.querySelectorAll<SVGTextElement>('.rlabels text');
    for (const label of labels) {
      const px = Number(label.dataset.x);
      const py = Number(label.dataset.y);
      const prio = Number(label.dataset.prio ?? '3');
      const name = label.textContent ?? '';
      const fontPx = prio === 0 ? basePx + 1 : prio <= 1 ? basePx + 0.5 : prio >= 4 ? basePx - 1 : basePx;

      const sx = (px - vx) * scaleX;
      const sy = (py - vy) * scaleY;
      if (sx < 4 || sx > renderW - 4 || sy < 4 || sy > renderH - 4) {
        label.style.display = 'none';
        continue;
      }

      const pad = 2.5;
      const bw = name.length * fontPx * 1.04 + pad * 2;
      const bh = fontPx * 1.18 + pad * 2;
      const offset = prio === 0 ? 9 : 7.5;
      const candidates: [left: number, top: number, anchor: 'start' | 'end' | 'middle'][] = [
        [sx + offset, sy - bh / 2, 'start'],
        [sx - offset - bw, sy - bh / 2, 'end'],
        [sx - bw / 2, sy - offset - bh, 'middle'],
        [sx - bw / 2, sy + offset, 'middle'],
        [sx + offset * 0.8, sy - offset - bh * 0.85, 'start'],
        [sx + offset * 0.8, sy + offset * 0.65, 'start'],
        [sx - offset * 0.8 - bw, sy - offset - bh * 0.85, 'end'],
        [sx - offset * 0.8 - bw, sy + offset * 0.65, 'end'],
      ];

      const chosen = candidates.find(([left, top]) => {
        if (left < 2 || left + bw > renderW - 2 || top < 2 || top + bh > renderH - 2) return false;
        return !placed.some(([ox, oy, ow, oh]) =>
          left < ox + ow && ox < left + bw && top < oy + oh && oy < top + bh);
      });

      if (!chosen && prio > 0) {
        label.style.display = 'none';
        continue;
      }
      const [left, top, anchor] = chosen ?? [sx + offset, sy - bh / 2, 'start'];
      placed.push([left, top, bw, bh]);
      const anchorPx = anchor === 'start' ? left + pad : anchor === 'end' ? left + bw - pad : left + bw / 2;
      label.setAttribute('text-anchor', anchor);
      label.setAttribute('x', (vx + anchorPx / scaleX).toFixed(2));
      label.setAttribute('y', (vy + (top + bh * 0.68) / scaleY).toFixed(2));
      label.setAttribute('font-size', (fontPx * unitsPerPx).toFixed(2));
      label.setAttribute('stroke-width', (fontPx * unitsPerPx * 0.34).toFixed(2));
      label.style.display = '';
    }
  }
}

export function wireReachMap(
  container: HTMLElement,
  geo: MapGeometry,
  callbacks: {
    onToggleScope(): void;
    onSelectStation(station: string): void;
  },
): void {
  const wrap = container.querySelector<HTMLElement>('.reach-map');
  const svg = wrap?.querySelector('svg');
  if (!wrap || !svg) return;

  wrap.querySelector('[data-action="scope"]')?.addEventListener('click', event => {
    event.stopPropagation();
    callbacks.onToggleScope();
  });
  wrap.querySelector('[data-action="fullscreen"]')?.addEventListener('click', event => {
    event.stopPropagation();
    const cloneSource = svg.cloneNode(true) as SVGSVGElement;
    cloneSource.querySelector('.rbeyond-layer')?.remove();
    const mids = cloneSource.querySelector<SVGGElement>('.mids');
    if (mids) mids.style.display = 'none';
    openMapViewer(cloneSource, geo.st);
  });
  svg.addEventListener('click', event => {
    const circle = event.target instanceof Element ? event.target.closest<SVGCircleElement>('circle[data-st]') : null;
    const name = circle?.dataset.st;
    if (name) callbacks.onSelectStation(name);
  });
}

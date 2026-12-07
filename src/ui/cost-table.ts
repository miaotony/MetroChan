import { calculateCosts } from '../core/cost.ts';
import { activeFares } from '../core/fares.ts';

export function renderCostTable(container: Element, km: number, rides: number, useDisc: boolean, officialFare?: number): void {
  const { rows, best } = calculateCosts(km, rides, useDisc, activeFares(), officialFare);
  const body = rows.map(row => {
    const isBest = row === best;
    const estimated = row.kind === 'single' && row.scheme.key === 'cur';
    const renew = row.kind === 'renew';
    const combo = row.kind !== 'single' && row.extraRides > 0;
    const label = row.kind === 'single' ? `${row.scheme.name}（单程）`
      : row.kind === 'pass' ? `计次票 ${row.pass.rides} 次` : `计次票 ${row.passes.map(pass => pass.rides).join(' + ')} 次`;
    const price = row.kind === 'single' ? 0
      : row.kind === 'pass' ? row.pass.price : row.passes.reduce((sum, pass) => sum + pass.price, 0);
    const detail = row.kind === 'single' ? `${row.unitFare} 元/次`
      : renew ? `${row.passes.length} 张 ${price} 元${combo ? ` + ${row.extraRides} 次单程` : ''}`
      : combo ? `${price} 元 + ${row.extraRides} 次单程` : `${price} 元/30天`;
    const delta = row.cost - best.cost;
    const difference = estimated ? '不参与评比' : isBest ? '最低'
      : delta >= 0 ? `+¥ ${delta.toFixed(1)}` : `−¥ ${Math.abs(delta).toFixed(1)}`;
    return `<tr${isBest ? ' class="best"' : ''}><td>${label}`
      + (estimated ? '<span class="badge est">推算</span>' : '')
      + (isBest ? '<span class="badge">最低</span>' : '')
      + (renew ? '<span class="badge combo">续购</span>' : '')
      + (combo ? '<span class="badge combo">组合</span>' : '')
      + `</td><td>${detail}</td><td class="cst">¥ ${row.cost.toFixed(1)}</td>`
      + `<td>¥ ${(row.cost / rides).toFixed(1)}</td><td>${difference}</td></tr>`;
  }).join('');
  container.innerHTML = '<table class="cost"><thead><tr>'
    + '<th>方案</th><th>单价</th><th>月成本</th><th>均次</th><th>对比最低</th></tr></thead><tbody>'
    + body + '</tbody></table>';
}

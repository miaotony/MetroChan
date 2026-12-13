import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { routeCases, type RouteCase, type RoutePlan } from '../fixtures/routes';

async function selectStation(page: Page, side: 'from' | 'to', station: string) {
  await page.locator(`#${side}Search`).fill(station);
  await page.locator(`#${side}Suggest`).getByText(station, { exact: true }).click();
}

async function selectDisneyPreset(page: Page) {
  await page.getByRole('button', { name: '人民广场 → 迪士尼', exact: true }).click();
  await expect(page.locator('#routeResult .jny-name')).toHaveText(['人民广场', '东方体育中心', '迪士尼']);
}

async function expectPlan(result: Locator, route: RouteCase, plan: RoutePlan) {
  await expect(result.locator('.jny-name')).toHaveText([route.from, ...plan.via, route.to]);
  await expect(result.locator('.jny-chip')).toHaveText(plan.lines);
  await expect(result.locator('.jny-hops')).toHaveText(plan.hops.map(hops => `${hops} 站`));
  await expect(result.locator('.fm-2')).toContainText(plan.summary);

  if (plan.firstLegStations) {
    const leg = result.getByRole('button', { name: /途经站/ }).first();
    const stations = leg.locator('.jny-stations');
    await expect(stations).toBeHidden();
    await leg.press('Enter');
    await expect(stations).toBeVisible();
    await expect(stations).toHaveText(plan.firstLegStations.join(' · '));
  }
}

for (const [kind, route] of Object.entries(routeCases)) {
  test(`${kind}: ${route.from} → ${route.to}`, async ({ page }) => {
    await page.goto('./');
    await selectStation(page, 'from', route.from);
    await selectStation(page, 'to', route.to);
    const result = page.locator('#routeResult');

    if (route.estimate) {
      const warning = page.getByRole('dialog', { name: '这一站对不在官方票价库中' });
      await expect(warning).toBeVisible();
      await warning.getByRole('button', { name: '我知道了' }).click();
      await expect(warning).toBeHidden();
      await expect(result.locator('.fare-foot')).toContainText(route.estimate);
    }

    for (const [index, plan] of route.plans.entries()) {
      if (index > 0) await result.getByRole('button', { name: plan.button!, exact: true }).click();
      await expectPlan(result, route, plan);
      await expect(result.locator('.fm-1')).toHaveText(route.estimate ? '官方库未收录这一站对' : '官方实测票价');
      await expect(result.locator('.fare-big')).toHaveText(route.estimate ? '—' : `${route.newFare}元`);
      await expect(result.locator('.cur .price')).toHaveText(`${route.oldFare}元`);
      await expect(result.locator('.final .price')).toHaveText(`${route.newFare}元`);
    }
    await expect(result.locator('.plan-btn')).toHaveText(route.plans.flatMap(plan => plan.button ? [plan.button] : []));
    const monthly = page.locator('#costTableS2s').getByRole('row', { name: /新方案/ });
    await expect(monthly.getByRole('cell', { name: `${route.newFare} 元/次`, exact: true })).toBeVisible();
  });
}

test('sharing includes optional station and ride parameters and restores the trip', async ({ page }) => {
  await page.goto('./');
  const directory = new URL(page.url());
  await selectDisneyPreset(page);
  await page.getByRole('button', { name: '52 次 · 26 天往返' }).click();
  const openQR = page.getByRole('button', { name: /^(二维码|显示二维码)$/ });
  await openQR.click();
  const dialog = page.getByRole('dialog', { name: '二维码分享' });
  const shareText = dialog.locator('.qr-url');
  await expect(dialog.getByRole('img', { name: '当前视图的分享二维码' })).toBeVisible();
  const shared = new URL(await shareText.innerText());
  expect(shared.origin).toBe(directory.origin);
  expect(shared.pathname).toBe(directory.pathname);
  expect(shared.hash).toBe('#s2s');
  expect(Object.fromEntries(shared.searchParams)).toEqual({ from: '人民广场', to: '迪士尼', rides: '52' });

  const mobileOption = dialog.getByRole('checkbox');
  if (await mobileOption.isVisible()) {
    await mobileOption.uncheck();
  } else {
    await dialog.getByRole('button', { name: '关闭' }).click();
    await page.locator('#shareWithParams').uncheck();
    await openQR.click();
  }
  await expect(shareText).toHaveText(new URL('#s2s', directory).href);
  await dialog.getByRole('button', { name: '关闭' }).click();
  await page.goto(`./${shared.search}${shared.hash}`);
  await expect(page.locator('#fromSelPick button')).toHaveText('人民广场');
  await expect(page.locator('#toSelPick button')).toHaveText('迪士尼');
  await expect(page.locator('#ridesS2s')).toHaveValue('52');
  await expect(page.locator('#ridesS2sRange')).toHaveValue('52');
  await expectPlan(page.locator('#routeResult'), routeCases.transfer, routeCases.transfer.plans[0]);
  const best = page.locator('#costTableS2s').getByRole('row', { name: /计次票 45 次/ });
  await expect(best.getByRole('cell', { name: '210 元 + 7 次单程' })).toBeVisible();
  await expect(best.getByRole('cell', { name: '¥ 266.0', exact: true })).toBeVisible();
  await expect(best.getByRole('cell', { name: '最低', exact: true })).toBeVisible();
});

test('heavy long-distance commutes can renew a second ride pass, and the change tab explains pass rules', async ({ page }) => {
  await page.goto('./?km=45#dist');
  await page.locator('#rides').fill('100');
  const renewal = page.locator('#costTable').getByRole('row', { name: /计次票 60 \+ 45 次/ });
  await expect(renewal.getByRole('cell', { name: '2 张 480 元', exact: true })).toBeVisible();
  await expect(renewal.getByRole('cell', { name: '最低', exact: true })).toBeVisible();

  await page.getByRole('button', { name: '改版详情', exact: true }).click();
  const guide = page.getByRole('region', { name: '计次票怎么用' });
  await expect(guide).toContainText('手动激活');
  await expect(guide).toContainText('可用到 12 月 31 日运营结束');
  await expect(guide.getByRole('link', { name: /新票价及优惠实施/ })).toHaveAttribute('href', 'https://mp.weixin.qq.com/s/R74Ur0ZffiTYvejlANMhKQ');
});

test('monthly ride controls fill the row above the discount on both tabs', async ({ page }) => {
  await page.goto('./');
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const tab of ['站到站', '按乘距']) {
      await page.getByRole('button', { name: tab, exact: true }).click();
      const layout = await page.locator('.panel.active .cost-inputs').evaluate((controls, narrow) => {
        const bounds = (selector: string) => controls.querySelector(selector)!.getBoundingClientRect();
        const slider = bounds('[type=range]');
        const unit = bounds('.km-label');
        return {
          rightGap: controls.getBoundingClientRect().right - (narrow ? slider : unit).right,
          discountGap: bounds('.toggle').top - Math.max(slider.bottom, bounds('[type=number]').bottom, unit.bottom),
        };
      }, width === 390);
      expect(layout.discountGap, `${tab} at ${width}px: discount starts on its own row`).toBeGreaterThan(0);
      expect(Math.abs(layout.rightGap), `${tab} at ${width}px: ride controls reach the right edge`).toBeLessThanOrEqual(1);
    }
  }
});

test('hearing fares are opt-in and stay in sync across station and distance tabs', async ({ page }) => {
  await page.goto('./');
  await selectDisneyPreset(page);
  const stationPrices = page.locator('#routeResult .card .price');
  const stationToggle = page.locator('#showHearingS2s');
  await expect(stationToggle).not.toBeChecked();
  await expect(stationPrices).toHaveText(['5元', '8元']);
  await stationToggle.check();
  await expect(stationPrices).toHaveText(['5元', '8元', '8元', '7元']);

  await page.getByRole('button', { name: '按乘距', exact: true }).click();
  await expect(page).toHaveURL(/#dist$/);
  const distance = page.locator('#panel-dist');
  const distanceToggle = distance.getByRole('checkbox', { name: /显示听证/ });
  await expect(distanceToggle).toBeChecked();
  await distance.getByRole('button', { name: '长 50km', exact: true }).click();
  await expect(distance.locator('.card .price')).toHaveText(['8元', '10元', '11元', '10元']);
  await distanceToggle.uncheck();
  await expect(distance.locator('.card .price')).toHaveText(['8元', '10元']);
  await page.getByRole('button', { name: '站到站', exact: true }).click();
  await expect(stationToggle).not.toBeChecked();
  await expect(stationPrices).toHaveText(['5元', '8元']);
});

test('city deep links restore distance; tab navigation updates the visible view and hash', async ({ page }) => {
  await page.goto('./?km=30#cities');
  const cities = page.locator('#panel-cities');
  await expect(cities).toBeVisible();
  await expect(cities.getByRole('spinbutton')).toHaveValue('30');
  const beijing = cities.locator('#cityPrices .cp-chip').filter({ hasText: '北京' });
  await expect(beijing.locator('.cp-fare')).toHaveText('6 元');
  const legend = cities.getByRole('button', { name: /^北京，/ });
  await legend.press('Enter');
  await expect(beijing).toBeHidden();
  await legend.press('Enter');
  await expect(beijing).toBeVisible();

  await page.getByRole('button', { name: '改版详情', exact: true }).click();
  await expect(page).toHaveURL(/#change$/);
  await expect(cities).toBeHidden();
  await expect(page.getByRole('heading', { name: /新票价：一页看完/ })).toBeVisible();
  await page.getByRole('button', { name: '站到站', exact: true }).click();
  await expect(page).toHaveURL(url => url.hash === '');
  await expect(page.locator('#panel-s2s')).toBeVisible();
});

test('route map identifies the interchange and reveals intermediate stops on demand', async ({ page }) => {
  await page.goto('./');
  await selectDisneyPreset(page);
  const result = page.locator('#routeResult');
  const map = result.getByRole('img', { name: /高亮 人民广场 至 迪士尼/ });
  await expect(map.locator('text')).toHaveText(['人民广场', '东方体育中心', '迪士尼']);
  await map.locator('circle.inter').filter({ hasText: '东方体育中心' }).click();
  await expect(result.locator('.map-tip.on')).toHaveText('东方体育中心');
  await result.getByRole('button', { name: '放大线路图' }).click();

  const viewer = page.locator('.mapv');
  const midToggle = viewer.getByRole('button', { name: '显示沿途站点' });
  const intermediate = viewer.locator('.mids circle').filter({ hasText: '大世界' });
  await expect(midToggle).toHaveAttribute('aria-pressed', 'false');
  await expect(intermediate).toBeHidden();
  await midToggle.click();
  await expect(intermediate).toBeVisible();
  await midToggle.click();
  await expect(intermediate).toBeHidden();
  await viewer.getByRole('button', { name: '关闭' }).click();
  await expect(viewer).toBeHidden();
  await expect(map).toBeVisible();
});

test('suburban airport line routes hide metro-only comparisons and restore them on pure-metro alternatives', async ({ page }) => {
  await page.goto('./');
  await selectStation(page, 'from', '中春路');
  await selectStation(page, 'to', '景洪路');

  const result = page.locator('#routeResult');
  const costSection = page.locator('#panel-s2s').getByRole('heading', { name: /月度通勤成本估算/ });
  const hearingToggle = page.locator('#showHearingS2s');

  await expect(result.locator('.plan-btn')).toHaveText(['快速出行', '普通出行（1 次换乘）']);
  await expect(result.locator('.fare-big')).toHaveText('7元');
  await expect(result.locator('.fm-tag')).toHaveText('含市域线');
  await expect(result.locator('.fm-2')).toHaveText('约 20 分钟 · 无需换乘');
  await expect(result.locator('.jny-chip')).toHaveText(['市域机场线']);
  await expect(result.locator('.jny-chip.sub')).toBeVisible();
  await expect(result.locator('.jny-hops')).toHaveText(['1 站']);
  await expect(result.locator('.jny-line.sub')).toBeVisible();
  await expect(result.locator('.route-note')).toContainText('市域线执行独立计价');
  await expect(result.locator('.card')).toHaveCount(0);
  await expect(hearingToggle).toBeHidden();
  await expect(costSection).toBeHidden();

  const fastMap = result.getByRole('img', { name: /高亮 中春路 至 景洪路/ });
  await expect(fastMap.locator('path.lsub')).toHaveCount(1);
  await expect(fastMap.locator('path.lrail')).toHaveCount(1);
  await expect(fastMap.locator('path.mhalo')).toHaveCount(1);
  await expect(fastMap.locator('path.mcore')).toHaveCount(1);

  await result.getByRole('button', { name: '普通出行（1 次换乘）', exact: true }).click();
  await expect(result.locator('.fm-1')).toHaveText('官方实测票价');
  await expect(result.locator('.fm-tag')).toHaveCount(0);
  await expect(result.locator('.fm-2')).toContainText('约 36 分钟 · 换乘 1 次 · 计价里程约 16.4 公里');
  await expect(result.locator('.jny-chip')).toHaveText(['9号线', '15号线']);
  await expect(result.locator('.jny-hops')).toHaveText(['5 站', '6 站']);
  await expect(result.locator('.card .price')).toHaveText(['5元', '7元']);
  await expect(hearingToggle).toBeVisible();
  await expect(costSection).toBeVisible();
  await expect(page.locator('#costTableS2s').getByRole('row', { name: /新方案/ }).getByRole('cell', { name: '7 元/次', exact: true })).toBeVisible();
});

test('suburban stations work via deep link, pinyin search and line picker', async ({ page }) => {
  await page.goto('./?from=%E4%BA%BA%E6%B0%91%E5%B9%BF%E5%9C%BA&to=%E5%BA%B7%E6%A1%A5%E4%B8%9C#s2s');
  const result = page.locator('#routeResult');
  const costSection = page.locator('#panel-s2s').getByRole('heading', { name: /月度通勤成本估算/ });

  await expect(page.locator('#toLinePick .pick-btn')).toHaveText('市域机场线');
  await expect(page.locator('#toLinePick .pick-btn .pick-chip.sub')).toBeVisible();
  expect(await page.locator('#toLinePick .pick-btn .pick-text').evaluate(el => el.scrollWidth > el.clientWidth)).toBe(false);
  await expect(page.locator('#toSelPick .pick-btn')).toHaveText('康桥东');
  await expect(result.locator('.fare-big')).toHaveText('14元');
  await expect(result.locator('.fm-tag')).toHaveText('城轨 + 市域联程');
  await expect(result.locator('.fm-2')).toContainText('城轨 6 元 + 市域 8 元');
  await expect(result.locator('.route-note')).toContainText('自然月满 90 元后 9 折累计');
  await expect(result.locator('.jny-chip')).toHaveText(['1号线', '15号线', '市域机场线']);
  await expect(result.locator('.jny-hops')).toHaveText(['8 站', '4 站', '2 站']);
  await expect(result.locator('svg path.mhalo')).toHaveCount(3);
  await expect(result.locator('svg path.mcore')).toHaveCount(1);
  await expect(costSection).toBeHidden();

  await page.locator('#fromSearch').fill('sln');
  await page.locator('#fromSuggest').getByText('三林南', { exact: true }).click();
  await expect(page.locator('#fromLinePick .pick-btn')).toHaveText('市域机场线');

  await page.locator('#toSelPick .pick-btn').click();
  await page.locator('#toSelPick .pick-item').filter({ hasText: '上海国际旅游度假区' }).click();
  await expect(result.locator('.fare-big')).toHaveText('9元');
  await expect(result.locator('.fm-tag')).toHaveText('市域线');
  await expect(result.locator('.jny-chip')).toHaveText(['市域机场线']);
  await expect(result.locator('.jny-hops')).toHaveText(['2 站']);
  const leg = result.getByRole('button', { name: /途经站/ });
  await leg.click();
  await expect(leg.locator('.jny-stations')).toHaveText('三林南 · 康桥东 · 上海国际旅游度假区');
});

test('suburban independent airport platforms support direct trips, split-time fare tiers and out-of-station transfer notes', async ({ page }) => {
  await page.goto('./');
  const result = page.locator('#routeResult');
  const costSection = page.locator('#panel-s2s').getByRole('heading', { name: /月度通勤成本估算/ });

  await selectStation(page, 'from', '三林南');
  await selectStation(page, 'to', '虹桥2号航站楼（市域）');
  await expect(result.locator('.plan-btn')).toHaveText(['快速出行', '普通出行（3 次换乘）']);
  await expect(result.locator('.fare-big')).toHaveText('11元');
  await expect(result.locator('.fm-tag')).toHaveText('市域线');
  await expect(result.locator('.fm-2')).toHaveText('约 30 分钟 · 无需换乘');
  await expect(result.locator('.jny-chip')).toHaveText(['市域机场线']);
  await expect(result.locator('.jny-hops')).toHaveText(['3 站']);
  await expect(result.locator('.route-note')).toContainText('以 56 分钟为界');

  await result.getByRole('button', { name: '普通出行（3 次换乘）', exact: true }).click();
  await expect(result.locator('.fm-tag')).toHaveText('城轨 + 市域联程');
  await expect(result.locator('.fm-2')).toContainText('城轨 7 元 + 市域 4 元');

  await selectStation(page, 'from', '醉白池');
  await selectStation(page, 'to', '三林南');
  await expect(result.locator('.plan-btn')).toHaveText(['快速出行 · 17元（1 次换乘）', '普通出行 · 12元（2 次换乘）']);
  await expect(result.locator('.fare-big')).toHaveText('17元');
  await expect(result.locator('.fm-2')).toContainText('城轨 8 元 + 市域 9 元');
  await expect(result.locator('.route-note')).toContainText('以 78 分钟为界');

  await result.getByRole('button', { name: '普通出行 · 12元（2 次换乘）', exact: true }).click();
  await expect(result.locator('.fare-big')).toHaveText('12元');
  await expect(result.locator('.fm-2')).toContainText('城轨 10 元 + 市域 2 元');

  await selectStation(page, 'from', '虹桥2号航站楼');
  await selectStation(page, 'to', '虹桥2号航站楼（市域）');
  await expect(result.locator('.route-note')).toContainText('站外换乘');
  await expect(result.locator('.fare-big')).toHaveCount(0);
  await expect(costSection).toBeHidden();

  await page.setViewportSize({ width: 390, height: 844 });
  await selectStation(page, 'from', '浦航路');
  await selectStation(page, 'to', '浦东1号2号航站楼（市域）');
  await expect(result.locator('.fare-big')).toHaveText('25元');
  await expect(result.locator('.fm-2')).toContainText('城轨 8 元 + 市域 17 元');
  await expect(result.locator('.jny-chip')).toHaveText(['浦江线', '8号线', '9号线', '市域机场线']);
  expect(await page.locator('#toLinePick .pick-btn .pick-text').evaluate(el => el.scrollWidth > el.clientWidth)).toBe(false);
  expect(await page.locator('#toSelPick .pick-btn .pick-text').evaluate(el => el.scrollWidth > el.clientWidth)).toBe(false);
});

import { expect, test } from './fixtures';

test('reachability tab maps official 4-yuan boundaries, compares bus transfer vs ride passes, and links to s2s', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: '同价可达', exact: true }).click();
  await expect(page).toHaveURL(/#reach$/);

  const panel = page.locator('#panel-reach');
  await expect(panel).toBeVisible();
  await expect(panel.locator('#reachFromSelPick button')).toHaveText('莘庄');
  await expect(panel.locator('#reachFareNum')).toHaveValue('4');

  const map = panel.getByRole('img', { name: '从 莘庄 出发 4 元以内可达地铁站点图' });
  await expect(map).toBeVisible();
  await expect(map.locator('circle.limit[data-st="上海南站"]')).toBeVisible();

  // Fullscreen map viewer shows station names for origin, boundary, and reachable stops, and keeps them on zoom
  await panel.getByRole('button', { name: '放大可达线路图' }).click();
  const viewer = page.locator('.mapv');
  await expect(viewer).toBeVisible();
  const midToggle = viewer.getByRole('button', { name: '显示沿途站点' });
  await expect(midToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(viewer.locator('.mlabels text.flag', { hasText: /^莘庄$/ })).toBeVisible();
  await expect(viewer.locator('.mlabels text.limit', { hasText: /^上海南站$/ })).toBeVisible();
  await expect(viewer.locator('.mlabels text', { hasText: /^莲花路$/ })).toBeVisible();

  await midToggle.click();
  await expect(midToggle).toHaveAttribute('aria-pressed', 'false');
  await expect(viewer.locator('.mlabels text', { hasText: /^莲花路$/ })).toBeHidden();
  await expect(viewer.locator('.mlabels text.flag', { hasText: /^莘庄$/ })).toBeVisible();
  await expect(viewer.locator('.mlabels text.limit', { hasText: /^上海南站$/ })).toBeVisible();

  await midToggle.click();
  await expect(midToggle).toHaveAttribute('aria-pressed', 'true');
  await viewer.getByRole('button', { name: '放大', exact: true }).click();
  await viewer.getByRole('button', { name: '放大', exact: true }).click();
  await expect(viewer.locator('.mlabels text.flag', { hasText: /^莘庄$/ })).toBeVisible();
  await expect(viewer.locator('.mlabels text', { hasText: /^莲花路$/ })).toBeVisible();
  await viewer.getByRole('button', { name: '关闭' }).click();
  await expect(viewer).toBeHidden();

  // Bus transfer math: 4-yuan metro + 2-yuan bus * 44 rides = ¥211.4 with card vs ¥298.0 with 45-ride pass
  const busSection = panel.locator('#reachBusResult');
  await expect(busSection).toContainText('¥ 211.4');
  await expect(busSection).toContainText('¥ 298.0');
  await expect(busSection).toContainText('省 ¥86.6/月');

  // Toggle 2005 comparison overlay
  await panel.getByLabel('叠加老方案（2005 版）同票价范围').check();
  await expect(map.locator('path.rold-edge').first()).toBeVisible();

  // Click a boundary stop in the per-line limit list and jump to station-to-station
  const detail = panel.locator('#reachSelected');
  await expect(detail).toBeHidden();
  await panel.locator('#reachLimitList').getByRole('button', { name: /上海南站.*下一站 漕宝路 5元/ }).click();
  await expect(detail).toBeVisible();
  await expect(detail).toContainText('4 元极限站');
  await detail.getByRole('button', { name: /设为「站到站」终点查换乘/ }).click();

  await expect(page.locator('#panel-s2s')).toBeVisible();
  await expect(page.locator('#fromSelPick button')).toHaveText('莘庄');
  await expect(page.locator('#toSelPick button')).toHaveText('上海南站');
  await expect(page.locator('#routeResult .fare-big')).toHaveText('4元');
});

test('s2s border-station saver tip and reach share deep links round-trip cleanly', async ({ page }) => {
  await page.goto('./?from=莘庄&to=漕宝路#s2s');
  const directory = new URL(page.url());
  directory.search = '';
  directory.hash = '';
  const tip = page.locator('#routeResult .reach-tip');
  await expect(tip).toContainText('提前 1 站在上海南站出站仅 4 元');
  await tip.getByRole('button', { name: /查看 4 元可达圈/ }).click();

  await expect(page).toHaveURL(/#reach$/);
  await expect(page.locator('#reachFromSelPick button')).toHaveText('莘庄');
  await expect(page.locator('#reachFareNum')).toHaveValue('4');

  // Customize reach state and verify QR / share URL round-trip
  await page.getByRole('button', { name: '人民广场', exact: true }).click();
  await page.locator('#reachFareChips').getByRole('button', { name: '5 元', exact: true }).click();
  await page.locator('#reachBusOn').uncheck();
  await page.locator('#reachRideChips').getByRole('button', { name: '60 次', exact: true }).click();
  await page.locator('#reachDiscount').uncheck();
  await page.locator('#reachShowOld').check();
  await page.locator('#reachOnlyHub').check();

  await page.locator('#qrBtn').click();
  const dialog = page.getByRole('dialog', { name: '二维码分享' });
  await expect(dialog.locator('.qr-opt')).toContainText('带上出发站、票价上限和换乘设置');
  const shared = new URL(await dialog.locator('.qr-url').innerText());
  expect(shared.hash).toBe('#reach');
  expect(Object.fromEntries(shared.searchParams)).toEqual({
    from: '人民广场',
    reach: '1.5.b0.r60.d0.o1.h1',
  });
  await dialog.getByRole('button', { name: '关闭' }).click();

  await page.locator('#shareWithParams').uncheck();
  await page.locator('#qrBtn').click();
  await expect(dialog.locator('.qr-url')).toHaveText(new URL('#reach', directory).href);
  await dialog.getByRole('button', { name: '关闭' }).click();
  await page.locator('#shareWithParams').check();

  await page.goto(`./${shared.search}${shared.hash}`);
  await expect(page.locator('#panel-reach')).toBeVisible();
  await expect(page.locator('#reachFromSelPick button')).toHaveText('人民广场');
  await expect(page.locator('#reachFareNum')).toHaveValue('5');
  await expect(page.locator('#reachBusOn')).not.toBeChecked();
  await expect(page.locator('#reachRides')).toHaveValue('60');
  await expect(page.locator('#reachDiscount')).not.toBeChecked();
  await expect(page.locator('#reachShowOld')).toBeChecked();
  await expect(page.locator('#reachOnlyHub')).toBeChecked();

  // Hashless reach=... deep link also opens #panel-reach directly
  await page.goto('./?from=徐家汇&reach=1.4.b1.r22');
  await expect(page.locator('#panel-reach')).toBeVisible();
  await expect(page.locator('#reachFromSelPick button')).toHaveText('徐家汇');
  await expect(page.locator('#reachFareNum')).toHaveValue('4');
  await expect(page.locator('#reachBusFareGroup button[data-bus-fare="1"]')).toHaveClass(/on/);
  await expect(page.locator('#reachRides')).toHaveValue('22');
});

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium, devices } from "@playwright/test";
import {
  checkForUpdate,
  startRollout,
} from "../../tests/fixtures/pwa-rollout.ts";
import { routeCases } from "../../tests/fixtures/routes.ts";
import { CITY_FARES } from "../../src/core/city-fares.ts";

process.chdir(fileURLToPath(new URL("../../", import.meta.url)));
const destination = new URL("../public/shots/demo/", import.meta.url);
const shots = {};
const route = routeCases.transfer;
const rides = 52;
const presetKm = 30;
const initialKm = 16;
const waitOptions = { timeout: 15000 };
const browser = await chromium.launch(
  process.env.CHROME_EXECUTABLE
    ? { executablePath: process.env.CHROME_EXECUTABLE }
    : { channel: process.env.CHROME_CHANNEL || "chrome" },
);

async function snap(name, locator, target, trim) {
  await locator.scrollIntoViewIfNeeded();
  const area = await locator.boundingBox();
  assert.ok(area);
  const top = trim
    ? Math.floor((await trim.first.boundingBox()).y - area.y)
    : 0;
  const last = await trim?.last.boundingBox();
  const height = last
    ? Math.ceil(last.y + last.height - area.y - top)
    : area.height;
  const options = {
    animations: "disabled",
    scale: "device",
    timeout: 15000,
    style:
      ".tip-float,.tip-fab,.to-top,.mfab,.sidenav{visibility:hidden!important}",
  };
  const scroll = await locator
    .page()
    .evaluate(() => ({ x: window.scrollX, y: window.scrollY }));
  const data = trim
    ? await locator.page().screenshot({
        ...options,
        fullPage: true,
        clip: {
          x: Math.floor(area.x + scroll.x),
          y: Math.floor(area.y + top + scroll.y),
          width: Math.floor(area.width),
          height,
        },
      })
    : await locator.screenshot(options);
  const after = await locator.boundingBox();
  const point = await target?.boundingBox();
  assert.ok(after && (!target || point), `Missing capture: ${name}`);
  shots[name] = { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  if (point) {
    const x = (point.x + point.width / 2 - after.x) / after.width;
    const y = (point.y + point.height / 2 - after.y - top) / height;
    assert.ok(x > 0 && x < 1 && y > 0 && y < 1, `Tap outside ${name}`);
    shots[name].target = { x: Number(x.toFixed(4)), y: Number(y.toFixed(4)) };
  }
  await writeFile(new URL(`${name}.png`, destination), data);
}

async function cities(scope) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 980 },
    deviceScaleFactor: 1.5,
    colorScheme: "light",
    reducedMotion: "reduce",
  });
  await page.goto(scope);
  await page.locator('[data-tab="cities"]').click();
  const section = page.locator("#panel-cities section").first();
  const preset = page.locator(`#cityPresets [data-km="${presetKm}"]`);
  const toggle = page.locator('#cityLegend [data-key="sh"]');
  for (const [name, km, hidden] of [
    ["city-start", initialKm, false],
    ["city-preset", presetKm, false],
    ["city-filter", presetKm, true],
  ]) {
    if (name === "city-preset") await preset.click();
    if (hidden) await toggle.click();
    assert.equal(await page.locator("#cityKmNum").inputValue(), String(km));
    assert.deepEqual(
      await page.locator("#cityPrices .cp-fare").allTextContents(),
      CITY_FARES.filter((city) => !(hidden && city.key === "sh")).map(
        (city) => `${city.fn(km)} 元`,
      ),
    );
    await snap(
      name,
      section,
      hidden ? undefined : name === "city-start" ? preset : toggle,
      {
        first: section.locator(".control"),
        last: section.locator(".chartbox"),
      },
    );
  }
  await page.close();
}

async function pwa(rollout) {
  const context = await browser.newContext({
    ...devices["iPhone 13"],
    deviceScaleFactor: 2,
    colorScheme: "light",
    reducedMotion: "reduce",
  });
  await context.addInitScript(() =>
    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    }),
  );
  const page = await context.newPage();
  await page.goto(rollout.scope);
  const icon = await page
    .locator('link[rel="apple-touch-icon"]')
    .getAttribute("href");
  const iconResponse = await context.request.get(
    new URL(icon, rollout.scope).href,
  );
  assert.ok(iconResponse.ok());
  await writeFile(
    new URL("pwa-icon.png", destination),
    await iconResponse.body(),
  );
  await page.waitForFunction(
    () =>
      navigator.serviceWorker.controller &&
      document.querySelector("#offlineState").textContent.includes("已可离线"),
    null,
    waitOptions,
  );
  const footer = page.locator(".sp-github");
  const install = page.locator("#installApp");
  await snap("pwa-footer", footer, install);
  await install.click();
  await page.locator("#installHelp:visible").waitFor();
  assert.match(
    await page.locator("#installSteps").innerText(),
    /Safari.*分享.*添加到主屏幕/,
  );
  await snap("pwa-guide", footer);

  await page.goto(rollout.scope);
  await page.locator("#installApp").click();
  await page.waitForFunction(
    () =>
      document.querySelector("#offlineState").innerText.includes("已可离线"),
    null,
    waitOptions,
  );
  await snap("pwa-ready", page.locator("#offlineState"));
  const ready = await page.locator("#offlineState").innerText();
  await context.setOffline(true);
  const response = await page.reload();
  assert.ok(
    response?.fromServiceWorker() &&
      !(await page.evaluate(() => navigator.onLine)),
    "The reload must be served offline by the service worker",
  );
  const query = page.getByRole("button", {
    name: `${route.from} → ${route.to}`,
    exact: true,
  });
  assert.notEqual(
    await page.locator("#toSelPick button").innerText(),
    route.to,
  );
  await snap("pwa-presets", page.locator("#s2sPresets"), query);
  await query.click();
  await page.getByRole("button", { name: `${rides} 次 · 26 天往返` }).click();
  const result = page.locator("#routeResult");
  await page.waitForFunction(
    ({ from, to }) => {
      const stops = [
        ...document.querySelectorAll("#routeResult .mstop.flag title"),
      ].map((node) => node.textContent);
      return stops.includes(from) && stops.includes(to);
    },
    route,
    waitOptions,
  );
  assert.equal(
    (await result.locator(".fare-big").innerText()).trim(),
    `${route.newFare}元`,
  );
  await snap("pwa-journey", result.locator(".jny").first());

  await context.setOffline(false);
  rollout.stage.worker = rollout.stage.shell = rollout.version;
  assert.equal(await checkForUpdate(page), "installed");
  const dialog = page.getByRole("dialog", { name: "新版本已就绪" });
  await dialog.waitFor();
  const trip = await page.locator("#updateTrip").innerText();
  const frequency = await page.locator("#updateDetail").innerText();
  assert.equal(trip, `${route.from} → ${route.to}`);
  assert.equal(frequency, `${rides} 次/月`);
  const apply = dialog.getByRole("button", { name: "立即更新" });
  await snap("pwa-update", dialog, apply);
  await apply.click();
  await page.waitForFunction(
    (version) =>
      document.querySelector('meta[name="metrochan-build"]').content ===
      version,
    rollout.version,
    waitOptions,
  );
  assert.equal(
    await page.locator("#fromSelPick button").innerText(),
    route.from,
  );
  assert.equal(await page.locator("#toSelPick button").innerText(), route.to);
  assert.equal(
    await page.locator("#ridesS2sRange").inputValue(),
    String(rides),
  );
  await snap("pwa-restored", page.locator("#routeResult .fare-head"));
  await context.close();
  return { trip, frequency, fare: route.newFare, ready };
}

try {
  await mkdir(destination, { recursive: true });
  const rollout = await startRollout();
  try {
    await cities(rollout.scope);
    const offline = await pwa(rollout);
    await writeFile(
      new URL("../src/demo-shots.json", import.meta.url),
      JSON.stringify({ initialKm, presetKm, offline, shots }, null, 2) + "\n",
    );
    console.log(
      `Captured ${Object.keys(shots).length} states; verified an offline reload, an unvisited official route and a trip-preserving update.`,
    );
  } finally {
    await rollout.close();
  }
} finally {
  await browser.close();
}

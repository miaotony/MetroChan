// 生成方案文档所需的 5 张高分示意图 HTML（由 render.mjs 用无头 Chrome 导出为 PNG）。
import { writeFileSync } from 'node:fs';
import {
  START, END, FARE, MONTHS, calendar, monthlyTable, bestSim, tierSims, conservativeSim,
  dayRides, dayEvents, money, shortDate, dayOf, isoOf, weekdayOf, buildComparisonRows, buildPurchaseSteps,
} from './scenario.mjs';

const outDir = new URL('../', import.meta.url);
const htmlDir = new URL('./.html/', import.meta.url);

const shell = (title, width, body, extraCss = '') => `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${title}</title><style>
:root{
  --bg:#faf9f6;--surface:#ffffff;--ink:#1b1b1b;--muted:#6d6a64;
  --border:#e6e2da;--line:#efece5;
  --red:#c8102e;--red-bg:#fdf1f2;--red-line:#e08a96;
  --blue:#1668a3;--blue-bg:#eef5fb;--blue-line:#8fb7d6;
  --indigo:#4c46b6;--indigo-bg:#eeedfb;--indigo-line:#b9b5ec;
  --gray:#7d7d7d;--gray-bg:#f2f1ee;--gray-line:#c4c2bd;
  --note-bg:#fdf6e8;--note-line:#e8cf9a;--amber:#a86a00;
  --ok-bg:#f1f8f1;--ok-line:#a5d6a7;--ok-ink:#2e7d32;
  --mono:ui-monospace,SFMono-Regular,"SF Mono",Menlo,Consolas,monospace;
  --sans:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;
}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:var(--sans);background:var(--bg);color:var(--ink);line-height:1.55;font-size:15px;width:${width}px;padding:28px 32px 26px}
.fig-k{font-size:12px;font-weight:700;color:var(--red);letter-spacing:.06em}
.fig-t{font-size:22px;font-weight:800;letter-spacing:-.01em;margin-top:3px}
.fig-s{font-size:13.5px;color:var(--muted);margin-top:4px}
.fig-foot{font-size:12px;color:var(--muted);margin-top:16px;padding-top:12px;border-top:1px solid var(--line)}
${extraCss}
</style></head><body>${body}</body></html>`;

// ---------------- 图 1：两套周期 + 国办节假日调休 ----------------
function buildFig1() {
  const first = dayOf(START);
  const last = dayOf(END);
  const viewEnd = dayOf('2027-03-21');
  const left = 204;
  const right = 1168;
  const width = 1184;
  const x = day => left + (day - first) * (right - left) / (viewEnd - first);
  const monthStarts = ['2026-12-01', '2027-01-01', '2027-02-01', '2027-03-01'].map(dayOf);
  const monthNames = ['12 月', '1 月', '2 月', '3 月'];

  let svg = `<rect x="${x(last + 1)}" y="18" width="${right - x(last + 1)}" height="378" fill="#f2f1ee" opacity=".78"/>`;
  monthStarts.forEach((day, index) => {
    svg += `<line x1="${x(day)}" y1="18" x2="${x(day)}" y2="396" stroke="#d9d5cc" stroke-width="1" stroke-dasharray="${index === 3 ? '0' : '3 4'}"/>`;
    svg += `<text x="${x(day) + 6}" y="34" font-size="12.5" font-weight="700" fill="#1b1b1b">${monthNames[index]}</text>`;
  });
  svg += `<text x="${x(last + 1) + 6}" y="51" font-size="11.5" fill="#6d6a64">统计截止后（顺延看齐）</text>`;

  const stripY = 66;
  for (let day = first; day < viewEnd; day++) {
    const info = calendar.days.get(day);
    const fill = info?.reason === 'work' ? '#4c46b6'
      : info?.reason === 'off' ? '#efb8c1'
      : info?.count ? '#3a3a3a' : '#e6e2da';
    svg += `<rect x="${x(day) + 0.9}" y="${stripY}" width="${Math.max(2, x(day + 1) - x(day) - 1.8)}" height="13" rx="2" fill="${fill}" opacity="${day > last ? 0.45 : 1}"/>`;
  }
  svg += `<text x="${x(dayOf('2027-01-02')) + 4}" y="${stripY - 5}" font-size="11" text-anchor="middle" fill="#a00d25" font-weight="600">元旦 3 天</text>`;
  svg += `<text x="${x(dayOf('2027-01-31')) + 4}" y="${stripY + 26}" font-size="11" text-anchor="middle" fill="#4c46b6" font-weight="700">1/31 周日补班</text>`;
  svg += `<text x="${x(dayOf('2027-02-09')) + 4}" y="${stripY - 5}" font-size="11" text-anchor="middle" fill="#a00d25" font-weight="600">春节放假 9 天（2/5–2/13）</text>`;
  svg += `<text x="${x(dayOf('2027-02-14')) + 22}" y="${stripY + 26}" font-size="11" text-anchor="middle" fill="#4c46b6" font-weight="700">2/14 周日补班</text>`;

  const laneLabel = (y, name, note, total) =>
    `<text x="0" y="${y}" font-size="13.5" font-weight="700" fill="#1b1b1b">${name}</text>`
    + `<text x="0" y="${y + 18}" font-size="11.5" fill="#6d6a64">${note}</text>`
    + (total
      ? `<text x="0" y="${y + 44}" font-size="20" font-weight="800" fill="${total.color}" style="font-variant-numeric:tabular-nums">¥ ${total.value}</text>`
        + `<text x="0" y="${y + 60}" font-size="11.5" fill="#6d6a64">${total.note}</text>`
      : '');

  svg += laneLabel(stripY + 10, '乘车日与国办调休', '深灰=平日 · 粉=放假 · 蓝紫=补班');

  const laneA = 112;
  svg += laneLabel(laneA + 14, '满额 9 折周期', '按自然月累计，1 日清零');
  monthStarts.slice(0, 3).forEach((day, index) => {
    const end = monthStarts[index + 1];
    svg += `<rect x="${x(day) + 2}" y="${laneA}" width="${x(end) - x(day) - 4}" height="30" rx="6" fill="#f2f1ee" stroke="#c4c2bd"/>`;
    svg += `<text x="${(x(day) + x(end)) / 2}" y="${laneA + 19.5}" font-size="12" text-anchor="middle" fill="#4a4843">${monthNames[index]}单程累计满 90 元后 9 折</text>`;
  });

  const laneB = 172;
  const tableCards = [
    { title: '12 月 · 46 次', pick: '45 次票 + 1 次单程', cost: 217 },
    { title: '1 月 · 42 次', pick: '含元旦与补班 · 45 次票（剩 3 次没坐完）', cost: 210 },
    { title: '2 月 · 30 次', pick: '含春节与补班 · 35 次票（剩 5 次没坐完）', cost: 190 },
  ];
  svg += laneLabel(laneB + 14, '现在的月度表', '每个自然月单独做预算', {
    value: money(monthlyTable.total),
    color: '#1b1b1b',
    note: '3 个月预算相加',
  });
  monthStarts.slice(0, 3).forEach((day, index) => {
    const end = monthStarts[index + 1];
    const card = tableCards[index];
    svg += `<rect x="${x(day) + 2}" y="${laneB}" width="${x(end) - x(day) - 4}" height="62" rx="8" fill="#ffffff" stroke="#c4c2bd" stroke-width="1.2"/>`;
    svg += `<text x="${x(day) + 12}" y="${laneB + 23}" font-size="12" font-weight="700" fill="#1b1b1b">${card.title}</text>`;
    svg += `<text x="${x(end) - 12}" y="${laneB + 23}" font-size="13" font-weight="700" text-anchor="end" fill="#1b1b1b" style="font-variant-numeric:tabular-nums">¥ ${money(card.cost)}</text>`;
    svg += `<text x="${x(day) + 12}" y="${laneB + 44}" font-size="12" fill="#6d6a64">${card.pick}</text>`;
  });

  const laneC = 270;
  svg += laneLabel(laneC + 14, '按乘车日历排期', '票从激活日起算 31 天', {
    value: money(bestSim.total),
    color: '#c8102e',
    note: '按实坐折算（买票付 ¥672）',
  });

  const tones = [
    { fill: '#fdf1f2', stroke: '#c8102e', ink: '#a00d25' },
    { fill: '#eef5fb', stroke: '#1668a3', ink: '#0f4f7d' },
  ];
  const circled = ['①', '②', '③'];
  bestSim.passes.forEach((pass, index) => {
    const tone = tones[index % 2];
    const from = x(pass.from);
    const to = x(pass.lastRideDay + 1);
    const cut = x(Math.min(pass.lastRideDay, last) + 1);
    const partial = pass.lastRideDay > last;
    if (partial) {
      svg += `<rect x="${cut}" y="${laneC}" width="${to - cut - 2}" height="42" rx="8" fill="url(#hatch)" stroke="${tone.stroke}" stroke-width="1.2" stroke-dasharray="4 3"/>`;
    }
    svg += `<rect x="${from + 2}" y="${laneC}" width="${cut - from - 4}" height="42" rx="8" fill="${tone.fill}" stroke="${tone.stroke}" stroke-width="1.6"/>`;
    const label = partial
      ? `${circled[index]} 45 次票`
      : `${circled[index]} 45 次票 · ${shortDate(pass.from)} 激活 → ${shortDate(pass.lastRideDay)} 用完 · ¥${pass.pass.price}`;
    svg += `<text x="${from + 12}" y="${laneC + 26}" font-size="12.5" font-weight="700" fill="${tone.ink}">${label}</text>`;
    if (partial) {
      svg += `<text x="${cut - 8}" y="${laneC + 62}" font-size="11.5" text-anchor="end" fill="${tone.ink}">2/14 补班激活，2/28 前坐 ${pass.inHorizon} 次</text>`;
      svg += `<text x="${cut - 8}" y="${laneC + 80}" font-size="12.5" font-weight="700" text-anchor="end" fill="${tone.ink}">折算 ¥${money(pass.charged)}（买票付 ¥${pass.pass.price}）</text>`;
      svg += `<text x="${cut + 10}" y="${laneC + 26}" font-size="12" font-weight="700" fill="${tone.ink}">还剩 ${pass.used - pass.inHorizon} 次</text>`;
      svg += `<text x="${cut + 10}" y="${laneC + 62}" font-size="11.5" fill="${tone.ink}">3 月接着用（${shortDate(pass.lastValidDay)} 到期）</text>`;
    }
  });

  const singleDays = new Map();
  for (const entry of bestSim.ledger) {
    if (entry.kind !== 'pass') singleDays.set(entry.day, (singleDays.get(entry.day) ?? 0) + 1);
  }
  for (const [day, count] of singleDays) {
    for (let n = 0; n < count; n++) {
      svg += `<rect x="${x(day) + 1.2}" y="${laneC + 49 + n * 8}" width="${Math.max(4, x(day + 1) - x(day) - 2.4)}" height="6.5" rx="2" fill="#f5c26b" stroke="#a86a00" stroke-width="1"/>`;
    }
  }
  svg += `<text x="${x(dayOf('2026-12-31')) + 4}" y="${laneC + 82}" font-size="11.5" text-anchor="middle" fill="#7a4d00">12/31 晚</text>`;
  svg += `<text x="${x(dayOf('2026-12-31')) + 4}" y="${laneC + 98}" font-size="11.5" font-weight="700" text-anchor="middle" fill="#7a4d00">单程 1 次 ¥7</text>`;
  svg += `<text x="${x(dayOf('2027-02-01'))}" y="${laneC + 82}" font-size="11.5" text-anchor="middle" fill="#7a4d00">2/2 晚–2/4 节前过渡</text>`;
  svg += `<text x="${x(dayOf('2027-02-01'))}" y="${laneC + 98}" font-size="11.5" font-weight="700" text-anchor="middle" fill="#7a4d00">单程 5 次 ¥35</text>`;
  svg += `<text x="${(x(dayOf('2027-02-05')) + x(dayOf('2027-02-14'))) / 2}" y="${laneC + 26}" font-size="11.5" text-anchor="middle" fill="#a00d25">春节休</text>`;
  svg += `<line x1="${x(last + 1)}" y1="18" x2="${x(last + 1)}" y2="396" stroke="#1b1b1b" stroke-width="1.5"/>`;
  svg += `<text x="${x(last + 1) - 6}" y="34" font-size="11.5" text-anchor="end" fill="#1b1b1b" font-weight="700">统计至 2/28</text>`;

  const savedVsTable = monthlyTable.total - bestSim.total;
  const tier45 = tierSims.find(item => item.pass.rides === 45).sim;
  const savedVsNaive45 = tier45.total - bestSim.total;

  const body = `<div class="fig-k">图 1 · 为什么要按乘车日历算（已接入国办 2026–2027 放假调休）</div>
<div class="fig-t">自然月累计、31 天计次票与法定节假日调休叠在一起时</div>
<div class="fig-s">莘庄 → 陆家嘴，官方实测票价 ${FARE} 元 · 工作日往返 · 2026/12/01–2027/02/28（共 118 次，自动含元旦、春节及 1/31、2/14 周日补班）</div>
<svg viewBox="0 0 ${width} 404" width="${width}" height="404" style="margin-top:14px;display:block" role="img" aria-label="自然月、计次票有效期与法定节假日调休叠加示意">
<defs><pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="#fdf1f2"/><line x1="0" y1="0" x2="0" y2="7" stroke="#e7a9b3" stroke-width="2.4"/></pattern></defs>
${svg}</svg>
<div class="gain">
  <div class="g-n">省 ¥ ${money(savedVsTable)}<small>（−${(savedVsTable / monthlyTable.total * 100).toFixed(1)}%）</small></div>
  <div class="g-l">
    <b>省在哪里：</b>① 元旦前夜和春节前 2.5 天先刷 6 次单程，不在放长假前急着开新票；② 第 ③ 张 45 次票等到 <b>2/14（周日补班）</b>再激活，到 2 月底剩下的 23 次留到 3 月接着坐，<b>3 张票全都坐满不浪费</b>。
    <span class="g-alt">比「一直买 45 次票、用完或到期就续」（¥${money(tier45.total)}，碰上假期有 13 次过期没用完）也少花 <b>¥${money(savedVsNaive45)}</b>；就算 2 月底之后不再坐地铁（合计 ¥${money(conservativeSim.total)}），也比按月照表买少 ¥${money(monthlyTable.total - conservativeSim.total)}。</span>
  </div>
</div>
<div class="fig-foot">节假日数据取自国务院办公厅《关于 2027 年部分节假日安排的通知》（国办发明电〔2026〕10 号）：元旦 1/1–1/3 放假；春节 2/5–2/13 放假 9 天，1/31（周日）、2/14（周日）上班。</div>`;

  return shell('图 1 两套周期与节假日调休', width + 64, body, `
.gain{display:flex;gap:18px;align-items:center;margin-top:14px;background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:14px 18px}
.g-n{font-size:24px;font-weight:800;color:var(--red);white-space:nowrap;font-variant-numeric:tabular-nums}
.g-n small{font-size:13px;font-weight:600;margin-left:4px}
.g-l{font-size:13.5px;color:var(--ink)}
.g-alt{display:block;margin-top:5px;color:var(--muted);font-size:12.5px}`);
}

// ---------------- 图 2：入口方案评估（独立 Tab vs 同页切换 + 分享链接隔离） ----------------
function buildFig2() {
  const body = `<div class="fig-k">图 2 · 入口形态与分享链接方案评估</div>
<div class="fig-t">有必要单开「乘车日历」Tab：主流程更清爽，390px 手机端一行也能放下</div>
<div class="fig-s">把「快速查价（站到站 / 按乘距）」与「跨月排期（乘车日历）」解耦，同时在月度表底部留一键带入入口，两头兼顾。</div>
<div class="cmp-grid">
  <div class="plan-card rec">
    <div class="pc-head"><span class="rec-pill">推荐方案</span><h3>方案 A：新增第 5 个 Tab「乘车日历」<code>#cal</code> + 月度表一键带入</h3></div>
    <div class="preview-row">
      <div class="pv-box">
        <div class="pv-cap">手机端 390px 顶部导航 1:1 实寸预览（字号 13.5px · 内边距 10px，无需左右横滑）</div>
        <div class="phone-bar">
          <div class="p-tabs">
            <span>站到站</span><span>按乘距</span><span class="active">乘车日历</span><span>城市对比</span><span>改版详情</span>
          </div>
        </div>
        <div class="pv-cap" style="margin-top:12px">站到站 / 按乘距 月度表底部附轻量跳转条（默认视图不膨胀）</div>
        <div class="jump-demo">
          <span>跨月续购、遇节假日或请假？</span>
          <b>📅 用乘车日历按天排期（自动带入 7 元） →</b>
        </div>
      </div>
      <div class="pv-side">
        <div class="pv-cap">桌面左侧栏</div>
        <div class="side-tabs">
          <span>站到站</span><span>按乘距</span><span class="active">乘车日历</span><span>城市对比</span><span>改版详情</span>
        </div>
      </div>
    </div>
    <ul class="pts">
      <li><b>发现率高、页面不臃肿</b>：日历 + 购票清单 + 3–6 个月网格约 950px 高；独立成页后，「站到站」首屏查询与地图保持干脆利落。</li>
      <li><b>同时服务「站到站」和「按乘距」用户</b>：进入 <code>#cal</code> 默认同步当前站对（如「莘庄 → 陆家嘴 · 官方 7 元」），也可一键切到「直接选单程票价（3–15 元）」，不用先挑两个站才能排日历。</li>
      <li><b>分享链接天然隔离且可演进</b>：既有 4 个 Tab 链接一字不改；<code>#cal</code> 把整套排班规则收进单个带版本号的 <code>cal=1.…</code> 参数，后续扩展大小周、做四休二或手点年假都不用改参数结构。</li>
    </ul>
  </div>
  <div class="plan-card alt">
    <div class="pc-head"><span class="alt-pill">备选方案</span><h3>方案 B：不加 Tab，在站到站「月度通勤成本估算」框内放切换开关</h3></div>
    <div class="switch-demo">
      <div class="seg-demo"><span>按次数预算（默认）</span><span class="on">按乘车日历</span></div>
      <div class="sd-note">切到右侧后，在原月度框内展开周规律、对比表、购票清单与 3 个月日历</div>
    </div>
    <ul class="pts">
      <li><b>优点</b>：顶部维持 4 个 Tab 不变；选完起终点往下滚即可切换。</li>
      <li><b>短板 1 · 页面过长</b>：叠加选站器、推荐路线、可交互线路图后，手机端单页高度超过 2800px，来回改站点与看日历需要大幅上下滚屏。</li>
      <li><b>短板 2 · 入口藏得深</b>：首次打开页面看不到「乘车日历」能力，必须滚过线路图到底部才能发现。</li>
      <li><b>短板 3 · 按乘距页难复用</b>：若不在「按乘距」再放一份，只想按 5 元 / 7 元测算的用户无法直接使用。</li>
    </ul>
  </div>
</div>
<div class="url-box">
  <div class="u-title">可扩展分享协议：单参数 <code>cal=1.&lt;起始日&gt;.&lt;跨度&gt;.&lt;周期规律&gt;[.&lt;可选扩展&gt;]</code>（全 ASCII 无 <code>%</code> 转义，二维码极简）</div>
  <table class="u-tbl">
    <thead><tr><th>场景</th><th>分享链接示例</th><th>演进与兼容说明</th></tr></thead>
    <tbody>
      <tr><td><b>既有 4 个 Tab</b></td><td><code>?from=人民广场&amp;to=迪士尼&amp;rides=52#s2s</code> · <code>?km=65#dist</code> · <code>#change</code></td><td><b>100% 原样保留</b>，不注入任何日历参数，历史分享码与 E2E 测试全部直通</td></tr>
      <tr class="hi"><td><b>日历 · 常规单周</b></td><td><code>?from=莘庄&amp;to=陆家嘴&amp;cal=1.20261201.3m.w2222200#cal</code></td><td><code>w</code> + 7 位数字（周一至日各坐几次，如周五只坐 1 次即为 <code>w2222100</code>；直接选票价时用 <code>fare=7</code> 替 <code>from/to</code>）</td></tr>
      <tr class="hi"><td><b>日历 · 大小周</b></td><td><code>?from=莘庄&amp;to=陆家嘴&amp;cal=1.20261201.3m.b2222220_2222200#cal</code></td><td><code>b</code> + 大周 7 位 <code>_</code> 小周 7 位（以起始日所在周为第 1 周交替），无需新增任何顶层 query 参数</td></tr>
      <tr class="hi"><td><b>日历 · 轮班 + 年假</b></td><td><code>?from=莘庄&amp;to=陆家嘴&amp;cal=1.20261201.3m.c222200.h0.o64-68x0#cal</code></td><td><code>c222200</code>=做四休二（任意 K 天循环）；<code>.h0</code>=关法定假；<code>.o64-68x0</code>=相对起始日第 64–68 天连休 0 次（连请假也能随码分享！）</td></tr>
    </tbody>
  </table>
</div>
<div class="fig-foot">视觉基线保障：<code>visual.spec.ts</code> 对既有 4 个 Tab 截图比对时，像现有 <code>#installApp, #passGuide</code> 一样隐藏新增的 <code>.tab[data-tab="cal"], .cal-jump</code>，原 16 张基线图无须重拍；另为 <code>#cal</code> 新增独立的端到端测试。</div>`;

  return shell('图 2 入口形态与分享链接评估', 1180, body, `
.cmp-grid{display:grid;grid-template-columns:7fr 5fr;gap:18px;margin-top:18px}
.plan-card{background:var(--surface);border:1.5px solid var(--border);border-radius:14px;padding:18px 20px;display:flex;flex-direction:column;gap:14px}
.plan-card.rec{border-color:var(--red)}
.pc-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.pc-head h3{font-size:15.5px;font-weight:800}
.pc-head code{font-family:var(--mono);font-size:13px;background:var(--red-bg);color:var(--red);padding:1px 6px;border-radius:5px}
.rec-pill,.alt-pill{font-size:11.5px;font-weight:700;padding:2px 8px;border-radius:6px}
.rec-pill{background:var(--red);color:#fff}
.alt-pill{background:var(--gray-bg);color:var(--muted)}
.preview-row{display:grid;grid-template-columns:1fr 142px;gap:14px;align-items:start;background:#faf8f5;border:1px solid var(--line);border-radius:11px;padding:12px 14px}
.pv-cap{font-size:11.5px;color:var(--muted);margin-bottom:6px}
.phone-bar{width:390px;background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:6px 12px 0}
.p-tabs{display:flex;justify-content:space-between;border-bottom:2px solid var(--line)}
.p-tabs span{font-size:13.5px;font-weight:600;color:var(--muted);padding:8px 8px;border-bottom:3px solid transparent;margin-bottom:-2px;white-space:nowrap}
.p-tabs span.active{color:var(--red);border-bottom-color:var(--red)}
.jump-demo{display:flex;justify-content:space-between;align-items:center;background:var(--surface);border:1px dashed var(--red-line);border-radius:8px;padding:7px 11px;font-size:12.5px}
.jump-demo span{color:var(--muted)}
.jump-demo b{color:var(--red);font-weight:700}
.side-tabs{display:flex;flex-direction:column;gap:2px;background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:8px}
.side-tabs span{font-size:13px;font-weight:600;color:var(--muted);padding:6px 10px;border-radius:7px}
.side-tabs span.active{background:var(--red-bg);color:var(--red)}
.switch-demo{background:#faf8f5;border:1px solid var(--line);border-radius:11px;padding:14px}
.seg-demo{display:inline-flex;background:var(--gray-bg);padding:3px;border-radius:9px;gap:2px}
.seg-demo span{font-size:13px;font-weight:600;color:var(--muted);padding:5px 12px;border-radius:7px}
.seg-demo span.on{background:var(--surface);color:var(--red);box-shadow:0 1px 2px rgba(0,0,0,.1)}
.sd-note{font-size:12px;color:var(--muted);margin-top:8px}
.pts{padding-left:18px;display:flex;flex-direction:column;gap:8px;font-size:13px;color:var(--ink)}
.pts code{font-family:var(--mono);font-size:12px;background:var(--gray-bg);padding:1px 5px;border-radius:4px}
.url-box{margin-top:18px;background:var(--surface);border:1px solid var(--border);border-radius:14px;padding:16px 20px}
.u-title{font-size:14.5px;font-weight:800;margin-bottom:10px}
.u-tbl{width:100%;border-collapse:collapse;font-size:12.5px}
.u-tbl th,.u-tbl td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line)}
.u-tbl th{font-size:12px;color:var(--muted);border-bottom:2px solid var(--border)}
.u-tbl tr:last-child td{border-bottom:0}
.u-tbl tr.hi td{background:var(--red-bg)}
.u-tbl code{font-family:var(--mono);font-size:11.5px;background:var(--gray-bg);padding:1.5px 5px;border-radius:4px}
.u-tbl tr.hi code{background:#fff}`);
}

// ---------------- 日历与界面共用组件 ----------------
const MOCK_CSS = `
.mock h2{font-size:17px;font-weight:700;margin-bottom:12px;letter-spacing:-.01em}
.mock h2 .tag{font-size:12px;font-weight:600;color:var(--muted);margin-left:8px;background:var(--gray-bg);padding:2px 8px;border-radius:10px;vertical-align:2px}
.costbox{background:var(--surface);border:1px solid var(--border);border-radius:14px;padding:22px 24px;position:relative}
.block{position:relative}
.pin{position:absolute;left:-42px;top:-1px;width:24px;height:24px;border-radius:50%;background:var(--ink);color:#fff;font-size:12.5px;font-weight:700;display:flex;align-items:center;justify-content:center}
.fare-src{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding-bottom:14px;border-bottom:1px solid var(--line)}
.fs-left{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.seg{display:inline-flex;background:var(--gray-bg);border-radius:10px;padding:3px;gap:2px}
.seg span{font-size:13px;font-weight:600;color:var(--muted);padding:5px 12px;border-radius:8px;white-space:nowrap}
.seg span.on{background:var(--surface);color:var(--red);box-shadow:0 1px 3px rgba(0,0,0,.12)}
.seg.sm span{padding:3px 10px;font-size:12.5px}
.route-pill{display:inline-flex;align-items:center;gap:8px;background:#faf8f5;border:1px solid var(--border);border-radius:9px;padding:5px 12px;font-size:13.5px}
.route-pill b{color:var(--red);font-weight:800}
.route-pill a{color:var(--blue);font-size:12.5px;text-decoration:none;font-weight:600}
.cal-inputs{display:flex;flex-wrap:wrap;gap:12px 22px;align-items:center;margin-top:14px}
.field{display:flex;align-items:center;gap:8px;font-size:14px;color:var(--muted);white-space:nowrap}
.wd{display:flex;gap:4px}
.wd b{width:28px;height:28px;border-radius:50%;border:1px solid var(--border);display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:600;color:var(--muted);background:var(--surface)}
.wd b.on{background:var(--red);border-color:var(--red);color:#fff}
.inp{font-family:var(--mono);font-size:14.5px;font-weight:700;color:var(--ink);border:1px solid var(--border);border-radius:8px;padding:4px 10px;background:var(--surface)}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:11px}
.chips span{font-size:12px;padding:4px 10px;border-radius:14px;border:1px solid var(--border);color:var(--muted);white-space:nowrap}
.chips span.on{border-color:var(--red);color:var(--red);background:var(--red-bg);font-weight:600}
.togs{display:flex;flex-wrap:wrap;gap:8px 24px;margin-top:12px}
.tog{display:inline-flex;align-items:center;gap:7px;font-size:13.5px;color:var(--ink)}
.tog i{width:16px;height:16px;border-radius:4px;background:var(--red);color:#fff;font-size:11px;font-style:normal;display:inline-flex;align-items:center;justify-content:center;flex:none}
.tog small{color:var(--muted);font-size:12px}
table.cost{width:100%;border-collapse:collapse;margin-top:16px;font-variant-numeric:tabular-nums}
table.cost th,table.cost td{padding:9px 10px;text-align:right;font-size:13.5px}
table.cost th{font-weight:600;color:var(--muted);border-bottom:2px solid var(--border);font-size:12.5px;white-space:nowrap}
table.cost td{border-bottom:1px solid var(--line)}
table.cost th:first-child,table.cost td:first-child{text-align:left}
table.cost th:nth-child(2),table.cost td:nth-child(2){text-align:left}
table.cost tr.best td{background:var(--red-bg);font-weight:700}
table.cost tr.best .cst{font-size:15px;color:var(--red)}
table.cost tr.best td:first-child{box-shadow:inset 3px 0 0 var(--red)}
table.cost td .sub{display:block;font-size:11px;color:var(--muted);font-weight:400;margin-top:2px}
.badge{font-size:11px;font-weight:700;color:#fff;background:var(--red);border-radius:4px;padding:1px 6px;margin-left:6px;vertical-align:1px;white-space:nowrap}
.badge.combo{background:#eef1f3;color:#5b6570}
.badge.est{background:#ece7dd;color:#6f6656}
.buy{margin-top:18px;border:1px solid var(--border);border-radius:12px;overflow:hidden}
.buy .b-h{font-size:13.5px;font-weight:700;padding:10px 14px;background:#faf8f5;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}
.buy .b-h small{font-weight:600;color:var(--muted);font-size:12.5px}
.step{display:flex;align-items:center;gap:10px;padding:9px 14px;font-size:13.5px;border-bottom:1px solid var(--line)}
.step:last-child{border-bottom:0}
.step .dot{flex:none;width:22px;height:22px;border-radius:50%;font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center;color:#fff}
.dot.c0{background:var(--red)}.dot.c1{background:var(--blue)}.dot.cs{background:#f5c26b;color:#6b4300;box-shadow:inset 0 0 0 1px var(--amber)}
.step .what{flex:1;min-width:0;font-weight:600}
.step .what small{display:block;font-size:12px;color:var(--muted);font-weight:400;margin-top:1px}
.step .amt{font-family:var(--mono);font-weight:700;font-size:13.5px;white-space:nowrap;text-align:right}
.step .amt small{display:block;font-family:var(--sans);font-weight:400;font-size:11px;color:var(--muted)}
.cal-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:20px;font-size:14.5px;font-weight:700}
.cal-head small{font-size:12px;font-weight:400;color:var(--muted)}
.months{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;margin-top:10px}
.month .m-name{font-size:13px;font-weight:700;margin-bottom:6px;display:flex;justify-content:space-between}
.month .m-name small{font-weight:500;color:var(--muted);font-size:11.5px}
.grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:3px}
.grid .wk{font-size:11px;color:var(--muted);text-align:center;padding-bottom:2px}
.day{height:52px;border-radius:7px;border:1px solid var(--line);background:var(--surface);padding:3px 3.5px 4px;display:flex;flex-direction:column;position:relative}
.day.blank{border-color:transparent;background:transparent}
.day-top{display:flex;align-items:center;justify-content:space-between;line-height:1.1}
.day .n{font-size:11px;font-weight:700;color:var(--ink)}
.day.idle .n{color:#b3aea4;font-weight:500}
.day.t0{background:var(--red-bg);border-color:#f2c4cc}
.day.t1{background:var(--blue-bg);border-color:#c2dbee}
.day.single{background:#fdf6e8;border-color:#ecd9ad}
.day.hol{background:#faf3f4;border-color:#ebd0d5}
.day.hol .n{color:#a15c68}
.day .mini-tag{font-size:9px;font-weight:700;border-radius:3px;padding:0.5px 2.5px;line-height:1.15}
.mini-tag.off{background:#f5dce0;color:#9e1c34}
.mini-tag.work{background:var(--indigo-bg);color:var(--indigo)}
.day .ev{font-size:8.5px;font-weight:700;line-height:1.25;margin-top:2px;border-radius:3px;padding:0.5px 2.5px;align-self:flex-start;white-space:nowrap}
.ev.s0{background:var(--red);color:#fff}.ev.s1{background:var(--blue);color:#fff}
.ev.e0{color:var(--red);box-shadow:inset 0 0 0 1px var(--red-line);background:#fff}
.ev.e1{color:var(--blue);box-shadow:inset 0 0 0 1px var(--blue-line);background:#fff}
.ev.hol-name{color:#9e5260;font-weight:600;padding:0;font-size:8.5px}
.day .pills{display:flex;gap:2px;margin-top:auto}
.pills i{flex:1;height:5px;border-radius:3px}
.pills .p0{background:var(--red)}.pills .p1{background:var(--blue)}
.pills .ps{background:#f5c26b;box-shadow:inset 0 0 0 1px var(--amber)}
.legend{display:flex;flex-wrap:wrap;gap:6px 16px;margin-top:12px;font-size:12px;color:var(--muted);align-items:center}
.legend span{display:inline-flex;align-items:center;gap:5px;white-space:nowrap}
.legend i{width:16px;height:6px;border-radius:3px;display:inline-block}
.hint{font-size:12px;color:var(--muted);margin-top:12px}
`;

function renderMonthGrid(year, month) {
  const circled = ['①', '②', '③', '④'];
  const first = dayOf(`${year}-${String(month).padStart(2, '0')}-01`);
  const length = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lead = (weekdayOf(first) + 6) % 7;
  let rideTotal = 0;
  let cells = ['一', '二', '三', '四', '五', '六', '日'].map(name => `<div class="wk">${name}</div>`).join('');
  cells += '<div class="day blank"></div>'.repeat(lead);

  for (let offset = 0; offset < length; offset++) {
    const day = first + offset;
    const rides = dayRides.get(day) ?? [];
    rideTotal += rides.length;
    const marks = dayEvents.get(day) ?? [];
    const info = calendar.days.get(day);
    const isHolidayOff = info?.reason === 'off';
    const isMakeupWork = info?.reason === 'work';
    const passRide = rides.findLast(entry => entry.kind === 'pass');
    const tone = passRide ? `t${passRide.passIndex % 2}` : rides.length ? 'single' : isHolidayOff ? 'hol' : 'idle';
    const corner = isHolidayOff ? '<span class="mini-tag off">休</span>'
      : isMakeupWork ? '<span class="mini-tag work">班</span>' : '';
    const eventTag = marks.map(mark => mark.type === 'start'
      ? `<span class="ev s${mark.index % 2}">${circled[mark.index]}激活</span>`
      : `<span class="ev e${mark.index % 2}">${mark.type === 'exhausted' ? '用完' : '到期'}</span>`).join('');
    const holidayLabel = !eventTag && isHolidayOff && (offset === 0 || calendar.days.get(day - 1)?.name !== info.name)
      ? `<span class="ev hol-name">${info.name}</span>` : '';
    const pills = rides.map(entry =>
      `<i class="${entry.kind === 'pass' ? `p${entry.passIndex % 2}` : 'ps'}"></i>`).join('');
    cells += `<div class="day ${tone}"><div class="day-top"><span class="n">${offset + 1}</span>${corner}</div>${eventTag || holidayLabel}<div class="pills">${pills}</div></div>`;
  }
  return `<div class="month"><div class="m-name"><span>${year} 年 ${month} 月</span><small>本月 ${rideTotal} 次</small></div><div class="grid">${cells}</div></div>`;
}

function renderPurchaseChecklist() {
  const { steps, amortizedTotal, paidTotal } = buildPurchaseSteps();
  return `<div class="buy"><div class="b-h"><span>这样买最省</span><small>按实坐折算 ¥${money(amortizedTotal)} · 买票实付 ¥${money(paidTotal)}</small></div>`
    + steps.map(step => `<div class="step"><span class="dot ${step.dot}">${step.mark}</span>`
      + `<div class="what">${step.what}<small>${step.note}</small></div>`
      + `<div class="amt">${step.amount}${step.amountNote ? `<small>${step.amountNote}</small>` : ''}</div></div>`).join('')
    + '</div>';
}

// ---------------- 图 3：桌面端界面示意 ----------------
function buildFig3() {
  const rows = buildComparisonRows(false).map(row =>
    `<tr${row.best ? ' class="best"' : ''}><td>${row.name}${row.badges}</td><td>${row.how}</td><td class="cst">¥ ${row.totalText}</td><td>¥ ${row.monthlyText}</td><td>${row.diffText}</td></tr>`).join('');

  const body = `<div class="fig-k">图 3 · 桌面端界面示意（乘车日历 <code>#cal</code>）</div>
<div class="fig-t">内置法定节假日与调休，全部提示都用一眼能懂的日常大白话</div>
<div class="fig-s">顶部默认同步「站到站」所选路线，也可直接选单程票价；下方一次给出对比表、购票行动清单与可点选的逐日日历。</div>
<div class="mock" style="margin:20px 0 0 44px">
  <h2>乘车日历与跨月购票排期 <span class="tag">含法定节假日调休</span></h2>
  <div class="costbox">
    <div class="block"><span class="pin">1</span>
      <div class="fare-src">
        <div class="fs-left">
          <div class="seg"><span class="on">按站到站路线</span><span>直接选票价</span></div>
          <div class="route-pill">莘庄 → 陆家嘴 · 官方实测 <b>7 元</b>（老方案推算 5 元） <a href="#s2s">换站点</a></div>
        </div>
      </div>
    </div>
    <div class="block"><span class="pin" style="top:14px">2</span>
      <div class="cal-inputs">
        <div class="field">每周乘车日<div class="wd">${['一', '二', '三', '四', '五', '六', '日'].map((d, i) => `<b class="${i < 5 ? 'on' : ''}">${d}</b>`).join('')}</div></div>
        <div class="field">每天 <span class="inp">2</span> 次</div>
        <div class="field">从 <span class="inp">${START}</span> 起</div>
        <div class="field">统计 <div class="seg sm"><span>1</span><span class="on">3</span><span>6</span></div> 个月</div>
      </div>
      <div class="chips"><span class="on">工作日往返</span><span>大小周往返</span><span>单休往返</span><span>工作日单程</span><span>每天往返</span></div>
      <div class="togs">
        <div class="tog"><i>✓</i>自动套用国家法定节假日与调休 <small>（已收录 2026–2027 国办通知）</small></div>
        <div class="tog"><i>✓</i>单程计入自然月满 90 元后 9 折</div>
      </div>
    </div>
    <div class="block"><span class="pin" style="top:18px">3</span>
      <table class="cost"><thead><tr><th>方案</th><th>怎么买</th><th>3 个月费用</th><th>月均</th><th>对比最低</th></tr></thead><tbody>${rows}</tbody></table>
    </div>
    <div class="block"><span class="pin" style="top:18px">4</span>${renderPurchaseChecklist()}</div>
    <div class="block"><span class="pin" style="top:20px">5</span>
      <div class="cal-head"><span>乘车日历 · 推荐买法（共 118 次）</span><small>点表格任意一行切换该方案日历 · 点任意日期可改「请假不坐 / 加班乘车」</small></div>
      <div class="months">${renderMonthGrid(2026, 12)}${renderMonthGrid(2027, 1)}${renderMonthGrid(2027, 2)}</div>
      <div class="legend">
        <span><i style="background:var(--red)"></i><i style="background:var(--blue);margin-left:-3px"></i>计次票覆盖（相邻两张交替配色）</span>
        <span><i style="background:#f5c26b;box-shadow:inset 0 0 0 1px var(--amber)"></i>刷单程</span>
        <span><b class="mini-tag off">休</b>国定放假（不坐）</span>
        <span><b class="mini-tag work">班</b>周末调休上班（照常坐）</span>
      </div>
    </div>
    <div class="hint">计次票激活当日及之后 30 个自然日内有效（共 31 天），不与满额优惠同享；到统计截止日（2/28）还没用完的票，表中按已坐次数折算费用，上方清单同时列出买票实付金额。</div>
  </div>
</div>
<div class="copy-fix">
  <div><b>文案对比（说人话）：</b>去掉「作废 X 次」「张张用满」「0 次过期浪费」等生硬词——31 天到期没坐完直接写<b>「有 13 次过期没用完」</b>；月底没到期还能接着坐直接写<b>「第 4 张还剩 22 次（可用到 3/20）」</b>。</div>
</div>
<div class="fig-foot">示意图，展示推荐形态的数据与排版关系；全部数字由原型脚本基于国办 2026–2027 放假通知实算生成。</div>`;

  return shell('图 3 桌面端界面示意', 1120, body, MOCK_CSS + `
.copy-fix{margin:16px 0 0 44px;background:var(--note-bg);border:1px solid var(--note-line);border-radius:11px;padding:12px 16px;font-size:13px;color:#5a3d00}`);
}

// ---------------- 图 4：手机端 390px 界面示意 ----------------
function buildFig4() {
  const rows = buildComparisonRows(true).map(row =>
    `<tr${row.best ? ' class="best"' : ''}><td>${row.name}${row.badges}<span class="sub">${row.how}</span></td><td class="cst">¥ ${row.totalText}</td><td>¥ ${row.monthlyText}</td><td>${row.diffText}</td></tr>`).join('');

  const topScreen = `<div class="m-tabs"><span>站到站</span><span>按乘距</span><span class="active">乘车日历</span><span>城市对比</span><span>改版详情</span></div>
    <div class="mock" style="margin-top:12px">
      <div class="costbox">
        <div class="seg" style="width:100%"><span class="on" style="flex:1;text-align:center">按站到站路线</span><span style="flex:1;text-align:center">直接选票价</span></div>
        <div class="route-pill" style="margin-top:8px;width:100%;justify-content:space-between"><span>莘庄 → 陆家嘴 · <b>7 元</b></span><a href="#s2s">换站</a></div>
        <div class="cal-inputs">
          <div class="field">每周<div class="wd">${['一', '二', '三', '四', '五', '六', '日'].map((d, i) => `<b class="${i < 5 ? 'on' : ''}">${d}</b>`).join('')}</div></div>
          <div class="field">每天 <span class="inp">2</span> 次 · 从 <span class="inp">${START}</span></div>
          <div class="field">统计 <div class="seg sm"><span>1</span><span class="on">3</span><span>6</span></div> 个月</div>
        </div>
        <div class="chips"><span class="on">工作日往返</span><span>大小周往返</span><span>单休往返</span><span>工作日单程</span></div>
        <div class="togs">
          <div class="tog"><i>✓</i>含国家法定节假日与调休（2026–2027）</div>
          <div class="tog"><i>✓</i>单程满 90 元后 9 折</div>
        </div>
        <table class="cost m-cost"><thead><tr><th>方案</th><th>3个月费用</th><th>月均</th><th>对比</th></tr></thead><tbody>${rows}</tbody></table>
      </div>
    </div>`;

  const bottomScreen = `<div class="mock">
      <div class="costbox" style="padding-top:10px">
        ${renderPurchaseChecklist()}
        <div class="cal-head"><span>乘车日历（1–2 月节假日与补班）</span></div>
        <div class="months">${renderMonthGrid(2027, 1)}${renderMonthGrid(2027, 2)}</div>
      </div>
    </div>`;

  const phone = (caption, html) => `<div class="phone-col"><div class="phone"><div class="screen">${html}</div><div class="fade"></div></div><div class="p-cap">${caption}</div></div>`;

  const body = `<div class="fig-k">图 4 · 手机端（390px 宽）界面示意</div>
<div class="fig-t">顶部 5 个 Tab 一屏排开；先给结论与清单，下滑核对节假日日历</div>
<div class="fig-s">右屏展示 2027 年 1–2 月：元旦休、1/31 周日补班、春节 9 天长假、2/14 周日补班激活新票一目了然。</div>
<div class="phones">${phone('首屏：5-Tab 导航 + 通勤与节假日开关 + 对比表', topScreen)}${phone('下滑：购票行动清单 + 1–2 月乘车日历', bottomScreen)}</div>
<div class="fig-foot">示意图，手机视口宽度固定为 390px（与仓库 Playwright 手机基线一致）。</div>`;

  return shell('图 4 手机端界面示意', 980, body, MOCK_CSS + `
.phones{display:flex;gap:42px;justify-content:center;margin-top:20px}
.phone{width:390px;height:820px;border:9px solid #24262b;border-radius:40px;overflow:hidden;position:relative;background:var(--bg);box-sizing:content-box}
.screen{padding:12px 12px 24px}
.fade{position:absolute;left:0;right:0;bottom:0;height:46px;background:linear-gradient(to bottom,rgba(250,249,246,0),rgba(250,249,246,1))}
.p-cap{font-size:12.5px;color:var(--muted);text-align:center;margin-top:10px}
.m-tabs{display:flex;justify-content:space-between;margin:0 -12px;padding:0 10px;border-bottom:1.5px solid var(--line);background:var(--bg)}
.m-tabs span{font-size:13.5px;font-weight:600;color:var(--muted);padding:8px 7px;border-bottom:2.5px solid transparent;margin-bottom:-1.5px;white-space:nowrap}
.m-tabs span.active{color:var(--red);border-bottom-color:var(--red)}
.phone .costbox{padding:13px 11px;border-radius:12px}
.phone .route-pill{font-size:12.5px;padding:5px 10px}
.phone .cal-inputs{gap:8px 12px;margin-top:10px}
.phone .field{font-size:12.5px}
.phone .wd b{width:25px;height:25px;font-size:12px}
.phone .inp{font-size:13px;padding:3px 7px}
.phone .chips{gap:5px;margin-top:9px}
.phone .chips span{font-size:11px;padding:3px 8px}
.phone .togs{gap:5px;margin-top:9px;flex-direction:column}
.phone .tog{font-size:12px}
.phone table.m-cost{margin-top:11px}
.phone table.m-cost th,.phone table.m-cost td{padding:6.5px 3.5px;font-size:11.5px;text-align:right}
.phone table.m-cost td:not(:first-child){white-space:nowrap}
.phone table.m-cost th:first-child,.phone table.m-cost td:first-child{text-align:left}
.phone table.m-cost th{font-size:11px}
.phone table.m-cost tr.best .cst{font-size:13px}
.phone .badge{font-size:9.5px;padding:1px 4px;margin-left:4px}
.phone .buy{margin-top:2px}
.phone .buy .b-h{padding:8px 10px;font-size:12.5px}
.phone .buy .b-h small{font-size:11px}
.phone .step{padding:7px 10px;font-size:12px;gap:8px}
.phone .step .what small{font-size:10.5px}
.phone .step .amt{font-size:12px}
.phone .months{grid-template-columns:1fr;gap:12px;margin-top:8px}
.phone .day{height:43px;padding:2.5px 3px 3px}
.phone .cal-head{margin-top:12px;font-size:13px}`);
}

// ---------------- 图 5：计算引擎 + 节假日可演进架构 ----------------
function buildFig5() {
  const stage = (kind, title, lines) =>
    `<div class="stage ${kind}"><div class="s-t">${title}</div>${lines.map(line => `<div class="s-l">${line}</div>`).join('')}</div>`;
  const pipeline = [
    stage('io', '输入与三级日历优先级', [
      '<b>优先级 1</b>：用户点选的单日请假 / 加班',
      '<b>优先级 2</b>：<code>data/holidays.json</code> 放假与补班',
      '<b>优先级 3</b>：周期规律（单周 / 大小周 / K 天轮班）',
      '向后多展开 31 天供末张跨期票核对',
    ]),
    stage('', '① 生成逐次乘车序列', [
      '把每一天的乘车次数展开成有序数组',
      '记录 <code>{ day, month, inWindow }</code>',
      '超出已收录节假日年份时自动回退每周规律，并在界面提示',
    ]),
    stage('', '② 逐笔状态机模拟', [
      '同时维护两项独立状态：',
      '· 自然月单程累计（每月 1 日清零）',
      '· 当前生效计次票（剩余次数 + 截止日）',
      '记录每张票坐完日、过期剩几次、下月余票',
    ]),
    stage('', '③ 动态规划求推荐买法', [
      '无生效票时在「单程 + 4 档计次票」5 选 1',
      '状态 <code>(第 i 次乘车, 本月已刷单程数)</code>',
      '从后往前递推，6 个月重算耗时 &lt; 15 ms',
      '平局优先先开票，让零头单程落在票尾',
    ]),
  ].join('<div class="arr">→</div>');

  const body = `<div class="fig-k">图 5 · 计算引擎与节假日可演进设计</div>
<div class="fig-t">纯前端离线可算，节假日每年只需往 JSON 追加一段国办通知</div>
<div class="fig-s">不依赖运行时接口、不破坏离线单文件（MetroChan-offline.html）与 PWA 缓存机制。</div>
<div class="pipe">${pipeline}</div>
<div class="cols">
  <div class="card">
    <div class="c-t">节假日数据如何做到「好维护、可演进」</div>
    <pre class="code">{
  "schemaVersion": 1,
  "years": {
    "2027": {
      "notice": "国办发明电〔2026〕10号",
      "url": "https://www.gov.cn/.../content_7085102.htm",
      "holidays": [
        { "name": "元旦", "off": ["2027-01-01", "2027-01-03"] },
        { "name": "春节", "off": ["2027-02-05", "2027-02-13"],
          "work": ["2027-01-31", "2027-02-14"] }
      ]
    }
  }
}</pre>
    <ul class="pts">
      <li><b>与国办原文结构一一对应</b>：每年 11 月国务院发布次年通知后，新增约 12 行 JSON 即可，无需改任何 TS / UI 代码；年份覆盖范围由 <code>Object.keys(years)</code> 自动推导。</li>
      <li><b>支持跨年元旦与调休覆盖</b>：允许某年通知包含上年 12 月底或次年 1 月初日期（后发通知覆盖先发），天然兼容如「12/30–1/1 连休」的跨年排法。</li>
      <li><b>未发布年份平滑降级</b>：若用户在 2027 年底查询跨入 2028 年而 2028 尚未收录，2028 部分自动按每周规律推算，并提示「2028 年国办放假通知待发布，暂按每周规律推算」。</li>
      <li><b>单测守门</b>：<code>tests/unit/holidays.test.mjs</code> 校验日期合法性、起止顺序、放假与补班无冲突，杜绝手误。</li>
    </ul>
  </div>
  <div class="card">
    <div class="c-t">仓库模块落点与体积预算核对</div>
    <div class="f-h">新增文件</div>
    <div class="f"><code>data/holidays.json</code>2026–2027 法定节假日与调休（约 1.3 KiB，gzip 后约 0.5 KiB）</div>
    <div class="f"><code>src/core/holidays.ts</code>节假日索引、年份覆盖检测与三级日历解析</div>
    <div class="f"><code>src/core/ride-calendar.ts</code>逐笔模拟与动态规划求解（纯函数，与 DOM 解耦）</div>
    <div class="f"><code>src/panels/calendar.ts</code><code>#cal</code> 面板交互、对比表、购票清单与月历渲染</div>
    <div class="f"><code>src/styles/calendar.css</code>日历网格、节假日角标与响应式样式</div>
    <div class="f"><code>tests/unit/ride-calendar.test.mjs</code> + <code>holidays.test.mjs</code></div>
    <div class="f-h">联动修改（保持向后兼容）</div>
    <div class="f"><code>src/core/cost.ts</code>导出 <code>PASSES</code> 与满额门槛常量供两套口径共用</div>
    <div class="f"><code>index.html</code> · <code>src/ui/navigation.ts</code>新增 <code>#cal</code> Tab 与月度表底部一键跳转</div>
    <div class="f"><code>src/core/cal-codec.ts</code> · <code>src/ui/share.ts</code>单参数 <code>cal=1.…</code> 编解码（支持单周 / 大小周 / 轮班 / 请假区间）</div>
    <div class="budget">
      <div><b>体积预算余量充裕</b>：当前网站包余量约 <b>46 KiB</b>（上限 512 KiB）、离线单文件余量约 <b>48 KiB</b>（上限 480 KiB）；预计本次全部新增代码 + 样式 + 2 年节假日数据仅占 <b>10–13 KiB</b>。</div>
    </div>
  </div>
</div>
<div class="fig-foot">实现顺序建议：① <code>holidays.ts</code> + <code>ride-calendar.ts</code> 与单元测试 → ② <code>#cal</code> 面板与月度表跳转 → ③ 单日点选、分享链接、PWA 状态恢复与 E2E 测试。</div>`;

  return shell('图 5 计算引擎与节假日架构', 1180, body, `
.pipe{display:flex;align-items:stretch;margin-top:18px}
.stage{flex:1;background:var(--surface);border:1.5px solid var(--ink);border-radius:12px;padding:12px 14px}
.stage.io{border:1px solid var(--gray-line);background:#faf8f5}
.s-t{font-size:14px;font-weight:800;margin-bottom:6px}
.s-l{font-size:12px;color:#3d3b37;line-height:1.6}
.s-l b{color:var(--red)}
.s-l code{font-family:var(--mono);font-size:11px;background:var(--gray-bg);padding:1px 4px;border-radius:4px}
.arr{flex:none;width:26px;display:flex;align-items:center;justify-content:center;font-size:18px;color:var(--muted)}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-top:18px}
.card{background:var(--surface);border:1px solid var(--border);border-radius:14px;padding:16px 18px}
.c-t{font-size:15px;font-weight:800;margin-bottom:10px}
.code{font-family:var(--mono);font-size:11.5px;line-height:1.45;background:#faf8f5;border:1px solid var(--line);border-radius:9px;padding:10px 12px;overflow:hidden;color:var(--ink)}
.pts{padding-left:17px;margin-top:10px;display:flex;flex-direction:column;gap:7px;font-size:12.5px}
.pts code{font-family:var(--mono);font-size:11.5px;background:var(--gray-bg);padding:1px 4px;border-radius:4px}
.f-h{font-size:11.5px;font-weight:700;color:var(--red);letter-spacing:.06em;margin-top:8px}
.f-h:first-of-type{margin-top:0}
.f{font-size:12.5px;color:#3d3b37;margin-top:5px;line-height:1.5}
.f code{font-family:var(--mono);font-size:11.5px;background:var(--gray-bg);border-radius:4px;padding:1px 5px;margin-right:6px;color:var(--ink)}
.budget{margin-top:12px;background:var(--ok-bg);border:1px solid var(--ok-line);border-radius:9px;padding:10px 12px;font-size:12.5px;color:#1f5724}`);
}

import { mkdirSync } from 'node:fs';
mkdirSync(htmlDir, { recursive: true });

const figures = [
  ['fig1-two-cycles', buildFig1()],
  ['fig2-entry-comparison', buildFig2()],
  ['fig3-ui-desktop', buildFig3()],
  ['fig4-ui-mobile', buildFig4()],
  ['fig5-engine-holidays', buildFig5()],
];

for (const [name, html] of figures) {
  writeFileSync(new URL(`${name}.html`, htmlDir), html);
  console.log('generated', name);
}

writeFileSync(new URL('index.html', outDir), `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>MetroChan 乘车日历 · 方案图示汇总</title>
<style>
body{margin:0;background:#faf9f6;color:#1b1b1b;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}
main{max-width:1240px;margin:0 auto;padding:28px 20px 60px}
h1{font-size:22px;margin:0 0 6px}
p{color:#6d6a64;font-size:14px;margin:0 0 22px}
img{display:block;width:100%;height:auto;border:1px solid #e6e2da;border-radius:12px;margin-bottom:26px}
</style></head><body><main>
<h1>MetroChan 乘车日历 · 方案图示汇总</h1>
<p>统一演示场景：莘庄 → 陆家嘴（官方实测 7 元），工作日往返，2026/12/01 起 3 个月，开启内置国办 2026–2027 放假与调休安排。</p>
${figures.map(([name]) => `<img src="${name}.png" alt="${name}">`).join('\n')}
</main></body></html>
`);

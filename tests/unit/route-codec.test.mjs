import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { decodeRouteBlock } from '../../src/data/route-pack.ts';

test('pack and unpack preserve unusual names, literal placeholders, option order and holes', async context => {
  const temp = await mkdtemp(join(tmpdir(), 'metrochan-codec-'));
  context.after(() => rm(temp, { recursive: true, force: true }));
  const order = ['新站', '新站东', '$&', '南', '新站（市域）', '机场东（市域）'];
  const stations = join(temp, 'stations.json');
  await writeFile(stations, JSON.stringify({ order, index: Object.fromEntries(order.map((name, id) => [name, id])) }));
  const input = join(temp, 'input'), packed = join(temp, 'blocks'), restored = join(temp, 'restored');
  await mkdir(input);
  const route = desc => ({ p: 12, lt: 'OTHER', r: [{ n: '新类型', opts: [
    { name: '较慢', desc, min: 315, tr: 2 }, { name: '较快', desc: '\u0001南\u0002', min: 210, tr: 3 },
  ] }] });
  const splitRoute = {
    p: 17, lt: 'MIXED', sp: 78, r: [
      { n: '快速出行', p: 17, dt: 8, sy: 9, opts: [{ name: '推荐一', desc: '1号线新站东至机场东。', min: 61, tr: 1 }] },
      { n: '普通出行', p: 12, dt: 10, sy: 2, opts: [{ name: '推荐一', desc: '2号线新站东至机场东。', min: 90, tr: 2 }] },
    ],
  };
  const sameBaseRoute = {
    p: 9, lt: 'MIXED', r: [{ n: '普通出行', dt: 7, sy: 2, opts: [{ name: '推荐一', desc: '2号线新站至新站。', min: 45, tr: 1 }] }],
  };
  const colonLtRoute = {
    p: 11, lt: 'MIXED:CUSTOM', r: [{ n: '普通出行', dt: 5, sy: 6, opts: [{ name: '推荐一', desc: '1号线新站至南。', min: 33, tr: 0 }] }],
  };
  const rows = [
    { 1: route('新站至新站东，原路至新站。'), 2: route('$& 从新站到 $&'), 3: colonLtRoute, 4: sameBaseRoute },
    { 5: splitRoute },
    { 3: route('未知格式') },
    {},
    { 5: { p: 26, lt: 'SUBURBAN', r: [{ n: '普通出行', opts: [{ name: '推荐一', desc: '市域机场线新站至机场东。', min: 60, tr: 0 }] }] } },
  ];
  for (const [id, row] of rows.entries()) await writeFile(join(input, `${id}.json`), JSON.stringify(row));
  const convert = (mode, source, target) => execFileSync(process.execPath, ['scripts/official-data.mjs', mode, stations, source, target]);
  convert('pack', input, packed);
  convert('unpack', packed, restored);
  for (const [id, row] of rows.entries()) assert.deepEqual(JSON.parse(await readFile(join(restored, `${id}.json`))), row);

  const bytes = gunzipSync(await readFile(join(packed, '0.bin')));
  assert.throws(() => decodeRouteBlock(bytes, []), /header/);
  const invalid = JSON.parse(bytes);
  invalid.minutes.pop();
  assert.throws(() => decodeRouteBlock(Buffer.from(JSON.stringify(invalid)), order), /minutes/);
});

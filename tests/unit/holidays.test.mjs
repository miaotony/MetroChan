import assert from 'node:assert/strict';
import test from 'node:test';
import { networkDefines } from '../../scripts/network-build.ts';
import {
  HOLIDAY_DATA,
  HOLIDAYS,
  addMonthsInclusiveEnd,
  createHolidayBook,
  dayOf,
  isoOf,
  parseIsoDay,
  unpackHolidays,
  weekdayOf,
} from '../../src/core/holidays.ts';

test('all bundled State Council holiday notices have valid non-conflicting ISO dates', () => {
  assert.equal(HOLIDAY_DATA.schemaVersion, 1);
  const yearKeys = Object.keys(HOLIDAY_DATA.years);
  assert.ok(yearKeys.includes('2026') && yearKeys.includes('2027'));

  const packedBook = createHolidayBook(unpackHolidays(JSON.parse(networkDefines().__PACKED_HOLIDAYS__)));
  assert.deepEqual(packedBook.years, HOLIDAYS.years);
  for (let d = dayOf('2026-01-01'); d <= dayOf('2027-12-31'); d++) {
    const iso = isoOf(d);
    assert.deepEqual(packedBook.lookup(iso), HOLIDAYS.lookup(iso), iso);
  }

  for (const [year, yearNotice] of Object.entries(HOLIDAY_DATA.years)) {
    assert.match(yearNotice.notice, /国办发明电/);
    assert.match(yearNotice.url, /^https:\/\/www\.gov\.cn\//);
    assert.ok(yearNotice.holidays.length >= 7, `${year}: expected statutory holidays`);

    const seenInYear = new Map();
    for (const holiday of yearNotice.holidays) {
      assert.ok(holiday.name.trim().length > 0);
      const start = parseIsoDay(holiday.off[0]);
      const end = parseIsoDay(holiday.off[1]);
      assert.notEqual(start, null, `${year} ${holiday.name}: invalid start ${holiday.off[0]}`);
      assert.notEqual(end, null, `${year} ${holiday.name}: invalid end ${holiday.off[1]}`);
      assert.ok(start <= end, `${year} ${holiday.name}: off start after end`);
      if (holiday.days !== undefined) {
        assert.equal(end - start + 1, holiday.days, `${year} ${holiday.name}: days mismatch`);
      }
      for (let cursor = start; cursor <= end; cursor++) {
        const iso = isoOf(cursor);
        assert.equal(seenInYear.has(iso), false, `${year}: duplicate date ${iso}`);
        seenInYear.set(iso, 'off');
      }
      for (const workIso of holiday.work ?? []) {
        const parsedWork = parseIsoDay(workIso);
        assert.notEqual(parsedWork, null, `${year} ${holiday.name}: invalid work date ${workIso}`);
        assert.equal(seenInYear.has(workIso), false, `${year}: conflict on ${workIso}`);
        seenInYear.set(workIso, 'work');
      }
    }
  }
});

test('2026 and 2027 key statutory off days and weekend makeup workdays resolve accurately', () => {
  assert.deepEqual(HOLIDAYS.lookup('2027-01-01'), { kind: 'off', name: '元旦' });
  assert.deepEqual(HOLIDAYS.lookup('2027-01-31'), { kind: 'work', name: '春节' });
  assert.equal(weekdayOf(dayOf('2027-01-31')), 0);
  assert.deepEqual(HOLIDAYS.lookup('2027-02-05'), { kind: 'off', name: '春节' });
  assert.deepEqual(HOLIDAYS.lookup('2027-02-13'), { kind: 'off', name: '春节' });
  assert.deepEqual(HOLIDAYS.lookup('2027-02-14'), { kind: 'work', name: '春节' });
  assert.equal(weekdayOf(dayOf('2027-02-14')), 0);
  assert.equal(HOLIDAYS.lookup('2027-02-15'), undefined);
  assert.equal(parseIsoDay('2027-02-29'), null);
});

test('cross-year New Year notices and uncovered future years degrade cleanly', () => {
  const custom = createHolidayBook({
    schemaVersion: 1,
    years: {
      '2026': {
        notice: '测试2026',
        url: 'https://www.gov.cn/test-2026',
        holidays: [{ name: '元旦', off: ['2026-01-01', '2026-01-01'], days: 1 }],
      },
      '2027': {
        notice: '测试2027',
        url: 'https://www.gov.cn/test-2027',
        holidays: [{ name: '元旦', off: ['2026-12-31', '2027-01-02'], days: 3, work: ['2027-01-03'] }],
      },
    },
  });
  assert.equal(custom.rangeLabel, '2026–2027');
  assert.deepEqual(custom.lookup('2026-12-31'), { kind: 'off', name: '元旦' });
  assert.deepEqual(custom.lookup('2027-01-03'), { kind: 'work', name: '元旦' });
  assert.deepEqual(custom.uncoveredYears(dayOf('2026-12-01'), dayOf('2027-02-28')), []);
  assert.deepEqual(custom.uncoveredYears(dayOf('2027-11-01'), dayOf('2028-01-31')), [2028]);
});

test('addMonthsInclusiveEnd handles month-start, mid-month and month-end leap boundaries', () => {
  assert.equal(addMonthsInclusiveEnd('2026-12-01', 1), '2026-12-31');
  assert.equal(addMonthsInclusiveEnd('2026-12-01', 3), '2027-02-28');
  assert.equal(addMonthsInclusiveEnd('2026-12-15', 1), '2027-01-14');
  assert.equal(addMonthsInclusiveEnd('2026-01-28', 1), '2026-02-27');
  assert.equal(addMonthsInclusiveEnd('2026-01-29', 1), '2026-02-28');
  assert.equal(addMonthsInclusiveEnd('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonthsInclusiveEnd('2028-01-31', 1), '2028-02-29');
});

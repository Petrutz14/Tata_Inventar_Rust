import { test } from 'node:test';
import assert from 'node:assert/strict';
import { saleYears, statistics } from '../src/stats.js';

const print = (status, sold_date, price, photo_id = 1, size_id = 1) => ({ status, sold_date, price, photo_id, size_id });

const prints = [
  print('sold', '2024-03-05', 100.1),
  print('sold', '2026-01-31', 200.2, 2),
  print('sold', '2026-12-01', null, 2, 3),
  print('sold', '', 50),
  print('available', '2026-02-02', 999), // returned: keeps its old price and date
  print('retired', '2026-02-02', 999),
];

test('all years: only sold prints, empty years filled in', () => {
  const s = statistics(prints, '');
  assert.deepEqual([s.count, s.money, s.average, s.available, s.withoutPrice, s.withoutDate], [4, 350.3, 116.77, 1, 1, 1]);
  assert.deepEqual(s.periods.map((p) => [p.period, p.count, p.money]), [['2024', 1, 100.1], ['2025', 0, 0], ['2026', 2, 200.2]]);
  assert.deepEqual(s.photos.map((p) => [p.id, p.count]), [[2, 2], [1, 2]]);
  assert.deepEqual(saleYears(prints), ['2026', '2024']);
});

test('one year: twelve months', () => {
  const s = statistics(prints, '2026');
  assert.equal(s.periods.length, 12);
  assert.deepEqual([s.periods[0].money, s.periods[11].count, s.count, s.money, s.average], [200.2, 1, 2, 200.2, 200.2]);
  assert.deepEqual(s.sizes.map((x) => x.id), [1, 3]);
});

test('nothing sold', () => {
  const s = statistics([print('available', '', null)], '');
  assert.deepEqual([s.count, s.money, s.average, s.periods.length], [0, 0, null, 0]);
});

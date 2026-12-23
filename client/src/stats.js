// Totals for the Statistics page, worked out from the prints the app already has.

const cents = (n) => Math.round(n * 100) / 100;
const yearOf = (print) => print.sold_date.slice(0, 4);

// Only what is sold now: a returned or retired print may still carry a price and a date.
const sales = (prints) => prints.filter((p) => p.status === 'sold');

const total = (list) => ({ count: list.length, money: cents(list.reduce((sum, p) => sum + (p.price ?? 0), 0)) });

/** Years with at least one dated sale, newest first. */
export const saleYears = (prints) => [...new Set(sales(prints).map(yearOf).filter(Boolean))].sort().reverse();

function group(list, key) {
  const groups = new Map();
  for (const item of list) {
    const k = key(item);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(item);
  }
  return [...groups].map(([id, items]) => ({ id, ...total(items) })).sort((a, b) => b.count - a.count || b.money - a.money || a.id - b.id);
}

/** `year` is 'YYYY' for its twelve months, or '' for every year side by side. */
export function statistics(prints, year) {
  const all = sales(prints);
  const sold = year ? all.filter((p) => yearOf(p) === year) : all;
  const priced = sold.filter((p) => p.price !== null);

  const years = saleYears(prints).map(Number);
  const periods = year
    ? Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`)
    : // Every year from the first sale to the last, the empty ones too.
      Array.from({ length: years.length ? years[0] - years.at(-1) + 1 : 0 }, (_, i) => String(years.at(-1) + i));

  return {
    ...total(sold),
    average: priced.length ? cents(total(priced).money / priced.length) : null,
    available: prints.filter((p) => p.status === 'available').length,
    withoutPrice: sold.length - priced.length,
    withoutDate: all.filter((p) => !p.sold_date).length,
    periods: periods.map((period) => ({ period, ...total(sold.filter((p) => p.sold_date.startsWith(period))) })),
    photos: group(sold, (p) => p.photo_id).slice(0, 10),
    sizes: group(sold, (p) => p.size_id),
  };
}

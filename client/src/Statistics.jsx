import { useState } from 'react';
import { useApp } from './context.js';
import { saleYears, statistics } from './stats.js';

export default function Statistics() {
  const { data, goTo, t, lang } = useApp();
  const [choice, setChoice] = useState(null); // null = the latest year with sales
  const years = saleYears(data.prints);
  const year = choice !== null && (choice === '' || years.includes(choice)) ? choice : (years[0] ?? '');
  const stats = statistics(data.prints, year);

  if (!data.prints.some((p) => p.status === 'sold'))
    return (
      <div className="card empty" data-tour="statistics">
        <h2>{t('noSales')}</h2>
        <p>{t('noSalesHint')}</p>
        <button className="primary" onClick={() => goTo('register')}>{t('register')}</button>
      </div>
    );

  const locale = lang === 'ro' ? 'ro-RO' : 'en-GB';
  // Cents only when there are some, and then both digits.
  const money = (n) => {
    const digits = Number.isInteger(n) ? 0 : 2;
    return new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
  };
  const month = (period, style) => new Date(2000, Number(period.slice(5)) - 1, 1).toLocaleString(locale, { month: style });
  const short = (period) => (year ? month(period, 'short').replace('.', '') : period);
  const long = (period) => (year ? `${month(period, 'long')} ${year}` : period);

  const photos = new Map(data.photos.map((p) => [p.id, p.title]));
  const sizes = new Map(data.sizes.map((s) => [s.id, s.name]));
  const tiles = [
    ['soldCount', stats.count],
    ['revenue', money(stats.money)],
    ['averagePrice', stats.average === null ? '—' : money(stats.average)],
    ['availableNow', stats.available],
  ];

  return (
    <div data-tour="statistics">
      <div className="filter">
        <label>
          {t('period')}
          <select value={year} onChange={(e) => setChoice(e.target.value)}>
            <option value="">{t('allYears')}</option>
            {years.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="tiles">
        {tiles.map(([label, value]) => (
          <div key={label} className="card">
            <span className="muted">{t(label)}</span>
            <span className="tile-value">{value}</span>
          </div>
        ))}
      </div>
      {stats.withoutPrice > 0 && <p className="muted">{t('noPrice', { n: stats.withoutPrice })}</p>}
      {stats.withoutDate > 0 && <p className="muted">{t('noDate', { n: stats.withoutDate })}</p>}
      <div className="charts">
        {stats.periods.length > 0 && (
          <>
            <Columns
              title={t(year ? 'revenueByMonth' : 'revenueByYear')} valueName={t('revenue')} format={money}
              items={stats.periods.map((p) => ({ key: p.period, label: short(p.period), name: long(p.period), value: p.money }))}
            />
            <Columns
              title={t(year ? 'soldByMonth' : 'soldByYear')} valueName={t('soldCount')} format={String}
              items={stats.periods.map((p) => ({ key: p.period, label: short(p.period), name: long(p.period), value: p.count }))}
            />
          </>
        )}
        <Ranking title={t('topPhotos')} items={stats.photos.map((p) => ({ ...p, name: photos.get(p.id) }))} money={money} />
        <Ranking title={t('bySize')} items={stats.sizes.map((s) => ({ ...s, name: sizes.get(s.id) }))} money={money} />
      </div>
    </div>
  );
}

/** One column per year or month. Few columns all show their value; many show only the highest. */
function Columns({ title, valueName, items, format }) {
  const { t } = useApp();
  const max = Math.max(0, ...items.map((i) => i.value));
  const labelled = (value) => value > 0 && (items.length <= 6 || value === max);
  return (
    <div className="card">
      <h2>{title}</h2>
      <div className="columns">
        {items.map((item) => (
          <div key={item.key} className="column" tabIndex={0} data-tip={`${item.name}: ${format(item.value)}`} aria-label={`${item.name}: ${format(item.value)}`}>
            <div className="plot">
              <div className="bar" style={{ height: `${max ? (item.value / max) * 100 : 0}%` }}>
                {labelled(item.value) && <span className="bar-value">{format(item.value)}</span>}
              </div>
            </div>
            <span>{item.label}</span>
          </div>
        ))}
      </div>
      <details>
        <summary>{t('showTable')}</summary>
        <table>
          <thead>
            <tr><th>{t('period')}</th><th className="right">{valueName}</th></tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.key}><td>{item.name}</td><td className="right">{format(item.value)}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

/** Longest bar first; the bar is the number of prints, and the money is written next to it. */
function Ranking({ title, items, money }) {
  const { t } = useApp();
  const max = Math.max(1, ...items.map((i) => i.count));
  return (
    <div className="card">
      <h2>{title}</h2>
      <ul className="rank">
        {items.map((item) => (
          <li key={item.id} tabIndex={0} data-tip={`${item.name}: ${t('soldCount')} ${item.count}, ${money(item.money)}`}>
            <div className="rank-head">
              <span>{item.name}</span>
              <b>{item.count} · {money(item.money)}</b>
            </div>
            <div className="bar" style={{ width: `${(item.count / max) * 100}%` }} />
          </li>
        ))}
      </ul>
    </div>
  );
}

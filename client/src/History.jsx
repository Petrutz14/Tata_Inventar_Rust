import { Fragment } from 'react';
import { formatDate, formatDay, useApp } from './context.js';
import Icon from './Icon.jsx';

const FIELDS = {
  sold_date: 'soldDate', order_id: 'orderId', coa_note: 'coaNote', void_reason: 'voidReason', title: 'title',
  series: 'series', taken_date: 'takenDate', year: 'year', location: 'location', public_space: 'publicSpace', folder: 'folder', notes: 'notes',
  archived: 'archived', size_id: 'size', paper: 'paper', price: 'price', country: 'country', hologram: 'hologram',
  le_cap: 'leCap', ap_count: 'apCount', has_oe: 'hasOe', raw_file: 'rawFile', rights_notes: 'rightsNotes', site_status: 'siteStatus',
  buyer: 'buyer', kept_at: 'keptAt',
};

export default function History({ items }) {
  const { t, lang } = useApp();
  const show = (field, value) => {
    if (['public_space', 'archived', 'has_oe'].includes(field)) return t(value ? 'yes' : 'no');
    if (field === 'site_status') return t(value);
    if (field === 'taken_date' && value) return formatDay(value, lang);
    return value === '' || value === null ? '—' : String(value);
  };
  if (!items.length) return <p className="muted">{t('noHistory')}</p>;
  return (
    <ul className="history">
      {items.map((e, i) => (
        <li key={i}>
          {formatDate(e.at, lang)}: {t(e.type)}
          {e.note && ` (${e.note})`}
          {e.changes.map((c, n) => (
            <Fragment key={c.field}>
              {n ? '; ' : ' – '}
              {t(FIELDS[c.field])}: {show(c.field, c.from)} <Icon name="arrow" /> {show(c.field, c.to)}
            </Fragment>
          ))}
        </li>
      ))}
    </ul>
  );
}

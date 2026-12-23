import { download } from './api.js';
import { report } from './problems.js';
import { useState } from 'react';
import { useApp } from './context.js';
import PrintRow from './PrintRow.jsx';

export default function Register() {
  const { data, dirty, goTo, openPhoto, t, lang } = useApp();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [sizeId, setSizeId] = useState('');

  const useBuyer = data.settings.use_buyer === '1';
  const useLocation = data.settings.use_location === '1';

  const byId = (list) => new Map(list.map((x) => [x.id, x]));
  const photos = byId(data.photos);
  const sizes = byId(data.sizes);
  const q = query.trim().toLowerCase();

  const rows = data.prints
    .map((print) => ({ print, photo: photos.get(print.photo_id), size: sizes.get(print.size_id) }))
    // A row with unsaved changes stays, so filtering cannot throw them away.
    .filter(
      ({ print, photo, size }) =>
        dirty.has(`print:${print.id}`) ||
        ((!status || print.status === status) &&
          (!sizeId || size.id === Number(sizeId)) &&
          [print.serial, photo.title, photo.series, print.order_id, useBuyer && print.buyer, useLocation && print.kept_at]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
            .includes(q)),
    )
    .sort((a, b) => a.print.serial.localeCompare(b.print.serial));

  if (data.prints.length === 0)
    return (
      <div className="card empty" data-tour="register">
        <h2>{t('noPrints')}</h2>
        <p>{t('noPrintsHint')}</p>
        <button className="primary" onClick={() => goTo('photos')}>{t('photos')}</button>
      </div>
    );

  return (
    <div className="card" data-tour="register">
      <div className="actions">
        <label>{t('search')}<input value={query} onChange={(e) => setQuery(e.target.value)} /></label>
        <label>
          {t('status')}
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">{t('all')}</option>
            {['available', 'reserved', 'sold', 'retired', 'void'].map((s) => (
              <option key={s} value={s}>{t(s)}</option>
            ))}
          </select>
        </label>
        <label>
          {t('size')}
          <select value={sizeId} onChange={(e) => setSizeId(e.target.value)}>
            <option value="">{t('all')}</option>
            {data.sizes.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
        <span className="spacer" />
        <button type="button" onClick={() => download(`/export.csv?lang=${lang}`, 'registry.csv').catch((error) => report(error, 'export'))}>{t('exportCsv')}</button>
      </div>
      <p className="muted">{t('count')}: {rows.length}</p>
      {rows.length === 0 ? (
        <p>{t('noMatch')}</p>
      ) : (
        <table>
          <thead>
            <tr><th>{t('serial')}</th><th>{t('title')}</th><th>{t('size')}</th>{useLocation && <th>{t('keptAt')}</th>}<th>{t('status')}</th><th /></tr>
          </thead>
          <tbody>
            {rows.map(({ print, photo, size }) => (
              <PrintRow key={print.id} print={print} columns={[
                <button className="link" onClick={() => openPhoto(photo.id)}>{photo.title}</button>,
                size.name,
                ...(useLocation ? [print.kept_at] : []),
              ]} />
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

import { useState } from 'react';
import { formatSerial } from './serial.js';
import { api } from './api.js';
import { kindsOf, PaperList, useApp } from './context.js';
import PrintRow from './PrintRow.jsx';

/** A photo's prints: one run per type, whatever the format. */
export default function Editions({ photo }) {
  const { data, run, ask, t } = useApp();
  // null = not chosen here yet, so the last print made anywhere decides.
  const [choice, setChoice] = useState({ kind: '', size_id: null, paper: null, count: '1' });
  const prints = data.prints.filter((p) => p.photo_id === photo.id);
  const sizes = new Map(data.sizes.map((s) => [s.id, s]));
  const kinds = kindsOf(photo);
  const limit = { LE: photo.le_cap, AP: photo.ap_count, OE: Infinity };
  const count = (kind) => prints.filter((p) => p.kind === kind).length;
  const next = (kind) => Math.max(0, ...prints.filter((p) => p.kind === kind).map((p) => p.number)) + 1;
  const open = kinds.filter((kind) => next(kind) <= limit[kind]);
  const kind = open.includes(choice.kind) ? choice.kind : (open[0] ?? '');
  const last = data.prints.reduce((a, b) => (a && a.id > b.id ? a : b), null);
  const sizeId = choice.size_id ?? last?.size_id ?? '';
  const paper = choice.paper ?? last?.paper ?? '';
  const room = kind ? Math.min(limit[kind] - next(kind) + 1, 100) : 0;
  const set = (name) => (e) => setChoice({ ...choice, [name]: e.target.value });

  const add = async (event) => {
    event.preventDefault();
    const n = Number(choice.count);
    const serialAt = (i) => formatSerial({ ...photo, initials: data.settings.initials, kind, number: next(kind) + i });
    const message =
      n === 1 ? t('confirmPrint', { serial: serialAt(0) }) : t('confirmPrints', { n, first: serialAt(0), last: serialAt(n - 1) });
    if (!(await ask({ message, confirmLabel: t('addPrint') }))) return;
    const body = { kind, size_id: Number(sizeId), paper, count: n };
    if (await run(() => api('POST', `/photos/${photo.id}/prints`, body), 'saved')) setChoice((c) => ({ ...c, count: '1' }));
  };

  return (
    <div className="card">
      <h2>{t('editions')}</h2>
      {kinds.length === 0 ? (
        <p className="muted">{t('noEditions')}</p>
      ) : (
        <p className="muted">
          {kinds.map((k) => `${t(k)}: ${count(k)}${k === 'OE' ? '' : ` / ${limit[k]}`}`).join(' · ')}
        </p>
      )}
      {!photo.archived && open.length > 0 && (
        <form onSubmit={add} className="actions">
          <label>
            {t('editionType')}
            <select value={kind} onChange={set('kind')}>
              {open.map((k) => (
                <option key={k} value={k}>{t(k)}</option>
              ))}
            </select>
          </label>
          <label>
            {t('size')}
            <select required value={sizeId} onChange={set('size_id')}>
              <option value="">{t('choose')}</option>
              {data.sizes.map((s) => (
                <option key={s.id} value={s.id}>{s.dimensions ? `${s.name} (${s.dimensions} cm)` : s.name}</option>
              ))}
            </select>
          </label>
          <label>
            {t('paper')}
            <input list="papers" value={paper} onChange={set('paper')} />
            <PaperList />
          </label>
          <label className="count">
            {t('quantity')}
            <input type="number" required min="1" max={room} step="1" value={choice.count} onChange={set('count')} />
          </label>
          <button className="primary">{t('addPrint')}</button>
        </form>
      )}
      {prints.length > 0 && (
        <table>
          <tbody>
            {prints.map((p) => (
              <PrintRow key={p.id} print={p} columns={[sizes.get(p.size_id)?.name]} />
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

import { useState } from 'react';
import { api } from './api.js';
import Icon from './Icon.jsx';
import { code3, thumbnailUrl, useApp, useDirty } from './context.js';

const NOTHING = { series: '', taken_date: '', year: '', location: '', public_space: '', le_cap: '', has_oe: '' };
const EDITABLE = ['title', 'series', 'taken_date', 'year', 'location', 'public_space'];

const yearOf = (date) => Number(date.slice(0, 4));
/** A date decides the year. A row whose year is locked only takes dates from that year. */
const withDate = (row, taken_date) =>
  row.locked && taken_date && yearOf(taken_date) !== Number(row.year)
    ? row
    : { ...row, taken_date, year: taken_date ? yearOf(taken_date) : row.year };
const dateLimits = (row) =>
  row.locked ? { min: `${row.year}-01-01`, max: `${row.year}-12-31` } : { min: '1900-01-01', max: '2100-12-31' };

/** Copies the filled-in "for all" fields into every row. A locked year stays. */
const applyTo = (rows, all) =>
  rows.map((row) => {
    const next = all.taken_date ? withDate(row, all.taken_date) : { ...row };
    for (const [name, value] of Object.entries(all)) {
      if (value === '' || name === 'taken_date' || (name === 'year' && (next.locked || next.taken_date))) continue;
      next[name] = name === 'public_space' || name === 'has_oe' ? value === 'yes' : value;
    }
    return next;
  });

function Table({ rows, setRows, isNew }) {
  const { t } = useApp();
  const [all, setAll] = useState(NOTHING);
  const set = (key, name, value) => setRows(rows.map((r) => (r.key === key ? { ...r, [name]: value } : r)));
  const setForAll = (name) => (e) => setAll({ ...all, [name]: e.target.value });

  return (
    <>
      <fieldset className="for-all">
        <legend>{t('forAll')}</legend>
        <label>{t('takenDate')}<input type="date" value={all.taken_date} onChange={setForAll('taken_date')} /></label>
        <label>{t('year')}<input type="number" value={all.year} onChange={setForAll('year')} /></label>
        <label>{t('series')}<input value={all.series} onChange={setForAll('series')} /></label>
        <label>{t('location')}<input value={all.location} onChange={setForAll('location')} /></label>
        <label>
          {t('publicSpace')}
          <select value={all.public_space} onChange={setForAll('public_space')}>
            <option value="">—</option>
            <option value="yes">{t('yes')}</option>
            <option value="no">{t('no')}</option>
          </select>
        </label>
        {isNew && (
          <>
            <label>{t('leCap')}<input type="number" min="0" value={all.le_cap} onChange={setForAll('le_cap')} /></label>
            <label>
              {t('hasOe')}
              <select value={all.has_oe} onChange={setForAll('has_oe')}>
                <option value="">—</option>
                <option value="yes">{t('yes')}</option>
                <option value="no">{t('no')}</option>
              </select>
            </label>
          </>
        )}
        <button type="button" onClick={() => setRows(applyTo(rows, all))}>{t('apply')}</button>
      </fieldset>
      <ul className="batch">
        {rows.map((row) => (
          <li key={row.key}>
            {row.picture ? <img src={row.picture} alt="" /> : <span className="no-thumb" />}
            <div className="grid">
              <label>{t('title')}<input required value={row.title} onChange={(e) => set(row.key, 'title', e.target.value)} /></label>
              <label>
                {t('takenDate')}
                <input
                  type="date" value={row.taken_date} {...dateLimits(row)}
                  onChange={(e) => setRows(rows.map((r) => (r.key === row.key ? withDate(r, e.target.value) : r)))}
                />
              </label>
              <label>
                {t('year')}
                <input
                  type="number" required min="1900" max="2100" value={row.year} disabled={row.locked || Boolean(row.taken_date)}
                  onChange={(e) => set(row.key, 'year', e.target.value)}
                />
              </label>
              <label>{t('series')}<input value={row.series} onChange={(e) => set(row.key, 'series', e.target.value)} /></label>
              <label>{t('location')}<input value={row.location} onChange={(e) => set(row.key, 'location', e.target.value)} /></label>
              {isNew && (
                <>
                  <label>{t('leCap')}<input type="number" min="0" value={row.le_cap} onChange={(e) => set(row.key, 'le_cap', e.target.value)} /></label>
                  <label className="check">
                    <input type="checkbox" checked={row.has_oe} onChange={(e) => set(row.key, 'has_oe', e.target.checked)} />
                    {t('hasOe')}
                  </label>
                </>
              )}
              <label className="check">
                <input type="checkbox" checked={!!row.public_space} onChange={(e) => set(row.key, 'public_space', e.target.checked)} />
                {t('publicSpace')}
              </label>
            </div>
            {isNew && (
              <button type="button" aria-label={`${t('remove')} ${row.title}`} onClick={() => setRows(rows.filter((r) => r.key !== row.key))}><Icon name="close" /></button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

/** Saves several photos in one request. A refusal says which photo stopped it. */
async function saveTogether(method, photos, titles) {
  try {
    await api(method, '/photos/batch', { photos });
  } catch (error) {
    error.item = titles[error.row];
    throw error;
  }
}

/** Review step for new pictures: nothing is saved, and no code is used, until the button is pressed. */
export function AddBatch({ rows, setRows, skipped, reading, onDone }) {
  const { run, ask, t } = useApp();
  const [busy, setBusy] = useState(false);
  useDirty('batch', rows.length > 0);

  const create = async (event) => {
    event.preventDefault();
    if (!(await ask({ message: t('confirmBatch', { n: rows.length }), confirmLabel: t('create') }))) return;
    setBusy(true);
    const photos = rows.map(({ key, picture, ...fields }) => fields);
    const ok = await run(() => saveTogether('POST', photos, rows.map((r) => r.title)), 'saved');
    setBusy(false);
    if (ok) onDone();
  };

  return (
    <form className="card" onSubmit={create}>
      <h2>{t('newPhotos')}</h2>
      <p className="muted">{t('batchHint')}</p>
      {skipped.length > 0 && <p className="message warning">{t('skipped')}: {skipped.join(', ')}</p>}
      {reading > 0 && <p className="muted">{t('reading')}</p>}
      {rows.length > 0 && (
        <>
          <Table rows={rows} setRows={setRows} isNew />
          <button className="primary" disabled={busy || reading > 0}>{t('createAll', { n: rows.length })}</button>
        </>
      )}
    </form>
  );
}

/** Changes several existing photos at once; only what differs is saved. */
export function EditBatch({ photos, lockedIds, onDone }) {
  const { run, t } = useApp();
  const [rows, setRows] = useState(() =>
    photos.map((p) => ({
      key: p.id, picture: p.thumb_version > 0 ? thumbnailUrl(p) : null, locked: lockedIds.has(p.id),
      title: p.title, series: p.series, taken_date: p.taken_date, year: p.year, location: p.location, public_space: p.public_space,
    })),
  );
  const changed = (row) => {
    const old = photos.find((p) => p.id === row.key);
    if (!old) return [];
    return EDITABLE.filter((k) => (k === 'public_space' ? !row[k] !== !old[k] : String(row[k]).trim() !== String(old[k])));
  };
  useDirty('batch', rows.some((row) => changed(row).length > 0));

  const saveAll = (body) =>
    run(async () => {
      const changes = rows.map((row) => ({ row, fields: body(row) })).filter(({ fields }) => Object.keys(fields).length);
      if (!changes.length) return;
      const photos = changes.map(({ row, fields }) => ({ id: row.key, ...fields }));
      await saveTogether('PUT', photos, changes.map(({ row }) => row.title));
    }, 'saved');
  const edits = (row) => Object.fromEntries(changed(row).map((k) => [k, row[k]]));
  const save = async (event) => {
    event.preventDefault();
    if (await saveAll(edits)) onDone();
  };
  const archiveAll = async () => {
    if (await saveAll((row) => ({ ...edits(row), archived: true }))) onDone(); // typed changes are kept too
  };

  return (
    <form className="card" onSubmit={save}>
      <h2>{t('editSeveral', { n: rows.length })}</h2>
      <p className="muted">{photos.map((p) => code3(p.code)).join(', ')}</p>
      <Table rows={rows} setRows={setRows} />
      <div className="actions">
        <button className="primary">{t('save')}</button>
        <button type="button" onClick={archiveAll}>{t('archiveAll')}</button>
      </div>
    </form>
  );
}

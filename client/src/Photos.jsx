import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { AddBatch, EditBatch } from './BatchPhotos.jsx';
import { code3, formatDay, kindsOf, thumbnailUrl, useApp, useDirty, useHistory } from './context.js';
import DropZone from './DropZone.jsx';
import FolderCard from './FolderCard.jsx';
import Editions from './Editions.jsx';
import History from './History.jsx';
import { isPhoto, shrink } from './images.js';
import { readMetadata } from './metadata.js';
import Thumbnail from './Thumbnail.jsx';
import { closeDraft, dropDraft, readDraft, writeDraft } from './drafts.js';

const EMPTY = {
  title: '', series: '', year: new Date().getFullYear(), taken_date: '', location: '', public_space: 0, folder: '', notes: '', le_cap: '', ap_count: '', has_oe: 0, raw_file: '', rights_notes: '',
  site_status: 'draft',
};
const FLAGS = ['public_space', 'has_oe'];

const differs = (a, b) =>
  Object.keys(EMPTY).some((k) => (FLAGS.includes(k) ? !a[k] !== !b[k] : String(a[k] ?? '') !== String(b[k] ?? '')));

export default function Photos() {
  const { data, focus, leave, dirty, ask, t } = useApp();
  const [selected, setSelected] = useState(focus); // photo id, 'new', 'batch', 'bulk' or null
  const [query, setQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [drafts, setDrafts] = useState([]);
  const [skipped, setSkipped] = useState([]);
  const [reading, setReading] = useState(0);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState(new Set());
  const nextKey = useRef(0);
  const session = useRef(0); // grows when a batch is dropped, so late pictures are ignored
  // New photos typed before a crash or a closed tab, and whether a new single photo was.
  const [oldBatch, setOldBatch] = useState(() => readDraft('batch'));
  const [oldNew, setOldNew] = useState(() => Boolean(readDraft('photo:new')));
  const hadRows = useRef(false);

  useEffect(() => {
    if (drafts.length) {
      hadRows.current = true;
      setOldBatch(null);
      // The small pictures are dropped only if the whole draft does not fit.
      writeDraft(
        'batch',
        drafts.map(({ picture, ...row }) => row),
        drafts.map(({ picture, thumbnail, ...row }) => ({ ...row, thumbnail: null })),
      );
    } else if (hadRows.current) {
      // Saved, discarded or every row removed by hand.
      hadRows.current = false;
      dropDraft('batch');
    }
  }, [drafts]);
  useEffect(() => () => closeDraft('batch'), []);

  const bringBack = async () => {
    const rows = oldBatch;
    if (!(await select('batch'))) return;
    nextKey.current = Math.max(...rows.map((r) => r.key));
    setDrafts(rows.map((r) => ({ ...r, picture: r.thumbnail && `data:image/jpeg;base64,${r.thumbnail}` })));
  };

  const q = query.trim().toLowerCase();
  const list = data.photos.filter(
    (p) => (showArchived || !p.archived) && `${code3(p.code)} ${p.title} ${p.series}`.toLowerCase().includes(q),
  );
  const photo = data.photos.find((p) => p.id === selected);
  const lockedIds = new Set(data.prints.map((p) => p.photo_id));

  const clearBatch = () => {
    session.current += 1;
    setDrafts([]);
    setSkipped([]);
    setReading(0);
  };
  const select = async (id) => {
    if (id === selected) return true;
    if (id !== 'new') setOldNew(Boolean(readDraft('photo:new')) && !dirty.has('photo'));
    if (!(await leave())) return false;
    clearBatch();
    setSelected(id);
    return true;
  };
  const addFiles = async (files) => {
    if (!(await select('batch'))) return;
    const mine = session.current;
    setReading((n) => n + files.length);
    const known = [...new Set(data.photos.map((p) => p.series).filter(Boolean))];
    for (const file of files) {
      // One at a time: camera files are large.
      const photo = isPhoto(file);
      // A format with no preview is still added, just without a picture.
      const thumbnail = photo ? await shrink(file).catch(() => null) : null;
      const found = photo ? await readMetadata(file, known) : {};
      if (session.current !== mine) return;
      setReading((n) => n - 1);
      if (!photo) {
        setSkipped((names) => [...names, file.name]);
        continue;
      }
      const row = {
        key: ++nextKey.current, thumbnail, picture: thumbnail && `data:image/jpeg;base64,${thumbnail}`,
        title: file.name.replace(/\.[^.]+$/, ''), series: '', taken_date: '', year: '', location: '', public_space: false, le_cap: '', has_oe: false,
        ...found,
        ...(found.taken_date && { year: Number(found.taken_date.slice(0, 4)) }),
      };
      setDrafts((rows) => [...rows, row]);
    }
  };
  const togglePicking = async () => {
    if (!(await select(null))) return;
    setPicking(!picking);
    setPicked(new Set());
  };
  const click = async (id) => {
    if (!picking) return select(id);
    if (selected === 'bulk' && !(await select(null))) return;
    const next = new Set(picked);
    if (!next.delete(id)) next.add(id);
    setPicked(next);
  };
  const done = () => {
    setPicking(false);
    setPicked(new Set());
    clearBatch();
    setSelected(null);
  };

  return (
    <div className="split">
      <aside>
        <div className="add" data-tour="add">
          <DropZone multiple title={t('dropMany')} hint={t('dropHint')} onFiles={addFiles} />
          <button onClick={() => select('new')}>{t('newWithoutPicture')}</button>
        </div>
        <div className="add" data-tour="list">
          {data.photos.length === 0 ? (
            <p className="muted">{t('noPhotos')}</p>
          ) : (
            <>
              <input placeholder={t('search')} aria-label={t('search')} value={query} onChange={(e) => setQuery(e.target.value)} />
              <label className="check">
                <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
                {t('showArchived')}
              </label>
              <button onClick={togglePicking}>{picking ? t('cancel') : t('selectSeveral')}</button>
              {picking && selected !== 'bulk' && (
                <button className="primary" disabled={!picked.size} onClick={() => setSelected('bulk')}>
                  {t('editSeveral', { n: picked.size })}
                </button>
              )}
              {list.length === 0 && <p className="muted">{t('noMatch')}</p>}
            </>
          )}
          <ul>
            {list.map((p) => (
              <li key={p.id}>
                <button
                  className={(picking ? picked.has(p.id) : p.id === selected) ? 'active' : ''}
                  aria-pressed={picking ? picked.has(p.id) : undefined}
                  onClick={() => click(p.id)}
                >
                  {p.thumb_version > 0 ? <img src={thumbnailUrl(p)} alt="" /> : <span className="no-thumb" />}
                  <span>
                    <b>{code3(p.code)}</b> {p.title}
                    <small>
                      {[p.year, ...kindsOf(p).filter((k) => k !== 'AP')].join(' · ')}
                      {p.archived ? ` · ${t('archived')}` : ''}
                    </small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </aside>
      <section>
        {oldBatch && selected !== 'batch' && (
          <div className="message warning">
            <span>{t('draftBatch', { n: oldBatch.length })}</span>
            <span className="actions">
              <button onClick={bringBack}>{t('draftRestore')}</button>
              <button
                onClick={async () => {
                  if (!(await ask({ message: t('draftDropAsk'), confirmLabel: t('discard') }))) return;
                  dropDraft('batch');
                  setOldBatch(null);
                }}
              >
                {t('discard')}
              </button>
            </span>
          </div>
        )}
        {oldNew && selected !== 'new' && readDraft('photo:new') && (
          <div className="message warning">
            <span>{t('draftNew')}</span>
            <span className="actions">
              <button onClick={() => select('new')}>{t('draftOpen')}</button>
            </span>
          </div>
        )}
        {selected === 'new' && <PhotoForm key="new" onSaved={setSelected} />}
        {selected === 'batch' && (
          <AddBatch rows={drafts} setRows={setDrafts} skipped={skipped} reading={reading} onDone={done} />
        )}
        {selected === 'bulk' && (
          <EditBatch photos={data.photos.filter((p) => picked.has(p.id))} lockedIds={lockedIds} onDone={done} />
        )}
        {photo && <PhotoDetail key={photo.id} photo={photo} />}
        {selected === null &&
          (data.photos.length === 0 ? (
            <div className="card empty">
              <h2>{t('firstPhoto')}</h2>
              <p>{t('firstPhotoHint')}</p>
            </div>
          ) : (
            <p className="muted">{t(picking ? 'pickSeveral' : 'pickPhoto')}</p>
          ))}
      </section>
    </div>
  );
}

/** The prints come first; the photo's own fields open only when asked. */
function PhotoDetail({ photo }) {
  const { ask, dirty, lang, t } = useApp();
  const [editing, setEditing] = useState(false);
  const toggle = async () => {
    if (editing && dirty.has('photo')) {
      if (!(await ask({ message: t('unsaved'), confirmLabel: t('discard') }))) return;
      dropDraft(`photo:${photo.id}`);
    }
    setEditing(!editing);
  };

  return (
    <>
      <div className="card summary">
        {photo.thumb_version > 0 ? <img src={thumbnailUrl(photo)} alt="" /> : <span className="no-thumb" />}
        <div>
          <h2>{code3(photo.code)} · {photo.title}</h2>
          <p className="muted">
            {[photo.series, photo.taken_date ? formatDay(photo.taken_date, lang) : photo.year, photo.le_cap ? `${t('LE')} ${photo.le_cap}` : '', photo.has_oe ? t('OE') : '', photo.location, photo.archived ? t('archived') : '']
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <span className="spacer" />
        <button onClick={toggle}>{editing ? t('close') : t('editPhoto')}</button>
      </div>
      {editing && <PhotoForm photo={photo} onSaved={() => setEditing(false)} />}
      <Editions photo={photo} />
      <FolderCard photo={photo} />
    </>
  );
}

function PhotoForm({ photo, onSaved }) {
  const { data, run, t } = useApp();
  // A new photo starts with the usual number of artist proofs.
  const [start] = useState(() => (photo ? { ...photo, le_cap: photo.le_cap ?? '' } : { ...EMPTY, ap_count: data.settings.ap_limit }));
  const [form, setForm] = useState(start);
  const [showHistory, setShowHistory] = useState(false);
  const history = useHistory(`/photos/${photo?.id}/history`, Boolean(photo) && showHistory);
  useDirty('photo', differs(form, photo ? { ...photo, le_cap: photo.le_cap ?? '' } : start));
  // The folder can be made while this form is open; saving must not blank it again.
  useEffect(() => {
    if (photo) setForm((f) => ({ ...f, folder: photo.folder }));
  }, [photo?.folder]);
  const prints = data.prints.filter((p) => p.photo_id === photo?.id);
  const locked = prints.length > 0;
  const has = (kind) => prints.some((p) => p.kind === kind);
  const set = (name) => (e) =>
    setForm({ ...form, [name]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const setDate = (e) => {
    const taken_date = e.target.value;
    setForm({ ...form, taken_date, year: taken_date ? Number(taken_date.slice(0, 4)) : form.year });
  };

  // What was typed here before a crash. For a saved photo it is offered only if the photo has not changed since.
  const name = `photo:${photo?.id ?? 'new'}`;
  const [draft, setDraft] = useState(() => {
    const kept = readDraft(name);
    return kept && (!photo || !differs(kept.base, start)) ? kept.form : null;
  });
  const changed = differs(form, photo ? { ...photo, le_cap: photo.le_cap ?? '' } : start);
  const hadChanges = useRef(false);
  useEffect(() => {
    if (changed) {
      hadChanges.current = true;
      setDraft(null);
      writeDraft(name, { base: start, form });
    } else if (hadChanges.current) {
      hadChanges.current = false;
      dropDraft(name); // typed back to how it was
    }
  }, [form, changed]);
  useEffect(() => () => closeDraft(name), [name]);

  const saving = useRef(false); // a double click must not make two photos
  const save = async (event) => {
    event.preventDefault();
    if (saving.current) return;
    saving.current = true;
    const { archived, ...fields } = form;
    const result = await run(
      () => (photo ? api('PUT', `/photos/${photo.id}`, fields) : api('POST', '/photos', fields)),
      'saved',
    );
    saving.current = false;
    if (result) {
      dropDraft(name);
      onSaved(result.id);
    }
  };
  const toggleArchived = () => run(() => api('PUT', `/photos/${photo.id}`, { archived: !photo.archived }), 'saved');

  return (
    <form onSubmit={save} className="card grid">
      <h2 className="wide">{t(photo ? 'editPhoto' : 'newPhoto')}</h2>
      {draft && (
        <div className="message warning wide">
          <span>{t('draftFound')}</span>
          <span className="actions">
            <button type="button" onClick={() => setForm({ ...draft, folder: form.folder })}>{t('draftRestore')}</button>
            <button
              type="button"
              onClick={() => {
                dropDraft(name);
                setDraft(null);
              }}
            >
              {t('discard')}
            </button>
          </span>
        </div>
      )}
      {photo ? <Thumbnail photo={photo} /> : <p className="muted wide">{t('pictureLater')}</p>}
      <label className="wide">{t('title')}<input required value={form.title} onChange={set('title')} /></label>
      <label>{t('series')}<input value={form.series} onChange={set('series')} /></label>
      <label>
        {t('takenDate')}
        {/* Once prints exist the year is fixed, so the date may only move within it. */}
        <input
          type="date" value={form.taken_date} onChange={setDate}
          min={locked ? `${photo.year}-01-01` : '1900-01-01'} max={locked ? `${photo.year}-12-31` : '2100-12-31'}
        />
      </label>
      <label>
        {t('year')}
        <input
          type="number" required min="1900" max="2100" value={form.year} onChange={set('year')}
          disabled={locked || Boolean(form.taken_date)}
        />
      </label>
      <label>
        {t('leCap')}
        <input type="number" min="0" list="caps" value={form.le_cap} onChange={set('le_cap')} disabled={has('LE')} />
        <datalist id="caps">
          {data.caps.map((c) => (
            <option key={c.id} value={c.value} />
          ))}
        </datalist>
      </label>
      <label>
        {t('apCount')}
        <input type="number" min="0" value={form.ap_count} onChange={set('ap_count')} disabled={has('AP')} />
      </label>
      <label className="check">
        <input type="checkbox" checked={!!form.has_oe} onChange={set('has_oe')} disabled={has('OE') && !!photo.has_oe} />
        {t('hasOe')}
      </label>
      {locked && <p className="muted wide">{t('lockedHint')}</p>}
      <details className="wide">
        <summary>{t('moreDetails')}</summary>
        <div className="grid">
          <label>{t('location')}<input value={form.location} onChange={set('location')} /></label>
          <label className="check">
            <input type="checkbox" checked={!!form.public_space} onChange={set('public_space')} />
            {t('publicSpace')}
          </label>
          <label className="wide">
            {t('rightsNotes')}
            <input value={form.rights_notes} onChange={set('rights_notes')} />
          </label>
          <label>
            {t('rawFile')}
            <input value={form.raw_file} onChange={set('raw_file')} placeholder="RAW/2026/001.ARW" />
          </label>
          <label>
            {t('siteStatus')}
            <select value={form.site_status} onChange={set('site_status')}>
              <option value="draft">{t('draft')}</option>
              <option value="published">{t('published')}</option>
              <option value="archived">{t('archived')}</option>
            </select>
          </label>
          <label className="wide">
            {t('folder')}
            <input value={form.folder} onChange={set('folder')} placeholder={`C:\\Foto\\${data.settings.initials}-001`} />
          </label>
          <label className="wide">{t('notes')}<textarea value={form.notes} onChange={set('notes')} /></label>
        </div>
      </details>
      <div className="actions wide">
        <button className="primary">{t('save')}</button>
        {photo && (
          <button type="button" onClick={toggleArchived}>{photo.archived ? t('unarchive') : t('archive')}</button>
        )}
      </div>
      {photo && (
        <details className="wide" onToggle={(e) => setShowHistory(e.currentTarget.open)}>
          <summary className="muted">{t('history')}</summary>
          <History items={history} />
        </details>
      )}
    </form>
  );
}

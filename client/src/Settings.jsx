import { useState } from 'react';
import { api } from './api.js';
import Icon from './Icon.jsx';
import Backups from './Backups.jsx';
import UpdateCard from './UpdateCard.jsx';
import { useApp, useDirty } from './context.js';

export default function Settings() {
  const { data, run, tab, setTab, t, reminders } = useApp();
  const [size, setSize] = useState({ name: '', dimensions: '' });
  const [cap, setCap] = useState('');
  const [form, setForm] = useState(data.settings);
  const set = (name) => (e) => setForm({ ...form, [name]: e.target.value });

  const toggle = (name) => (e) => setForm({ ...form, [name]: e.target.checked ? '1' : '0' });

  const submit = (action, after) => async (event) => {
    event.preventDefault();
    const result = await run(action, 'saved');
    if (result) after?.(result);
  };
  const { initials, ap_limit, csv_separator, backup_dir, backup_auto, backup_keep, archive_dir, verify_url, use_buyer, use_location } = form;
  useDirty('settings', ['initials', 'ap_limit', 'csv_separator', 'backup_dir', 'backup_auto', 'backup_keep', 'archive_dir', 'verify_url', 'use_buyer', 'use_location'].some((k) => String(form[k]) !== data.settings[k]));

  /** Saves only the fields of one tab, so unsaved changes on another are left alone. */
  const saveOnly = (...keys) =>
    submit(
      () => api('PUT', '/settings', Object.fromEntries(keys.map((k) => [k, form[k]]))),
      (saved) => setForm((f) => ({ ...f, ...Object.fromEntries(keys.map((k) => [k, saved[k]])) })),
    );

  return (
    <>
      <div className="tabs" role="tablist" data-tour="tabs">
        {[['formats', 'tabFormats'], ['backups', 'tabBackups'], ['general', 'tabGeneral']].map(([name, label]) => (
          <button key={name} role="tab" aria-selected={tab === name} className={tab === name ? 'active' : ''} onClick={() => setTab(name)}>
            {t(label)}
          </button>
        ))}
      </div>
      {/* All tabs stay in the page, so switching never loses what was typed. */}
      <div hidden={tab !== 'formats'}>
      <div className="card">
        <h2>{t('sizes')}</h2>
        <ul className="chips">
          {data.sizes.map((s) => (
            <li key={s.id}>
              <b>{s.name}</b> {s.dimensions}
              <button aria-label={`${t('remove')} ${s.name}`} onClick={() => run(() => api('DELETE', `/sizes/${s.id}`))}><Icon name="close" /></button>
            </li>
          ))}
        </ul>
        <form className="actions" onSubmit={submit(() => api('POST', '/sizes', size), () => setSize({ name: '', dimensions: '' }))}>
          <label>{t('sizeName')}<input required value={size.name} onChange={(e) => setSize({ ...size, name: e.target.value })} /></label>
          <label>{t('dimensions')}<input value={size.dimensions} onChange={(e) => setSize({ ...size, dimensions: e.target.value })} /></label>
          <button>{t('add')}</button>
        </form>
      </div>
      <div className="card">
        <h2>{t('caps')}</h2>
        <ul className="chips">
          {data.caps.map((c) => (
            <li key={c.id}>
              <b>{c.value}</b>
              <button aria-label={`${t('remove')} ${c.value}`} onClick={() => run(() => api('DELETE', `/caps/${c.id}`))}><Icon name="close" /></button>
            </li>
          ))}
        </ul>
        <form className="actions" onSubmit={submit(() => api('POST', '/caps', { value: Number(cap) }), () => setCap(''))}>
          <label>{t('cap')}<input type="number" min="1" required value={cap} onChange={(e) => setCap(e.target.value)} /></label>
          <button>{t('add')}</button>
        </form>
      </div>
      </div>
      <div hidden={tab !== 'backups'}>
        <form className="card grid" onSubmit={saveOnly('backup_dir', 'backup_auto', 'backup_keep')}>
          <label className="wide">
            {t('backupDir')}
            <input value={backup_dir} onChange={set('backup_dir')} placeholder="E:\Backup" />
            <small className="muted">{t('backupHint')}</small>
          </label>
          <div className="wide grid schedule" data-tour="auto">
            <label>
              {t('backupAuto')}
              <select value={backup_auto} onChange={set('backup_auto')}>
                {['open_close', 'hourly', 'daily', 'weekly', 'off'].map((mode) => (
                  <option key={mode} value={mode}>{t(`auto_${mode}`)}</option>
                ))}
              </select>
            </label>
            <label>
              {t('backupKeep')}
              <input type="number" min="3" max="365" required value={backup_keep} onChange={set('backup_keep')} />
            </label>
            <small className="muted wide">{t('backupKeepHint')}</small>
          </div>
          <div className="actions wide">
            <button className="primary">{t('save')}</button>
            <button type="button" onClick={() => run(() => api('POST', '/backup'), 'backupDone')}>{t('backupNow')}</button>
          </div>
        </form>
        {reminders.muted && (
          <p className="card">
            {t('reminderOff')} <button type="button" onClick={reminders.restore}>{t('reminderOn')}</button>
          </p>
        )}
        <Backups />
      </div>
      <div hidden={tab !== 'general'}>
        <form className="card grid" onSubmit={saveOnly('initials', 'ap_limit', 'csv_separator', 'archive_dir', 'verify_url', 'use_buyer', 'use_location')}>
          <label className="wide">
            {t('initials')}
            <input required maxLength={6} pattern="[A-Za-z0-9]+" value={initials} onChange={set('initials')} />
            <small className="muted">{t('initialsHint', { example: `${initials.toUpperCase()}-26-001-LE-01/25` })}</small>
          </label>
          <label>{t('apLimit')}<input type="number" min="0" required value={ap_limit} onChange={set('ap_limit')} /></label>
          <label>
            {t('csvSeparator')}
            <select value={csv_separator} onChange={set('csv_separator')}>
              <option value=";">;</option>
              <option value=",">,</option>
            </select>
          </label>
          <label className="wide">
            {t('archiveDir')}
            <input value={archive_dir} onChange={set('archive_dir')} placeholder="D:\Foto" />
            <small className="muted">{t('archiveHint')}</small>
          </label>
          <label className="wide">
            {t('verifyUrl')}
            <input value={verify_url} onChange={set('verify_url')} />
          </label>
          <fieldset className="wide options">
            <legend>{t('optionalFields')}</legend>
            <label className="check"><input type="checkbox" checked={use_buyer === '1'} onChange={toggle('use_buyer')} />{t('useBuyer')}</label>
            <label className="check"><input type="checkbox" checked={use_location === '1'} onChange={toggle('use_location')} />{t('useLocation')}</label>
            <small className="muted">{t('optionalHint')}</small>
          </fieldset>
          <div className="actions wide">
            <button className="primary">{t('save')}</button>
          </div>
        </form>
        <UpdateCard />
      </div>
    </>
  );
}

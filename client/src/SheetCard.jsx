import { useEffect, useState } from 'react';
import { sheetScript } from './sheet-script.js';
import { api } from './api.js';
import { formatDate, useApp, useDirty } from './context.js';
import { report } from './problems.js';

const FIELDS = ['sheet_url', 'sheet_auto', 'verify_url'];

/** Connecting the register to the studio's Google Sheet. */
export default function SheetCard() {
  const { data, run, lang, t } = useApp();
  const [form, setForm] = useState(data.settings);
  const [status, setStatus] = useState(data.sheet);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const script = sheetScript(data.settings.sheet_key);
  const changed = FIELDS.some((k) => form[k] !== data.settings[k]);
  useDirty('sheet', changed);

  // Automatic sending finishes a moment after a change, so ask again shortly.
  useEffect(() => {
    setStatus(data.sheet);
    const timer = setTimeout(() => api('GET', '/sheet').then(setStatus, (error) => report(error, 'load')), 4000);
    return () => clearTimeout(timer);
  }, [data]);

  const save = async (event) => {
    event.preventDefault();
    await run(async () => {
      const saved = await api('PUT', '/settings', Object.fromEntries(FIELDS.map((k) => [k, form[k]])));
      setForm(saved);
    }, 'saved');
  };
  const send = async () => {
    setBusy(true);
    await run(() => api('POST', '/sheet/send'), 'sheetSent');
    setBusy(false);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(script);
      setCopied(true);
    } catch (error) {
      report(Object.assign(error, { code: 'copy_failed' }), 'notSaved');
    }
  };

  return (
    <form className="card grid" onSubmit={save}>
      <ol className="wide">
        {[1, 2, 3, 4].map((n) => (
          <li key={n}>{t(`sheetStep${n}`)}</li>
        ))}
      </ol>
      <details className="wide">
        <summary>{t('sheetScript')}</summary>
        <textarea readOnly rows="10" value={script} onFocus={(e) => e.target.select()} />
      </details>
      <div className="actions wide">
        <button type="button" onClick={copy}>{t(copied ? 'copied' : 'copyScript')}</button>
      </div>
      <label className="wide">
        {t('sheetUrl')}
        <input value={form.sheet_url} onChange={(e) => setForm({ ...form, sheet_url: e.target.value })} placeholder="https://script.google.com/macros/s/…/exec" />
      </label>
      <label className="check wide">
        <input type="checkbox" checked={form.sheet_auto === '1'} onChange={(e) => setForm({ ...form, sheet_auto: e.target.checked ? '1' : '0' })} />
        {t('sheetAuto')}
      </label>
      <label className="wide">
        {t('verifyUrl')}
        <input value={form.verify_url} onChange={(e) => setForm({ ...form, verify_url: e.target.value })} />
      </label>
      <div className="actions wide">
        <button className="primary">{t('save')}</button>
        <button type="button" onClick={send} disabled={busy || changed || !data.settings.sheet_url}>{t('sheetSend')}</button>
      </div>
      {status.at && <p className="wide muted">{t('sheetLast')}: {formatDate(status.at, lang)}</p>}
      {status.error && (
        <p className="wide message error">
          {t('errors')[status.error] ?? status.error}
          {status.detail && ` (${status.detail})`}
        </p>
      )}
    </form>
  );
}

import { useState } from 'react';
import { api } from './api.js';
import { useApp } from './context.js';
import { report } from './problems.js';

const WAIT = 60; // seconds for the new version to answer

/** The version in use and, on the laptop, the button that fetches a newer one. */
export default function UpdateCard() {
  const { data, ask, leave, dirty, t } = useApp();
  const [found, setFound] = useState(null); // the answer of the last check
  const [busy, setBusy] = useState('');

  const check = async () => {
    setBusy('checking');
    setFound(null);
    try {
      setFound(await api('GET', '/update'));
    } catch (error) {
      report(error, 'load');
    }
    setBusy('');
  };

  const install = async () => {
    if (!(await ask({ message: t('updateAsk', { version: found.latest }), confirmLabel: t('updateNow') }))) return;
    if (!(await leave())) return;
    setBusy('updating');
    let version;
    try {
      ({ version } = await api('POST', '/update'));
    } catch (error) {
      report(error, error.unknown ? 'unknown' : 'notSaved');
      setBusy('');
      return;
    }
    const until = Date.now() + WAIT * 1000;
    while (Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      // A request caught by the restart may never be answered, so none is waited on for long.
      const now = await api('GET', '/data', undefined, AbortSignal.timeout(3000)).catch(() => null);
      if (now?.version === version) {
        dirty.clear(); // already agreed to, so the reload must not ask again
        window.location.reload();
        return;
      }
    }
    report(Object.assign(new Error(`Version ${version} did not answer in ${WAIT} seconds`), { code: 'update_restart' }), 'update');
    setBusy('');
  };

  return (
    <div className="card">
      <p>{t('version', { version: data.version })}</p>
      {data.canUpdate && (
        <div className="actions">
          <button type="button" disabled={Boolean(busy)} onClick={check}>{t('updateCheck')}</button>
          {found?.available && (
            <button type="button" className="primary" disabled={Boolean(busy)} onClick={install}>{t('updateNow')}</button>
          )}
          <span role="status">
            {busy ? t(busy) : found && t(found.available ? 'updateFound' : 'updateLatest', { version: found.latest })}
          </span>
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { api } from './api.js';
import { formatDate, useApp } from './context.js';
import { report } from './problems.js';
import { dropAllDrafts } from './drafts.js';

export default function Backups() {
  const { data, run, ask, leave, resetPage, t, lang } = useApp();
  const [list, setList] = useState([]);
  const [chosen, setChosen] = useState('');
  useEffect(() => {
    api('GET', '/backups').then(setList, (error) => report(error, 'load'));
  }, [data]);

  const id = (b) => `${b.source}/${b.name}`;
  const backup = list.find((b) => id(b) === chosen);

  const restore = async (event) => {
    event.preventDefault();
    const sure = await ask({
      message: t('restoreConfirm', { date: formatDate(backup.at, lang) }),
      confirmLabel: t('restore'),
    });
    if (!sure || !(await leave())) return;
    const { source, name } = backup;
    if (await run(() => api('POST', '/restore', { source, name }), 'restoreDone')) {
      dropAllDrafts();
      resetPage();
    }
  };

  return (
    <div className="card">
      <h2>{t('restoreTitle')}</h2>
      <p className="muted">
        {t('lastBackup')}: {data.backup.last ? formatDate(data.backup.last, lang) : t('never')}
      </p>
      {list.length > 0 && (
        <form className="actions" onSubmit={restore}>
          <label>
            {t('backupCopy')}
            <select required value={chosen} onChange={(e) => setChosen(e.target.value)}>
              <option value="">{t('choose')}</option>
              {list.map((b) => (
                <option key={id(b)} value={id(b)}>
                  {formatDate(b.at, lang)} · {t(b.source === 'chosen' ? 'inBackupFolder' : 'onThisComputer')}
                </option>
              ))}
            </select>
          </label>
          <button disabled={!backup}>{t('restore')}</button>
        </form>
      )}
    </div>
  );
}

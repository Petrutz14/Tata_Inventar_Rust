import { useEffect, useState } from 'react';
import { api } from './api.js';
import { useApp } from './context.js';
import { report } from './problems.js';

/** The photo's folder on disk: where it is and what is in its four parts. */
export default function FolderCard({ photo }) {
  const { data, run, t } = useApp();
  const [info, setInfo] = useState(null);

  // Files are put there outside the app, so look again when the window is back in front.
  useEffect(() => {
    let current = true;
    const load = () => api('GET', `/photos/${photo.id}/folder`).then((found) => current && setInfo(found), (error) => current && report(error, 'load'));
    load();
    window.addEventListener('focus', load);
    return () => {
      current = false;
      window.removeEventListener('focus', load);
    };
  }, [photo.id, data]);

  if (!info) return null;
  const incomplete = !info.exists || info.parts.some((p) => p.files === null);
  return (
    <div className="card">
      <h2>{t('photoFolder')}</h2>
      {info.path ? <p className="path">{info.path}</p> : <p className="muted">{t('noFolder')}</p>}
      {info.path && !info.exists && <p className="muted">{t('folderGone')}</p>}
      {info.exists && (
        <ul className="parts">
          {info.parts.map(({ name, files }) => (
            <li key={name}>
              <b>{name}</b>
              {files?.length ? (
                <ul>{files.map((file) => <li key={file}>{file}</li>)}</ul>
              ) : (
                <span className="muted">{t(files ? 'emptyPart' : 'missingPart')}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="actions">
        {incomplete && (
          <button type="button" onClick={() => run(() => api('POST', `/photos/${photo.id}/folder`), 'folderMade')}>
            {t('makeFolder')}
          </button>
        )}
        {info.exists && info.canOpen && (
          <button type="button" onClick={() => run(() => api('POST', `/photos/${photo.id}/folder/open`))}>
            {t('openFolder')}
          </button>
        )}
      </div>
      {info.exists && <p className="muted">{t('folderHint')}</p>}
    </div>
  );
}

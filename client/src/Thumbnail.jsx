import { api } from './api.js';
import { thumbnailUrl, useApp } from './context.js';
import DropZone from './DropZone.jsx';
import { shrink } from './images.js';

export default function Thumbnail({ photo }) {
  const { run, t } = useApp();
  const path = `/photos/${photo.id}/thumbnail`;
  const pick = ([file]) => run(async () => { await api('PUT', path, { data: await shrink(file) }); }, 'saved');

  return (
    <div className="wide actions thumbnail">
      {photo.thumb_version > 0 && <img src={thumbnailUrl(photo)} alt={photo.title} />}
      <DropZone title={t('dropOne')} hint={t('picture')} onFiles={pick} />
      {photo.thumb_version > 0 && (
        <button type="button" onClick={() => run(async () => { await api('DELETE', path); }, 'saved')}>
          {t('removePicture')}
        </button>
      )}
    </div>
  );
}

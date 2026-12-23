import { useState } from 'react';
import { ACCEPT } from './images.js';

/** A box that takes pictures dropped on it, or chosen by clicking it. */
export default function DropZone({ multiple, title, hint, onFiles }) {
  const [over, setOver] = useState(false);
  const take = (list) => {
    const files = [...list];
    if (files.length) onFiles(multiple ? files : files.slice(0, 1));
  };
  return (
    <label
      className={over ? 'dropzone over' : 'dropzone'}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        take(e.dataTransfer.files);
      }}
    >
      <b>{title}</b>
      <small>{hint}</small>
      <input
        type="file"
        className="visually-hidden"
        multiple={multiple}
        accept={ACCEPT}
        onChange={(e) => {
          take(e.target.files);
          e.target.value = ''; // so the same file can be picked again
        }}
      />
    </label>
  );
}
